#!/usr/bin/env bash
# The GitHub implementation of iteration-snapshot.sh. Do not run it directly: run
# ../iteration-snapshot.sh, which compares the rows with the last snapshot.
#
# Usage: github/iteration-snapshot.sh <iteration>
#
# <iteration> is the title of a milestone, or the title of an iteration of the Project field
# github.iteration_field, as the github.iteration binding says. The script prints the rows of the
# issues of the iteration and of their pull requests, one per line, in the format that
# ../iteration-snapshot.sh gives. The columns of a ticket row are:
#
#   <type>          The issue type, the label or the option of github.role_field that gives the
#                   role, as github.roles says.
#   <state>         Open or Closed.
#   <board column>  The option of github.status_field in the Project of github.project, or -.
#   <column done>   false: a column of a Project has no Done half.
#   <tags>          The labels, separated by "; ", or -.
#   <rev>           The time of the last change of the issue (updatedAt).
#
# The columns of a pull request row are:
#
#   <status>        active (open), completed (merged) or abandoned (closed with no merge).
#   <vote>          approved, waiting or none. GitHub has no rejected vote. The vote is waiting when:
#                   - a reviewer requested changes; or
#                   - the user of the sign-in submitted a review with a summary, and no open thread
#                     is newer than that review. GitHub does not let the author of a pull request
#                     request changes on it, so this is the signal of a person who reviews the
#                     pull requests that their own run opened. A review with no summary does not
#                     count: each comment and each reply that a session posts is such a review.
#   <merge status>  succeeded (no conflict), conflicts, or -.
#   <active threads> The review threads that are not resolved, for an open pull request, else -.
#                   A thread of a review that is not submitted yet does not count.
#   <thread activity> The time of the newest comment of an active thread, or of the last edit of
#                   that comment. - with no active thread.
#   <build>         The state of the checks of the head commit: succeeded, failed, inProgress or none.
#
# The script only reads. It uses the sign-in of the GitHub CLI, and reads these bindings:
# github.repo, github.iteration, github.project, github.iteration_field, github.status_field,
# github.roles, github.role_field, types.unit_of_work, types.sub_item and branch.prefixes.

set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
BINDINGS_CALLER=iteration-snapshot.sh
# shellcheck source=../bindings.sh
. "$here/../bindings.sh"

die() { echo "iteration-snapshot.sh: $*" >&2; exit 2; }

[[ $# -eq 1 ]] || die "usage: github/iteration-snapshot.sh <iteration>"
iteration="$1"

repo=$(require_binding github.repo) || exit 2
mode=$(require_binding github.iteration) || exit 2
roles=$(require_binding github.roles) || exit 2
units=$(require_binding types.unit_of_work) || exit 2
sub_items=$(binding types.sub_item) || exit 2
prefixes=$(require_binding branch.prefixes) || exit 2
project=$(binding github.project) || exit 2
status_field=$(binding github.status_field) || exit 2
role_field=$(binding github.role_field) || exit 2
iteration_field=$(binding github.iteration_field) || exit 2

owner=${repo%%/*} name=${repo#*/}
types_json=$(binding_list_json "$units, $sub_items")
prefixes_json=$(binding_list_json "$prefixes")
case $roles in type | label) ;; field) [[ -n $role_field && -n $project ]] || die "github.roles = field needs github.role_field and github.project" ;; *) die "unknown github.roles '$roles'" ;; esac
case $mode in
  milestone) ;;
  project) [[ -n $project && -n $iteration_field ]] || die "github.iteration = project needs github.project and github.iteration_field" ;;
  *) die "unknown github.iteration '$mode'" ;;
esac
p_owner=${project%%/*} p_number=${project#*/}
[[ -n $project ]] || p_number=0

tmp=$(mktemp -d)
trap 'rm -rf "${tmp:?}"' EXIT

# --- The issues of the iteration ----------------------------------------------------------------

if [[ $mode == milestone ]]; then
  gh api "repos/$repo/milestones?state=all&per_page=100" --paginate --slurp > "$tmp/milestones.json"
  number=$(jq -r --arg t "$iteration" '[flatten | .[] | select(.title == $t) | .number] | first // empty' "$tmp/milestones.json")
  [[ -n $number ]] || die "the repo $repo has no milestone '$iteration'"
  # The issues endpoint also gives the pull requests of the milestone: drop them.
  gh api "repos/$repo/issues?milestone=$number&state=all&per_page=100" --paginate --slurp |
    jq '[flatten | .[] | select(has("pull_request") | not) | .number]' > "$tmp/ids.json"
else
  query='query($owner: String!, $number: Int!, $field: String!, $after: String) {
    repositoryOwner(login: $owner) { ... on ProjectV2Owner { projectV2(number: $number) {
      items(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes {
        iteration: fieldValueByName(name: $field) { ... on ProjectV2ItemFieldIterationValue { title } }
        content { ... on Issue { number repository { nameWithOwner } } } } } } } } }'
  after=""
  : > "$tmp/items.jsonl"
  while :; do
    gh api graphql -f query="$query" -F owner="$p_owner" -F number="$p_number" -f field="$iteration_field" ${after:+-f after="$after"} > "$tmp/page.json"
    jq -c '.data.repositoryOwner.projectV2.items.nodes[]' "$tmp/page.json" >> "$tmp/items.jsonl"
    [[ $(jq -r '.data.repositoryOwner.projectV2.items.pageInfo.hasNextPage' "$tmp/page.json") == true ]] || break
    after=$(jq -r '.data.repositoryOwner.projectV2.items.pageInfo.endCursor' "$tmp/page.json")
  done
  # Keep the order of the Project items: it is the backlog order.
  jq -s --arg t "$iteration" --arg repo "$repo" '[.[] | select(.iteration.title == $t and ((.content.repository.nameWithOwner // "") | ascii_downcase) == ($repo | ascii_downcase)) | .content.number]' "$tmp/items.jsonl" > "$tmp/ids.json"
fi

# A parent or a sub-issue can be in another repo. Its number is not a number of github.repo, so
# the script drops it.
local_repo='def in_repo: ((.repository.nameWithOwner // "") | ascii_downcase) == ($repo | ascii_downcase);'

# details <ids-file> <out-file>: the fields of each issue, with one GraphQL call for 50 issues.
# With no github.project, the query reads no Project field. A Project field needs the read:project
# scope, which a token can lack.
items=
vars=
if [[ -n $project ]]; then
  items='projectItems(first: 20) { nodes { project { number owner { ... on Organization { login } ... on User { login } } }
    status: fieldValueByName(name: $status) { ... on ProjectV2ItemFieldSingleSelectValue { name } }
    role: fieldValueByName(name: $role) { ... on ProjectV2ItemFieldSingleSelectValue { name } } } }'
  vars=', $status: String!, $role: String!'
fi
fragment="fragment f on Issue { number title state updatedAt
  issueType { name } labels(first: 50) { nodes { name } } parent { number repository { nameWithOwner } } comments { totalCount }
  subIssues(first: 100) { nodes { number repository { nameWithOwner } } } $items }"
details() {
  : > "$2"
  jq -c '. as $a | range(0; length; 50) | $a[.:. + 50]' "$1" | while read -r chunk; do
    fields=$(jq -r 'map("i\(.): issue(number: \(.)) { ...f }") | join(" ")' <<< "$chunk")
    args=(-F owner="$owner" -F name="$name")
    [[ -z $project ]] || args+=(-f status="${status_field:--}" -f role="${role_field:--}")
    gh api graphql -f query="query(\$owner: String!, \$name: String!$vars) { repository(owner: \$owner, name: \$name) { $fields } } $fragment" "${args[@]}" |
      jq -c '.data.repository | to_entries[] | .value | select(. != null)' >> "$2"
  done
}

: > "$tmp/issues.jsonl"
if [[ $(jq 'length' "$tmp/ids.json") -gt 0 ]]; then
  details "$tmp/ids.json" "$tmp/issues.jsonl"
  # A unit of work that was split has sub-issues, which carry the work. A sub-issue can be in another
  # iteration than its parent, so add the children of each issue of the iteration.
  jq -s --slurpfile ids "$tmp/ids.json" --arg repo "$repo" "$local_repo"' [.[].subIssues.nodes[]? | select(in_repo) | .number] - $ids[0] | unique' "$tmp/issues.jsonl" > "$tmp/children.json"
  if [[ $(jq 'length' "$tmp/children.json") -gt 0 ]]; then
    details "$tmp/children.json" "$tmp/children.jsonl"
    cat "$tmp/children.jsonl" >> "$tmp/issues.jsonl"
  fi
fi

jq -r -s --arg roles "$roles" --argjson types "$types_json" --argjson pn "$p_number" --arg po "$p_owner" --arg repo "$repo" "$local_repo"'
  def item: [.projectItems.nodes[]? | select(.project.number == $pn and ((.project.owner.login // "") | ascii_downcase) == ($po | ascii_downcase))] | first;
  def role:
    if $roles == "type" then (.issueType.name // null)
    elif $roles == "label" then ([.labels.nodes[]?.name as $l | $types[] | select(ascii_downcase == ($l | ascii_downcase))] | first)
    else (item.role.name // null) end;
  unique_by(.number)[]
  | select(role as $r | $r != null and ($types | index($r)) != null)
  | ["ticket", .number, role,
     (if .state == "CLOSED" then "Closed" else "Open" end),
     (item.status.name // "-"), false,
     ([.labels.nodes[]?.name] | if length == 0 then "-" else join("; ") end),
     (if .parent != null and (.parent | in_repo) then .parent.number else "-" end), .updatedAt, (.comments.totalCount // 0),
     (.title | gsub("[\t\n]"; " "))] | @tsv' "$tmp/issues.jsonl" > "$tmp/tickets.tsv"
# The pull requests of the tickets that the snapshot gives, and of no other issue.
cut -f 2 "$tmp/tickets.tsv" | jq -s '.' > "$tmp/all-ids.json"

# --- The pull requests of those issues ---------------------------------------------------------

prs_q='query($owner: String!, $name: String!, $after: String) { repository(owner: $owner, name: $name) {
  pullRequests(first: 100, after: $after, orderBy: {field: UPDATED_AT, direction: DESC}) { pageInfo { hasNextPage endCursor } nodes {
    number state isDraft headRefName baseRefName reviewDecision mergeable
    latestOpinionatedReviews(first: 50) { nodes { state } }
    reviews(last: 100, states: [COMMENTED]) { nodes { body submittedAt viewerDidAuthor } }
    reviewThreads(first: 100) { pageInfo { hasNextPage endCursor } nodes { ...t } }
    commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } } } } }
  fragment t on PullRequestReviewThread { isResolved
    opened: comments(first: 1) { nodes { state pullRequestReview { submittedAt } } }
    newest: comments(last: 1) { nodes { updatedAt } } }'
: > "$tmp/prs.jsonl"
after=""
# The 200 pull requests that changed last, as the Azure DevOps implementation reads.
for _ in 1 2; do
  gh api graphql -f query="$prs_q" -F owner="$owner" -F name="$name" ${after:+-f after="$after"} > "$tmp/page.json"
  jq -c '.data.repository.pullRequests.nodes[]' "$tmp/page.json" >> "$tmp/prs.jsonl"
  [[ $(jq -r '.data.repository.pullRequests.pageInfo.hasNextPage' "$tmp/page.json") == true ]] || break
  after=$(jq -r '.data.repository.pullRequests.pageInfo.endCursor' "$tmp/page.json")
done

# A pull request can have more than 100 review threads. Read the later pages of each open pull
# request that has them.
threads_q='query($owner: String!, $name: String!, $pr: Int!, $after: String) { repository(owner: $owner, name: $name) {
  pullRequest(number: $pr) { reviewThreads(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { ...t } } } } }
  fragment t on PullRequestReviewThread { isResolved
    opened: comments(first: 1) { nodes { state pullRequestReview { submittedAt } } }
    newest: comments(last: 1) { nodes { updatedAt } } }'
echo '{}' > "$tmp/more-threads.json"
jq -r 'select(.state == "OPEN" and .reviewThreads.pageInfo.hasNextPage == true) | "\(.number) \(.reviewThreads.pageInfo.endCursor)"' "$tmp/prs.jsonl" |
  while read -r pr after; do
    : > "$tmp/more.jsonl"
    while :; do
      gh api graphql -f query="$threads_q" -F owner="$owner" -F name="$name" -F pr="$pr" -f after="$after" < /dev/null > "$tmp/page.json"
      jq -c '.data.repository.pullRequest.reviewThreads.nodes[]' "$tmp/page.json" >> "$tmp/more.jsonl"
      [[ $(jq -r '.data.repository.pullRequest.reviewThreads.pageInfo.hasNextPage' "$tmp/page.json") == true ]] || break
      after=$(jq -r '.data.repository.pullRequest.reviewThreads.pageInfo.endCursor' "$tmp/page.json")
    done
    jq --arg pr "$pr" --slurpfile nodes "$tmp/more.jsonl" '. + {($pr): $nodes}' "$tmp/more-threads.json" > "$tmp/more.json" && mv "$tmp/more.json" "$tmp/more-threads.json"
  done

jq -r -s --slurpfile ids "$tmp/all-ids.json" --slurpfile more "$tmp/more-threads.json" --argjson prefixes "$prefixes_json" '
  .[]
  # Compare each prefix literally, so that a prefix with a regex character matches only itself.
  | .headRefName as $ref
  | ([$prefixes[] | . + "/" | select(. as $head | $ref | startswith($head))] | first) as $head
  | (if $head == null then null else ($ref | ltrimstr($head) | capture("^(?<id>[0-9]+)-")? // null) end) as $m
  | select($m != null and (($ids[0] | index($m.id | tonumber)) != null))
  | (if .state == "OPEN" then "active" elif .state == "MERGED" then "completed" else "abandoned" end) as $status
  # The open threads of every page. A thread of a pending review is a draft of its author.
  | [((.reviewThreads.nodes // []) + ($more[0][.number | tostring] // []))[]
     | select(.isResolved | not) | select((.opened.nodes[0].state // "SUBMITTED") != "PENDING")] as $open
  | ([.latestOpinionatedReviews.nodes[]?.state]) as $opinions
  # The newest review with a summary that the user of the sign-in submitted.
  | ([.reviews.nodes[]? | select(.viewerDidAuthor == true and ((.body // "") | test("\\S"))) | .submittedAt] | max) as $signal
  | ([$open[] | .opened.nodes[0].pullRequestReview.submittedAt // ""] | max) as $newest
  | ["pr", .number, $status, .isDraft, .headRefName, .baseRefName,
     (if .reviewDecision == "CHANGES_REQUESTED" or ($opinions | index("CHANGES_REQUESTED")) then "waiting"
      elif $signal != null and ($open | length) > 0 and $signal >= $newest then "waiting"
      elif .reviewDecision == "APPROVED" or ($opinions | index("APPROVED")) then "approved" else "none" end),
     (if .mergeable == "MERGEABLE" then "succeeded" elif .mergeable == "CONFLICTING" then "conflicts" else "-" end),
     (if $status == "active" then ($open | length) else "-" end),
     (if $status == "active" then ([$open[] | .newest.nodes[0].updatedAt // empty] | max // "-") else "-" end),
     (.commits.nodes[0].commit.statusCheckRollup.state // null
      | if . == "SUCCESS" then "succeeded" elif . == "FAILURE" or . == "ERROR" then "failed"
        elif . == "PENDING" or . == "EXPECTED" then "inProgress" else "none" end),
     ($m.id | tonumber)] | @tsv' "$tmp/prs.jsonl" > "$tmp/prs.tsv"

cat "$tmp/tickets.tsv" "$tmp/prs.tsv"
