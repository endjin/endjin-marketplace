#!/usr/bin/env bash
# Tests for the reviewer agents of the plugin, and for the skills that launch them. They need bash,
# awk, GNU grep, jq and perl, and no network.
#
#   bash plugins/ticket-workflow/tests/agents/run-tests.sh
#
# The script prints one line for each test, and exits 1 when a test fails.
set -uo pipefail

plugin=$(cd "$(dirname "$0")/../.." && pwd)
agents="$plugin/agents"
agents_tests=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

passed=0
failed=0
check() { if eval "$2"; then passed=$((passed + 1)); echo "PASS  $1"; else failed=$((failed + 1)); echo "FAIL  $1"; fi; }

# field <file> <key>: print the value of a key of the frontmatter.
field() {
  awk -v key="$2" 'NR == 1 && $0 != "---" { exit } NR > 1 && $0 == "---" { exit }
    NR > 1 { i = index($0, ":"); if (i && substr($0, 1, i - 1) == key) { v = substr($0, i + 1); sub(/^ +/, "", v); print v; exit } }' "$1"
}

# The tools that change a file, run a command or start another agent. A reviewer has none of them.
write_tools='^(Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell|Agent|Task)$'
# code-reviewer runs the code review skill, which reads the change with git. It is the one agent with
# Bash, and it must block each tool that edits a file.
git_reviewer=code-reviewer
git_reviewer_tools='^(Edit|Write|MultiEdit|NotebookEdit|PowerShell|Agent|Task)$'
# The reviewer agents, and the skill that launches each one.
expected="adr-fact-checker:review-adr adr-consistency-checker:review-adr adr-decision-reviewer:review-adr
plan-reviewer:plan-ticket code-reviewer:implement-ticket"

# --- The agent files -----------------------------------------------------------------------------

check "agents/ holds no file that is not an agent" \
  '[ -z "$(find "$agents" -type f ! -name "*.md")" ] && [ -z "$(find "$agents" -mindepth 1 -type d)" ]'

for pair in $expected; do
  name=${pair%%:*}
  check "$name: the agent file exists" '[ -f "$agents/$name.md" ]'
done

for f in "$agents"/*.md; do
  base=$(basename "$f" .md)
  check "$base: the name is the file name" '[ "$(field "$f" name)" = "$base" ]'
  check "$base: has a description" '[ -n "$(field "$f" description)" ]'
  check "$base: sets a model alias" '[[ "$(field "$f" model)" =~ ^(opus|sonnet|haiku)$ ]]'
  tools=$(field "$f" tools)
  check "$base: lists its tools" '[ -n "$tools" ]'
  if [ "$base" = "$git_reviewer" ]; then
    check "$base: lists no tool that edits a file or starts an agent" \
      '! printf "%s\n" "$tools" | tr "," "\n" | sed "s/^ *//; s/ *$//; s/(.*//" | grep -Eq "$git_reviewer_tools"'
    check "$base: blocks each tool that edits a file" \
      '(d=$(field "$f" disallowedTools); for t in Edit Write MultiEdit NotebookEdit; do printf "%s\n" "$d" | tr "," "\n" | sed "s/^ *//; s/ *$//" | grep -qx "$t" || exit 1; done)'
    check "$base: says that it must not change a file" 'grep -q "must not change a file" "$f"'
    check "$base: forbids the options that change files or publish" \
      'grep -q -- "--fix" "$f" && grep -q -- "--comment" "$f" && grep -q "ultra" "$f"'
    check "$base: forbids git commands that write" 'grep -q "git commit" "$f" && grep -q "git push" "$f"'
  else
    check "$base: lists only read-only tools" \
      '! printf "%s\n" "$tools" | tr "," "\n" | sed "s/^ *//; s/ *$//; s/(.*//" | grep -Eq "$write_tools"'
    check "$base: says that it changes no file" 'grep -q "cannot change a file" "$f"'
  fi
  check "$base: names no project, platform or bindings key" \
    '! grep -Eqi "azure devops|github|\\bado\\b|project\\.md|docs\\.[a-z_]+ =" "$f"'
  check "$base: gives a report table" 'grep -q "^| # |" "$f"'
  check "$base: a skill or the conventions launch it" \
    'grep -rq "ticket-workflow:$base" "$plugin/skills" "$plugin/shared/conventions.md"'
done

# --- The skills ----------------------------------------------------------------------------------

for pair in $expected; do
  name=${pair%%:*} skill=${pair#*:}
  check "$skill: launches ticket-workflow:$name" 'grep -q "ticket-workflow:$name" "$plugin/skills/$skill/SKILL.md"'
done

for f in "$plugin"/skills/*/SKILL.md "$plugin"/shared/*.md; do
  rel=${f#"$plugin"/}
  check "$rel: launches no general-purpose reviewer" '! grep -q "general-purpose" "$f"'
  check "$rel: names no model in a reviewer brief" \
    '! grep -Eiq "(review|reviewer|fact check|consistency)[^.]*model: \"(opus|sonnet|haiku)\"|model: \"(opus|sonnet|haiku)\"[^.]*(review|reviewer)" "$f"'
  check "$rel: names no model for a review" \
    '! grep -Eiq "(reviews?|reviewer) (runs? )?on (opus|sonnet|haiku)\\b|\\b(opus|sonnet|haiku) (reviewer|review)" "$f"'
done

check "each agent that the skills name exists" \
  '! grep -rhoE "ticket-workflow:[a-z-]+-(checker|reviewer)" "$plugin/skills" "$plugin/shared" | sort -u |
     while read -r a; do [ -f "$agents/${a#ticket-workflow:}.md" ] || echo "$a"; done | grep -q .'

# --- The grade of the evals --------------------------------------------------------------------

# Each report in evals/grading/<case>/ is a sample answer. The grade of a pass-*.md report must be
# PASS, and the grade of a fail-*.md report must be FAIL. Thus a pattern that accepts a report with a
# missing fault, or that rejects a complete report, fails here, offline.
for f in "$agents_tests"/evals/grading/*/*.md; do
  case_name=$(basename "$(dirname "$f")") file=$(basename "$f")
  if [[ $file == pass-* ]]; then want=PASS; else want=FAIL; fi
  check "grade of $case_name/$file is $want" \
    '[[ $(bash "$agents_tests/evals/grade.sh" "$case_name" "$f") == "$want"* ]]'
done

# A pattern that perl rejects matches nothing. The grade must be an error, never PASS.
sample=$(ls "$agents_tests"/evals/grading/code-faults/pass-*.md | head -n 1)
for kind in required_patterns required_text_patterns forbidden_patterns; do
  jq --arg k "$kind" '.cases |= map(if .name == "code-faults" then .[$k] = ((.[$k] // []) + ["(unclosed"]) else . end)' \
    "$agents_tests/evals/cases.json" > "$work/bad-$kind.json"
  out=$(CASES="$work/bad-$kind.json" bash "$agents_tests/evals/grade.sh" code-faults "$sample" 2> "$work/grade.err"); rc=$?
  check "grade: a pattern in $kind that is not a regular expression is an error, not PASS" \
    '[ $rc -eq 2 ] && [[ $out == ERROR* ]] && grep -q "not a valid regular expression: (unclosed" "$work/grade.err"'
done
check "grade: each pattern of cases.json is a valid regular expression" \
  'jq -r ".cases[] | (.required_patterns // [])[], (.required_text_patterns // [])[], (.forbidden_patterns // [])[]" "$agents_tests/evals/cases.json" |
     perl -ne "chomp; eval { qr/\$_/i; 1 } or exit 1"'

echo
echo "$passed passed, $failed failed"
[ "$failed" -eq 0 ]
