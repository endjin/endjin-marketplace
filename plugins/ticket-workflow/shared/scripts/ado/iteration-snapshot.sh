#!/usr/bin/env bash
# cspell:ignore gsub slurpfile tonumber pullrequests nwise wiql workitemsbatch workitems tostring argjson
# The Azure DevOps implementation of iteration-snapshot.sh. Do not run it directly: run
# ../iteration-snapshot.sh, which compares the rows with the last snapshot.
#
# Usage: ado/iteration-snapshot.sh <iteration-path>
#
# Prints the rows of the work items of the iteration and of their pull requests, one per line, in
# the format that ../iteration-snapshot.sh gives. <iteration-path> includes its child iterations.
# The columns of a pull request row are:
#
#   <vote>             rejected (a vote of -10), waiting (-5), approved (5 or 10) or none.
#   <active threads>   The threads with the status active, for an active pull request, else -. The
#                      count leaves out a deleted thread and a thread of the system.
#   <thread activity>  The time of the last change of an active thread: a new thread, a reply or an
#                      edit. - with no active thread.
#   <build>            For an active pull request, one answer for the newest build of each pipeline:
#                      inProgress when a build is queued or running, else failed, canceled,
#                      partiallySucceeded or succeeded, in that order. none with no build, and for
#                      a pull request that is not active.
#
# A ticket row is a work item of a type of types.unit_of_work or types.sub_item. The script drops a
# child of another type, and its pull requests.
#
# The script only reads. It uses the Azure CLI sign-in, and reads these bindings: ado.organisation_url,
# ado.project, ado.repo, types.unit_of_work, types.sub_item and branch.prefixes.

set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
BINDINGS_CALLER=iteration-snapshot.sh
# shellcheck source=../bindings.sh
. "$here/../bindings.sh"

die() { echo "iteration-snapshot.sh: $*" >&2; exit 2; }

[[ $# -eq 1 ]] || die "usage: ado/iteration-snapshot.sh <iteration-path>"
iteration="$1"

org=$(require_binding ado.organisation_url) || exit 2
project_name=$(require_binding ado.project) || exit 2
repo=$(require_binding ado.repo) || exit 2
units=$(require_binding types.unit_of_work) || exit 2
sub_items=$(binding types.sub_item) || exit 2
prefixes=$(require_binding branch.prefixes) || exit 2

# A name can hold a character that a URL does not allow, such as a space or #.
project=$(jq -rn --arg v "$project_name" '$v | @uri')
repo=$(jq -rn --arg v "$repo" '$v | @uri')
types_json=$(binding_list_json "$units, $sub_items")
prefixes_json=$(binding_list_json "$prefixes")
# The application id of Azure DevOps, which every tenant shares.
resource="499b84ac-1321-427f-aa17-267ca6975798"
api="$org/$project/_apis"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

get() { az rest --resource "$resource" --url "$1" -o json; }
post() { az rest --resource "$resource" --method post --url "$1" --headers "Content-Type=application/json" --body "@$2" -o json; }

# --- The tickets of the iteration -------------------------------------------------------------

# WIQL quotes a string with single quotes, and doubles a quote inside it.
q="'"
jq -n --arg path "$iteration" --arg q "$q" --argjson types "$types_json" '
  def quote: $q + gsub($q; $q + $q) + $q;
  {query: ("SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.IterationPath] UNDER "
    + ($path | quote) + " AND [System.WorkItemType] IN (" + ($types | map(quote) | join(", ")) + ")")}' > "$tmp/wiql.json"
post "$api/wit/wiql?api-version=7.1" "$tmp/wiql.json" | jq '[.workItems[].id]' > "$tmp/ids.json"

# A unit of work that was split has child sub-items, which carry the work. A sub-item can sit on
# another iteration path than its parent, so add the children of each ticket of the iteration.
if [[ $(jq 'length' "$tmp/ids.json") -gt 0 ]]; then
  jq -c '. as $a | range(0; length; 200) | $a[.:. + 200]' "$tmp/ids.json" | while read -r chunk; do
    get "$org/_apis/wit/workitems?ids=$(jq -r 'join(",")' <<<"$chunk")&\$expand=Relations&api-version=7.1" |
      jq '[.value[].relations[]? | select(.rel == "System.LinkTypes.Hierarchy-Forward") | .url | split("/") | last | tonumber]'
  done | jq -s --slurpfile ids "$tmp/ids.json" '($ids[0] + add) | unique' > "$tmp/all-ids.json"
  mv "$tmp/all-ids.json" "$tmp/ids.json"
fi

: > "$tmp/tickets.tsv"
if [[ $(jq 'length' "$tmp/ids.json") -gt 0 ]]; then
  # The batch call takes at most 200 ids.
  jq -c '. as $a | range(0; length; 200) | $a[.:. + 200]' "$tmp/ids.json" | while read -r chunk; do
    jq -n --argjson ids "$chunk" '{ids: $ids, fields: ["System.Id", "System.WorkItemType", "System.State", "System.BoardColumn", "System.BoardColumnDone", "System.Tags", "System.Parent", "System.Rev", "System.CommentCount", "System.Title"]}' > "$tmp/batch.json"
    post "$org/_apis/wit/workitemsbatch?api-version=7.1" "$tmp/batch.json" |
      jq -r --argjson types "$types_json" '.value[] | .fields as $f | select($f["System.WorkItemType"] as $t | $types | index($t) != null) | ["ticket", .id, $f["System.WorkItemType"], $f["System.State"], ($f["System.BoardColumn"] // "-"), ($f["System.BoardColumnDone"] // false), (($f["System.Tags"] // "") | if . == "" then "-" else . end), ($f["System.Parent"] // "-"), $f["System.Rev"], ($f["System.CommentCount"] // 0), ($f["System.Title"] | gsub("[\t\n]"; " "))] | @tsv' >> "$tmp/tickets.tsv"
  done
fi

# --- The pull requests of those tickets -------------------------------------------------------

get "$api/git/repositories/$repo/pullrequests?searchCriteria.status=all&\$top=200&api-version=7.1" > "$tmp/prs.json"
# The pull requests of the tickets that the snapshot gives, and of no other work item.
cut -f 2 "$tmp/tickets.tsv" | jq -s '.' > "$tmp/ids.json"

: > "$tmp/prs.tsv"
jq -c --slurpfile ids "$tmp/ids.json" --argjson prefixes "$prefixes_json" '
  .value[]
  # Compare each prefix literally, so that a prefix with a regex character matches only itself.
  | .sourceRefName as $ref
  | ([$prefixes[] | "refs/heads/" + . + "/" | select(. as $head | $ref | startswith($head))] | first) as $head
  | (if $head == null then null else ($ref | ltrimstr($head) | capture("^(?<id>[0-9]+)-")? // null) end) as $m
  | select($m != null and (($ids[0] | index($m.id | tonumber)) != null))
  | {id: .pullRequestId, status: .status, draft: (.isDraft // false),
     source: (.sourceRefName | sub("^refs/heads/"; "")), target: (.targetRefName | sub("^refs/heads/"; "")),
     vote: ([.reviewers[]?.vote] | if any(. == -10) then "rejected" elif any(. == -5) then "waiting" elif any(. >= 5) then "approved" else "none" end),
     merge: (.mergeStatus // "-"), ticket: $m.id}' "$tmp/prs.json" > "$tmp/prs.jsonl"

while read -r pr; do
  id=$(jq -r '.id' <<<"$pr")
  threads="-" activity="-" build="none"
  if [[ $(jq -r '.status' <<<"$pr") == "active" ]]; then
    get "$api/git/repositories/$repo/pullRequests/$id/threads?api-version=7.1" |
      jq '[.value[] | select((.isDeleted // false) | not) | select(.status == "active") | select((.comments[0].commentType // "text") != "system")]' > "$tmp/threads.json"
    threads=$(jq 'length' "$tmp/threads.json")
    activity=$(jq -r '[.[] | .lastUpdatedDate, (.comments[]? | .lastUpdatedDate, .lastContentUpdatedDate) | select(. != null)] | max // "-"' "$tmp/threads.json")
    # The builds of this pull request only, so that the builds of other pull requests cannot push
    # them out of the answer. One answer for the newest build of each pipeline.
    build=$(get "$api/build/builds?reasonFilter=pullRequest&branchName=refs/pull/$id/merge&\$top=50&api-version=7.1" |
      jq -r '[.value[]] | group_by(.definition.id // 0) | map(sort_by(.queueTime) | last)
        | if length == 0 then "none"
          elif any(.status != "completed") then "inProgress"
          elif any(.result == "failed") then "failed"
          elif any(.result == "canceled") then "canceled"
          elif any(.result == "partiallySucceeded") then "partiallySucceeded"
          else "succeeded" end')
  fi
  jq -r --arg threads "$threads" --arg activity "$activity" --arg build "$build" \
    '["pr", .id, .status, .draft, .source, .target, .vote, .merge, $threads, $activity, $build, .ticket] | @tsv' <<<"$pr" >> "$tmp/prs.tsv"
done < "$tmp/prs.jsonl"

cat "$tmp/tickets.tsv" "$tmp/prs.tsv"
