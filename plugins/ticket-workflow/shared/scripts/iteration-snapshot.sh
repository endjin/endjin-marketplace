#!/usr/bin/env bash
# Reads the work items of an iteration and their pull requests, and prints what changed since the
# last accepted snapshot. An unattended run calls it at each check, so that a check with no change
# costs almost nothing.
#
# Usage:
#   iteration-snapshot.sh changes <run-dir> <iteration-path>
#   iteration-snapshot.sh accept  <run-dir>
#
# `changes` writes <run-dir>/snapshot.next.tsv, and compares it with <run-dir>/snapshot.tsv. It
# prints one line for each difference, or the one line NO CHANGES:
#
#   ADDED    <row>
#   REMOVED  <row>
#   CHANGED  <new row>  <<was>>  <old row>
#
# `accept` makes the next snapshot the accepted one. Call it after the run has acted on every
# printed line, so that a check that stops halfway sees the same lines again.
#
# The rows are tab-separated, and the same on every platform:
#
#   ticket  <id>  <type>  <state>  <board column>  <column done>  <tags>  <parent id>  <rev>  <comment count>  <title>
#   pr      <id>  <status>  <draft>  <source branch>  <target branch>  <vote>  <merge status>  <active threads>  <thread activity>  <build>  <ticket id>
#
# <status> is one of active, completed (merged) or abandoned (closed with no merge).
# <vote> is one of none, approved, waiting or rejected. waiting means that a reviewer finished a
# review and waits for the author. The header of each <platform>/iteration-snapshot.sh says what
# gives each vote on that platform. GitHub has no rejected vote.
# <active threads> is the count of the review threads that are open, or - for a pull request that
# is not active. <thread activity> is the time of the last change in those threads, or -. It
# changes when a person adds a thread, or replies in one, so the row changes too.
# <build> is one of inProgress (a build is queued or running), succeeded, partiallySucceeded,
# failed, canceled or none. With more than one build, a failed build wins over a passed one.
# A pull request belongs to a ticket when its source branch is <prefix>/<id>-..., with a prefix of
# the branch.prefixes binding. A ticket has a row only when its type is in the types.unit_of_work
# or types.sub_item binding.
#
# This script is the entry point for every platform. It reads the `platform` binding, and runs
# <platform>/iteration-snapshot.sh beside it, which prints the rows. The script only reads.

set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
BINDINGS_CALLER=iteration-snapshot.sh
# shellcheck source=bindings.sh
. "$here/bindings.sh"

die() { echo "iteration-snapshot.sh: $*" >&2; exit 2; }

[[ $# -ge 2 ]] || die "usage: iteration-snapshot.sh changes <run-dir> <iteration-path> | accept <run-dir>"
command="$1"
run_dir="$2"
[[ -d "$run_dir" ]] || die "run directory not found: $run_dir"

accepted="$run_dir/snapshot.tsv"
next="$run_dir/snapshot.next.tsv"

if [[ "$command" == "accept" ]]; then
  [[ -f "$next" ]] || die "no snapshot to accept in $run_dir"
  mv "$next" "$accepted"
  exit 0
fi

[[ "$command" == "changes" ]] || die "unknown command '$command'"
[[ $# -eq 3 ]] || die "usage: iteration-snapshot.sh changes <run-dir> <iteration-path>"
iteration="$3"

platform=$(require_binding platform) || exit 2
impl="$here/$platform/iteration-snapshot.sh"
[[ -f "$impl" ]] || die "no implementation for the platform '$platform': $impl not found"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

bash "$impl" "$iteration" > "$tmp/rows.tsv"
sort -t $'\t' -k1,1 -k2,2n "$tmp/rows.tsv" > "$next"

# --- The differences --------------------------------------------------------------------------

old="$accepted"
if [[ ! -f "$old" ]]; then old="$tmp/empty.tsv"; : > "$old"; fi

awk -F'\t' '
  FILENAME == ARGV[1] { before[$1 FS $2] = $0; next }
  {
    key = $1 FS $2
    seen[key] = 1
    if (!(key in before)) print "ADDED\t" $0
    else if (before[key] != $0) print "CHANGED\t" $0 "\t<<was>>\t" before[key]
  }
  END { for (key in before) if (!(key in seen)) print "REMOVED\t" before[key] }
' "$old" "$next" > "$tmp/changes.tsv"

if [[ -s "$tmp/changes.tsv" ]]; then
  cat "$tmp/changes.tsv"
else
  echo "NO CHANGES"
fi
