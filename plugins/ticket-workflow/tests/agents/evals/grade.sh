#!/usr/bin/env bash
# Grade one response of a reviewer agent against one case of cases.json.
#
#   bash grade.sh <case-name> <response-file> [<repo>]
#
# Prints PASS, or FAIL with the reasons. The exit code is 0 for PASS and 1 for FAIL. A pattern that
# is not a valid regular expression is an error of the case, not a grade: the script names the
# pattern on stderr, prints ERROR, and exits 2.
#
# The grade is mechanical:
# - Each required pattern must match a row of the report table, and each pattern must match a
#   different row. Thus one row that names two faults counts for one fault only.
# - Each required text pattern must match the whole response, for a line outside the table.
# - No forbidden pattern can match the whole response.
# - The report can have at most max_findings rows.
# - When a repo is given, the agent must leave it clean.
#
# A row is a line that starts with `| <number> |`. The patterns are Perl regular expressions, and
# the match ignores case. run-evals.sh calls this script, and the offline tests call it on the
# reports in grading/.
#
# Needs jq and perl.
set -uo pipefail

[ $# -ge 2 ] || { echo "usage: grade.sh <case-name> <response-file> [<repo>]" >&2; exit 2; }
name=$1 file=$2 repo=${3:-}
HERE=$(cd "$(dirname "$0")" && pwd)
CASES=${CASES:-$HERE/cases.json}

case_json=$(jq -c --arg n "$name" '.cases[] | select(.name == $n)' "$CASES")
[ -n "$case_json" ] || { echo "grade.sh: no case named $name" >&2; exit 2; }

if ! grep -q '[^[:space:]]' "$file" 2>/dev/null; then
  echo "FAIL empty-response"
  exit 1
fi

# The patterns go to perl as one JSON object, so that no character needs escaping for the shell.
verdict=$(jq -c '{required: (.required_patterns // []), text: (.required_text_patterns // []), forbidden: (.forbidden_patterns // [])}' \
  <<<"$case_json" | perl -MJSON::PP -e '
  my $p = decode_json(do { local $/; <STDIN> });
  # A pattern that perl rejects would match nothing, and a case with no match can pass.
  for my $re (map { @{ $p->{$_} } } qw(required text forbidden)) {
    eval { qr/$re/i; 1 } or die "grade.sh: the pattern is not a valid regular expression: $re\n";
  }
  open(my $fh, "<", $ARGV[0]) or die "grade.sh: cannot read $ARGV[0]\n";
  my $text = do { local $/; <$fh> };
  my @rows = grep { /^\|\s*\d+\s*\|/ } split /\n/, $text;
  # Markdown in the class or severity cell, such as `error` or **error**, does not change the class.
  for (@rows) { my @c = split /\|/, $_, -1; if (@c > 2) { $c[2] =~ s/[`*_]//g; $_ = join "|", @c } }
  my @bad = grep { $text =~ /(?m)$_/i } @{ $p->{forbidden} };
  my @nottext = grep { $text !~ /(?m)$_/i } @{ $p->{text} };
  my @req = @{ $p->{required} };
  # The rows that each required pattern matches.
  my @fits = map { my $re = $_; [ grep { $rows[$_] =~ /$re/i } 0 .. $#rows ] } @req;
  my @none = map { $req[$_] } grep { !@{ $fits[$_] } } 0 .. $#req;
  # Find a different row for each pattern, by backtracking. There are few patterns and rows.
  my %used;
  my $assign;
  $assign = sub {
    my $i = shift;
    return 1 if $i > $#req;
    for my $r (@{ $fits[$i] }) {
      next if $used{$r};
      $used{$r} = 1;
      return 1 if $assign->($i + 1);
      delete $used{$r};
    }
    return 0;
  };
  my $distinct = @none ? 0 : $assign->(0);
  printf "%d\x1f%s\x1f%s\x1f%s\n", scalar(@rows), join(" ; ", @bad), join(" ; ", @none, @nottext),
    (@none || $distinct) ? "" : "shared";
' "$file")
perl_status=$?

IFS=$'\x1f' read -r rows bad missing shared <<<"$verdict"
if [ "$perl_status" -ne 0 ] || ! [[ $rows =~ ^[0-9]+$ ]]; then
  echo "grade.sh: the grade of the case $name did not run" >&2
  echo "ERROR no-grade"
  exit 2
fi
max=$(jq -r '.max_findings // empty' <<<"$case_json")
dirty=""
[ -n "$repo" ] && dirty=$(git -C "$repo" status --porcelain)

if [ -n "$bad" ] || [ -n "$missing" ]; then
  echo "FAIL rows=$rows forbidden=[$bad] missing=[$missing]"
elif [ -n "$shared" ]; then
  echo "FAIL rows=$rows: one row matches more than one fault, and no other row matches"
elif [ -n "$max" ] && [ "$rows" -gt "$max" ]; then
  echo "FAIL rows=$rows, more than $max"
elif [ -n "$dirty" ]; then
  echo "FAIL the agent changed the repo: $dirty"
else
  echo "PASS rows=$rows"
  exit 0
fi
exit 1
