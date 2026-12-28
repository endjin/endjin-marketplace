#!/usr/bin/env bash
# Verifies each Azure DevOps binding of the bindings file with one read call. verify-bindings.sh runs
# it. It only reads.
#
#   verify.sh <values-file>
#
# The values file is the output of `render-bindings.sh values` for the bindings file. The script
# prints one line for each binding:
#
#   ok<TAB><binding><TAB><what the call showed>
#   FAILED<TAB><binding><TAB><call><TAB><why>
#
# The calls, as shared/platform-ado.md of the plugin maps the operations:
#   ado.organisation_url     list-projects          GET {org}/_apis/projects?$top=1
#   ado.project              read-project           GET {org}/_apis/projects/{project}
#   ado.repo                 read-repo              GET {org}/{project}/_apis/git/repositories/{repo}
#   ado.repository_id        read-repo              the same, by id; its name must be ado.repo
#   ado.team                 read-team              GET {org}/_apis/projects/{project}/teams/{team}
#   ado.board                read-board-columns     GET {org}/{project}/{team}/_apis/work/boards/{board}/columns
#   types.*                  list-item-types        each type exists, and is not disabled
#   fields.plan, .criteria   list-item-types        each type has the field
#   fields.rank              read-field             GET {org}/{project}/_apis/wit/fields/{field}
#   row:From, To, Done column  read-board-columns   each column in bold is a column of the board. The
#                                                   column of Done column is split.
#   row:Done states          read-type-states       each type of a role has its states, and each state
#                                                   is a state of the type in the Completed, Resolved
#                                                   or Removed category
#   row:Iteration paths      read-iteration-node    the path starts with ado.project, and its parent is
#                                                   an iteration node
# fields.plan and row:Done states must give a value for each type of a role. The types of the roles
# are the types of types.unit_of_work, types.sub_item, types.container and types.defect.
set -uo pipefail

values=${1:?usage: verify.sh <values-file>}
R=499b84ac-1321-427f-aa17-267ca6975798
V=api-version=7.1
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

val() { awk -v k="$1" 'index($0, k " = ") == 1 { print substr($0, length(k) + 4); exit }' "$values" | sed 's/^none$//; s/^None\.$//'; }
enc() { jq -rn --arg v "$1" '$v | @uri'; }

org=$(val ado.organisation_url); org=${org%/}
project=$(val ado.project); team=$(val ado.team); board=$(val ado.board)
P=$(enc "$project"); T=$(enc "$team")

ok() { printf 'ok\t%s\t%s\n' "$1" "$2"; }
failed() { printf 'FAILED\t%s\t%s\t%s\n' "$1" "$2" "$3"; }

# call <binding> <operation> <url>: runs the call into $tmp/out. On a failure, prints the line.
call() {
  if az rest --method get --resource "$R" --url "$3" > "$tmp/out" 2> "$tmp/err" && jq -e . "$tmp/out" > /dev/null 2>&1; then
    return 0
  fi
  local why; why=$(head -n 1 "$tmp/err"); [ -n "$why" ] || why="the answer is not JSON"
  failed "$1" "$2 GET $3" "$why"
  return 1
}

# items <value>: the items of a comma-separated list, one on each line.
items() { printf '%s' "$1" | tr ',' '\n' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' | grep -v '^$'; }

# bold <value>: the text in bold, one on each line.
bold() { printf '%s' "$1" | grep -oE '\*\*[^*]+\*\*' | sed 's/\*\*//g'; }

# The types of the roles, one on each line, each one time.
roles=$(for key in types.unit_of_work types.sub_item types.container types.defect; do items "$(val "$key")"; done | awk '!seen[$0]++')

# lacking <listed>: the types of the roles that are not in the list <listed>, comma-separated.
lacking() { local out="" t; while IFS= read -r t; do [ -n "$t" ] || continue; grep -qxF -- "$t" <<< "$1" || out+="${out:+, }$t"; done <<< "$roles"; printf '%s' "$out"; }

if [ -z "$org" ]; then failed ado.organisation_url "none" "the binding is empty"; exit 0; fi

if call ado.organisation_url list-projects "$org/_apis/projects?\$top=1&$V"; then
  ok ado.organisation_url "the organisation answers"
fi

if [ -z "$project" ]; then failed ado.project none "the binding is empty"
elif call ado.project read-project "$org/_apis/projects/$P?$V"; then
  ok ado.project "the project exists"
fi

repo=$(val ado.repo)
if [ -z "$repo" ]; then failed ado.repo none "the binding is empty"
elif call ado.repo read-repo "$org/$P/_apis/git/repositories/$(enc "$repo")?$V"; then
  ok ado.repo "the repo exists"
fi

id=$(val ado.repository_id)
if [ -z "$id" ]; then failed ado.repository_id none "the binding is empty"
elif call ado.repository_id read-repo "$org/$P/_apis/git/repositories/$(enc "$id")?$V"; then
  name=$(jq -r '.name // empty' "$tmp/out")
  if [ "$name" = "$repo" ]; then ok ado.repository_id "the id is the id of $repo"
  else failed ado.repository_id "read-repo GET $org/$P/_apis/git/repositories/$id?$V" "the id is the id of '$name', not of '$repo'"; fi
fi

if [ -z "$team" ]; then failed ado.team none "the binding is empty"
elif call ado.team read-team "$org/_apis/projects/$P/teams/$T?$V"; then
  ok ado.team "the team exists"
fi

columns_url="$org/$P/$T/_apis/work/boards/$(enc "$board")/columns?$V"
if [ -z "$board" ]; then failed ado.board none "the binding is empty"
elif call ado.board read-board-columns "$columns_url"; then
  ok ado.board "the board has $(jq '.value | length' "$tmp/out") columns"
fi

# The board columns of the rows.
for row in From To 'Done column'; do
  value=$(val "row:$row")
  names=$(bold "$value")
  if [ -z "$value" ]; then continue; fi
  if [ -z "$names" ]; then failed "row:$row" none "the value names no column in bold"; continue; fi
  call "row:$row" read-board-columns "$columns_url" || continue
  missing=""; unsplit=""
  while IFS= read -r c; do
    if ! jq -e --arg c "$c" '.value | any(.name == $c)' "$tmp/out" > /dev/null; then
      missing+="${missing:+, }$c"
    elif [ "$row" = "Done column" ] && ! jq -e --arg c "$c" '.value | any(.name == $c and .isSplit == true)' "$tmp/out" > /dev/null; then
      unsplit+="${unsplit:+, }$c"
    fi
  done <<< "$names"
  if [ -n "$missing" ]; then failed "row:$row" "read-board-columns GET $columns_url" "the board has no column $missing"
  elif [ -n "$unsplit" ]; then failed "row:$row" "read-board-columns GET $columns_url" "the column $unsplit is not split, so it has no Done half"
  else ok "row:$row" "the board has the column"; fi
done

# The types and the fields: one call of list-item-types for each binding.
types_url="$org/$P/_apis/wit/workitemtypes?$V"
for key in types.unit_of_work types.sub_item types.container types.defect; do
  value=$(val "$key")
  [ -n "$value" ] || { [ "$key" = types.unit_of_work ] || [ "$key" = types.sub_item ] && failed "$key" none "the binding is empty"; continue; }
  call "$key" list-item-types "$types_url" || continue
  bad=""
  while IFS= read -r t; do
    jq -e --arg t "$t" '.value | any(.name == $t and .isDisabled != true)' "$tmp/out" > /dev/null || bad+="${bad:+, }$t"
  done < <(items "$value")
  if [ -z "$bad" ]; then ok "$key" "each type exists"
  else failed "$key" "list-item-types GET $types_url" "no enabled type $bad"; fi
done

for key in fields.plan fields.criteria; do
  value=$(val "$key")
  [ -n "$value" ] || { [ "$key" = fields.plan ] && failed "$key" none "the binding is empty"; continue; }
  call "$key" list-item-types "$types_url" || continue
  bad=""; listed=""
  while IFS= read -r item; do
    t=${item%%:*}; f=${item#*:}; t=${t%"${t##*[![:space:]]}"}; f=${f#"${f%%[![:space:]]*}"}
    listed+="$t"$'\n'
    jq -e --arg t "$t" --arg f "$f" '.value | any(.name == $t and ((.fields // .fieldInstances // []) | any(.referenceName == $f)))' "$tmp/out" > /dev/null \
      || bad+="${bad:+, }$t has no $f"
  done < <(items "$value")
  if [ "$key" = fields.plan ]; then
    absent=$(lacking "$listed")
    [ -z "$absent" ] || bad+="${bad:+, }no field for $absent"
  fi
  if [ -z "$bad" ]; then ok "$key" "each type has its field"
  else failed "$key" "list-item-types GET $types_url" "$bad"; fi
done

rank=$(val fields.rank)
if [ -z "$rank" ]; then failed fields.rank none "the binding is empty"
elif call fields.rank read-field "$org/$P/_apis/wit/fields/$(enc "$rank")?$V"; then
  ok fields.rank "the field exists"
fi

# The done states: `Type, Type: state, state.` groups. One call of read-type-states for each type.
done_states=$(val "row:Done states")
if [ -n "$done_states" ]; then
  bad=""; listed=""
  while IFS= read -r group; do
    [ -n "$group" ] || continue
    tlist=${group%%:*}; slist=${group#*:}
    while IFS= read -r t; do
      listed+="$t"$'\n'
      url="$org/$P/_apis/wit/workitemtypes/$(enc "$t")/states?$V"
      call "row:Done states" read-type-states "$url" || { bad=called; continue; }
      while IFS= read -r s; do
        [ "$s" = none ] && continue
        category=$(jq -r --arg s "$s" '[.value[] | select(.name == $s) | .category] | .[0] // empty' "$tmp/out")
        if [ -z "$category" ]; then
          failed "row:Done states" "read-type-states GET $url" "$t has no state $s"; bad=yes
        elif ! grep -qxE 'Completed|Resolved|Removed' <<< "$category"; then
          failed "row:Done states" "read-type-states GET $url" "the state $s of $t is in the category $category, not Completed, Resolved or Removed"; bad=yes
        fi
      done < <(items "$slist")
    done < <(items "$tlist")
  done < <(printf '%s' "$done_states" | sed 's/\.[[:space:]]*$//' | awk 'BEGIN { RS = "\\.[ ]+" } { print }')
  absent=$(lacking "$listed")
  if [ -n "$absent" ]; then failed "row:Done states" none "the value gives no states for $absent"; bad=yes; fi
  [ -n "$bad" ] || ok "row:Done states" "each type has its states"
fi

# The iteration paths: the parent of the form is an iteration node.
form=$(val "row:Iteration paths" | grep -oE '`[^`]+`' | head -n 1 | tr -d '`')
if [ -n "$form" ] && [ "${form%%\\*}" != "$project" ]; then
  failed "row:Iteration paths" none "the path starts with '${form%%\\*}', not with the project '$project'"
elif [ -n "$form" ]; then
  parent=${form%\\*}
  rest=""; [ "$parent" = "${parent#*\\}" ] || rest=${parent#*\\}
  path=""
  if [ -n "$rest" ]; then
    path=/$(printf '%s' "$rest" | tr '\\' '\n' | while IFS= read -r part; do enc "$part"; done | paste -sd / -)
  fi
  if call "row:Iteration paths" read-iteration-node "$org/$P/_apis/wit/classificationnodes/iterations$path?\$depth=1&$V"; then
    ok "row:Iteration paths" "the iteration node ${parent} exists"
  fi
fi
exit 0
