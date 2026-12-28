#!/usr/bin/env bash
# Turns the answers that read-platform.sh saved into bindings. It makes no call.
#
#   derive.sh <dir>
#
# It prints a values file, as render-bindings.sh reads it: `key = value` and `row:Name = value`. A
# line `# <text>` is a note for the user, such as the process or a binding that it cannot derive.
#
# The rules, from the Azure DevOps answers:
#   ado.team                 The name of the team, else the default team of the project.
#   ado.board                The name of the requirement backlog level. A board has the name of its level.
#   ado.repository_id        The id of the repo.
#   branch.default           The default branch of the repo, without `refs/heads/`.
#   types.unit_of_work       The enabled types of the requirement backlog level. With the bug behaviour
#                            `asRequirements`, also the bug types.
#   types.sub_item           The default type of the task backlog level.
#   types.container          The enabled types of each portfolio backlog level that the team shows.
#   types.defect             The enabled types of the bug category, `Microsoft.BugCategory`.
#   fields.plan              For each type of a role: `Microsoft.VSTS.TCM.ReproSteps` when the type has
#                            it, else `System.Description`.
#   fields.criteria          For each type of a role: `Microsoft.VSTS.Common.AcceptanceCriteria` when the
#                            type has it, else a field named "Acceptance Criteria". A type with neither
#                            is not in the list.
#   fields.rank              The `Order` field of the backlog fields.
#   row:Split                The backlog levels that the team shows, from the top level down to the
#                            task level.
#   row:Done states          For each type of a role, its states in the Completed, Resolved and
#                            Removed categories.
#   row:Iteration paths      The parent of the iteration paths of the team, and the form of the names
#                            under it. Only when each path has the same parent.
#   A binding that needs a value for each type of a role, such as fields.plan and row:Done states, is
#   not printed when one type has no value. The run then asks for it.
# A disabled type, such as an inherited type that a custom type replaces, is in no role.
set -euo pipefail

dir=${1:?usage: derive.sh <dir>}
[ -d "$dir" ] || { echo "derive.sh: no such folder: $dir" >&2; exit 2; }

urldecode() { printf '%b' "${1//%/\\x}"; }
file() { if [ -f "$dir/$1" ]; then cat "$dir/$1"; else echo null; fi; }

# The states of each type, as {type: [{name, category}]}.
states='{}'
if [ -d "$dir/states" ]; then
  for f in "$dir"/states/*.json; do
    [ -f "$f" ] || continue
    name=$(urldecode "$(basename "$f" .json)")
    states=$(jq --arg t "$name" --slurpfile s "$f" '. + {($t): ($s[0].value // [])}' <<< "$states")
  done
fi

jq -n -r \
  --argjson project "$(file project.json)" \
  --argjson processes "$(file processes.json)" \
  --argjson types "$(file types.json)" \
  --argjson categories "$(file categories.json)" \
  --argjson repo "$(file repo.json)" \
  --argjson team "$(file team.json)" \
  --argjson settings "$(file teamsettings.json)" \
  --argjson backlog "$(file backlog.json)" \
  --argjson columns "$(file columns.json)" \
  --argjson iterations "$(file iterations.json)" \
  --argjson states "$states" '
  def names: [.[]?.name];
  def minus($b): [.[] | select(. as $x | $b | index($x) | not)];
  def inter($b): [.[] | select(. as $x | $b | index($x))];
  def list: join(", ");

  ($types.value // [] | map(select(.isDisabled != true)) | map(.name)) as $enabled
  | ($types.value // [] | map({key: .name, value: (.fields // .fieldInstances // [])}) | from_entries) as $fields
  | ($settings.bugsBehavior // $backlog.bugsBehavior // "off") as $bugs
  | ($categories.value // [] | map(select(.referenceName == "Microsoft.BugCategory")) | map(.workItemTypes | names) | add // [] | inter($enabled)) as $defect
  | (($backlog.hiddenBacklogs // []) + ($settings.backlogVisibilities // {} | to_entries | map(select(.value == false) | .key))) as $hidden
  | ($backlog.portfolioBacklogs // [] | map(select(.id as $i | $hidden | index($i) | not)) | sort_by(-.rank)) as $portfolio
  | ($backlog.requirementBacklog.workItemTypes | names | inter($enabled)) as $req
  | (($req | minus($defect)) + (if $bugs == "asRequirements" then $defect else [] end)) as $unit
  | ([$backlog.taskBacklog.defaultWorkItemType.name // empty] | inter($enabled)) as $sub0
  | (if $sub0 | length > 0 then $sub0 else ($backlog.taskBacklog.workItemTypes | names | inter($enabled) | .[0:1]) end) as $sub
  | ($portfolio | map(.workItemTypes | names | inter($enabled)) | add // []) as $container
  | (($container + $unit + $sub + $defect) | reduce .[] as $t ([]; if index($t) then . else . + [$t] end)) as $roles
  | ($portfolio + [$backlog.requirementBacklog, $backlog.taskBacklog]
      | map(select(. != null) | .workItemTypes | names | inter($enabled) | minus($defect) | join(" or "))
      | map(select(. != ""))) as $levels
  | (def has($t; $f): ($fields[$t] // []) | map(.referenceName) | index($f);
     def named($t; $n): ($fields[$t] // []) | map(select((.name // "") | ascii_downcase == $n)) | .[0].referenceName // empty;
     [$roles[] | . as $t
       | {type: $t,
          plan: (if has($t; "Microsoft.VSTS.TCM.ReproSteps") then "Microsoft.VSTS.TCM.ReproSteps"
                 elif has($t; "System.Description") then "System.Description" else null end),
          criteria: (if has($t; "Microsoft.VSTS.Common.AcceptanceCriteria") then "Microsoft.VSTS.Common.AcceptanceCriteria"
                     else (named($t; "acceptance criteria") // null) end)}]) as $f
  | ([$roles[] | . as $t | {type: $t, done: ($states[$t] // null | if . == null then null else map(select(.category == "Completed" or .category == "Resolved" or .category == "Removed") | .name) end)}]) as $done
  | ($iterations.value // $iterations.values // [] | map(.path // "" | ltrimstr("\\")) | map(select(. != ""))) as $paths
  | ($paths | map(split("\\") | .[:-1] | join("\\")) | unique) as $parents
  | (if ($parents | length) == 1 then $parents[0] else null end) as $parent
  | ($paths | map(split("\\") | last)) as $leaves
  | ($leaves | map(capture("^(?<p>.*?)(?<n>[0-9]+)$").p // null) | unique) as $prefixes

  # The keys.
  | (if ($team.name // $project.defaultTeam.name) then "ado.team = \($team.name // $project.defaultTeam.name)" else empty end),
    (if $backlog.requirementBacklog.name then "ado.board = \($backlog.requirementBacklog.name)" else empty end),
    (if $repo.id then "ado.repository_id = \($repo.id)" else empty end),
    (if $repo.defaultBranch then "branch.default = \($repo.defaultBranch | ltrimstr("refs/heads/"))" else empty end),
    (if $backlog then
       "types.unit_of_work = \($unit | list)",
       "types.sub_item = \($sub | list)",
       "types.container = \($container | list)",
       "types.defect = \(if $defect == [] then "none" else $defect | list end)"
     else empty end),
    (if $types and ($f | all(.plan != null)) then
       "fields.plan = \([$f[] | select(.plan) | "\(.type): \(.plan)"] | list)"
     else empty end),
    (if $types then
       "fields.criteria = \([$f[] | select(.criteria) | "\(.type): \(.criteria)"] | list | if . == "" then "none" else . end)"
     else empty end),
    (if $backlog.backlogFields.typeFields.Order then "fields.rank = \($backlog.backlogFields.typeFields.Order)" else empty end),

  # The rows.
    (if ($levels | length) > 1 then
       "row:Split = \([range(0; ($levels | length) - 1) as $i | "\($levels[$i]) into \($levels[$i + 1])"] | list)."
     else empty end),
    (if ($done | length) > 0 and ($done | all(.done != null)) then
       "row:Done states = \(
          [$done[] | select(.done != null)]
          | reduce .[] as $d ([]; (map(.done) | index([$d.done])) as $i
              | if $i == null then . + [{types: [$d.type], done: $d.done}] else .[$i].types += [$d.type] end)
          | map("\(.types | list): \(if .done == [] then "none" else .done | list end).") | join(" "))"
     else empty end),
    (if $parent != null and ($paths | length) > 0 then
       (if ($prefixes | length) == 1 and $prefixes[0] != null
          then "\($parent)\\\($prefixes[0]){n}" else "\($parent)\\{iteration}" end) as $form
       | "row:Iteration paths = `\($form | ltrimstr("\\"))`, such as `\($paths | last)`."
     else empty end),

  # The notes.
    (($processes.value // [] | map(select(any(.projects[]?; .name == $project.name or .id == $project.id))) | .[0]) as $p
     | if $p then
         ($processes.value | map(select(.typeId == $p.parentProcessTypeId)) | .[0].name // null) as $parent_name
         | "# The process is \($p.name)\(if ($p.customizationType | ascii_downcase) == "inherited" then ", inherited from \($parent_name // "a system process")" else "" end)."
       else "# The process of the project is not in the list of processes." end),
    "# The bug behaviour of the team is \($bugs).",
    ($types.value // [] | map(select(.isDisabled == true) | .name) | select(length > 0) | "# These types are disabled, so they are in no role: \(list)."),
    ($f[] | select(.plan == null) | "# The type \(.type) has neither System.Description nor Microsoft.VSTS.TCM.ReproSteps. Give its plan field."),
    ($done[] | select(.done == null) | "# The states of \(.type) were not read. Give the done states of each type."),
    (if ($parents | length) > 1 then "# The iterations of the team have more than one parent: \($parents | list). Give the form of the iteration paths." else empty end),
    (if $columns then "# The columns of the board \($backlog.requirementBacklog.name // ""): \($columns.value // [] | map(.name + (if .isSplit then " (split)" else "" end)) | list)." else empty end),
    (if ($paths | length) == 0 then "# The team has no iterations. Give the form of the iteration paths." else empty end)
'
