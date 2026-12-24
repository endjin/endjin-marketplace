#!/usr/bin/env bash
# Build the override prompt for one headless session of an unattended run from its template.
#
#   TICKET=101 N=2 TOTAL=4 PARENT=100 BASE_BRANCH=feature/100-first-change \
#   ADR_PATH= ADR_TICKET= \
#     build-override.sh plan|implement <output-file>
#
# TICKET, N, TOTAL, PARENT and BASE_BRANCH are required. Set ADR_PATH and
# ADR_TICKET together when the ticket depends on an ADR that an earlier ticket in
# the run wrote. Leave both empty otherwise, and the script removes the ADR
# section from the template.
#
# The script fills the facts of the project from the bindings block of project.md:
#
#   {{DEFAULT_BRANCH}}   branch.default     required
#   {{WORKTREE_FOLDER}}  folders.worktree   optional; "the worktree folder" when empty
#   {{APP_START}}        build.app_start    optional; its section is removed when empty
#   {{APP_STOP}}         build.app_stop     optional; its section is removed when empty
#
# The script exits non-zero, and writes no output file, when an input or a
# required binding is missing, or a placeholder of the template survives the
# substitution. A value can hold {{...}} itself, such as a command with a Go
# template: the script checks the placeholders before it fills the values.
set -euo pipefail

die() { echo "build-override.sh: $*" >&2; exit 2; }

here=$(cd "$(dirname "$0")" && pwd)
BINDINGS_CALLER=build-override.sh
# shellcheck source=bindings.sh
. "$here/bindings.sh"

[ $# -eq 2 ] || die "usage: build-override.sh plan|implement <output-file>"
kind=$1
out=$2
case $kind in plan | implement) ;; *) die "unknown kind '$kind': use plan or implement" ;; esac

template="$(cd "$here/.." && pwd)/overrides-$kind.md"
[ -f "$template" ] || die "template not found: $template"

for var in TICKET N TOTAL PARENT BASE_BRANCH; do
  [ -n "${!var:-}" ] || die "$var is not set"
done
if [ -n "${ADR_PATH:-}" ] && [ -z "${ADR_TICKET:-}" ]; then die "ADR_PATH is set but ADR_TICKET is not"; fi
if [ -z "${ADR_PATH:-}" ] && [ -n "${ADR_TICKET:-}" ]; then die "ADR_TICKET is set but ADR_PATH is not"; fi

default_branch=$(require_binding branch.default) || exit 2
worktree_folder=$(binding folders.worktree) || exit 2
app_start=$(binding build.app_start) || exit 2
app_stop=$(binding build.app_stop) || exit 2
[ -n "$worktree_folder" ] || worktree_folder="the worktree folder"

# Escape the characters that sed treats as special in a replacement: \ | &
esc() { printf '%s' "$1" | sed -e 's/[\\|&]/\\&/g'; }

# keep_block <name> <keep>: keep the section between the <!-- NAME --> markers without the marker
# lines when <keep> is non-empty, and delete the whole section otherwise.
keep_block() {
  local name=$1 keep=$2
  if [ -z "$keep" ]; then
    text=$(printf '%s\n' "$text" | sed "/<!-- $name -->/,/<!-- \\/$name -->/d")
  else
    text=$(printf '%s\n' "$text" | sed "/<!-- \\/\\{0,1\\}$name -->/d")
  fi
}

text=$(cat "$template")
keep_block ADR-BLOCK "${ADR_PATH:-}"
keep_block APP-START-BLOCK "$app_start"
keep_block APP-STOP-BLOCK "$app_stop"

# Check the template before the values go in: a value can hold {{...}} of its own.
known='TICKET|N|TOTAL|PARENT|BASE_BRANCH|ADR_PATH|ADR_TICKET|DEFAULT_BRANCH|WORKTREE_FOLDER|APP_START|APP_STOP'
if left=$(printf '%s\n' "$text" | sed -E "s/\{\{($known)\}\}//g" | grep -n '{{[A-Z_]*}}'); then
  die "placeholders that the script does not fill are in the $kind override:"$'\n'"$left"
fi

text=$(printf '%s\n' "$text" | sed \
  -e "s|{{TICKET}}|$(esc "$TICKET")|g" \
  -e "s|{{N}}|$(esc "$N")|g" \
  -e "s|{{TOTAL}}|$(esc "$TOTAL")|g" \
  -e "s|{{PARENT}}|$(esc "$PARENT")|g" \
  -e "s|{{BASE_BRANCH}}|$(esc "$BASE_BRANCH")|g" \
  -e "s|{{ADR_PATH}}|$(esc "${ADR_PATH:-}")|g" \
  -e "s|{{ADR_TICKET}}|$(esc "${ADR_TICKET:-}")|g" \
  -e "s|{{DEFAULT_BRANCH}}|$(esc "$default_branch")|g" \
  -e "s|{{WORKTREE_FOLDER}}|$(esc "$worktree_folder")|g" \
  -e "s|{{APP_START}}|$(esc "$app_start")|g" \
  -e "s|{{APP_STOP}}|$(esc "$app_stop")|g")

printf '%s\n' "$text" > "$out"
echo "Wrote $out"
