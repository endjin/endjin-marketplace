#!/usr/bin/env bash
# Tests for the SessionStart hook of the plugin. They need bash, jq and no network.
#
#   bash hooks/tests/run-tests.sh
#
# The script prints one line for each test, and exits 1 when a test fails.
set -uo pipefail

tests=$(cd "$(dirname "$0")" && pwd)
plugin=$(cd "$tests/../.." && pwd)
hook="$plugin/hooks/session-rules.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

passed=0
failed=0
check() { if eval "$2"; then passed=$((passed + 1)); echo "PASS  $1"; else failed=$((failed + 1)); echo "FAIL  $1"; fi; }

# bindings <file> <lines...>: write a bindings file with the given lines in its block.
bindings() { local f=$1; shift; { echo '```bindings'; printf '%s\n' "$@"; echo '```'; } > "$f"; }

# run <repo> <bindings-file>: run the hook as Claude Code runs it, and set out, err and rc.
run() {
  out=$(cd "$1" && CLAUDE_PLUGIN_ROOT="$plugin" CLAUDE_PROJECT_DIR="$1" TICKET_WORKFLOW_BINDINGS="$2" \
    bash "$hook" < /dev/null 2> "$work/err"); rc=$?
  err=$(cat "$work/err")
}

ste='# The STE core: sentence rules for written output'
tickets='# The ticket register'

# --- The configuration ---------------------------------------------------------------------------

check "hooks.json: is valid JSON" 'jq -e . "$plugin/hooks/hooks.json" > /dev/null'
check "hooks.json: runs the hook script at SessionStart" \
  '[ "$(jq -r ".hooks.SessionStart[0].hooks[0].command" "$plugin/hooks/hooks.json")" = "bash \"\${CLAUDE_PLUGIN_ROOT}/hooks/session-rules.sh\"" ]'

# --- Size ----------------------------------------------------------------------------------------

for f in "$plugin"/rules/*.md; do
  check "size: $(basename "$f") is under 10,000 characters" '[ "$(wc -m < "$f")" -lt 10000 ]'
done

# --- Opt-in --------------------------------------------------------------------------------------

mkdir -p "$work/empty-repo"
run "$work/empty-repo" "$work/no-such-file.md"
check "opt-in: with no bindings file, the hook adds nothing" '[ $rc -eq 0 ] && [ -z "$out" ] && [ -z "$err" ]'
bindings "$work/off.md" "platform = ado"
run "$work/empty-repo" "$work/off.md"
check "opt-in: with the key missing, the hook adds nothing" '[ $rc -eq 0 ] && [ -z "$out" ]'
bindings "$work/no.md" "writing.session_rules = no"
run "$work/empty-repo" "$work/no.md"
check "opt-in: with the key off, the hook adds nothing" '[ $rc -eq 0 ] && [ -z "$out" ]'

# --- The defaults --------------------------------------------------------------------------------

bindings "$work/on.md" "writing.session_rules = yes"
run "$work/empty-repo" "$work/on.md"
check "defaults: adds the STE core" '[ $rc -eq 0 ] && [[ $out == *"$ste"* ]]'
check "defaults: adds the ticket register" '[[ $out == *"$tickets"* ]]'
check "defaults: says why it adds them" '[[ $out == "The ticket-workflow plugin adds these writing rules"* ]]'
check "defaults: the output is under 10,000 characters" '[ ${#out} -lt 10000 ]'
check "defaults: adds no scoped rule" '[[ $out != *"# Writing documentation"* ]] && [[ $out != *"# Writing decision records"* ]]'

# --- No double load ------------------------------------------------------------------------------

mkdir -p "$work/has-ste/.claude/rules" && echo "# Own STE" > "$work/has-ste/.claude/rules/writing-ste100.md"
run "$work/has-ste" "$work/on.md"
check "double load: skips a default that the repo has in .claude/rules/" '[[ $out != *"$ste"* ]] && [[ $out == *"$tickets"* ]] && [[ $err == *"skipped writing-ste100.md"* ]]'

mkdir -p "$work/bound-rules/.claude/rules" && echo "# Own register" > "$work/bound-rules/.claude/rules/house-register.md"
bindings "$work/bound-rules.md" "writing.session_rules = yes" "writing.ticket_register = .claude/rules/house-register.md"
run "$work/bound-rules" "$work/bound-rules.md"
check "double load: skips a bound file in .claude/rules/" '[[ $out != *"# Own register"* ]] && [[ $out != *"$tickets"* ]] && [[ $out == *"$ste"* ]]'

mkdir -p "$work/both/.claude/rules" && cp "$plugin"/rules/writing-{ste100,tickets}.md "$work/both/.claude/rules/"
run "$work/both" "$work/on.md"
check "double load: with both rules in the repo, the hook adds nothing" '[ $rc -eq 0 ] && [ -z "$out" ]'

mkdir -p "$work/nested/.claude/rules/shared" && echo "# Own STE" > "$work/nested/.claude/rules/shared/writing-ste100.md"
echo "# Nested register" > "$work/nested/.claude/rules/shared/house-register.md"
run "$work/nested" "$work/on.md"
check "double load: skips a default that the repo has in a subfolder of .claude/rules/" '[[ $out != *"$ste"* ]] && [[ $out == *"$tickets"* ]]'
bindings "$work/nested.md" "writing.session_rules = yes" "writing.ticket_register = .claude/rules/shared/house-register.md"
run "$work/nested" "$work/nested.md"
check "double load: skips a bound file in a subfolder of .claude/rules/" '[[ $out != *"# Nested register"* ]] && [[ $out != *"$tickets"* ]]'

# --- Override ------------------------------------------------------------------------------------

mkdir -p "$work/own/docs" && echo "# House sentence rules" > "$work/own/docs/sentences.md"
bindings "$work/own.md" "writing.session_rules = yes" "writing.sentence_rules = docs/sentences.md"
run "$work/own" "$work/own.md"
check "override: adds the bound file in place of the default" '[[ $out == *"# House sentence rules"* ]] && [[ $out != *"$ste"* ]] && [[ $out == *"$tickets"* ]]'
bindings "$work/missing.md" "writing.session_rules = yes" "writing.sentence_rules = docs/gone.md"
run "$work/own" "$work/missing.md"
check "override: skips a missing bound file and says so" '[ $rc -eq 0 ] && [[ $err == *"file not found"* ]] && [[ $out == *"$tickets"* ]]'

# A session can start in a subfolder of the repo. The bindings file is at the top of the git work
# tree, and a relative rule path is relative to that folder, not to the folder of the session.
mkdir -p "$work/deep/.claude/ticket-workflow" "$work/deep/docs" "$work/deep/src/app"
git -C "$work/deep" init -q
echo "# House sentence rules" > "$work/deep/docs/sentences.md"
bindings "$work/deep/.claude/ticket-workflow/project.md" "writing.session_rules = yes" "writing.sentence_rules = docs/sentences.md"
out=$(cd "$work/deep/src/app" && env -u TICKET_WORKFLOW_BINDINGS CLAUDE_PLUGIN_ROOT="$plugin" CLAUDE_PROJECT_DIR="$work/deep/src/app" \
  bash "$hook" < /dev/null 2> "$work/err"); rc=$?
check "override: a session in a subfolder finds a bound file by the repo root" \
  '[ $rc -eq 0 ] && [[ $out == *"# House sentence rules"* ]] && [[ $out != *"$ste"* ]] && ! grep -q "file not found" "$work/err"'
mkdir -p "$work/deep/.claude/rules" && cp "$plugin/rules/writing-tickets.md" "$work/deep/.claude/rules/"
out=$(cd "$work/deep/src/app" && env -u TICKET_WORKFLOW_BINDINGS CLAUDE_PLUGIN_ROOT="$plugin" CLAUDE_PROJECT_DIR="$work/deep/src/app" \
  bash "$hook" < /dev/null 2> "$work/err")
check "double load: a session in a subfolder sees .claude/rules/ of the repo root" '[[ $out != *"$tickets"* ]] && grep -q "skipped writing-tickets.md" "$work/err"'

# --- The limit -----------------------------------------------------------------------------------

mkdir -p "$work/big" && head -c 10500 /dev/zero | tr '\0' 'x' > "$work/big/big.md"
bindings "$work/big.md" "writing.session_rules = yes" "writing.sentence_rules = big.md"
run "$work/big" "$work/big.md"
check "limit: skips a file that passes the limit, and keeps the output under it" \
  '[ $rc -eq 0 ] && [[ $err == *"over 10000 characters"* ]] && [ ${#out} -le 10000 ] && [[ $out == *"$tickets"* ]]'

# --- The template of the plugin -------------------------------------------------------------------

run "$work/both" "$plugin/shared/project-template.md"
check "project-template.md: the hook runs on the template of the plugin" '[ $rc -eq 0 ]'

# --- The bindings of the consuming repo -----------------------------------------------------------

mkdir -p "$work/consumer/.claude/ticket-workflow"
bindings "$work/consumer/.claude/ticket-workflow/project.md" "writing.session_rules = yes"
run "$work/consumer" ""
check "consuming repo: the hook reads .claude/ticket-workflow/project.md of the project" \
  '[ $rc -eq 0 ] && [[ $out == *"$ste"* ]] && [[ $out == *"$work/consumer/.claude/ticket-workflow/project.md"* ]]'
mkdir -p "$work/no-bindings"
run "$work/no-bindings" ""
check "consuming repo: with no bindings file, the hook adds nothing and reports nothing" '[ $rc -eq 0 ] && [ -z "$out" ] && [ -z "$err" ]'

echo
echo "$passed passed, $failed failed."
[ "$failed" -eq 0 ]
