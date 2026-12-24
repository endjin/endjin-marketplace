#!/usr/bin/env bash
# Reads the facts of an Azure DevOps project that the setup skill needs, and saves each answer as a
# JSON file. It only reads. derive.sh turns the files into bindings.
#
#   read-platform.sh <organisation-url> <project> <repo> <out-dir> [team]
#
# Without a team, it uses the default team of the project. Each call is an operation of
# shared/operations.md, as shared/platform-ado.md of the plugin maps it, through `az rest` with the
# Azure CLI sign-in. It prints one line for each call:
#
#   ok<TAB><operation><TAB><file>
#   FAILED<TAB><operation><TAB><url><TAB><first line of the error>
#
# A call that needs the answer of a failed call does not run. Exit status: 0 when each call
# succeeds, 1 when a call fails, 2 on a usage error.
set -uo pipefail

[ $# -ge 4 ] || { echo "usage: read-platform.sh <organisation-url> <project> <repo> <out-dir> [team]" >&2; exit 2; }
org=${1%/} project=$2 repo=$3 out=$4 team=${5:-}
R=499b84ac-1321-427f-aa17-267ca6975798
V=api-version=7.1
mkdir -p "$out/states"
failed=0

enc() { jq -rn --arg v "$1" '$v | @uri'; }
P=$(enc "$project")

# get <operation> <file> <url>
get() {
  local op=$1 file=$2 url=$3 err
  if az rest --method get --resource "$R" --url "$url" > "$out/$file" 2> "$out/.err" && jq -e . "$out/$file" > /dev/null 2>&1; then
    printf 'ok\t%s\t%s\n' "$op" "$file"
    return 0
  fi
  err=$(head -n 1 "$out/.err"); [ -n "$err" ] || err="the answer is not JSON"
  printf 'FAILED\t%s\t%s\t%s\n' "$op" "$url" "$err"
  rm -f "$out/$file"
  failed=1
  return 1
}

get read-project project.json "$org/_apis/projects/$P?$V"
get read-process processes.json "$org/_apis/work/processes?\$expand=projects&$V"
get list-item-types types.json "$org/$P/_apis/wit/workitemtypes?$V"
get read-type-categories categories.json "$org/$P/_apis/wit/workitemtypecategories?$V"
get read-repo repo.json "$org/$P/_apis/git/repositories/$(enc "$repo")?$V"

if [ -z "$team" ] && [ -f "$out/project.json" ]; then
  team=$(jq -r '.defaultTeam.name // empty' "$out/project.json")
fi
if [ -n "$team" ]; then
  T=$(enc "$team")
  get read-team team.json "$org/_apis/projects/$P/teams/$T?$V"
  get read-team-settings teamsettings.json "$org/$P/$T/_apis/work/teamsettings?$V"
  get read-backlog-levels backlog.json "$org/$P/$T/_apis/work/backlogconfiguration?$V"
  get list-boards boards.json "$org/$P/$T/_apis/work/boards?$V"
  get list-iterations iterations.json "$org/$P/$T/_apis/work/teamsettings/iterations?$V"
  if [ -f "$out/backlog.json" ]; then
    board=$(jq -r '.requirementBacklog.name // empty' "$out/backlog.json")
    [ -z "$board" ] || get read-board-columns columns.json "$org/$P/$T/_apis/work/boards/$(enc "$board")/columns?$V"
  fi
else
  printf 'FAILED\t%s\t%s\t%s\n' read-team "$org/_apis/projects/$P" "no team: the project gives no default team"
  failed=1
fi

# The states of each type of a backlog level, and of each bug type.
if [ -f "$out/backlog.json" ]; then
  {
    jq -r '[.portfolioBacklogs[]?, .requirementBacklog, .taskBacklog] | .[] | select(. != null) | .workItemTypes[]?.name' "$out/backlog.json"
    [ ! -f "$out/categories.json" ] || jq -r '.value[]? | select(.referenceName == "Microsoft.BugCategory") | .workItemTypes[]?.name' "$out/categories.json"
  } | awk '!seen[$0]++' | while IFS= read -r type; do
    get read-type-states "states/$(enc "$type").json" "$org/$P/_apis/wit/workitemtypes/$(enc "$type")/states?$V" || true
  done | tee "$out/.states.log"
  grep -q '^FAILED' "$out/.states.log" && failed=1
  rm -f "$out/.states.log"
fi
rm -f "$out/.err"
exit $failed
