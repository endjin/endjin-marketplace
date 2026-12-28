#!/usr/bin/env bash
# The GitHub implementation of wait-for-pr-build.sh. Do not run it directly: run
# ../wait-for-pr-build.sh, whose header gives the arguments and the result lines.
#
# On GitHub, the build of a pull request is the set of checks on its head commit: the check runs,
# such as the jobs of GitHub Actions, and the commit statuses of other services. The build id of the
# result line is the SHA of the head commit. `gh run list --commit <sha>` gives its workflow runs.
#
# The result:
#   succeeded <sha>   Each check that started at or after <since> ended, and none failed.
#   failed <sha>      A check failed, timed out, could not start, or needs an action.
#   canceled <sha>    A check was cancelled or became stale, no check failed, and no new check
#                     started in [queue-wait-seconds].
#   no-build          No check started at or after <since> in [queue-wait-seconds].
# GitHub has no partial success, so the script never prints partiallySucceeded.
#
# GitHub creates the checks of a commit one after the other: a job that needs another job, a matrix
# job or a second workflow can appear after the first check ended. So the script prints succeeded
# only when two reads in a row, [settle-seconds] apart, give the same checks, all passed.
# [settle-seconds] is the fifth argument. Its default is [poll-seconds], and 30 at most.
#
# The script reads checks only, with `gh pr view --json headRefOid,statusCheckRollup` and the sign-in
# of the GitHub CLI. It reads the github.repo binding. A failed request does not end the wait: the
# next poll tries again. When the requests still fail after [queue-wait-seconds], the script prints
# the error of the last one on stderr, and exits 1 with no result line.

set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
BINDINGS_CALLER=wait-for-pr-build.sh
# shellcheck source=../bindings.sh
. "$here/../bindings.sh"

if [[ $# -lt 2 ]]; then
  echo "usage: github/wait-for-pr-build.sh <pr-number> <since> [queue-wait-seconds] [poll-seconds] [settle-seconds]" >&2
  exit 2
fi

pr="$1"
since="${2:0:19}"
queue_wait="${3:-600}"
poll="${4:-60}"
settle="${5:-$(( poll < 30 ? poll : 30 ))}"

repo=$(require_binding github.repo) || exit 2

# Prints "<state> <sha> <checks>" for the checks of the head commit that started at or after $since:
# pending, failed, canceled or succeeded. <checks> is the count of those checks and a hash of their
# names. Prints "none <sha>" when there is no such check, and "error" when the request fails. The
# error message goes to $err.
err=$(mktemp)
trap 'rm -f "$err"' EXIT
checks() {
  local out
  out=$(gh pr view "$pr" -R "$repo" --json headRefOid,statusCheckRollup 2>"$err") || { echo error; return; }
  jq -r --arg since "$since" '
      .headRefOid as $sha
      | [.statusCheckRollup[]?
         # A check that has not started yet has no start time. It is new.
         | (.startedAt // "") as $start
         | select($start == "" or ($start | startswith("0001-")) or $start[0:19] >= $since)
         | {name: (.name // .context // ""), workflow: (.workflowName // ""), state: (if .__typename == "StatusContext" then
             (if .state == "PENDING" or .state == "EXPECTED" then "pending"
              elif .state == "SUCCESS" then "succeeded" else "failed" end)
           elif .status != "COMPLETED" then "pending"
           elif (.conclusion == "FAILURE" or .conclusion == "TIMED_OUT" or .conclusion == "STARTUP_FAILURE" or .conclusion == "ACTION_REQUIRED") then "failed"
           # GitHub marks a check stale when it ran too long. It gave no result, so wait for a new one.
           elif .conclusion == "CANCELLED" or .conclusion == "STALE" then "canceled"
           else "succeeded" end)}] as $checks
      | [$checks[].state] as $states
      | (if ($states | length) == 0 then "none"
         elif ($states | index("pending")) then "pending"
         elif ($states | index("failed")) then "failed"
         elif ($states | index("canceled")) then "canceled"
         else "succeeded" end) + " " + $sha + " "
        + ($checks | length | tostring) + ":" + ([$checks[] | .workflow + "/" + .name] | sort | join("|") | @base64)' <<<"$out" 2>/dev/null || { echo "the response is not JSON" > "$err"; echo error; }
}

# The time since the script last saw a check that could still produce a result.
idle=0
# The commit and the checks of the last read that gave succeeded.
passed=""

while true; do
  read -r state sha set <<<"$(checks)"

  case "${state:-}" in
    failed)
      echo "$state $sha"
      exit 0
      ;;
    succeeded)
      if [[ "$passed" == "$sha $set" ]]; then
        echo "$state $sha"
        exit 0
      fi
      # A later check can still appear. Read again, and print the result when nothing changed.
      passed="$sha $set"
      idle=0
      sleep "$settle"
      continue
      ;;
    pending)
      # A check is queued or running. A wait for a runner is not a failure.
      idle=0
      passed=""
      ;;
    *)
      # No check yet, a failed request, or a cancelled check. A new push cancels the checks of the
      # old commit, so wait for the checks of the new one.
      if (( idle >= queue_wait )); then
        case ${state:-} in
          canceled) echo "canceled $sha" ;;
          none) echo "no-build" ;;
          *)
            # A failed read is not an empty build: a failed check can exist.
            echo "wait-for-pr-build.sh: cannot read the checks of PR $pr: $(cat "$err")" >&2
            exit 1
            ;;
        esac
        exit 0
      fi
      idle=$(( idle + poll ))
      ;;
  esac

  sleep "$poll"
done
