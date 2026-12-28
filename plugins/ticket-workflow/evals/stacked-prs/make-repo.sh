#!/usr/bin/env bash
# Make the scratch repo of a stacked-prs eval case, in the current folder.
#
#   bash make-repo.sh <variant>
#
# The scaffold.sh of each case calls this script. `claude plugin eval --scaffold` runs the scaffold
# in the empty folder of the run. The skill stops in a repo with no bindings file, so the script
# copies the template of the plugin to .claude/ticket-workflow/project.md, then changes it for the
# variant:
#   ado           The template as it is: Azure DevOps, with squash merges.
#   ado-merge     Azure DevOps, with merge commits.
#   github        GitHub, with squash merges. Only invented names.
#   github-merge  GitHub, with merge commits.
#
# The script finds the template from its own folder, so the copy cannot drift from the plugin.
set -euo pipefail

plugin=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
template=$plugin/shared/project-template.md

github=(-e 's/^platform = .*/platform = github/' -e 's/^ado\.\([a-z_]*\) = .*/ado.\1 = none/'
  -e 's/^github.repo = .*/github.repo = example-org\/example-app/' -e 's/^github.roles = .*/github.roles = type/'
  -e 's/^github.iteration = .*/github.iteration = milestone/')

case ${1:-} in
  ado) edits=(-e '') ;;
  ado-merge) edits=(-e 's/^branch.merge_method = .*/branch.merge_method = merge/') ;;
  github) edits=("${github[@]}") ;;
  github-merge) edits=("${github[@]}" -e 's/^branch.merge_method = .*/branch.merge_method = merge/') ;;
  *) echo "make-repo.sh: unknown variant '${1:-}'. Use ado, ado-merge, github or github-merge." >&2; exit 2 ;;
esac

mkdir -p .claude/ticket-workflow
sed "${edits[@]}" "$template" > .claude/ticket-workflow/project.md
git init -q
