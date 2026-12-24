#!/usr/bin/env bash
# Reads and writes the bindings of a bindings file. The setup skill uses it to write
# .claude/ticket-workflow/project.md from the template, and to change a file that exists.
#
# A binding is one of two kinds:
#   - a key of the fenced block with the info string `bindings`: `key = value`;
#   - a row of a table whose header is `| Binding | Value |`: `| Name | value |`.
#
# A values file has one line for each binding: `key = value` for a key, and `row:Name = value` for a
# row. A line that starts with `#` is a comment. The value `default` keeps the value of the base file.
#
#   render-bindings.sh names <file>               Print the name of each binding: `key:<key>` or `row:<Name>`.
#   render-bindings.sh values <file>              Print the bindings of the file as a values file.
#   render-bindings.sh render <base> <values>     Print the base file with the values put in.
#   render-bindings.sh render --complete <base> <values>
#                                                 The same, and fail when the values do not give each
#                                                 binding of the base file.
#   render-bindings.sh compare <file> <values>    Print one line for each binding of the values:
#                                                 `same`, `changed` or `new`, a tab, the name, a tab,
#                                                 the value of the file, a tab, the new value. A
#                                                 value `default` gives no line.
#   render-bindings.sh merge <values>...          Print one values file from several. For a binding
#                                                 in more than one file, the last file wins.
#   render-bindings.sh upgrade <file> <values>    Print the template of the plugin, with the values of
#                                                 the defaults, then of the file, then of <values>.
#                                                 It drops each binding of the file that the template
#                                                 does not have, and names it on stderr. It keeps no
#                                                 other text of the file.
#
# render removes each part of the base between `<!-- template-only -->` and
# `<!-- /template-only -->`. It adds each key of the values that the block does not have at the end of
# the block. It fails, and names the binding, for a row that the base file does not have, for a key
# that neither the base file nor the template of the plugin has, and for a value that has a `|`.
#
# Exit status: 0 on success, 2 on an error.
set -euo pipefail

die() { echo "render-bindings.sh: $*" >&2; exit 2; }

template="$(cd "$(dirname "$0")/../../.." && pwd)/shared/project-template.md"

# The awk program that finds the bindings of a file. It prints `key<TAB>name<TAB>value` or
# `row<TAB>name<TAB>value` for each binding.
read_bindings() {
  awk '
    { sub(/\r$/, "") }
    /^```bindings[[:space:]]*$/ { block = 1; next }
    block && /^```/ { block = 0; next }
    block {
      i = index($0, "="); if (i == 0) next
      k = substr($0, 1, i - 1); v = substr($0, i + 1)
      gsub(/^[ \t]+|[ \t]+$/, "", k); gsub(/^[ \t]+|[ \t]+$/, "", v)
      print "key\t" k "\t" v; next
    }
    /^\|[ \t]*Binding[ \t]*\|[ \t]*Value[ \t]*\|[ \t]*$/ { table = 1; next }
    table && /^\|[ \t]*-+/ { next }
    table && /^\|/ {
      line = $0; sub(/^\|[ \t]*/, "", line); sub(/[ \t]*\|[ \t]*$/, "", line)
      i = index(line, "|"); if (i == 0) next
      n = substr(line, 1, i - 1); v = substr(line, i + 1)
      gsub(/^[ \t]+|[ \t]+$/, "", n); gsub(/^[ \t]+|[ \t]+$/, "", v)
      gsub(/\*\*|`/, "", n)
      print "row\t" n "\t" v; next
    }
    table { table = 0 }
  ' "$1"
}

# Prints the values file as `kind<TAB>name<TAB>value` lines.
read_values() {
  awk '
    { sub(/\r$/, "") }
    /^[ \t]*(#|$)/ { next }
    {
      i = index($0, "="); if (i == 0) { print "bad\t" $0 "\t"; next }
      n = substr($0, 1, i - 1); v = substr($0, i + 1)
      gsub(/^[ \t]+|[ \t]+$/, "", n); gsub(/^[ \t]+|[ \t]+$/, "", v)
      if (n ~ /^row:/) { sub(/^row:[ \t]*/, "", n); print "row\t" n "\t" v }
      else print "key\t" n "\t" v
    }' "$1"
}

cmd=${1:-}; shift || true
case $cmd in
  names)
    [ $# -eq 1 ] && [ -f "$1" ] || die "usage: names <file>"
    read_bindings "$1" | awk -F '\t' '{ print $1 ":" $2 }'
    ;;
  values)
    [ $# -eq 1 ] && [ -f "$1" ] || die "usage: values <file>"
    read_bindings "$1" | awk -F '\t' '{ if ($1 == "row") print "row:" $2 " = " $3; else print $2 " = " $3 }'
    ;;
  compare)
    [ $# -eq 2 ] && [ -f "$1" ] && [ -f "$2" ] || die "usage: compare <file> <values>"
    awk -F '\t' '
      function norm(x) { return (x == "" || tolower(x) ~ /^none\.?$/) ? "none" : x }
      FILENAME == ARGV[1] { have[$1 FS $2] = $3; next }
      {
        id = $1 FS $2; name = ($1 == "row" ? "row:" : "") $2
        if ($3 == "default") next
        if (!(id in have)) { print "new\t" name "\t\t" $3; next }
        old = norm(have[id]); new = norm($3)
        print (old == new ? "same" : "changed") "\t" name "\t" have[id] "\t" $3
      }' <(read_bindings "$1") <(read_values "$2")
    ;;
  render)
    complete=no
    if [ "${1:-}" = --complete ]; then complete=yes; shift; fi
    [ $# -eq 2 ] && [ -f "$1" ] && [ -f "$2" ] || die "usage: render [--complete] <base> <values>"
    base=$1 values=$2
    errors=$(read_values "$values" | awk -F '\t' '
      $1 == "bad" { print "a values line has no `=`: " $2 }
      $3 ~ /\|/ { print "the value of " $2 " has a `|`" }')
    [ -z "$errors" ] || die "$errors"
    # Each row of the values must be a row of the base.
    missing=$(awk -F '\t' 'FILENAME == ARGV[1] { have[$1 FS $2] = 1; next } $1 == "row" && !(($1 FS $2) in have) { print "the base file has no row " $2 }' \
      <(read_bindings "$base") <(read_values "$values"))
    [ -z "$missing" ] || die "$missing"
    # Each key of the values must be a key of the base or of the template of the plugin.
    missing=$(awk -F '\t' 'FILENAME == ARGV[1] { have[$1 FS $2] = 1; next } $1 == "key" && !(($1 FS $2) in have) { print "neither the base file nor the template has the key " $2 }' \
      <(read_bindings "$base"; read_bindings "$template") <(read_values "$values"))
    [ -z "$missing" ] || die "$missing"
    if [ $complete = yes ]; then
      missing=$(awk -F '\t' 'FILENAME == ARGV[1] { give[$1 FS $2] = 1; next } !(($1 FS $2) in give) { print "no value for " ($1 == "row" ? "row:" : "") $2 }' \
        <(read_values "$values") <(read_bindings "$base"))
      [ -z "$missing" ] || die "$missing"
    fi
    awk -F '\t' '
      FILENAME == ARGV[1] { if (!(($1 FS $2) in val)) order[++count] = $1 FS $2; val[$1 FS $2] = $3; next }
      function put(kind, name, old,    id, v) {
        id = kind FS name
        if (!(id in val)) return old
        used[id] = 1
        v = val[id]
        if (v == "default") return old
        return v
      }
      { sub(/\r$/, "") }
      /^<!-- template-only -->[ \t]*$/ { skip = 1; next }
      /^<!-- \/template-only -->[ \t]*$/ { skip = 0; dropblank = 1; next }
      skip { next }
      dropblank { dropblank = 0; if ($0 == "") next }
      /^```bindings[[:space:]]*$/ { block = 1; print; next }
      block && /^```/ {
        for (j = 1; j <= count; j++) {
          split(order[j], p, FS)
          if (p[1] == "key" && !(order[j] in used) && val[order[j]] != "default") {
            v = val[order[j]]; if (v == "") v = "none"
            print p[2] " = " v
          }
        }
        block = 0; print; next
      }
      block {
        i = index($0, "="); if (i == 0) { print; next }
        k = substr($0, 1, i - 1); v = substr($0, i + 1)
        gsub(/^[ \t]+|[ \t]+$/, "", k); gsub(/^[ \t]+|[ \t]+$/, "", v)
        v = put("key", k, v); if (v == "") v = "none"
        print k " = " v; next
      }
      /^\|[ \t]*Binding[ \t]*\|[ \t]*Value[ \t]*\|[ \t]*$/ { table = 1; print; next }
      table && /^\|[ \t]*-+/ { print; next }
      table && /^\|/ {
        line = $0; sub(/^\|[ \t]*/, "", line); sub(/[ \t]*\|[ \t]*$/, "", line)
        i = index(line, "|"); if (i == 0) { print; next }
        cell = substr(line, 1, i - 1); v = substr(line, i + 1)
        gsub(/^[ \t]+|[ \t]+$/, "", cell); gsub(/^[ \t]+|[ \t]+$/, "", v)
        n = cell; gsub(/\*\*|`/, "", n)
        v = put("row", n, v); if (v == "" || v == "none") v = "None."
        print "| " cell " | " v " |"; next
      }
      table { table = 0 }
      { print }
    ' <(read_values "$values") "$base"
    ;;
  merge)
    [ $# -ge 1 ] || die "usage: merge <values>..."
    for f in "$@"; do [ -f "$f" ] || die "no such file: $f"; done
    awk -F '\t' '
      !(($1 FS $2) in val) { order[++count] = $1 FS $2 }
      { val[$1 FS $2] = $3 }
      END { for (i = 1; i <= count; i++) { split(order[i], p, FS); print (p[1] == "row" ? "row:" : "") p[2] " = " val[order[i]] } }
    ' <(for f in "$@"; do read_values "$f"; done)
    ;;
  upgrade)
    [ $# -eq 2 ] && [ -f "$1" ] && [ -f "$2" ] || die "usage: upgrade <file> <values>"
    defaults="$(cd "$(dirname "$0")/.." && pwd)/defaults.values"
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    "$0" names "$template" > "$tmp/names"
    "$0" values "$1" > "$tmp/old"
    while IFS= read -r line; do
      n=${line%% = *}
      case $n in row:*) id="row:${n#row:}" ;; *) id="key:$n" ;; esac
      if grep -qxF -- "$id" "$tmp/names"; then printf '%s\n' "$line"; else echo "render-bindings.sh: the template has no $n, so the new file drops it" >&2; fi
    done < "$tmp/old" > "$tmp/kept"
    "$0" merge "$defaults" "$tmp/kept" "$2" > "$tmp/values"
    "$0" render --complete "$template" "$tmp/values"
    ;;
  *)
    die "usage: names|values|render|compare|merge ... (see the header of this script)"
    ;;
esac
