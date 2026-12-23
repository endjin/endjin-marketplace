#!/usr/bin/env bash
# Tests for the scripts of the ticket workflow. They need bash, jq, awk and sed, and no network: a
# stub of the Azure CLI and a stub of the GitHub CLI in fixtures/ answer each call. The GitHub cases
# cover a milestone and the iteration field of a Project.
#
#   bash scripts/tests/run-tests.sh
#
# The script prints one line for each test, and exits 1 when a test fails.
set -uo pipefail

tests=$(cd "$(dirname "$0")" && pwd)
scripts=$(cd "$tests/.." && pwd)
fixtures="$tests/fixtures"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# The stub replaces the Azure CLI for every test.
mkdir -p "$work/bin"
cp "$fixtures/az" "$work/bin/az"
export PATH="$work/bin:$PATH"
export AZ_STUB_LOG="$work/az.log"

passed=0
failed=0
pass() { passed=$((passed + 1)); echo "PASS  $1"; }
fail() { failed=$((failed + 1)); echo "FAIL  $1"; [ -n "${2:-}" ] && printf '      %s\n' "$2"; }

# check <name> <command>: the command must succeed.
check() { if eval "$2"; then pass "$1"; else fail "$1"; fi; }

use_bindings() { export TICKET_WORKFLOW_BINDINGS="$fixtures/$1"; : > "$AZ_STUB_LOG"; }

# --- bindings.sh --------------------------------------------------------------------------------

use_bindings bindings-ado.md
# shellcheck source=../bindings.sh
. "$scripts/bindings.sh"
check "bindings: reads a value with spaces" '[ "$(binding ado.project)" = "Example Project" ]'
check "bindings: reads a URL" '[ "$(binding ado.organisation_url)" = "https://dev.azure.com/example-org" ]'
check "bindings: none counts as empty" '[ -z "$(binding build.app_stop)" ]'
check "bindings: a missing key is empty" '[ -z "$(binding no.such.key)" ]'
check "bindings: a list becomes JSON" '[ "$(binding_list_json "Story, Defect,")" = "[\"Story\",\"Defect\"]" ]'
msg=$(BINDINGS_CALLER=test require_binding no.such.key 2>&1); rc=$?
check "bindings: a missing required key fails and names the key" '[ $rc -eq 2 ] && [[ $msg == *"'"'"'no.such.key'"'"' is missing"* ]]'
msg=$(TICKET_WORKFLOW_BINDINGS="$work/none.md" BINDINGS_CALLER=test binding platform 2>&1); rc=$?
check "bindings: a missing file fails and names the file" '[ $rc -eq 2 ] && [[ $msg == *"bindings file is missing"* ]]'

# A file with Windows line endings gives the same values.
sed 's/$/\r/' "$fixtures/bindings-ado.md" > "$work/crlf.md"
check "bindings: a CRLF file gives a value with no carriage return" '[ "$(TICKET_WORKFLOW_BINDINGS="$work/crlf.md" binding platform)" = "ado" ]'
check "bindings: a CRLF file gives none as empty" '[ -z "$(TICKET_WORKFLOW_BINDINGS="$work/crlf.md" binding build.app_stop)" ]'

template="$(cd "$scripts/.." && pwd)/project-template.md"
check "bindings: a missing file names the setup skill and the template" \
  '[[ $msg == *"/ticket-workflow:setup"* ]] && [[ $msg == *"$template"* ]] && [ -f "$template" ]'

# With no TICKET_WORKFLOW_BINDINGS, the file is .claude/ticket-workflow/project.md of the consuming repo.
mkdir -p "$work/consumer/.claude/ticket-workflow" "$work/consumer/src" "$work/not-a-repo"
cp "$fixtures/bindings-ado.md" "$work/consumer/.claude/ticket-workflow/project.md"
git -C "$work/consumer" init -q
default_file() { (cd "$1" && env -u TICKET_WORKFLOW_BINDINGS "${@:2}" bash -c '. "$0"; bindings_file' "$scripts/bindings.sh"); }
check "bindings: the default file is at the top of the git work tree" \
  '[ "$(default_file "$work/consumer/src" -u CLAUDE_PROJECT_DIR)" = "$work/consumer/.claude/ticket-workflow/project.md" ]'
check "bindings: outside a git work tree, the default file is under CLAUDE_PROJECT_DIR" \
  '[ "$(default_file "$work/not-a-repo" CLAUDE_PROJECT_DIR="$work/consumer")" = "$work/consumer/.claude/ticket-workflow/project.md" ]'
check "bindings: the default file gives its values" \
  '[ "$(cd "$work/consumer/src" && env -u TICKET_WORKFLOW_BINDINGS bash -c '"'"'. "$0"; binding platform'"'"' "$scripts/bindings.sh")" = "ado" ]'
check "bindings: the plugin holds no bindings file" '[ ! -e "$scripts/../project.md" ]'

# The template in the plugin must parse, and must give every binding that the scripts require.
export TICKET_WORKFLOW_BINDINGS="$template"
for key in platform ado.organisation_url ado.project ado.repo types.unit_of_work branch.prefixes branch.default; do
  check "project-template.md: gives $key" '[ -n "$(binding '"$key"')" ]'
done

# --- build-override.sh --------------------------------------------------------------------------

use_bindings bindings-ado.md
out="$work/plan.txt"
TICKET=101 N=2 TOTAL=3 PARENT=100 BASE_BRANCH=feature/100-base ADR_PATH= ADR_TICKET= \
  bash "$scripts/build-override.sh" plan "$out" > /dev/null 2>&1
check "build-override: writes the plan override" '[ -s "$out" ]'
check "build-override: fills the default branch from the bindings" 'grep -q "not on \`trunk\` yet" "$out"'
check "build-override: removes the ADR section with no in-run ADR" '! grep -q "ADR written in this run" "$out"'
check "build-override: leaves no placeholder" '! grep -q "{{" "$out"'

out="$work/implement.txt"
TICKET=101 N=2 TOTAL=3 PARENT=100 BASE_BRANCH=feature/100-base ADR_PATH=docs/adr/x.md ADR_TICKET=99 \
  bash "$scripts/build-override.sh" implement "$out" > /dev/null 2>&1
check "build-override: keeps the ADR section with an in-run ADR" 'grep -q "Ticket 99 wrote the ADR at \`docs/adr/x.md\`" "$out"'
check "build-override: fills the app start command" 'grep -q "start the app with" "$out" && grep -q "\`make run\`" "$out" && grep -q "/tmp/example-worktrees" "$out"'
check "build-override: removes the app stop step when the binding is empty" '! grep -q "Before you report, run" "$out"'
check "build-override: removes every marker line" '! grep -q "BLOCK -->" "$out"'

use_bindings bindings-empty.md
out="$work/implement-empty.txt"
TICKET=1 N=1 TOTAL=1 PARENT=none BASE_BRANCH=main ADR_PATH= ADR_TICKET= \
  bash "$scripts/build-override.sh" implement "$out" > /dev/null 2>&1
check "build-override: with empty optional bindings, removes both app steps" '[ -s "$out" ] && ! grep -q "start the app with" "$out" && ! grep -q "Before you report, run" "$out" && ! grep -q "{{" "$out"'

msg=$(TICKET=1 N=1 TOTAL=1 PARENT=none BASE_BRANCH=main TICKET_WORKFLOW_BINDINGS="$fixtures/bindings-unknown-platform.md" \
  bash -c 'sed "/branch.default/d" "$TICKET_WORKFLOW_BINDINGS" > "'"$work"'/no-branch.md"; TICKET_WORKFLOW_BINDINGS="'"$work"'/no-branch.md" bash "'"$scripts"'/build-override.sh" plan "'"$work"'/x.txt"' 2>&1); rc=$?
check "build-override: fails and names a missing required binding" '[ $rc -eq 2 ] && [[ $msg == *"branch.default"* ]] && [ ! -e "$work/x.txt" ]'

msg=$(TICKET= N=1 TOTAL=1 PARENT=none BASE_BRANCH=main bash "$scripts/build-override.sh" plan "$work/y.txt" 2>&1); rc=$?
check "build-override: fails when an input is missing" '[ $rc -eq 2 ] && [[ $msg == *"TICKET is not set"* ]]'

# --- iteration-snapshot.sh ----------------------------------------------------------------------

use_bindings bindings-ado.md
run="$work/run"; mkdir -p "$run"
first=$(bash "$scripts/iteration-snapshot.sh" changes "$run" 'Example Project\Sprint 1' 2>"$work/err"); rc=$?
check "snapshot: runs with the stub" '[ $rc -eq 0 ]'
[ $rc -eq 0 ] || cat "$work/err"
check "snapshot: the query names the types of the bindings" 'grep -q "IN ('"'"'Story'"'"', '"'"'Defect'"'"', '"'"'Chore'"'"')" "$AZ_STUB_LOG"'
check "snapshot: the query quotes the iteration path" 'grep -qF "[System.IterationPath] = '"'"'Example Project\\\\Sprint 1'"'"'" "$AZ_STUB_LOG"'
check "snapshot: uses the organisation and the project of the bindings" 'grep -q "^https://dev.azure.com/example-org/Example%20Project/_apis/wit/wiql" "$AZ_STUB_LOG"'
check "snapshot: adds the child of a ticket" '[[ $first == *"ADDED	ticket	103	Chore	Finished	-	false	-	101	3	0	Add the export button"* ]]'
check "snapshot: replaces a tab in a title" '[[ $first == *"Fix the total"* ]]'
check "snapshot: gives an active PR its vote, threads and build" '[[ $first == *"ADDED	pr	11	active	false	feature/101-export	trunk	waiting	succeeded	1	inProgress	101"* ]]'
check "snapshot: matches a PR by a prefix of the bindings" '[[ $first == *"ADDED	pr	12	completed	false	fix/102-total	trunk	approved	-	-	none	102"* ]]'
check "snapshot: ignores a PR with another prefix or another ticket" '[[ $first != *"pr	13"* ]] && [[ $first != *"pr	14"* ]]'
check "snapshot: writes the next snapshot" '[ "$(wc -l < "$run/snapshot.next.tsv")" -eq 5 ]'
bash "$scripts/iteration-snapshot.sh" accept "$run"
check "snapshot: accept makes the next snapshot the accepted one" '[ -f "$run/snapshot.tsv" ] && [ ! -e "$run/snapshot.next.tsv" ]'
second=$(bash "$scripts/iteration-snapshot.sh" changes "$run" 'Example Project\Sprint 1' 2>/dev/null)
check "snapshot: a second check with no change prints NO CHANGES" '[ "$second" = "NO CHANGES" ]'
sed -i 's/\t7\t2\tExport a report/\t8\t3\tExport a report/' "$run/snapshot.tsv"
third=$(bash "$scripts/iteration-snapshot.sh" changes "$run" 'Example Project\Sprint 1' 2>/dev/null)
check "snapshot: a changed row prints CHANGED with the old row" '[[ $third == CHANGED*"<<was>>"*"	8	3	Export a report" ]]'

use_bindings bindings-regex-prefix.md
mkdir -p "$work/run-regex"; regex=$(bash "$scripts/iteration-snapshot.sh" changes "$work/run-regex" 'Example Project\Sprint 1' 2>&1)
check "snapshot: matches a prefix with a regex character literally" '[[ $regex == *"pr	15	completed"* ]] && [[ $regex != *"pr	16"* ]] && [[ $regex != *"pr	11"* ]]'

msg=$(TICKET_WORKFLOW_BINDINGS="$fixtures/bindings-empty.md" bash "$scripts/iteration-snapshot.sh" changes "$run" x 2>&1); rc=$?
check "snapshot: fails and names a missing binding" '[ $rc -eq 2 ] && [[ $msg == *"'"'"'ado.organisation_url'"'"' is missing"* ]]'
msg=$(TICKET_WORKFLOW_BINDINGS="$fixtures/bindings-unknown-platform.md" bash "$scripts/iteration-snapshot.sh" changes "$run" x 2>&1); rc=$?
check "snapshot: fails and names a platform with no implementation" '[ $rc -eq 2 ] && [[ $msg == *"no implementation for the platform '"'"'example-platform'"'"'"* ]]'

# --- wait-for-pr-build.sh -----------------------------------------------------------------------

use_bindings bindings-ado.md
result=$(bash "$scripts/wait-for-pr-build.sh" 11 2026-12-04T12:59:00Z 0 0 2>&1)
check "wait: prints the newest build since the push" '[ "$result" = "succeeded 42" ]'
check "wait: asks for the build of the merge ref of the PR" 'grep -q "branchName=refs/pull/11/merge" "$AZ_STUB_LOG"'
result=$(bash "$scripts/wait-for-pr-build.sh" 11 2026-12-05T00:00:00Z 0 0 2>&1)
check "wait: prints no-build when no build is newer than the push" '[ "$result" = "no-build" ]'
msg=$(AZ_STUB_FAIL="HTTP 401" bash "$scripts/wait-for-pr-build.sh" 11 2026-12-04T12:59:00Z 0 0 2>&1 > "$work/out"); rc=$?
check "wait: a read that fails until the timeout exits 1, names the error, and prints no result" \
  '[ $rc -eq 1 ] && [ ! -s "$work/out" ] && [[ $msg == *"HTTP 401"* ]]' "$msg"
msg=$(TICKET_WORKFLOW_BINDINGS="$fixtures/bindings-empty.md" bash "$scripts/wait-for-pr-build.sh" 11 2026-12-04T12:59:00Z 0 0 2>&1); rc=$?
check "wait: fails and names a missing binding" '[ $rc -eq 2 ] && [[ $msg == *"'"'"'ado.organisation_url'"'"' is missing"* ]]'
msg=$(TICKET_WORKFLOW_BINDINGS="$fixtures/bindings-unknown-platform.md" bash "$scripts/wait-for-pr-build.sh" 11 x 0 0 2>&1); rc=$?
check "wait: fails and names a platform with no implementation" '[ $rc -eq 2 ] && [[ $msg == *"example-platform"* ]]'

# --- GitHub: iteration-snapshot.sh --------------------------------------------------------------

# The stub of the GitHub CLI answers from fixtures/github/.
cp "$fixtures/gh" "$work/bin/gh"
export GH_FIXTURES="$fixtures/github" GH_STUB_LOG="$work/gh.log" GH_STUB_STATE="$work/gh-state"
mkdir -p "$GH_STUB_STATE"
use_gh() { export TICKET_WORKFLOW_BINDINGS="$fixtures/$1"; : > "$GH_STUB_LOG"; rm -f "$GH_STUB_STATE"/*; }

use_gh bindings-github-milestone.md
run="$work/gh-run"; mkdir -p "$run"
gfirst=$(bash "$scripts/iteration-snapshot.sh" changes "$run" 'Sprint 2' 2>"$work/err"); rc=$?
check "github snapshot: runs with the stub" '[ $rc -eq 0 ]'
[ $rc -eq 0 ] || cat "$work/err"
check "github snapshot: reads the issues of the milestone by its number" 'grep -q "^api repos/example-org/example-app/issues?milestone=2&state=all" "$GH_STUB_LOG"'
check "github snapshot: gives a ticket row in the format of every platform" \
  '[[ $gfirst == *"ADDED	ticket	101	Story	Open	In Progress	false	story; needs-review	-	2026-12-04T10:00:00Z	2	Export a report"* ]]'
check "github snapshot: takes the column from the Project of the bindings only" '[[ $gfirst != *"Elsewhere"* ]]'
check "github snapshot: gives a closed issue the state Closed, and replaces a tab in a title" '[[ $gfirst == *"ticket	102	Defect	Closed	-	false	Defect	-	2026-12-05T09:00:00Z	0	Fix the total"* ]]'
check "github snapshot: adds a sub-issue of a ticket, with its parent" '[[ $gfirst == *"ticket	103	Chore	Open	-	false	chore	101	"* ]]'
check "github snapshot: drops an issue whose type is in no role, and a pull request of the milestone" '[[ $gfirst != *"ticket	104"* ]] && [[ $gfirst != *"ticket	150"* ]]'
check "github snapshot: maps an open PR: changes requested, its open threads of every page and pending checks" \
  '[[ $gfirst == *"ADDED	pr	11	active	false	feature/101-export	trunk	waiting	succeeded	2	inProgress	101"* ]]'
check "github snapshot: maps a merged PR" '[[ $gfirst == *"ADDED	pr	12	completed	false	fix/102-total	trunk	approved	-	-	succeeded	102"* ]]'
check "github snapshot: maps a closed PR with a conflict and failed checks" '[[ $gfirst == *"ADDED	pr	16	abandoned	true	feature/103-button	feature/101-export	none	conflicts	-	failed	103"* ]]'
check "github snapshot: ignores a PR with another prefix or another ticket" '[[ $gfirst != *"pr	13"* ]] && [[ $gfirst != *"pr	14"* ]]'
check "github snapshot: reads the later pages of the review threads of an open PR" 'grep -q "pr=11 -f after=t1" "$GH_STUB_LOG"'
check "github snapshot: ignores a PR of an issue whose type is in no role" '[[ $gfirst != *"pr	17"* ]]'
check "github snapshot: drops a parent and a sub-issue of another repo" \
  '[[ $gfirst != *"ticket	106"* ]] && [[ $gfirst == *"ticket	102	Defect	Closed	-	false	Defect	-	"* ]]'
check "github snapshot: only reads" '! grep -qE -- "-X (POST|PATCH|PUT|DELETE)|mutation" "$GH_STUB_LOG"'
bash "$scripts/iteration-snapshot.sh" accept "$run"
gsecond=$(bash "$scripts/iteration-snapshot.sh" changes "$run" 'Sprint 2' 2>/dev/null)
check "github snapshot: a second check with no change prints NO CHANGES" '[ "$gsecond" = "NO CHANGES" ]'

use_gh bindings-github-project.md
mkdir -p "$work/gh-run-project"
gproject=$(bash "$scripts/iteration-snapshot.sh" changes "$work/gh-run-project" 'Cycle 5' 2>"$work/err"); rc=$?
check "github snapshot, Project iteration: runs with the stub" '[ $rc -eq 0 ]' "$(cat "$work/err")"
check "github snapshot, Project iteration: reads every page of the items" 'grep -q "after=c1" "$GH_STUB_LOG"'
check "github snapshot, Project iteration: keeps the issues of the iteration and of the repo" \
  '[[ $gproject == *"ticket	101	story	"* ]] && [[ $gproject == *"ticket	102	defect	"* ]] && [[ $gproject != *"ticket	104"* ]] && [[ $gproject != *"ticket	7	"* ]]'
check "github snapshot, labels: matches a role label with no regard to case" '[[ $gproject == *"ticket	102	defect	Closed"* ]]'
check "github snapshot, Project iteration: adds a sub-issue" '[[ $gproject == *"ticket	103	chore	"* ]]'

msg=$(TICKET_WORKFLOW_BINDINGS="$fixtures/bindings-github-milestone.md" bash "$scripts/github/iteration-snapshot.sh" 'Sprint 9' 2>&1); rc=$?
check "github snapshot: fails and names a milestone that does not exist" '[ $rc -eq 2 ] && [[ $msg == *"no milestone '"'"'Sprint 9'"'"'"* ]]'
sed '/^github.repo/d' "$fixtures/bindings-github-milestone.md" > "$work/gh-no-repo.md"
msg=$(TICKET_WORKFLOW_BINDINGS="$work/gh-no-repo.md" bash "$scripts/iteration-snapshot.sh" changes "$run" 'Sprint 2' 2>&1); rc=$?
check "github snapshot: fails and names a missing binding" '[ $rc -eq 2 ] && [[ $msg == *"'"'"'github.repo'"'"' is missing"* ]]'
sed 's/^github.iteration_field = .*/github.iteration_field = none/' "$fixtures/bindings-github-project.md" > "$work/gh-no-field.md"
msg=$(TICKET_WORKFLOW_BINDINGS="$work/gh-no-field.md" bash "$scripts/iteration-snapshot.sh" changes "$run" 'Cycle 5' 2>&1); rc=$?
check "github snapshot: a Project iteration with no iteration field fails and says so" '[ $rc -eq 2 ] && [[ $msg == *"needs github.project and github.iteration_field"* ]]'

sed 's/^github.project = .*/github.project = none/' "$fixtures/bindings-github-milestone.md" > "$work/gh-no-project.md"
use_gh bindings-github-milestone.md
export TICKET_WORKFLOW_BINDINGS="$work/gh-no-project.md"
mkdir -p "$work/gh-run-no-project"
gnone=$(bash "$scripts/iteration-snapshot.sh" changes "$work/gh-run-no-project" 'Sprint 2' 2>"$work/err"); rc=$?
check "github snapshot, no Project: runs, and gives no column" '[ $rc -eq 0 ] && [[ $gnone == *"ticket	101	Story	Open	-	false	"* ]]' "$(cat "$work/err")"
check "github snapshot, no Project: reads no Project field, which needs the read:project scope" '! grep -q "projectItems" "$GH_STUB_LOG" && grep -q "\.\.\.f }" "$GH_STUB_LOG"'

# --- GitHub: wait-for-pr-build.sh ---------------------------------------------------------------

use_gh bindings-github-milestone.md
result=$(bash "$scripts/wait-for-pr-build.sh" 11 2026-12-04T12:59:00Z 0 0 2>&1)
check "github wait: waits for a queued check, and prints the head commit when every check passed" '[ "$result" = "succeeded aaa111" ]'
check "github wait: polls the PR until the checks end" '[ "$(cat "$GH_STUB_STATE/pr-11")" -eq 2 ] && grep -q "^pr view 11 -R example-org/example-app --json headRefOid,statusCheckRollup" "$GH_STUB_LOG"'
check "github wait: ignores a failed check that started before the push" '[[ $result != failed* ]]'
check "github wait: a failed check wins over a cancelled one" '[ "$(bash "$scripts/wait-for-pr-build.sh" 21 2026-12-04T12:59:00Z 0 0)" = "failed bbb222" ]'
check "github wait: a cancelled check, with no new check, prints canceled" '[ "$(bash "$scripts/wait-for-pr-build.sh" 22 2026-12-04T12:59:00Z 0 0)" = "canceled ccc333" ]'
check "github wait: a PR with no check prints no-build" '[ "$(bash "$scripts/wait-for-pr-build.sh" 23 2026-12-04T12:59:00Z 0 0)" = "no-build" ]'
check "github wait: a stale check, with no new check, prints canceled" '[ "$(bash "$scripts/wait-for-pr-build.sh" 25 2026-12-04T12:59:00Z 0 0)" = "canceled fff666" ]'
msg=$(GH_STUB_FAIL="HTTP 401" bash "$scripts/wait-for-pr-build.sh" 23 2026-12-04T12:59:00Z 0 0 2>&1 > "$work/out"); rc=$?
check "github wait: a read that fails until the timeout exits 1, names the error, and prints no result" \
  '[ $rc -eq 1 ] && [ ! -s "$work/out" ] && [[ $msg == *"HTTP 401"* ]]' "$msg"
check "github wait: a commit status with an error is a failure" '[ "$(bash "$scripts/wait-for-pr-build.sh" 24 2026-12-04T12:59:00Z 0 0)" = "failed eee555" ]'
rm -f "$GH_STUB_STATE"/*
check "github wait: no check newer than the push prints no-build" '[ "$(bash "$scripts/wait-for-pr-build.sh" 11 2026-12-05T00:00:00Z 0 0)" = "no-build" ]'
msg=$(TICKET_WORKFLOW_BINDINGS="$work/gh-no-repo.md" bash "$scripts/wait-for-pr-build.sh" 11 2026-12-04T12:59:00Z 0 0 2>&1); rc=$?
check "github wait: fails and names a missing binding" '[ $rc -eq 2 ] && [[ $msg == *"'"'"'github.repo'"'"' is missing"* ]]'

echo
echo "$passed passed, $failed failed."
[ "$failed" -eq 0 ]
