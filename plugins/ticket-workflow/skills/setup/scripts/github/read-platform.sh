#!/usr/bin/env bash
# Reads the facts of a GitHub repo that the setup skill needs, and saves each answer as a JSON file.
# It only reads. derive.sh turns the files into bindings.
#
#   read-platform.sh <owner/name> <out-dir> [project]
#
# [project] is a Project of the board, as <owner>/<number>. Each call is an operation of
# shared/operations.md, as shared/platform-github.md of the plugin maps it, through `gh api` with the
# sign-in of the GitHub CLI. It prints one line for each call:
#
#   ok<TAB><operation><TAB><file>
#   FAILED<TAB><operation><TAB><call><TAB><first line of the error>
#
# Exit status: 0 when each call succeeds, 1 when a call fails, 2 on a usage error.
set -uo pipefail

[ $# -ge 2 ] || { echo "usage: read-platform.sh <owner/name> <out-dir> [project]" >&2; exit 2; }
repo=$1 out=$2 project=${3:-}
case $repo in */*) ;; *) echo "read-platform.sh: the repo must be <owner>/<name>: $repo" >&2; exit 2 ;; esac
owner=${repo%%/*} name=${repo#*/}
mkdir -p "$out"
failed=0

# get <operation> <file> <gh arguments...>
get() {
  local op=$1 file=$2 err; shift 2
  if gh "$@" > "$out/$file" 2> "$out/.err" && jq -e . "$out/$file" > /dev/null 2>&1; then
    printf 'ok\t%s\t%s\n' "$op" "$file"
    return 0
  fi
  err=$(head -n 1 "$out/.err"); [ -n "$err" ] || err="the answer is not JSON"
  printf 'FAILED\t%s\tgh %s\t%s\n' "$op" "$*" "$err"
  rm -f "$out/$file"
  failed=1
  return 1
}

get read-repo repo.json api "repos/$repo"
get list-issue-types types.json api graphql \
  -f query='query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { issueTypes(first: 50) { nodes { name isEnabled } } } }' \
  -F owner="$owner" -F name="$name"
# --paginate gives one array for each page; --slurp joins them.
get list-labels labels.json api "repos/$repo/labels?per_page=100" --paginate --slurp
get list-milestones milestones.json api "repos/$repo/milestones?state=all&per_page=100" --paginate --slurp

if [ -n "$project" ]; then
  case $project in
    */*) p_owner=${project%%/*} p_number=${project#*/} ;;
    *) p_owner=$owner p_number=$project ;;
  esac
  printf '%s\n' "$p_owner/$p_number" > "$out/project.name"
  get read-board-fields project.json api graphql \
    -f query='query($owner: String!, $number: Int!) { repositoryOwner(login: $owner) { ... on ProjectV2Owner { projectV2(number: $number) { id title fields(first: 50) { nodes { ... on ProjectV2SingleSelectField { id name dataType options { id name } } ... on ProjectV2IterationField { id name dataType configuration { iterations { id title startDate duration } } } ... on ProjectV2Field { id name dataType } } } } } } }' \
    -F owner="$p_owner" -F number="$p_number"
fi
rm -f "$out/.err"
exit $failed
