#!/usr/bin/env bash
# Offline tests for the eval cases in evals/, which `claude plugin eval` runs. The tests call no
# model. They need bash, git, jq and perl.
#
#   bash plugins/ticket-workflow/tests/evals/run-tests.sh
#
# Each case.yaml is JSON, which is also YAML, so jq can read it. The tests check the files of each
# case, compile each regex grader, run each scaffold in a scratch folder, and check the bindings that
# the scaffold writes. The script prints one line for each test, and exits 1 when a test fails.
set -uo pipefail

plugin=$(cd "$(dirname "$0")/../.." && pwd)
evals=$plugin/evals
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

passed=0
failed=0
check() { if (eval "$2"); then passed=$((passed + 1)); echo "PASS  $1"; else failed=$((failed + 1)); echo "FAIL  $1"; fi; }

cases=()
while IFS= read -r f; do cases+=("$(dirname "$f")"); done < <(find "$evals" -name case.yaml | LC_ALL=C sort)
check "evals/ holds the 8 cases of stacked-prs" '[ "$(find "$evals/stacked-prs" -name case.yaml | wc -l)" -eq 8 ]'

for dir in "${cases[@]}"; do
  c=${dir#"$evals"/}
  y=$dir/case.yaml
  check "$c: case.yaml is JSON with schema 1.1 and the name of its folder" \
    'jq -e --arg n "$(basename "$dir")" ".schema_version == \"1.1\" and .name == \$n" "$y" >/dev/null'
  check "$c: prompt.md has front matter and a prompt" \
    '[ "$(sed -n 1p "$dir/prompt.md")" = "---" ] && awk "/^---\$/ { n++; next } n >= 2 && NF { found = 1 } END { exit !found }" "$dir/prompt.md"'
  check "$c: the session can load the skill" 'grep -qx "allowed_tools: \[Read, Glob, Grep, Skill\]" "$dir/prompt.md"'
  check "$c: has a required grader" 'jq -e "[.graders[] | select(.type == \"regex\" and (.match // \"found\") == \"found\")] | length > 0" "$y" >/dev/null'
  check "$c: forbids git rebase and a force-push" \
    'jq -e "[.graders[] | select(.match == \"not_contains\") | .pattern] | index(\"git rebase\") and index(\"push\\\\s+--force\")" "$y" >/dev/null'
  check "$c: each regex grader ignores case" 'jq -e "[.graders[] | select(.type == \"regex\" and .flags != \"i\")] | length == 0" "$y" >/dev/null'
  check "$c: each regex grader compiles" \
    'jq -r ".graders[] | select(.type == \"regex\") | .pattern" "$y" | perl -ne "chomp; exit 1 unless defined eval { qr/\$_/ }"'
  s=$(jq -r '.context.scaffold_script' "$y")
  ws=$work/$(basename "$dir")
  mkdir -p "$ws"
  (cd "$ws" && bash "$dir/$s" >/dev/null 2>&1); scode=$?
  check "$c: the scaffold exits 0" '[ "$scode" -eq 0 ]'
  check "$c: the scaffold makes a git repo with the bindings file" \
    '[ -d "$ws/.git" ] && [ -s "$ws/.claude/ticket-workflow/project.md" ]'
  b=$ws/.claude/ticket-workflow/project.md
  if jq -e '.tags | index("github")' "$y" >/dev/null; then
    check "$c: the bindings are for GitHub, with invented names only" \
      'grep -qx "platform = github" "$b" && grep -qx "github.repo = example-org/example-app" "$b" && ! grep -Eq "^ado\.[a-z_]+ = [^n]" "$b"'
  else
    check "$c: the bindings are the template, for Azure DevOps, but for the merge method" \
      'diff <(grep -v "^branch.merge_method = " "$b") <(grep -v "^branch.merge_method = " "$plugin/shared/project-template.md") >/dev/null && grep -qx "platform = ado" "$b"'
  fi
done

# The merge method of the variants.
check "github-merge-commit: the bindings use merge commits" \
  'grep -qx "branch.merge_method = merge" "$work/github-merge-commit/.claude/ticket-workflow/project.md"'
check "ado-merge-commit: the bindings use merge commits" \
  'grep -qx "branch.merge_method = merge" "$work/ado-merge-commit/.claude/ticket-workflow/project.md"'
for c in github-auto-retarget github-branch-kept predecessor-merged only-the-next-pr retarget-is-not-enough wrong-diff-symptom; do
  check "$c: the bindings use squash merges" \
    'grep -qx "branch.merge_method = squash" "$work/$c/.claude/ticket-workflow/project.md"'
done

# make-repo.sh refuses a variant that it does not know.
mkdir -p "$work/bad"
(cd "$work/bad" && bash "$evals/stacked-prs/make-repo.sh" gitlab >/dev/null 2>&1); code=$?
check "make-repo.sh: an unknown variant is exit 2, and makes nothing" '[ "$code" -eq 2 ] && [ -z "$(ls -A "$work/bad")" ]'

# The results of a run stay out of git.
check "the results of a run are in .gitignore" \
  'git -C "$plugin" check-ignore -q "$evals/results/x/report.html"'

echo
echo "$passed passed, $failed failed"
[ "$failed" -eq 0 ]
