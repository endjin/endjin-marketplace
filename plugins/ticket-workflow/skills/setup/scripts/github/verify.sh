#!/usr/bin/env bash
# Verifies each GitHub binding of the bindings file with one read call. verify-bindings.sh runs it.
# It only reads.
#
#   verify.sh <values-file>
#
# The values file is the output of `render-bindings.sh values` for the bindings file. The script
# prints one line for each binding:
#
#   ok<TAB><binding><TAB><what the call showed>
#   FAILED<TAB><binding><TAB><call><TAB><why>
#
# The calls, as shared/platform-github.md of the plugin maps the operations:
#   github.repo              read-repo            gh api repos/{repo}
#   branch.merge_method      read-repo            the repo allows the method
#   github.roles             check                type, label or field
#   types.*                  list-issue-types     type: each type is an enabled issue type of the repo
#                            list-labels          label: each type is a label of the repo
#                            read-board-fields    field: each type is an option of github.role_field
#   fields.plan, .criteria   check                body, and body#criteria or none
#   github.project           read-board-fields    the Project exists
#   github.status_field, github.iteration_field, github.role_field, fields.rank
#                            read-board-fields    the field exists, and has the right kind
#   github.iteration         check                milestone, or project with an iteration field
#   row:From, To, Done column  read-board-fields  each name in bold is an option of github.status_field
#   row:Iteration paths      list-milestones      the form matches the title of a milestone, or of an
#                            read-board-fields    iteration of the iteration field
set -uo pipefail

values=${1:?usage: verify.sh <values-file>}
tmp=$(mktemp -d)
trap 'rm -rf "${tmp:?}"' EXIT

val() { awk -v k="$1" 'index($0, k " = ") == 1 { print substr($0, length(k) + 4); exit }' "$values" | sed 's/^none$//; s/^None\.$//'; }
ok() { printf 'ok\t%s\t%s\n' "$1" "$2"; }
failed() { printf 'FAILED\t%s\t%s\t%s\n' "$1" "$2" "$3"; }
items() { printf '%s' "$1" | tr ',' '\n' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' | grep -v '^$'; }
bold() { printf '%s' "$1" | grep -oE '\*\*[^*]+\*\*' | sed 's/\*\*//g'; }

# call <binding> <operation> <file> <gh arguments...>: runs the call into $tmp/<file>, once for each
# file. On a failure, prints the line, each time that a binding needs the file.
call() {
  local b=$1 op=$2 f=$3 why; shift 3
  if [ -f "$tmp/$f" ]; then return 0; fi
  if [ -f "$tmp/$f.failed" ]; then failed "$b" "$op gh $*" "$(cat "$tmp/$f.failed")"; return 1; fi
  if gh "$@" > "$tmp/$f.out" 2> "$tmp/err" && jq -e . "$tmp/$f.out" > /dev/null 2>&1; then
    mv "$tmp/$f.out" "$tmp/$f"
    return 0
  fi
  why=$(head -n 1 "$tmp/err"); [ -n "$why" ] || why="the answer is not JSON"
  printf '%s' "$why" > "$tmp/$f.failed"
  failed "$b" "$op gh $*" "$why"
  return 1
}

repo=$(val github.repo)
roles=$(val github.roles)
project=$(val github.project)
if [ -z "$repo" ]; then failed github.repo none "the binding is empty"; exit 0; fi
owner=${repo%%/*} name=${repo#*/}

if call github.repo read-repo repo.json api "repos/$repo"; then
  ok github.repo "the repo exists"
  # With no binding, stacked-prs assumes squash, so check squash.
  method=$(val branch.merge_method); method=${method:-squash}
  case $method in
    squash) allow=allow_squash_merge ;;
    rebase) allow=allow_rebase_merge ;;
    merge) allow=allow_merge_commit ;;
    *) allow= ;;  # verify-bindings.sh reports a method that does not exist.
  esac
  if [ -n "$allow" ]; then
    if jq -e --arg a "$allow" '.[$a] == true' "$tmp/repo.json" > /dev/null; then ok branch.merge_method "the repo allows $method"
    else failed branch.merge_method "read-repo gh api repos/$repo" "the repo does not allow $method. Pick a method of the repo settings."; fi
  fi
fi

types_q='query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { issueTypes(first: 50) { nodes { name isEnabled } } } }'
fields_q='query($owner: String!, $number: Int!) { repositoryOwner(login: $owner) { ... on ProjectV2Owner { projectV2(number: $number) { id title fields(first: 50) { nodes { ... on ProjectV2SingleSelectField { name dataType options { name } } ... on ProjectV2IterationField { name dataType configuration { iterations { title } } } ... on ProjectV2Field { name dataType } } } } } } }'

# board <binding>: reads the fields of the Project once. Returns 1 when it cannot.
board() {
  local b=$1
  [ -n "$project" ] || { failed "$b" none "the binding needs github.project, which is empty"; return 1; }
  call "$b" read-board-fields project.json api graphql -f query="$fields_q" -F owner="${project%%/*}" -F number="${project#*/}" || return 1
  jq -e '.data.repositoryOwner.projectV2 != null' "$tmp/project.json" > /dev/null \
    || { failed "$b" "read-board-fields gh api graphql" "the owner has no Project ${project#*/}"; return 1; }
}
# field <name> <dataType>: the field exists in the Project with that kind.
field() { jq -e --arg n "$1" --arg t "$2" '.data.repositoryOwner.projectV2.fields.nodes | any(.name == $n and .dataType == $t)' "$tmp/project.json" > /dev/null; }

if [ -n "$project" ]; then
  case $project in
    */[0-9]*) if board github.project; then ok github.project "the Project exists"; fi ;;
    *) failed github.project none "the value must be <owner>/<number>"; project="" ;;
  esac
fi

# The roles and their types.
case $roles in
  type | label | field) ok github.roles "the value is $roles" ;;
  "") failed github.roles none "the binding is empty" ;;
  *) failed github.roles none "the value must be type, label or field, not $roles" ;;
esac
for key in types.unit_of_work types.sub_item types.container types.defect; do
  value=$(val "$key")
  if [ -z "$value" ]; then
    case $key in types.unit_of_work | types.sub_item) failed "$key" none "the binding is empty" ;; esac
    continue
  fi
  case $roles in
    type)
      call "$key" list-issue-types types.json api graphql -f query="$types_q" -F owner="$owner" -F name="$name" || continue
      have=$(jq -r '.data.repository.issueTypes.nodes[]? | select(.isEnabled != false) | .name' "$tmp/types.json") what="enabled issue type" ;;
    label)
      call "$key" list-labels labels.json api "repos/$repo/labels?per_page=100" --paginate --slurp || continue
      have=$(jq -r 'flatten | .[].name' "$tmp/labels.json") what="label" ;;
    field)
      board "$key" || continue
      have=$(jq -r --arg f "$(val github.role_field)" '.data.repositoryOwner.projectV2.fields.nodes[] | select(.name == $f) | .options[]?.name' "$tmp/project.json") what="option of $(val github.role_field)" ;;
    *) continue ;;
  esac
  bad=""
  while IFS= read -r t; do
    # GitHub compares label names with no regard to case.
    if [ "$roles" = label ]; then grep -qixF -- "$t" <<< "$have" || bad+="${bad:+, }$t"
    else grep -qxF -- "$t" <<< "$have" || bad+="${bad:+, }$t"; fi
  done < <(items "$value")
  if [ -z "$bad" ]; then ok "$key" "each type exists"; else failed "$key" check "no $what $bad"; fi
done

# The fields of a work item: marked sections of the body.
plan=$(val fields.plan) criteria=$(val fields.criteria)
if [ "$plan" = body ]; then ok fields.plan "the plan is the marked plan section of the body"
else failed fields.plan check "the value must be body on GitHub, not '$plan'"; fi
if [ -z "$criteria" ] || [ "$criteria" = "body#criteria" ]; then ok fields.criteria "the criteria are the marked criteria section of the body"
else failed fields.criteria check "the value must be body#criteria or none on GitHub, not '$criteria'"; fi

# The fields of the Project.
for pair in "github.status_field SINGLE_SELECT" "github.iteration_field ITERATION" "github.role_field SINGLE_SELECT" "fields.rank NUMBER"; do
  key=${pair% *} kind=${pair#* }
  value=$(val "$key")
  [ -n "$value" ] || continue
  board "$key" || continue
  if field "$value" "$kind"; then ok "$key" "the Project has the field"
  else failed "$key" "read-board-fields gh api graphql" "the Project has no $(tr '[:upper:]_' '[:lower:] ' <<< "$kind") field $value"; fi
done

iteration=$(val github.iteration)
case $iteration in
  milestone) ok github.iteration "an iteration is a milestone" ;;
  project)
    if [ -z "$(val github.iteration_field)" ]; then failed github.iteration none "the value project needs github.iteration_field"
    else ok github.iteration "an iteration is an iteration of $(val github.iteration_field)"; fi ;;
  "") failed github.iteration none "the binding is empty" ;;
  *) failed github.iteration none "the value must be milestone or project, not $iteration" ;;
esac

# The columns of the board.
status=$(val github.status_field)
for row in From To 'Done column'; do
  value=$(val "row:$row")
  [ -n "$value" ] || continue
  names=$(bold "$value")
  if [ -z "$names" ]; then failed "row:$row" none "the value names no column in bold"; continue; fi
  if [ -z "$status" ]; then failed "row:$row" none "a column needs github.status_field, which is empty"; continue; fi
  board "row:$row" || continue
  missing=""
  while IFS= read -r c; do
    jq -e --arg f "$status" --arg c "$c" '.data.repositoryOwner.projectV2.fields.nodes | any(.name == $f and any(.options[]?; .name == $c))' "$tmp/project.json" > /dev/null \
      || missing+="${missing:+, }$c"
  done <<< "$names"
  if [ -z "$missing" ]; then ok "row:$row" "the board has the column"
  else failed "row:$row" "read-board-fields gh api graphql" "the field $status has no option $missing"; fi
done

# The form of the iteration paths.
form=$(val "row:Iteration paths" | grep -oE '`[^`]+`' | head -n 1 | tr -d '`')
if [ -n "$form" ]; then
  titles="" source="" article="" read_ok=no
  if [ "$iteration" = project ]; then
    source="iteration of $(val github.iteration_field)" article=an
    if board "row:Iteration paths"; then
      read_ok=yes
      titles=$(jq -r --arg f "$(val github.iteration_field)" '.data.repositoryOwner.projectV2.fields.nodes[] | select(.name == $f) | .configuration.iterations[]?.title' "$tmp/project.json")
    fi
  else
    source="milestone" article=a
    if call "row:Iteration paths" list-milestones milestones.json api "repos/$repo/milestones?state=all&per_page=100" --paginate --slurp; then
      read_ok=yes
      titles=$(jq -r 'flatten | .[].title' "$tmp/milestones.json")
    fi
  fi
  if [ $read_ok = yes ]; then
    # The form as a pattern: {n} matches a number, {iteration} matches any text, and the rest
    # matches itself.
    pattern=$(printf '%s' "$form" | sed -e 's/[][\.*^$+?()|/]/\\&/g' -e 's/{n}/[0-9]+/g' -e 's/{iteration}/.+/g')
    if grep -qE "^$pattern\$" <<< "$titles"; then ok "row:Iteration paths" "$article $source has the form"
    else failed "row:Iteration paths" check "no $source has the form $form"; fi
  fi
fi
exit 0
