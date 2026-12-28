#!/usr/bin/env bash
# Tests for the scripts of the setup skill. They need bash, git, jq, awk, sed and diff, and no
# network: a stub of the Azure CLI in fixtures/ answers each call from the answers of an invented
# project. Each project of fixtures/platform/ has a process: agile, scrum, basic, cmmi, and
# inherited, an inherited process in which a custom type replaces User Story.
#
#   bash skills/setup/scripts/tests/run-tests.sh
#
# The script prints one line for each test, and exits 1 when a test fails.
set -uo pipefail

tests=$(cd "$(dirname "$0")" && pwd)
scripts=$(cd "$tests/.." && pwd)
skill=$(cd "$scripts/.." && pwd)
plugin=$(cd "$skill/../.." && pwd)
fixtures="$tests/fixtures"
platform="$fixtures/platform"
template="$plugin/shared/project-template.md"
render="$scripts/render-bindings.sh"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/bin"
cp "$fixtures/az" "$work/bin/az"
cp "$fixtures/gh" "$work/bin/gh"
chmod +x "$work/bin/az" "$work/bin/gh"
export GH_STUB_LOG="$work/gh.log"
export PATH="$work/bin:$PATH"
export AZ_STUB_LOG="$work/az.log"
unset TICKET_WORKFLOW_BINDINGS AZ_FAIL GH_FAIL GH_FIXTURE_DIR
export GIT_CONFIG_GLOBAL=/dev/null GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid \
  GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid

passed=0
failed=0
pass() { passed=$((passed + 1)); echo "PASS  $1"; }
fail() { failed=$((failed + 1)); echo "FAIL  $1"; [ -z "${2:-}" ] || printf '      %s\n' "$2"; }
check() { if eval "$2"; then pass "$1"; else fail "$1" "${3:-}"; fi; }

# value <values-file> <name>: the value of one binding.
value() { awk -v k="$2" 'index($0, k " = ") == 1 { print substr($0, length(k) + 4); exit }' "$1"; }

# --- The binding names: the template, and the skills and scripts that read them -------------------

# The files that read the bindings: the plugin, without the template, the setup skill that writes the
# file, and the test fixtures.
readers() {
  find "$plugin" -type f \( -name '*.md' -o -name '*.sh' -o -name '*.json' \) \
    -not -path "$plugin/shared/project-template.md" -not -path "$plugin/skills/setup/*" \
    -not -path '*/tests/*' -not -path '*/evals/*'
}
readers > "$work/readers"
"$render" names "$template" > "$work/names"
grep '^key:' "$work/names" | cut -c5- > "$work/template-keys"
grep '^row:' "$work/names" | cut -c5- > "$work/template-rows"

unused=""
while IFS= read -r key; do
  pattern="(^|[^a-z_.])${key//./\\.}([^a-z_]|$)"
  xargs grep -lE -- "$pattern" < "$work/readers" > /dev/null 2>&1 || unused+=" $key"
done < "$work/template-keys"
check "names: each key of the template is read by a skill, a shared file or a script" '[ -z "$unused" ]' "keys that nothing reads:$unused"

xargs grep -hoE '`(platform|ado|github|types|fields|branch|folders|build|docs|writing)\.[a-z_]+`|(require_binding|binding) (platform|ado|github|types|fields|branch|folders|build|docs|writing)\.[a-z_]+' < "$work/readers" \
  | sed -E 's/^`//; s/`$//; s/^(require_binding|binding) //' | sort -u > "$work/cited-keys"
unknown=$(grep -vxF -f "$work/template-keys" "$work/cited-keys" | tr '\n' ' ')
check "names: each key that a skill or a script reads is in the template" '[ -z "$unknown" ]' "keys that the template does not have: $unknown"

unused=""
while IFS= read -r row; do
  xargs grep -qiF -- "$row" < "$work/readers" 2> /dev/null || unused+=" [$row]"
done < "$work/template-rows"
check "names: each row of the template is named by a skill or a shared file" '[ -z "$unused" ]' "rows that nothing names:$unused"

# The names that a skill cites as "the **Name** binding", against the rows, the headings and the keys.
{ cat "$work/template-rows"; sed -n 's/^##* //p' "$template"; echo Platform; } | tr '[:upper:]' '[:lower:]' | sort -u > "$work/known"
xargs grep -hoE '\*\*[^*]+\*\* bindings?' < "$work/readers" | sed -E 's/^\*\*//; s/\*\* bindings?$//' \
  | tr '[:upper:]' '[:lower:]' | sort -u > "$work/cited-rows"
unknown=$(grep -vxF -f "$work/known" "$work/cited-rows" | tr '\n' ';')
check "names: each \"**Name** binding\" of a skill is a row or a section of the template" '[ -z "$unknown" ]' "unknown: $unknown"

dups=$(sort "$work/template-rows" | uniq -d | tr '\n' ' ')
check "names: each row name of the template is unique" '[ -z "$dups" ]' "$dups"

# --- render-bindings.sh -----------------------------------------------------------------------------

"$render" values "$template" > "$work/template.values"
"$render" render --complete "$template" "$work/template.values" > "$work/round.md"
sed '/^<!-- template-only -->$/,/^<!-- \/template-only -->$/d' "$template" | cat -s > "$work/expected.md"
check "render: the template with its own values gives the template without the template-only part" \
  'diff <(cat -s "$work/round.md") "$work/expected.md" > /dev/null'
check "render: the output has no template-only part" '! grep -q "template-only\|The template is an example" "$work/round.md"'

printf 'row:No such row = x\n' > "$work/bad1"
check "render: refuses a row that the base does not have, and names it" \
  '! "$render" render "$template" "$work/bad1" > /dev/null 2> "$work/err" && grep -q "no row No such row" "$work/err"'
printf 'no.such_key = x\n' > "$work/bad2"
check "render: refuses a key that neither the base nor the template has, and names it" \
  '! "$render" render "$template" "$work/bad2" > /dev/null 2> "$work/err" && grep -q "the key no.such_key" "$work/err"'
printf 'row:Merge = a | b\n' > "$work/bad3"
check "render: refuses a value with a |" '! "$render" render "$template" "$work/bad3" > /dev/null 2>&1'
printf 'ado.team = A Team\n' > "$work/part"
check "render --complete: names each binding with no value" \
  '! "$render" render --complete "$template" "$work/part" > /dev/null 2> "$work/err" && grep -q "no value for row:Merge" "$work/err" && grep -q "no value for ado.project" "$work/err"'

printf 'ado.team = Other Team\nrow:Merge = default\nrow:Product name = None.\nbranch.default = main\n' > "$work/cmp"
sed 's/^| Product name | .* |$/| Product name | None. |/' "$template" > "$work/cmp-base.md"
"$render" compare "$work/cmp-base.md" "$work/cmp" > "$work/cmp.out"
check "compare: reports a changed value with the old and the new value" \
  'grep -qP "^changed\tado.team\tExample Project Team\tOther Team$" "$work/cmp.out"'
check "compare: reports the same value, and treats None. as none" \
  'grep -q "^same	row:Product name" "$work/cmp.out" && grep -q "^same	branch.default" "$work/cmp.out"'
check "compare: gives no line for default" '! grep -q "Merge" "$work/cmp.out"'

printf 'a.b = 1\nrow:X = y\n' > "$work/m1"
printf '# note\nrow:X = z\n' > "$work/m2"
check "merge: the last file wins, in the order of the first" \
  '[ "$("$render" merge "$work/m1" "$work/m2" | tr "\n" ";")" = "a.b = 1;row:X = z;" ]'

# --- derive.sh: one invented project for each process -----------------------------------------------

for p in agile scrum basic cmmi inherited; do
  bash "$scripts/ado/derive.sh" "$platform/$p" > "$work/$p.values" 2> "$work/$p.err" || fail "derive: $p runs" "$(cat "$work/$p.err")"
done

expect() { # expect <process> <name> <value>
  local got; got=$(value "$work/$1.values" "$2")
  if [ "$got" = "$3" ]; then pass "derive $1: $2"; else fail "derive $1: $2" "expected '$3', got '$got'"; fi
}
expect agile types.unit_of_work "User Story, Bug"
expect agile types.sub_item "Task"
expect agile types.container "Epic, Feature"
expect agile types.defect "Bug"
expect agile fields.criteria "User Story: Microsoft.VSTS.Common.AcceptanceCriteria"
expect agile fields.rank "Microsoft.VSTS.Common.StackRank"
expect agile ado.board "Stories"
expect agile "row:Done states" "Epic, Feature, User Story: Resolved, Closed, Removed. Bug: Resolved, Closed. Task: Closed, Removed."

expect scrum types.unit_of_work "Product Backlog Item, Bug"
expect scrum types.sub_item "Task"
expect scrum types.container "Epic, Feature"
expect scrum types.defect "Bug"
expect scrum fields.plan "Epic: System.Description, Feature: System.Description, Product Backlog Item: System.Description, Bug: Microsoft.VSTS.TCM.ReproSteps, Task: System.Description"
expect scrum fields.rank "Microsoft.VSTS.Common.BacklogPriority"
expect scrum "row:Split" "Epic into Feature, Feature into Product Backlog Item, Product Backlog Item into Task."
expect scrum "row:Done states" "Epic, Feature, Product Backlog Item, Bug, Task: Done, Removed."

expect basic types.unit_of_work "Issue"
expect basic types.container "Epic"
expect basic types.defect "none"
expect basic fields.criteria "none"
expect basic "row:Done states" "Epic, Issue, Task: Done."
expect basic "row:Iteration paths" '`Example Basic\Iteration {n}`, such as `Example Basic\Iteration 2`.'

expect cmmi types.unit_of_work "Requirement"
expect cmmi types.defect "Bug"
expect cmmi fields.plan "Epic: System.Description, Feature: System.Description, Requirement: System.Description, Task: System.Description, Bug: Microsoft.VSTS.TCM.ReproSteps"
expect cmmi "row:Done states" "Epic, Feature, Requirement, Task: Closed. Bug: Resolved, Closed."
expect cmmi "row:Iteration paths" '`Example CMMI\Release 1\Iteration {n}`, such as `Example CMMI\Release 1\Iteration 3`.'
check "derive cmmi: notes that bugs are on the task backlog" 'grep -q "bug behaviour of the team is asTasks" "$work/cmmi.values"'

expect inherited types.unit_of_work "Customer Story, Bug"
expect inherited types.container "Feature"
expect inherited fields.criteria "Customer Story: Custom.CustomerAcceptance"
expect inherited "row:Split" "Feature into Customer Story, Customer Story into Task."
expect inherited "row:Iteration paths" '`Example Custom\2026\Q{n}`, such as `Example Custom\2026\Q2`.'
check "derive inherited: names the process and its parent" 'grep -q "The process is Example Agile Custom, inherited from Agile." "$work/inherited.values"'
check "derive inherited: puts the disabled User Story in no role" \
  '! grep -E "^(types|fields)\." "$work/inherited.values" | grep -q "User Story" && grep -q "disabled, so they are in no role: User Story" "$work/inherited.values"'

# A binding that needs a value for each type of a role is not derived when one type has no value.
variant() { # variant <name>: a copy of the agile answers, to change.
  rm -rf "$work/variant-$1"; cp -r "$platform/agile" "$work/variant-$1"; echo "$work/variant-$1"
}
d=$(variant no-task-states); rm "$d/states/Task.json"
bash "$scripts/ado/derive.sh" "$d" > "$work/no-task-states.values"
check "derive: no Done states when the states of one type were not read" \
  '! grep -q "^row:Done states" "$work/no-task-states.values" && grep -qx "# The states of Task were not read. Give the done states of each type." "$work/no-task-states.values"'
d=$(variant no-plan-field)
jq '.value |= map(if .name == "Task" then .fields |= map(select(.referenceName != "System.Description")) else . end)' "$platform/agile/types.json" > "$d/types.json"
bash "$scripts/ado/derive.sh" "$d" > "$work/no-plan-field.values"
check "derive: no fields.plan when one type has no plan field" \
  '! grep -q "^fields.plan" "$work/no-plan-field.values" && grep -q "^# The type Task has neither" "$work/no-plan-field.values"'
d=$(variant two-parents)
jq '.value = [{"name":"Sprint 1","path":"\\Example Agile\\Release 1\\Sprint 1"},{"name":"Sprint 2","path":"\\Example Agile\\Release 2\\Sprint 2"}]' "$platform/agile/iterations.json" > "$d/iterations.json"
bash "$scripts/ado/derive.sh" "$d" > "$work/two-parents.values"
check "derive: no Iteration paths when the iterations have more than one parent" \
  '! grep -q "^row:Iteration paths" "$work/two-parents.values" && grep -q "^# The iterations of the team have more than one parent" "$work/two-parents.values"'
"$render" merge "$skill/defaults.values" "$work/no-task-states.values" > "$work/no-task-states.proposed"
check "derive: no default fills a binding that derive leaves out, so the run asks for it" \
  '! grep -q "^row:Done states = " "$work/no-task-states.proposed"'

for p in agile scrum basic cmmi inherited; do
  extra=$(grep -v '^#' "$work/$p.values" | while IFS= read -r line; do
    n=${line%% = *}
    case $n in row:*) grep -qxF "${n#row:}" "$work/template-rows" || echo "$n" ;; *) grep -qxF "$n" "$work/template-keys" || echo "$n" ;; esac
  done | tr '\n' ' ')
  check "derive $p: gives only bindings of the template" '[ -z "$extra" ]' "$extra"
done

# --- A whole file, from the defaults, the repo and the platform, with no manual edit --------------

printf 'platform = ado\nado.organisation_url = https://dev.azure.com/example-org\nado.project = Example Scrum\nado.repo = example-app\n' > "$work/detected"
"$render" merge "$skill/defaults.values" "$work/detected" "$work/scrum.values" > "$work/scrum.proposed"
if "$render" render --complete "$template" "$work/scrum.proposed" > "$work/scrum-project.md" 2> "$work/err"; then
  pass "setup scrum: the defaults, the repo and the platform give a value for each binding of the template"
else
  fail "setup scrum: the defaults, the repo and the platform give a value for each binding of the template" "$(cat "$work/err")"
fi
"$render" values "$work/scrum-project.md" > "$work/scrum-written"
check "setup scrum: the written file has the roles of the Scrum process" \
  '[ "$(value "$work/scrum-written" types.unit_of_work)" = "Product Backlog Item, Bug" ] && [ "$(value "$work/scrum-written" types.sub_item)" = Task ] && [ "$(value "$work/scrum-written" types.container)" = "Epic, Feature" ] && [ "$(value "$work/scrum-written" types.defect)" = Bug ]'
check "setup scrum: the written file keeps no value of the example project" \
  '! grep -qE "Example Project|example-org/|Example App|User Story" "$work/scrum-project.md"'
check "setup scrum: the written file has exactly the bindings of the template" \
  'diff <("$render" names "$work/scrum-project.md" | sort) <(sort "$work/names") > /dev/null'

# --- upgrade: a file of an older template, with the new bindings from the platform ----------------

mkdir -p "$work/old"
sed -n '/^```bindings/,/^```/p' "$template" > /dev/null
cat "$fixtures/project-0.1.0.md" > "$work/old/project.md"
sed -i.bak 's/^ado.team = .*/ado.team = A Team of Our Own/' "$work/old/project.md"
grep -E '^(types\.(container|defect)|fields\.[a-z_]+|row:(Split|Done states|Iteration paths)) = ' "$work/agile.values" > "$work/new-bindings"
if "$render" upgrade "$work/old/project.md" "$work/new-bindings" > "$work/upgraded.md" 2> "$work/upgrade.err"; then
  pass "upgrade: a file of the 0.1.0 template, with the new bindings, gives a whole file"
else
  fail "upgrade: a file of the 0.1.0 template, with the new bindings, gives a whole file" "$(cat "$work/upgrade.err")"
fi
check "upgrade: keeps each value of the old file" 'grep -qx "ado.team = A Team of Our Own" "$work/upgraded.md"'
check "upgrade: names each old row that the template no longer has" 'grep -q "has no row:Worktree folder" "$work/upgrade.err"'
check "upgrade: the file has exactly the bindings of the template" \
  'diff <("$render" names "$work/upgraded.md" | sort) <(sort "$work/names") > /dev/null'

# --- read-platform.sh ---------------------------------------------------------------------------------

export AZ_FIXTURE_DIR="$platform/agile"
: > "$AZ_STUB_LOG"
bash "$scripts/ado/read-platform.sh" https://dev.azure.com/example-org "Example Agile" example-app "$work/read" > "$work/read.out"
check "read-platform: each call succeeds" '[ $? -eq 0 ] && ! grep -q FAILED "$work/read.out"'
check "read-platform: reads the states of each type of a backlog level and of the bug category" \
  '[ "$(grep -c "read-type-states" "$work/read.out")" -eq 5 ]'
check "read-platform: makes only GET calls to the organisation of the project" \
  '! grep -v "^https://dev.azure.com/example-org/" "$AZ_STUB_LOG" | grep -q .'
check "read-platform: derive gives the same bindings from what it read" \
  'diff <(bash "$scripts/ado/derive.sh" "$work/read") "$work/agile.values" > /dev/null'
check "read-platform: uses the default team of the project" 'grep -q "/Example%20Agile/Example%20Agile%20Team/_apis/work/teamsettings" "$AZ_STUB_LOG"'

AZ_FAIL='*/_apis/work/backlogconfiguration*' bash "$scripts/ado/read-platform.sh" https://dev.azure.com/example-org "Example Agile" example-app "$work/read-fail" > "$work/read-fail.out"
status=$?
check "read-platform: a failed call names the operation and the URL, and exits 1" \
  '[ $status -eq 1 ] && grep -qP "^FAILED\tread-backlog-levels\thttps://dev.azure.com/example-org/Example%20Agile/Example%20Agile%20Team/_apis/work/backlogconfiguration\?api-version=7.1\tERROR: \(403\) Forbidden$" "$work/read-fail.out"'

# --- verify-bindings.sh -------------------------------------------------------------------------------

repo="$work/repo"
git init -q -b main "$repo"
git -C "$repo" commit -q --allow-empty -m init
git -C "$repo" update-ref refs/remotes/origin/main HEAD
mkdir -p "$repo/.claude/ticket-workflow" "$repo/docs/adr"
printf 'platform = ado\nado.organisation_url = https://dev.azure.com/example-org\nado.project = Example Agile\nado.repo = example-app\nbranch.default = main\ndocs.root = docs\ndocs.adr_glob = docs/adr/2*.md\nrow:From = The **New** column.\nrow:To = The **Ready** column.\nrow:Done column = The Done half of the **Active** column.\n' > "$work/agile.detected"
"$render" merge "$skill/defaults.values" "$work/agile.detected" "$work/agile.values" > "$work/agile.proposed"
"$render" render --complete "$template" "$work/agile.proposed" > "$repo/.claude/ticket-workflow/project.md"

verify() { (cd "$repo" && bash "$scripts/verify-bindings.sh") > "$work/verify.out" 2>&1; }
verify
status=$?
check "verify: each binding of a correct file passes" '[ $status -eq 0 ] && ! grep -q FAILED "$work/verify.out"' "$(grep FAILED "$work/verify.out")"
check "verify: checks each binding of the platform" \
  '[ "$(grep -cE "^ok	(ado\.|types\.|fields\.|row:)" "$work/verify.out")" -eq 18 ]' "$(grep -cE "^ok	(ado\.|types\.|fields\.|row:)" "$work/verify.out")"

breaks() { # breaks <name> <sed expression> <binding> <text of the reason>
  sed "$2" "$repo/.claude/ticket-workflow/project.md" > "$work/broken.md"
  cp "$repo/.claude/ticket-workflow/project.md" "$work/good.md"
  cp "$work/broken.md" "$repo/.claude/ticket-workflow/project.md"
  verify
  local status=$?
  cp "$work/good.md" "$repo/.claude/ticket-workflow/project.md"
  b=$3 why=$4
  check "verify: $1 names the binding and the failed call" \
    '[ $status -eq 1 ] && grep -qE "^FAILED	$b	(([a-z-]+ )?(GET https://dev.azure.com/example-org/[^	]+|test -[df] [^	]+|git [^	]+)|none)	.*$why" "$work/verify.out"' "$(grep FAILED "$work/verify.out")"
}
breaks "a wrong board" 's/^ado.board = .*/ado.board = Sprints/' ado.board "The board does not exist"
breaks "a wrong team" 's/^ado.team = .*/ado.team = Other Team/' ado.team "The team does not exist"
breaks "a wrong repository id" 's/^ado.repository_id = .*/ado.repository_id = 99999999-9999-9999-9999-999999999999/' ado.repository_id "repository does not exist"
breaks "a wrong type" 's/^types.sub_item = .*/types.sub_item = Chore/' types.sub_item "no enabled type Chore"
breaks "a wrong field" 's/^fields.criteria = .*/fields.criteria = Bug: Microsoft.VSTS.Common.AcceptanceCriteria/' fields.criteria "Bug has no Microsoft.VSTS.Common.AcceptanceCriteria"
breaks "a wrong rank field" 's/^fields.rank = .*/fields.rank = Microsoft.VSTS.Common.BacklogPriority/' fields.rank "field does not exist"
breaks "a wrong column" 's/^| To | .* |$/| To | The **Ready for Dev** column. |/' row:To "no column Ready for Dev"
breaks "a wrong done state" 's/Task: Closed, Removed\./Task: Done./' "row:Done states" "Task has no state Done"
breaks "a Done column that is not split" 's/the \*\*Active\*\* column/the **New** column/' "row:Done column" "the column New is not split"
breaks "a done state that is not done" 's/Task: Closed, Removed\./Task: Closed, New./' "row:Done states" "the state New of Task is in the category Proposed"
breaks "done states that leave out a type" 's/ Task: Closed, Removed\.//' "row:Done states" "gives no states for Task"
breaks "a plan field that leaves out a type" '/^fields.plan = /s/, Task: System.Description//' fields.plan "no field for Task"
breaks "an iteration path of another project" 's/| Iteration paths | `Example Agile/| Iteration paths | `Other Project/' "row:Iteration paths" "starts with .Other Project., not with the project"
breaks "a wrong default branch" 's/^branch.default = .*/branch.default = trunk/' branch.default "no such branch"
breaks "a missing docs root" 's/^docs.root = .*/docs.root = documentation/' docs.root "does not exist"

# --- detect-repo.sh -----------------------------------------------------------------------------------

detect() { # detect <remote>: prints the values that detect-repo.sh gives for a repo with that remote.
  local r="$work/detect"
  rm -rf "$r"; git init -q -b main "$r"
  [ -z "$1" ] || git -C "$r" remote add origin "$1"
  (cd "$r" && bash "$scripts/detect-repo.sh")
}
check "detect: an Azure DevOps https remote with a user and a space" \
  '[ "$(detect "https://example-org@dev.azure.com/example-org/Example%20Project/_git/example-app" | grep -E "^(platform|ado\.)" | tr "\n" ";")" = "platform = ado;ado.organisation_url = https://dev.azure.com/example-org;ado.project = Example Project;ado.repo = example-app;" ]'
check "detect: an Azure DevOps ssh remote" \
  '[ "$(detect "git@ssh.dev.azure.com:v3/example-org/Example%20Project/example-app" | grep -E "^ado\.(project|repo)" | tr "\n" ";")" = "ado.project = Example Project;ado.repo = example-app;" ]'
check "detect: an old visualstudio.com remote" \
  'detect "https://example-org.visualstudio.com/DefaultCollection/Example%20Project/_git/example-app" | grep -x "ado.organisation_url = https://example-org.visualstudio.com" > /dev/null'
check "detect: a GitHub remote" 'detect "git@github.com:example-org/example-app.git" | grep -x "platform = github" > /dev/null'
check "detect: no remote" 'detect "" | grep -x "platform = unknown" > /dev/null'

r="$work/layout"
git init -q -b main "$r"
mkdir -p "$r/docs/decisions" "$r/docs/guides"
printf '# A\n\nStatus: Proposed\n\n## Context\n\n## Decision\n\n## Consequences\n' > "$r/docs/decisions/0001-first.md"
printf '# B\n\nStatus: Accepted\n\n## Context\n\n## Options\n\n## Decision\n\n## Consequences\n' > "$r/docs/decisions/0002-second.md"
touch "$r/docs/decisions/README.md" "$r/docs/glossary.md" "$r/docs/guides/.order"
printf '# Agents\n\nBuild with `make build`. Run the tests with `make test`.\n' > "$r/AGENTS.md"
(cd "$r" && bash "$scripts/detect-repo.sh") > "$work/layout.values"
check "detect: the decision record folder, its glob and its index" \
  'grep -qx "docs.adr_glob = docs/decisions/\[0-9\]\*.md" "$work/layout.values" && grep -qx "docs.adr_index = docs/decisions/README.md" "$work/layout.values"'
check "detect: the status line and the sections that every record has" \
  'grep -qx "docs.adr_status = Status:" "$work/layout.values" && grep -qx "docs.adr_sections = Context, Decision, Consequences" "$work/layout.values"'
check "detect: the agent instructions file, which gives the commands" \
  'grep -qx "row:Agent instructions file = \`AGENTS.md\`." "$work/layout.values" && grep -q "^row:Commands = The agent instructions file" "$work/layout.values"'
check "detect: the docs root, the glossary, and a note on a wiki" \
  'grep -qx "docs.root = docs" "$work/layout.values" && grep -qx "docs.glossary = docs/glossary.md" "$work/layout.values" && grep -q "^# .*wiki" "$work/layout.values"'
r2="$work/no-status"
git init -q -b main "$r2"
mkdir -p "$r2/docs/adr"
printf '# A\n\n## Context\n\n## Decision\n' > "$r2/docs/adr/0001-first.md"
(cd "$r2" && bash "$scripts/detect-repo.sh") > "$work/no-status.values"; status=$?
check "detect: records with no status line give no status, and detection goes on" \
  '[ $status -eq 0 ] && ! grep -q "^docs.adr_status" "$work/no-status.values" && grep -qx "docs.adr_sections = Context, Decision" "$work/no-status.values"' "$(cat "$work/no-status.values")"
check "detect: gives only bindings of the template" \
  '! grep -v "^#" "$work/layout.values" | while IFS= read -r l; do n=${l%% = *}; case $n in row:*) grep -qxF "${n#row:}" "$work/template-rows" || echo x ;; *) grep -qxF "$n" "$work/template-keys" || echo x ;; esac; done | grep -q x'

# --- copy-rules.sh: the copy, a change of the source, an edit and a second run ----------------------

# A copy of the plugin, so that a test can change the source of a rule.
cp -R "$plugin" "$work/plugin"
copy="$work/plugin/skills/setup/scripts/copy-rules.sh"
rules() { (cd "$repo" && bash "$copy" "$@"); }
state() { rules status | awk -F '\t' -v r="$1" '$1 == r { print $2 }'; }

check "rules: a first run finds the rules to copy, and skips the wiki rules" \
  '[ "$(state writing-docs)" = missing ] && [ "$(state writing-adrs)" = missing ] && [ "$(state platform-ado-wiki)" = skipped ]'
rules write writing-docs > /dev/null && rules write writing-adrs > /dev/null
check "rules: write copies the rule into .claude/rules/ticket-workflow/" \
  '[ -f "$repo/.claude/rules/ticket-workflow/writing-docs.md" ] && [ "$(state writing-docs)" = current ] && [ "$(state writing-adrs)" = current ]'
check "rules: paths: comes from docs.root and docs.adr_glob" \
  'sed -n 3p "$repo/.claude/rules/ticket-workflow/writing-docs.md" | grep -qx "  - \"docs/\*\*\"" && sed -n 3p "$repo/.claude/rules/ticket-workflow/writing-adrs.md" | grep -qx "  - \"docs/adr/2\*.md\""'
check "rules: the copy records the SHA-256 of its source, and no plugin version" \
  'grep -qx "ticket-workflow-source-sha256: $(sha256sum < "$plugin/rules/writing-docs.md" | cut -d " " -f 1)" "$repo/.claude/rules/ticket-workflow/writing-docs.md" && ! grep -qi "version" <(sed -n "1,/^---$/p" "$repo/.claude/rules/ticket-workflow/writing-docs.md" | tail -n +2)'
check "rules: the body of the copy is the source" \
  'tail -n "$(wc -l < "$plugin/rules/writing-docs.md")" "$repo/.claude/rules/ticket-workflow/writing-docs.md" | diff - "$plugin/rules/writing-docs.md" > /dev/null'
check "rules: a second run changes nothing, and write refuses a copy that exists" \
  '! rules write writing-docs > /dev/null 2>&1 && [ "$(state writing-docs)" = current ]'

printf '\nA new sentence of the rule.\n' >> "$work/plugin/rules/writing-docs.md"
check "rules: a change of the source is reported" '[ "$(state writing-docs)" = source-changed ]'
check "rules: diff shows the change of the source" 'rules diff writing-docs | grep -q "^+A new sentence of the rule."'
rules replace writing-docs > /dev/null
check "rules: replace makes the copy current" '[ "$(state writing-docs)" = current ]'

printf '\nA local rule of the project.\n' >> "$repo/.claude/rules/ticket-workflow/writing-adrs.md"
check "rules: an edit of the copy is reported" '[ "$(state writing-adrs)" = edited ]'
printf '\nAnother sentence.\n' >> "$work/plugin/rules/writing-adrs.md"
check "rules: an edit and a change of the source are both reported" '[ "$(state writing-adrs)" = "edited,source-changed" ]'
check "rules: write never changes an edited copy" \
  'cp "$repo/.claude/rules/ticket-workflow/writing-adrs.md" "$work/edited" && ! rules write writing-adrs > /dev/null 2>&1 && diff -q "$work/edited" "$repo/.claude/rules/ticket-workflow/writing-adrs.md" > /dev/null'

sed -i.bak 's/^docs.root = .*/docs.root = documentation/' "$repo/.claude/ticket-workflow/project.md"
check "rules: a change of docs.root is reported as paths-changed" '[ "$(state writing-docs)" = paths-changed ]'
sed -i.bak 's/^docs.wiki = .*/docs.wiki = yes/' "$repo/.claude/ticket-workflow/project.md"
check "rules: docs.wiki = yes selects the wiki rules of the adapter" '[ "$(state platform-ado-wiki)" = missing ]'
sed -i.bak 's/^docs.adr_glob = .*/docs.adr_glob = none/' "$repo/.claude/ticket-workflow/project.md"
check "rules: a copy that the bindings no longer select is reported" '[ "$(state writing-adrs)" = not-needed ]'
mkdir -p "$repo/.claude/rules/ticket-workflow"
printf '# The wiki rules of the team\n' > "$repo/.claude/rules/ticket-workflow/platform-ado-wiki.md"
check "rules: a file with no mark is not ours, and replace refuses it" \
  '[ "$(state platform-ado-wiki)" = not-ours ] && ! rules replace platform-ado-wiki > /dev/null 2>&1 && grep -q "of the team" "$repo/.claude/rules/ticket-workflow/platform-ado-wiki.md"'
mv "$repo/.claude/ticket-workflow/project.md.bak" "$repo/.claude/ticket-workflow/project.md"

# --- setup-run.sh: a first run and a second run, as the skill runs them ---------------------------

export TMPDIR="$work/tmp"; mkdir -p "$TMPDIR"
export AZ_FIXTURE_DIR="$platform/agile"
c="$work/consumer"
git init -q -b main "$c"
git -C "$c" remote add origin "https://dev.azure.com/example-org/Example%20Agile/_git/example-app"
mkdir -p "$c/docs/adr"
printf '# Agents\n\nBuild with `make build`. Run the tests with `make test`.\n' > "$c/AGENTS.md"
printf '# Records\n' > "$c/docs/adr/README.md"
printf '# A\n\nStatus: Accepted\n\n## Context\n\n## Decision\n\n## Consequences\n' > "$c/docs/adr/2026-01-05-a.md"
git -C "$c" add -A && git -C "$c" commit -q -m init
git -C "$c" update-ref refs/remotes/origin/main HEAD
git -C "$c" symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main
run() { (cd "$c" && bash "$scripts/setup-run.sh" "$@"); }

check "setup-run: start finds a first run" '[ "$(run start | head -n 1)" = first ]'
run detect > "$work/run-detect.out"
run read > "$work/run-read.out"; status=$?
check "setup-run: read reads the platform, and derives the roles" '[ $status -eq 0 ] && grep -qx "types.unit_of_work = User Story, Bug" "$work/run-read.out"'
run propose > "$work/run-propose.out"
check "setup-run: propose asks for the board columns, and nothing is missing" \
  'grep -qx "ask: row:From = none" "$work/run-propose.out" && ! grep -q "^missing:" "$work/run-propose.out"'
check "setup-run: propose does not ask for a value that the repo or the platform gave" \
  '! grep -qE "^ask: (ado\.|types\.|fields\.|docs\.root|row:Done states|row:Agent instructions file)" "$work/run-propose.out"'
run answer 'row:From = The **New** column of the board.' 'row:To = The **Ready** column of the board.' 'row:Done column = The Done half of the **Active** column.' > /dev/null
run render > "$work/run-render.out"; status=$?
check "setup-run: render prints the whole file" '[ $status -eq 0 ] && grep -q "^# Project bindings" "$work/run-render.out" && grep -qx "| From | The \*\*New\*\* column of the board. |" "$work/run-render.out"'
check "setup-run: nothing is written before write" '[ ! -e "$c/.claude/ticket-workflow/project.md" ]'
run write > /dev/null
check "setup-run: write writes the file that render printed" 'diff -q "$work/run-render.out" "$c/.claude/ticket-workflow/project.md" > /dev/null'
run verify > "$work/run-verify.out"; status=$?
check "setup-run: verify passes on the written file" '[ $status -eq 0 ]' "$(grep FAILED "$work/run-verify.out")"
run rules write writing-docs > /dev/null && run rules write writing-adrs > /dev/null
check "setup-run: the rules are copied" '[ "$(run rules status | cut -f 2 | tr "\n" " ")" = "current current skipped " ]'
check "setup-run: the run writes nothing else in the repo" \
  '[ "$(git -C "$c" status --porcelain --untracked-files=all | sort | tr "\n" " ")" = "?? .claude/rules/ticket-workflow/writing-adrs.md ?? .claude/rules/ticket-workflow/writing-docs.md ?? .claude/ticket-workflow/project.md " ]'
run finish > /dev/null
check "setup-run: finish removes the run folder" '[ -z "$(ls -A "$TMPDIR")" ]'
git -C "$c" add -A && git -C "$c" commit -q -m "Add the bindings"

# A second run, with no change on the platform.
check "setup-run: start finds a second run" '[ "$(run start | head -n 1)" = second ]'
run detect > /dev/null; run read > /dev/null
check "setup-run: compare finds no change" '[ -z "$(run compare)" ]'
run render > /dev/null
check "setup-run: a second run with no answer gives the same file" '[ -z "$(run diff)" ]'
check "setup-run: a second run with no change leaves the repo clean" '[ -z "$(git -C "$c" status --porcelain)" ]'

# A second run after a change on the platform: the board has a new name.
sed -i.bak 's/^ado.board = .*/ado.board = Old Board/' "$c/.claude/ticket-workflow/project.md"
rm "$c/.claude/ticket-workflow/project.md.bak"
run compare > "$work/run-compare.out"
check "setup-run: compare shows a changed value with the old and the new value" \
  'grep -qP "^changed\tado.board\tOld Board\tStories$" "$work/run-compare.out"'
run render > /dev/null
check "setup-run: with no answer, render keeps the value of the file" 'grep -qx "ado.board = Old Board" "$TMPDIR"/ticket-workflow-setup-*/project.md && [ -z "$(run diff)" ]'
run answer 'ado.board = Stories' > /dev/null
run render > /dev/null
check "setup-run: with the answer, render changes only that value" \
  '[ "$(run diff | grep -E "^[-+][^-+]")" = "$(printf "%s\n" "-ado.board = Old Board" "+ado.board = Stories")" ]'

# A second run after an update of the plugin: the file has no row of a new binding.
sed -i.bak '/^| Docs conventions |/d' "$c/.claude/ticket-workflow/project.md"; rm "$c/.claude/ticket-workflow/project.md.bak"
run start > /dev/null; run detect > /dev/null; run read > /dev/null
check "setup-run: compare names a new binding of the template" 'run compare | grep -qP "^new\trow:Docs conventions\t"'
run answer 'row:Docs conventions = none' > /dev/null
run render > "$work/run-upgrade.out" 2> "$work/run-upgrade.err"
check "setup-run: render writes the file again from the template, and says so" \
  'grep -q "^# The file does not have each binding" "$work/run-upgrade.out" && grep -qx "| Docs conventions | None. |" "$work/run-upgrade.out"' "$(cat "$work/run-upgrade.err")"
run finish > /dev/null

# --- GitHub: derive.sh, one invented repo for each source of the roles and of the iterations ----------

gh_fixtures="$fixtures/github"
for g in types labels project; do
  bash "$scripts/github/derive.sh" "$gh_fixtures/$g" > "$work/gh-$g.values" 2> "$work/gh-$g.err" || fail "github derive: $g runs" "$(cat "$work/gh-$g.err")"
done
mkdir -p "$work/gh-merge"; cp "$gh_fixtures/types"/*.json "$work/gh-merge/"
jq -c '.allow_squash_merge = false | .allow_merge_commit = true' "$gh_fixtures/types/repo.json" > "$work/gh-merge/repo.json"
check "github derive: a repo that allows only merge commits gives the method merge" 'bash "$scripts/github/derive.sh" "$work/gh-merge" | grep -qx "branch.merge_method = merge"'
gexpect() { # gexpect <fixture> <name> <value>
  local got; got=$(value "$work/gh-$1.values" "$2")
  if [ "$got" = "$3" ]; then pass "github derive $1: $2"; else fail "github derive $1: $2" "expected '$3', got '$got'"; fi
}
gexpect types github.repo "example-org/example-app"
gexpect types github.roles "type"
gexpect types types.unit_of_work "Task, Bug"
gexpect types types.sub_item "Task"
gexpect types branch.merge_method "squash"
gexpect types types.container "Feature"
gexpect types types.defect "Bug"
gexpect types fields.plan "body"
gexpect types fields.criteria "body#criteria"
gexpect types github.iteration "milestone"
gexpect types github.project "none"
gexpect types "row:Iteration paths" '`Sprint {n}`, such as `Sprint 2`.'
gexpect types "row:Done states" "Each type: Closed."
gexpect types ado.organisation_url "none"
check "github derive types: a disabled issue type is in no role" '! grep -E "^types\." "$work/gh-types.values" | grep -q Chore'
check "github derive types: notes the merge methods and the deletion of the head branch" 'grep -qx "# The repo allows these merge methods: squash. It deletes the head branch after a merge." "$work/gh-types.values"'

gexpect labels github.roles "label"
gexpect labels types.unit_of_work "story, bug"
gexpect labels types.sub_item "task"
gexpect labels types.container "Epic"
gexpect labels branch.default "trunk"
gexpect labels "row:Iteration paths" '`Release {n}`, such as `Release 5`.'
check "github derive labels: reads the labels of every page" 'grep -q "The labels: Epic, story, bug, task, question." "$work/gh-labels.values"'

gexpect project github.project "example-org/7"
gexpect project github.iteration "project"
gexpect project github.iteration_field "Cycle"
gexpect project github.status_field "Status"
gexpect project "row:Done column" "The **Done** column of the board."
gexpect project "row:Iteration paths" '`Cycle {n}`, such as `Cycle 6`.'
check "github derive project: lists the columns of the board" 'grep -qx "# The columns of the board, the options of Status: Todo, Ready, In Progress, Done." "$work/gh-project.values"'

d=$(mktemp -d "$work/gh-both.XXXX"); cp "$gh_fixtures/project/"* "$d/"; cp "$gh_fixtures/types/milestones.json" "$d/"
bash "$scripts/github/derive.sh" "$d" > "$work/gh-both.values"
check "github derive: with milestones and an iteration field, proposes milestones and says to ask" \
  'grep -qx "github.iteration = milestone" "$work/gh-both.values" && grep -q "^# The repo has milestones and the Project has the iteration field Cycle. Ask" "$work/gh-both.values"'

for g in types labels project; do
  extra=$(grep -v '^#' "$work/gh-$g.values" | while IFS= read -r line; do
    n=${line%% = *}
    case $n in row:*) grep -qxF "${n#row:}" "$work/template-rows" || echo "$n" ;; *) grep -qxF "$n" "$work/template-keys" || echo "$n" ;; esac
  done | tr '\n' ' ')
  check "github derive $g: gives only bindings of the template" '[ -z "$extra" ]' "$extra"
done

# --- GitHub: detect-repo.sh and read-platform.sh ------------------------------------------------------

check "detect: a GitHub https remote gives the repo" \
  '[ "$(detect "https://github.com/example-org/example-app.git" | grep -E "^(platform|github\.)" | tr "\n" ";")" = "platform = github;github.repo = example-org/example-app;" ]'
check "detect: a GitHub ssh remote gives the repo" 'detect "git@github.com:example-org/example-app.git" | grep -x "github.repo = example-org/example-app" > /dev/null'

export GH_FIXTURE_DIR="$gh_fixtures/project"
: > "$GH_STUB_LOG"
bash "$scripts/github/read-platform.sh" example-org/example-app "$work/gh-read" example-org/7 > "$work/gh-read.out"; status=$?
check "github read-platform: each call succeeds" '[ $status -eq 0 ] && [ "$(grep -c "^ok" "$work/gh-read.out")" -eq 5 ]' "$(cat "$work/gh-read.out")"
check "github read-platform: makes only gh api calls" '! grep -v "^api " "$GH_STUB_LOG" | grep -q .'
check "github read-platform: derive gives the same bindings from what it read" \
  'diff <(bash "$scripts/github/derive.sh" "$work/gh-read") "$work/gh-project.values" > /dev/null'
GH_FAIL='*milestones*' bash "$scripts/github/read-platform.sh" example-org/example-app "$work/gh-read-fail" > "$work/gh-read-fail.out"; status=$?
check "github read-platform: a failed call names the operation and the call, and exits 1" \
  '[ $status -eq 1 ] && grep -qP "^FAILED\tlist-milestones\tgh api repos/example-org/example-app/milestones\?state=all&per_page=100 --paginate --slurp\tgh: HTTP 403: Forbidden$" "$work/gh-read-fail.out"'
bash "$scripts/github/read-platform.sh" example-org/example-app "$work/gh-read-p8" example-org/8 > "$work/gh-read-p8.out"; status=$?
check "github read-platform: a wrong Project fails, and the other reads still run" \
  '[ $status -eq 1 ] && grep -q "^FAILED	read-board-fields" "$work/gh-read-p8.out" && grep -q "^ok	list-milestones" "$work/gh-read-p8.out"'

# --- GitHub: a first run of setup-run.sh, and verify -------------------------------------------------

g="$work/gh-consumer"
git init -q -b main "$g"
git -C "$g" remote add origin "https://github.com/example-org/example-app.git"
printf '# Agents\n\nRun the tests with `make test`.\n' > "$g/AGENTS.md"
git -C "$g" add -A && git -C "$g" commit -q -m init
git -C "$g" update-ref refs/remotes/origin/main HEAD
git -C "$g" symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main
grun() { (cd "$g" && bash "$scripts/setup-run.sh" "$@"); }

grun start > /dev/null
grun detect > "$work/gh-run-detect.out"
check "github setup-run: detect gives the platform and the repo" 'grep -qx "github.repo = example-org/example-app" "$work/gh-run-detect.out"'
grun read example-org/7 > "$work/gh-run-read.out"; status=$?
check "github setup-run: read with a Project reads the board" '[ $status -eq 0 ] && grep -qx "github.status_field = Status" "$work/gh-run-read.out"' "$(cat "$work/gh-run-read.out")"
grun propose > "$work/gh-run-propose.out"
check "github setup-run: propose asks for the columns, and asks for no Azure DevOps binding" \
  'grep -qx "ask: row:From = none" "$work/gh-run-propose.out" && ! grep -qE "^(ask|missing): ado\." "$work/gh-run-propose.out" && ! grep -q "^missing:" "$work/gh-run-propose.out"' "$(cat "$work/gh-run-propose.out")"
grun answer 'row:From = The **Todo** column of the board.' 'row:To = The **Ready** column of the board.' > /dev/null
grun render > "$work/gh-run-render.out"; status=$?
check "github setup-run: render gives a whole file" '[ $status -eq 0 ] && grep -qx "platform = github" "$work/gh-run-render.out" && grep -qx "ado.team = none" "$work/gh-run-render.out"' "$(head -n 5 "$work/gh-run-render.out")"
grun write > /dev/null
grun verify > "$work/gh-run-verify.out"; status=$?
check "github verify: each binding of a correct file passes" '[ $status -eq 0 ] && ! grep -q FAILED "$work/gh-run-verify.out"' "$(grep FAILED "$work/gh-run-verify.out")"
check "github verify: checks each binding of the platform" \
  '[ "$(grep -cE "^ok	(github\.|types\.|fields\.|row:)" "$work/gh-run-verify.out")" -eq 16 ]' "$(grep -E "^ok	(github\.|types\.|fields\.|row:)" "$work/gh-run-verify.out")"
check "github verify: makes no Azure DevOps call" '! grep -q "^ok	ado\." "$work/gh-run-verify.out" && [ ! -s "$AZ_STUB_LOG" ] || ! grep -q "github" "$AZ_STUB_LOG"'
grun finish > /dev/null
git -C "$g" remote remove origin
grun start > /dev/null; grun detect > /dev/null
grun read > "$work/gh-run-read2.out"; status=$?
check "github setup-run: a second run with no known remote reads the platform of the bindings file" \
  '[ $status -eq 0 ] && grep -qx "github.status_field = Status" "$work/gh-run-read2.out"' "$(cat "$work/gh-run-read2.out")"
grun finish > /dev/null
git -C "$g" remote add origin "https://github.com/example-org/example-app.git"
git -C "$g" update-ref refs/remotes/origin/main HEAD && git -C "$g" symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main

gbreaks() { # gbreaks <name> <sed expression> <binding> <text of the reason>
  local f="$g/.claude/ticket-workflow/project.md"
  cp "$f" "$work/gh-good.md"
  sed -i "$2" "$f"
  (cd "$g" && bash "$scripts/verify-bindings.sh") > "$work/gh-verify.out" 2>&1
  local status=$?
  cp "$work/gh-good.md" "$f"
  b=$3 why=$4
  check "github verify: $1 names the binding and the failed call" \
    '[ $status -eq 1 ] && grep -qE "^FAILED	$b	([a-z-]+ gh [^	]+|check|none)	.*$why" "$work/gh-verify.out"' "$(grep FAILED "$work/gh-verify.out")"
}
gbreaks "a wrong repo" 's/^github.repo = .*/github.repo = example-org\/other-app/' github.repo "HTTP 404"
gbreaks "a wrong issue type" 's/^types.container = .*/types.container = Epic/' types.container "no enabled issue type Epic"
gbreaks "a wrong source of the roles" 's/^github.roles = .*/github.roles = tags/' github.roles "type, label or field"
gbreaks "a wrong Project" 's/^github.project = .*/github.project = example-org\/8/' github.project "Could not resolve"
gbreaks "a wrong status field" 's/^github.status_field = .*/github.status_field = State/' github.status_field "no single select field State"
gbreaks "a wrong column" 's/\*\*Ready\*\* column/**Review** column/' row:To "no option Review"
gbreaks "a wrong iteration field" 's/^github.iteration_field = .*/github.iteration_field = Sprint/' github.iteration_field "no iteration field Sprint"
gbreaks "an iteration form that no iteration has" 's/`Cycle {n}`/`Sprint {n}`/' "row:Iteration paths" "no iteration of Cycle has the form Sprint"
gbreaks "a plan field of Azure DevOps" 's/^fields.plan = .*/fields.plan = Task: System.Description/' fields.plan "must be body"
gbreaks "a merge method that the repo does not allow" 's/^branch.merge_method = .*/branch.merge_method = rebase/' branch.merge_method "does not allow rebase"
gbreaks "a merge method that does not exist" 's/^branch.merge_method = .*/branch.merge_method = fast-forward/' branch.merge_method "not squash, rebase or merge"
check "github verify: checks the merge method against the repo" 'grep -qx "ok	branch.merge_method	the repo allows squash" "$work/gh-run-verify.out"'
mkdir -p "$work/gh-nosquash"; cp "$gh_fixtures/project"/* "$work/gh-nosquash/"
jq -c '.allow_squash_merge = false' "$gh_fixtures/project/repo.json" > "$work/gh-nosquash/repo.json"
cp "$g/.claude/ticket-workflow/project.md" "$work/gh-good.md"
sed -i '/^branch.merge_method = /d' "$g/.claude/ticket-workflow/project.md"
(cd "$g" && GH_FIXTURE_DIR="$work/gh-nosquash" bash "$scripts/verify-bindings.sh") > "$work/gh-verify-nomethod.out" 2>&1
cp "$work/gh-good.md" "$g/.claude/ticket-workflow/project.md"
check "github verify: with no merge method, checks squash, which stacked-prs assumes" \
  'grep -q "^FAILED	branch.merge_method	.*does not allow squash" "$work/gh-verify-nomethod.out"' "$(grep merge_method "$work/gh-verify-nomethod.out")"

# The roles from labels, with the iterations from milestones.
export GH_FIXTURE_DIR="$gh_fixtures/labels"
sed -e 's/^github.repo = .*/github.repo = example-user\/example-tool/' -e 's/^github.roles = .*/github.roles = label/' \
  -e 's/^types.unit_of_work = .*/types.unit_of_work = Story, bug/' -e 's/^types.sub_item = .*/types.sub_item = task/' \
  -e 's/^types.container = .*/types.container = epic/' -e 's/^types.defect = .*/types.defect = bug/' \
  -e 's/^github.project = .*/github.project = none/' -e 's/^github.status_field = .*/github.status_field = none/' \
  -e 's/^github.iteration_field = .*/github.iteration_field = none/' -e 's/^github.iteration = .*/github.iteration = milestone/' \
  -e 's/^| From | .* |$/| From | None. |/' -e 's/^| To | .* |$/| To | None. |/' -e 's/^| Done column | .* |$/| Done column | None. |/' \
  -e 's/`Cycle {n}`, such as `Cycle 6`/`Release {n}`, such as `Release 5`/' "$work/gh-good.md" > "$g/.claude/ticket-workflow/project.md"
(cd "$g" && bash "$scripts/verify-bindings.sh") > "$work/gh-verify-labels.out" 2>&1; status=$?
check "github verify: labels and milestones pass, and labels match with no regard to case" \
  '[ $status -eq 0 ] && grep -q "^ok	row:Iteration paths	a milestone has the form" "$work/gh-verify-labels.out"' "$(grep FAILED "$work/gh-verify-labels.out")"
gbreaks "a label that the repo does not have" 's/^types.sub_item = .*/types.sub_item = chore/' types.sub_item "no label chore"
gbreaks "a milestone form that no milestone has" 's/`Release {n}`/`Sprint {n}`/' "row:Iteration paths" "no milestone has the form Sprint"
gbreaks "a column with no status field" 's/^| To | .* |$/| To | The **Ready** column of the board. |/' row:To "needs github.status_field"
unset GH_FIXTURE_DIR

echo
echo "$passed passed, $failed failed"
[ "$failed" -eq 0 ]
