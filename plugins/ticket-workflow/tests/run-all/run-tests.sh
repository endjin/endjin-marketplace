#!/usr/bin/env bash
# Tests for tests/run-all.sh. Each test gives run-all.sh a scratch plugin root with stub suites, so
# that this suite never runs the real suites a second time. They need bash, and no network.
#
#   bash plugins/ticket-workflow/tests/run-all/run-tests.sh
#
# The script prints one line for each test, and exits 1 when a test fails.
set -uo pipefail

run_all=$(cd "$(dirname "$0")/.." && pwd)/run-all.sh
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

passed=0
failed=0
check() { if eval "$2"; then passed=$((passed + 1)); echo "PASS  $1"; else failed=$((failed + 1)); echo "FAIL  $1"; fi; }

# suite <root> <path> <exit code>: a stub suite that records its run, then exits with the code.
suite() {
  mkdir -p "$1/$(dirname "$2")"
  printf '#!/usr/bin/env bash\necho ran >> "%s/ran"\nexit %s\n' "$1" "$3" > "$1/$2"
}

# The suites pass.
r=$work/pass
suite "$r" a/tests/run-tests.sh 0
suite "$r" b/scripts/tests/run-tests.sh 0
suite "$r" b/scripts/tests/run-evals.sh 1
out=$(cd / && bash "$run_all" "$r" 2>&1); code=$?
check "all suites pass: exit 0" '[ "$code" -eq 0 ]'
check "all suites pass: runs each run-tests.sh" '[ "$(wc -l < "$r/ran")" -eq 2 ]'
check "all suites pass: does not run an eval" '! grep -q "run-evals" <<<"$out"'
check "all suites pass: the summary counts the suites" 'grep -qx "2 of 2 suites passed." <<<"$out"'
check "all suites pass: a line for each suite" \
  'grep -qx "PASS  a/tests/run-tests.sh" <<<"$out" && grep -qx "PASS  b/scripts/tests/run-tests.sh" <<<"$out"'

# A suite fails. The suites after it still run.
r=$work/fail
suite "$r" a/tests/run-tests.sh 1
suite "$r" b/tests/run-tests.sh 0
out=$(bash "$run_all" "$r" 2>&1); code=$?
check "a suite fails: exit 1" '[ "$code" -eq 1 ]'
check "a suite fails: the next suite still runs" '[ "$(wc -l < "$r/ran")" -eq 2 ]'
check "a suite fails: the summary names it" \
  'grep -qx "FAIL  a/tests/run-tests.sh" <<<"$out" && grep -qx "1 of 2 suites passed." <<<"$out"'

# No suite.
mkdir -p "$work/empty"
bash "$run_all" "$work/empty" >/dev/null 2>&1; code=$?
check "no suite: exit 2" '[ "$code" -eq 2 ]'
bash "$run_all" "$work/missing" >/dev/null 2>&1; code=$?
check "no folder: exit 2" '[ "$code" -eq 2 ]'

# GitHub Actions folds the output of each suite.
r=$work/ci
suite "$r" a/tests/run-tests.sh 0
out=$(GITHUB_ACTIONS=true bash "$run_all" "$r" 2>&1)
check "in GitHub Actions: a group for each suite" \
  'grep -qx "::group::a/tests/run-tests.sh" <<<"$out" && grep -qx "::endgroup::" <<<"$out"'

echo
echo "$passed passed, $failed failed"
[ "$failed" -eq 0 ]
