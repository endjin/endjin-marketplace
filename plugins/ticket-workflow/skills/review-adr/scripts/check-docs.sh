#!/usr/bin/env bash
# Run the mechanical checks on the documentation files that a branch changes.
#
#   check-docs.sh <base-ref>        for example: check-docs.sh origin/main
#
# Run it from the repo root. It reads the documentation profile from the bindings block of
# project.md (the docs.* keys), and checks each changed Markdown file under docs.root. A check
# whose key is empty does not run:
#
#   - always: every relative link resolves, and so does every anchor, in the same file or another;
#   - docs.wiki = yes: the repo-relative path is under docs.wiki_max_path characters (130 when it is
#     empty) and has no spaces, and every
#     heading uses letters, digits, spaces and hyphens only;
#   - docs.sentence_limit: a new doc has no sentence over the limit (docs.sentence_exempt paths are
#     exempt, and an edited file is not checked, so that its older text does not flood the report);
#   - docs.adr_glob: a new ADR has the docs.adr_status line, the docs.adr_sections and a row in the
#     docs.adr_index, and stays near decision level: docs.adr_max_words words and
#     docs.adr_max_code_spans code spans at most;
#   - docs.spelling: the spelling command reports no unknown word.
#
# Each problem is one line: "file:line: ERROR|WARN message". A long sentence is a WARN, because a
# list item or a quoted title can trip the count. An ADR over its size budget is a WARN, because
# size only hints at implementation detail. The script exits 1 when it finds an ERROR.
#
# A link or a heading inside a fenced code block is an example, so no check reads it. A link target
# can hold URL escapes, such as %20 for a space: the script decodes them before it looks for the file.
#
# Needs git and perl. The script uses no `mapfile`, and it guards each expansion of an array that
# can be empty, because both stop a bash before 4.4. It is tested on bash 5 only.
set -uo pipefail

die() { echo "check-docs.sh: $*" >&2; exit 2; }
[ $# -eq 1 ] || die "usage: check-docs.sh <base-ref>"
base=$1
git rev-parse --verify --quiet "$base" > /dev/null || die "unknown ref '$base'"

BINDINGS_CALLER=check-docs.sh
# shellcheck source=../../../shared/scripts/bindings.sh
. "$(cd "$(dirname "$0")/../../../shared/scripts" && pwd)/bindings.sh"

root=$(binding docs.root) || exit 2
exclude=$(binding docs.exclude) || exit 2
wiki=$(binding docs.wiki) || exit 2
max_path=$(binding docs.wiki_max_path) || exit 2
adr_glob=$(binding docs.adr_glob) || exit 2
adr_status=$(binding docs.adr_status) || exit 2
adr_sections=$(binding docs.adr_sections) || exit 2
adr_index=$(binding docs.adr_index) || exit 2
max_words=$(binding docs.adr_max_words) || exit 2
max_spans=$(binding docs.adr_max_code_spans) || exit 2
sentence_limit=$(binding docs.sentence_limit) || exit 2
sentence_exempt=$(binding docs.sentence_exempt) || exit 2
spelling=$(binding docs.spelling) || exit 2

root=${root%/}
if [ -n "$root" ]; then spec="$root/*.md"; where=" under $root/"; else spec="*.md"; where=""; fi

# Prints each item of a comma-separated list, trimmed, one per line.
items() { printf '%s' "$1" | tr ',' '\n' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' | grep -v '^$'; }
# Succeeds when the path starts with one of the prefixes of a comma-separated list.
under() { local p; while IFS= read -r p; do [[ $1 == "$p"* ]] && return 0; done < <(items "$2"); return 1; }
# Adds thousands separators: 3500 becomes 3,500.
commas() { printf '%s' "$1" | sed -e ':a' -e 's/\([0-9]\)\([0-9]\{3\}\)\($\|,\)/\1,\2\3/' -e 'ta'; }

files=()
while IFS= read -r f; do
  [ -n "$exclude" ] && under "$f" "$exclude" && continue
  files+=("$f")
done < <(git diff --name-only --diff-filter=AMR "$base...HEAD" -- "$spec")
[ ${#files[@]} -gt 0 ] || { echo "No changed Markdown files$where."; exit 0; }
# A new ADR gets the ADR checks only when it is in the checked files: under the root, and not excluded.
added=()
if [ -n "$adr_glob" ]; then
  while IFS= read -r f; do
    printf "%s\n" "${files[@]}" | grep -qxF "$f" && added+=("$f")
  done < <(git diff --name-only --diff-filter=A "$base...HEAD" -- "$adr_glob")
fi
# No mapfile, and no expansion of an empty array without a guard: bash 3.2 has neither.
added_any=()
while IFS= read -r f; do added_any+=("$f"); done < <(git diff --name-only --diff-filter=A "$base...HEAD" -- "$spec")

errors=0
report() { echo "$1: $2 $3"; [ "$2" = "ERROR" ] && errors=$((errors + 1)); }

# Print the anchors of a Markdown file, one per line. On a wiki, the anchor keeps the punctuation of
# the heading: lower case, and spaces become hyphens. Elsewhere, the GitHub rule also removes the
# punctuation.
anchors() {
  WIKI=$wiki perl -ne 'next if /^```/.../^```/; if (/^#+\s+(.*?)\s*$/) { $h = lc $1; if ($ENV{WIKI} eq "yes") { $h =~ s/\s+/-/g } else { $h =~ s/[^\w\- ]//g; $h =~ s/ /-/g } print "$h\n" }' "$1"
}

for f in "${files[@]}"; do
  if [ "$wiki" = "yes" ]; then
    [ ${#f} -lt "${max_path:-130}" ] || report "$f" ERROR "path is ${#f} characters; keep it under ${max_path:-130}"
    case $f in *" "*) report "$f" ERROR "path contains a space" ;; esac

    # Headings: letters, digits, spaces and hyphens only.
    while IFS=: read -r n h; do
      report "$f:$n" ERROR "heading has punctuation: $h"
    done < <(perl -ne 'next if /^```/.../^```/; print "$.:$_" if /^#+\s/ && !/^#+\s+[A-Za-z0-9 -]+\s*$/' "$f")
  fi

  # Links and anchors.
  dir=$(dirname "$f")
  while IFS=$'\t' read -r n target; do
    path=${target%%#*}
    anchor=""; [[ $target == *"#"* ]] && anchor=${target#*#}
    # Decode the URL escapes of the path: design%20note.md is the file "design note.md".
    case $path in *%[0-9A-Fa-f][0-9A-Fa-f]*) path=$(perl -e '$_ = shift; s/%([0-9A-Fa-f]{2})/chr(hex($1))/ge; print' "$path") ;; esac
    if [ -z "$path" ]; then dest=$f; else dest="$dir/$path"; fi
    if [ ! -e "$dest" ]; then report "$f:$n" ERROR "link target not found: $target"; continue; fi
    if [ -n "$anchor" ] && [[ $dest == *.md ]] && ! anchors "$dest" | grep -qxF "$anchor"; then
      report "$f:$n" ERROR "anchor not found: $target"
    fi
  done < <(perl -ne 'next if /^```/.../^```/; while (/\]\(([^)\s]+)\)/g) { $t = $1; next if $t =~ m{^(https?:|mailto:)}; print "$.\t$t\n" }' "$f")

  # Sentence length, for new docs only.
  if [ -n "$sentence_limit" ] && ! { [ -n "$sentence_exempt" ] && under "$f" "$sentence_exempt"; } &&
    printf '%s\n' ${added_any[@]+"${added_any[@]}"} | grep -qxF "$f"; then
    LIMIT=$sentence_limit perl -e '
      local $/; my $text = <>; my $line = 1; my @out;
      $text =~ s/^```.*?^```//gms;
      for my $block (split /\n(?=\s*(?:[-*]|\d+\.)\s)|\n\s*\n/, $text) {
        next if $block =~ /^\s*(\||#|<!--)/;
        (my $flat = $block) =~ s/\[([^\]]*)\]\([^)]*\)/$1/g;
        $flat =~ s/\s+/ /g; $flat =~ s/^\s*(?:[-*]|\d+\.)\s+//;
        for my $s (split /(?<=[.?!])\s+(?=[A-Z*`(])/, $flat) {
          my @w = split /\s+/, $s;
          push @out, scalar(@w) . " words: " . substr($s, 0, 90) if @w > $ENV{LIMIT};
        }
      }
      print "$_\n" for @out;' "$f" | while read -r msg; do report "$f" WARN "sentence over $sentence_limit words ($msg)"; done
  fi
done

# A new ADR: the status line, the sections, a row in the index, and its size.
for f in ${added[@]+"${added[@]}"}; do
  if [ -n "$adr_status" ]; then
    awk -v s="$adr_status" 'index($0, s) == 1 { found = 1 } END { exit !found }' "$f" || report "$f" ERROR "no $adr_status line"
  fi
  while IFS= read -r s; do
    grep -qxF "## $s" "$f" || report "$f" ERROR "missing section: ## $s"
  done < <(items "$adr_sections")
  if [ -n "$adr_index" ]; then
    # The row links to the ADR with a path relative to the folder of the index.
    rel=$(perl -MFile::Spec -e 'print File::Spec->abs2rel($ARGV[0], $ARGV[1])' "$f" "$(dirname "$adr_index")")
    grep -qF -e "($rel)" -e "(./$rel)" "$adr_index" || report "$f" ERROR "no row in $adr_index"
  fi

  # Size. The budget comes from the level of detail of the project. Code blocks do not count.
  read -r words spans < <(perl -ne 'next if /^```/.../^```/; $w += () = /\S+/g; $c += () = /`[^`]+`/g; END { print $w+0, " ", $c+0, "\n" }' "$f")
  if [ -n "$max_words" ] && [ "$words" -gt "$max_words" ]; then
    report "$f" WARN "ADR has $words words; the budget is about $(commas "$max_words"), so look for implementation detail"
  fi
  if [ -n "$max_spans" ] && [ "$spans" -gt "$max_spans" ]; then
    report "$f" WARN "ADR has $spans code spans; API names and settings usually belong in the implementing story"
  fi
done

# Spelling.
if [ -n "$spelling" ]; then
  if command -v "${spelling%% *}" > /dev/null; then
    # bash parses the binding, so that quotes in it keep an argument together. The file names follow.
    spell_err=$(mktemp)
    spell_out=$(bash -c "$spelling \"\$@\"" check-docs.sh "${files[@]}" 2> "$spell_err")
    status=$?
    found=0
    while read -r line; do
      [ -n "$line" ] || continue
      report "${line%% - *}" ERROR "${line#* - }"
      found=1
    done <<< "$spell_out"
    # A spelling command exits non-zero when it finds a word. With no finding, the command failed.
    if [ "$status" -ne 0 ] && [ "$found" -eq 0 ]; then
      report docs.spelling ERROR "the spelling command failed with exit code $status: $(head -n 1 "$spell_err")"
    fi
    rm -f "$spell_err"
  else
    echo "check-docs.sh: ${spelling%% *} not found; spelling not checked" >&2
  fi
fi

echo "Checked ${#files[@]} file(s): $errors error(s)."
[ $errors -eq 0 ]
