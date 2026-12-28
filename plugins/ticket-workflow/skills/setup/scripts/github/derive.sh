#!/usr/bin/env bash
# Turns the answers that read-platform.sh saved for a GitHub repo into bindings. It makes no call.
#
#   derive.sh <dir>
#
# It prints a values file, as render-bindings.sh reads it: `key = value` and `row:Name = value`. A
# line `# <text>` is a note for the user.
#
# The rules, from the GitHub answers:
#   ado.*                    none: the repo is not on Azure DevOps.
#   github.repo              The full name of the repo.
#   branch.default           The default branch of the repo.
#   branch.merge_method      The merge method that the repo allows: squash, else rebase, else merge.
#                            The note names each allowed method, so the user can pick another.
#   github.roles             `type` when the repo can use an enabled issue type, else `label`.
#   types.container          type: the enabled types named Initiative, Epic or Feature.
#                            label: the labels named initiative, epic or feature.
#   types.defect             type: the enabled type Bug. label: the label bug. Else none.
#   types.sub_item           type: the enabled type Task. label: the label task, else the first unit.
#   types.unit_of_work       type: each other enabled type, else Task, and the defect type. label:
#                            the labels story and user story, else task, and the label bug.
#                            Not printed when it is empty. The run then asks for it.
#   github.role_field        none.
#   fields.plan              body. fields.criteria: body#criteria. fields.rank: none.
#   github.project           The Project that the run read, as <owner>/<number>, else none.
#   github.status_field      The single-select field of the Project named Status, else none.
#   github.iteration_field   The first iteration field of the Project, else none.
#   github.iteration         `project` when the Project has an iteration field and the repo has no
#                            milestone, else `milestone`. The run asks when both exist.
#   row:Done states          Each type: Closed.
#   row:Done column          The option Done of the status field, when it has one.
#   row:Split                The containers into the units, and the units into the sub-item.
#   row:Iteration paths      The form of the titles of the milestones or of the iterations, such as
#                            `Sprint {n}`, when each title ends in a number after the same text.
#   row:Sub-item under a sub-item, row:From, row:To  none. The skill asks for the columns.
#   docs.wiki                no: GitHub has no code wiki.
set -euo pipefail

dir=${1:?usage: derive.sh <dir>}
[ -d "$dir" ] || { echo "derive.sh: no such folder: $dir" >&2; exit 2; }

file() { if [ -f "$dir/$1" ]; then cat "$dir/$1"; else echo null; fi; }
project_name=""; [ ! -f "$dir/project.name" ] || project_name=$(cat "$dir/project.name")

jq -n -r \
  --argjson repo "$(file repo.json)" \
  --argjson types "$(file types.json)" \
  --argjson labels "$(file labels.json)" \
  --argjson milestones "$(file milestones.json)" \
  --argjson project "$(file project.json)" \
  --arg project_name "$project_name" '
  def list: join(", ");
  def pick($names): . as $have | [$names[] as $n | $have[] | select(ascii_downcase == $n)] | unique;
  def form($titles):
    ($titles | map(capture("^(?<p>.*?)(?<n>[0-9]+)$").p // null) | unique) as $p
    | if ($titles | length) == 0 then null
      elif ($p | length) == 1 and $p[0] != null then "`\($p[0]){n}`, such as `\($titles | last)`."
      else null end;

  ($types.data.repository.issueTypes.nodes // [] | map(select(.isEnabled != false)) | map(.name)) as $type_names
  | ($labels // [] | if type == "array" and (.[0] | type) == "array" then add else . end | map(.name)) as $label_names
  | ($milestones // [] | if type == "array" and (.[0] | type) == "array" then add else . end | sort_by(.number)) as $ms
  | ($project.data.repositoryOwner.projectV2 // null) as $p
  | ($p.fields.nodes // [] | map(select(.name != null))) as $fields
  | ($fields | map(select(.dataType == "SINGLE_SELECT" and (.name | ascii_downcase) == "status")) | .[0] // null) as $status
  | ($fields | map(select(.dataType == "ITERATION")) | .[0] // null) as $iter
  | (if ($type_names | length) > 0 then "type" else "label" end) as $roles
  | (if $roles == "type" then $type_names else $label_names end) as $names
  | ($names | pick(["initiative", "epic", "feature"])) as $container
  | ($names | pick(["bug"])) as $defect
  | ($names | pick(["task"])) as $task
  | (if $roles == "type"
       then ($names - $container - $defect - $task) as $others
            | (if ($others | length) > 0 then $others else $task end) + $defect
       else ($names | pick(["story", "user story"])) as $stories
            | (if ($stories | length) > 0 then $stories else $task end) + $defect end) as $unit
  | (if ($task | length) > 0 then $task[0:1] else ($unit - $defect)[0:1] end) as $sub
  | (($unit - $defect) | list) as $unit_text
  | ([if ($container | length) > 0 and $unit_text != "" then "\($container | join(" or ")) into \($unit - $defect | join(" or "))" else empty end,
      if ($sub | length) > 0 and $unit_text != "" then "\($unit - $defect | join(" or ")) into \($sub[0])" else empty end]) as $split
  | (if $iter != null and ($ms | length) == 0 then "project" else "milestone" end) as $iteration
  | (if $iteration == "project" then [$iter.configuration.iterations[]?.title] else [$ms[].title] end) as $titles

  # The keys.
  | "ado.organisation_url = none", "ado.project = none", "ado.repo = none", "ado.repository_id = none",
    "ado.team = none", "ado.board = none",
    (if $repo.full_name then "github.repo = \($repo.full_name)" else empty end),
    (if $repo.default_branch then "branch.default = \($repo.default_branch)" else empty end),
    ([if $repo.allow_squash_merge then "squash" else empty end, if $repo.allow_rebase_merge then "rebase" else empty end, if $repo.allow_merge_commit then "merge" else empty end] | if length > 0 then "branch.merge_method = \(.[0])" else empty end),
    (if $types != null or $labels != null then "github.roles = \($roles)" else empty end),
    "github.role_field = none",
    (if $unit_text != "" then "types.unit_of_work = \($unit | list)" else empty end),
    (if ($sub | length) > 0 then "types.sub_item = \($sub | list)" else empty end),
    "types.container = \(if $container == [] then "none" else $container | list end)",
    "types.defect = \(if $defect == [] then "none" else $defect | list end)",
    "fields.plan = body", "fields.criteria = body#criteria", "fields.rank = none",
    "github.project = \(if $p != null and $project_name != "" then $project_name else "none" end)",
    "github.status_field = \($status.name // "none")",
    "github.iteration_field = \($iter.name // "none")",
    "github.iteration = \($iteration)",
    "docs.wiki = no",

  # The rows.
    "row:Done states = Each type: Closed.",
    (if ($status.options // [] | any(.name | ascii_downcase == "done"))
       then "row:Done column = The **\($status.options[] | select(.name | ascii_downcase == "done") | .name)** column of the board."
       else "row:Done column = none" end),
    (if ($split | length) > 0 then "row:Split = \($split | list)." else empty end),
    "row:Sub-item under a sub-item = none",
    (form($titles) as $f | if $f then "row:Iteration paths = \($f)" else empty end),

  # The notes.
    (if $repo then "# The repo allows these merge methods: \([if $repo.allow_squash_merge then "squash" else empty end, if $repo.allow_merge_commit then "merge" else empty end, if $repo.allow_rebase_merge then "rebase" else empty end] | list). It \(if $repo.delete_branch_on_merge then "deletes" else "keeps" end) the head branch after a merge." else empty end),
    (if $roles == "type" then "# The roles come from the issue types: \($type_names | list)."
     else "# The repo has no issue type, so the roles come from labels. The labels: \($label_names | list)." end),
    (if $unit_text == "" then "# No type or label is a unit of work. Give types.unit_of_work." else empty end),
    "# The milestones: \(if ($ms | length) == 0 then "none" else [$ms[] | "\(.title) (\(.state))"] | list end).",
    (if $p then "# The Project \($p.title): the fields \($fields | map(.name + " (" + (.dataType // "?" | ascii_downcase) + ")") | list)." else "# No Project was read, so the project has no board. Give a Project as <owner>/<number> to read one." end),
    (if $status then "# The columns of the board, the options of \($status.name): \($status.options | map(.name) | list)." else empty end),
    (if $iter != null and ($ms | length) > 0 then "# The repo has milestones and the Project has the iteration field \($iter.name). Ask which one is the iteration." else empty end),
    (if ($titles | length) > 0 and form($titles) == null then "# The titles of the iterations have no common form. Give the form of the iteration paths." else empty end)
'
