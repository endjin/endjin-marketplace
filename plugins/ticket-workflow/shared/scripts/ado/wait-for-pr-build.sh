#!/usr/bin/env bash
# The Azure DevOps implementation of wait-for-pr-build.sh. Do not run it directly: run
# ../wait-for-pr-build.sh, whose header gives the arguments and the result lines.
#
# The script reads builds only. It uses the Azure CLI sign-in, and reads the ado.organisation_url and
# ado.project bindings. With more than one pipeline, it waits for the newest build of each one, and a
# failed build wins over a passed one. A failed request does not end the wait: the next poll tries again. When the
# requests still fail after [queue-wait-seconds], the script prints the error of the last one on
# stderr, and exits 1 with no result line.

set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
BINDINGS_CALLER=wait-for-pr-build.sh
# shellcheck source=../bindings.sh
. "$here/../bindings.sh"

if [[ $# -lt 2 ]]; then
  echo "usage: ado/wait-for-pr-build.sh <pr-number> <since> [queue-wait-seconds] [poll-seconds]" >&2
  exit 2
fi

pr="$1"
since="${2:0:19}"
queue_wait="${3:-600}"
poll="${4:-60}"

org=$(require_binding ado.organisation_url) || exit 2
project=$(require_binding ado.project) || exit 2
project=$(jq -rn --arg v "$project" '$v | @uri')
# The application id of Azure DevOps, which every tenant shares.
resource="499b84ac-1321-427f-aa17-267ca6975798"
url="$org/$project/_apis/build/builds?reasonFilter=pullRequest&branchName=refs/pull/$pr/merge&\$top=50&api-version=7.1"

# Prints "<status> <result> <id>" for the builds queued at or after $since, nothing when there is
# no such build, and "error" when the request fails. The error message goes to $err.
#
# A pull request can have a build of more than one pipeline. The script takes the newest build of
# each pipeline, and gives one answer for them all:
#   - a build is queued or running: its status, and the result "none";
#   - else a build failed: "completed failed", with the id of that build;
#   - else a build was cancelled: "completed canceled", with the id of that build;
#   - else a build passed with issues: "completed partiallySucceeded", with the id of that build;
#   - else "completed succeeded", with the id of the newest build.
err=$(mktemp)
trap 'rm -f "$err"' EXIT
newest_build() {
  local out
  out=$(az rest --resource "$resource" --url "$url" -o json 2>"$err") || { echo error; return; }
  jq -r --arg since "$since" '
      [.value[] | select(.queueTime[0:19] >= $since)]
      | group_by(.definition.id // 0) | map(sort_by(.queueTime) | last) | sort_by(.queueTime)
      | if length == 0 then empty
        else (map(select(.status != "completed")) | last) as $open
        | if $open != null then "\($open.status) none \($open.id)"
          else ([.[] | select(.result == "failed")] | last)
            // ([.[] | select(.result == "canceled")] | last)
            // ([.[] | select(.result == "partiallySucceeded")] | last)
            // last
            | "completed \(.result // "none") \(.id)"
          end
        end' <<<"$out" 2>/dev/null || { echo "the response is not JSON" > "$err"; echo error; }
}

# The time since the script last saw a build that could still produce a result.
idle=0

while true; do
  read -r status result id <<<"$(newest_build)"

  if [[ -n "${id:-}" && "$status" == "completed" && "$result" != "canceled" ]]; then
    echo "$result $id"
    exit 0
  fi

  if [[ -n "${id:-}" && "$status" != "completed" ]]; then
    # A build is queued or running. Waiting for an agent is not a failure.
    idle=0
  else
    # No build yet, or the newest one was cancelled. A new push cancels the build of the old one,
    # so wait for its replacement.
    if (( idle >= queue_wait )); then
      if [[ ${status:-} == error ]]; then
        # A failed read is not an empty build: a failed build can exist.
        echo "wait-for-pr-build.sh: cannot read the builds of PR $pr: $(cat "$err")" >&2
        exit 1
      fi
      if [[ -n "${id:-}" ]]; then echo "canceled $id"; else echo "no-build"; fi
      exit 0
    fi
    idle=$(( idle + poll ))
  fi

  sleep "$poll"
done
