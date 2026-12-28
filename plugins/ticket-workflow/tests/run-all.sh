#!/usr/bin/env bash
# Run every offline test suite of the plugin.
#
#   bash plugins/ticket-workflow/tests/run-all.sh [plugin-root]
#
# A suite is a file named run-tests.sh anywhere under the plugin root. A new suite runs here with no
# change to this script, to the CI workflow or to the README. The evals (run-evals.sh) call a model,
# so they do not run here.
#
# The script runs each suite, even after a failure, and prints one line for each suite at the end.
# It exits 0 when every suite passes, 1 when a suite fails, and 2 when it finds no suite.
#
# The plugin root is the parent of the folder of this script, unless the first argument gives
# another one. The tests of this script use the argument. Each suite finds its files from its own
# folder, so the current folder does not matter.
#
# In GitHub Actions, the output of each suite is a group that the log can fold.
set -uo pipefail

root=${1:-$(cd "$(dirname "$0")/.." && pwd)}
[ -d "$root" ] || { echo "run-all.sh: no folder $root" >&2; exit 2; }
root=$(cd "$root" && pwd)

suites=()
while IFS= read -r f; do suites+=("$f"); done < <(find "$root" -type f -name run-tests.sh | LC_ALL=C sort)
[ ${#suites[@]} -gt 0 ] || { echo "run-all.sh: no run-tests.sh under $root" >&2; exit 2; }

results=()
failed=0
for suite in "${suites[@]}"; do
  rel=${suite#"$root"/}
  if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::group::$rel"; else echo "=== $rel"; fi
  if bash "$suite"; then
    results+=("PASS  $rel")
  else
    results+=("FAIL  $rel")
    failed=$((failed + 1))
  fi
  [ -n "${GITHUB_ACTIONS:-}" ] && echo "::endgroup::"
done

echo
printf '%s\n' "${results[@]}"
echo "$((${#suites[@]} - failed)) of ${#suites[@]} suites passed."
[ "$failed" -eq 0 ] || exit 1
