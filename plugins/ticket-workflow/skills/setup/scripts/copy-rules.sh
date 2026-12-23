#!/usr/bin/env bash
# Copies the scoped writing rules of the plugin into .claude/rules/ticket-workflow/ of the repo, and
# reports each copy that is behind its source or that a person edited.
#
#   copy-rules.sh status            One line for each rule: `<rule><TAB><state><TAB><detail>`.
#   copy-rules.sh diff <rule>       The difference between the copy and a new copy, as `diff -u`.
#   copy-rules.sh write <rule>      Write a copy that is missing. Refuses to change a copy that exists.
#   copy-rules.sh replace <rule>    Replace a copy that exists. Run it only when the user agrees.
#
# The rules, the binding that selects each one, and the binding of its `paths:`:
#
#   writing-docs        rules/writing-docs.md          always, unless writing.docs_register is set   docs.root
#   writing-adrs        rules/writing-adrs.md          docs.adr_glob is set                          docs.adr_glob
#   platform-ado-wiki   shared/platform-ado-wiki.md    docs.wiki is yes                              docs.root
#
# `paths:` of a docs.root binding is `<root>/**`. With no docs.root, it is `**/*.md`.
#
# Each copy starts with frontmatter. Claude Code reads only `paths:` from a rule, and ignores the other
# fields. The other fields mark the copy:
#   ticket-workflow-source          the path of the source in the plugin;
#   ticket-workflow-source-sha256   the SHA-256 of the source when the copy was written;
#   ticket-workflow-copy-sha256     the SHA-256 of the copy, without this line, when it was written.
# The marks use a hash of the source, not the plugin version, because the plugin can have no version.
#
# The states:
#   missing          the repo needs the rule, and has no copy;
#   current          the copy is the same as a new copy;
#   source-changed   the source in the plugin changed since the copy was written;
#   paths-changed    the bindings give other `paths:`;
#   edited           a person changed the copy;
#   not-needed       the copy exists, but the bindings no longer select the rule;
#   not-ours         a file of the same name exists, with no mark of this script;
#   skipped          the bindings do not select the rule, and there is no copy.
# A copy can have more than one state, separated by commas, such as `edited,source-changed`.
#
# The script reads the bindings with shared/scripts/bindings.sh, and works in the repo of the current
# directory. Exit status: 0 on success, 1 when write refuses, 2 on an error.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)
BINDINGS_CALLER=copy-rules.sh
# shellcheck source=../../../shared/scripts/bindings.sh
. "$root/shared/scripts/bindings.sh"

die() { echo "copy-rules.sh: $*" >&2; exit 2; }

repo=$(git rev-parse --show-toplevel 2> /dev/null) || repo=${CLAUDE_PROJECT_DIR:-$PWD}
dest="$repo/.claude/rules/ticket-workflow"
[ -f "$(bindings_file)" ] || die "the bindings file is missing: $(bindings_file)"

sha256() {
  if command -v sha256sum > /dev/null; then sha256sum | cut -d ' ' -f 1; else shasum -a 256 | cut -d ' ' -f 1; fi
}

rules="writing-docs writing-adrs platform-ado-wiki"

source_of() {
  case $1 in
    writing-docs) echo rules/writing-docs.md ;;
    writing-adrs) echo rules/writing-adrs.md ;;
    platform-ado-wiki) echo shared/platform-ado-wiki.md ;;
    *) die "unknown rule: $1. The rules are: $rules" ;;
  esac
}

# Prints the reason when the bindings do not select the rule, and nothing when they do.
not_selected() {
  case $1 in
    writing-docs) [ -z "$(binding writing.docs_register)" ] || echo "writing.docs_register gives the register of the repo" ;;
    writing-adrs) [ -n "$(binding docs.adr_glob)" ] || echo "docs.adr_glob is none" ;;
    platform-ado-wiki) [ "$(binding docs.wiki)" = yes ] || echo "docs.wiki is not yes" ;;
  esac
}

# Prints the `paths:` patterns of the rule, one on each line.
paths_of() {
  local value
  case $1 in
    writing-adrs) value=$(binding docs.adr_glob) ;;
    *)
      value=$(binding docs.root)
      value=${value%/}
      if [ -n "$value" ]; then value="$value/**"; else value='**/*.md'; fi
      ;;
  esac
  printf '%s' "$value" | tr ',' '\n' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' | grep -v '^$'
}

# Prints a new copy of the rule.
new_copy() {
  local rule=$1 src body src_sha
  src=$(source_of "$rule")
  src_sha=$(sha256 < "$root/$src")
  body=$(
    echo '---'
    echo 'paths:'
    paths_of "$rule" | while IFS= read -r p; do printf '  - "%s"\n' "$p"; done
    echo "ticket-workflow-source: $src"
    echo "ticket-workflow-source-sha256: $src_sha"
    echo '---'
    echo
    echo '<!-- The ticket-workflow plugin wrote this file from its source, with /ticket-workflow:setup.'
    echo '     Run that command again to update it. It keeps a change that you make, if you want. -->'
    echo
    cat "$root/$src"
  )
  # The copy hash covers the whole copy without its own line, so that it shows any edit.
  local copy_sha
  copy_sha=$(printf '%s\n' "$body" | sha256)
  printf '%s\n' "$body" | awk -v line="ticket-workflow-copy-sha256: $copy_sha" '
    { print }
    !done && /^ticket-workflow-source-sha256:/ { print line; done = 1 }'
}

field() { awk -v k="$2:" '$1 == k { print $2; exit }' "$1"; }

state_of() {
  local rule=$1 file reason src states=""
  file="$dest/$rule.md"
  reason=$(not_selected "$rule")
  if [ ! -f "$file" ]; then
    if [ -n "$reason" ]; then printf 'skipped\t%s\n' "$reason"; else printf 'missing\t%s\n' "${file#"$repo"/}"; fi
    return
  fi
  local recorded_copy recorded_src
  recorded_copy=$(field "$file" ticket-workflow-copy-sha256)
  recorded_src=$(field "$file" ticket-workflow-source-sha256)
  if [ -z "$recorded_copy" ] || [ -z "$recorded_src" ]; then
    printf 'not-ours\t%s has no mark of setup\n' "${file#"$repo"/}"
    return
  fi
  if [ -n "$reason" ]; then printf 'not-needed\t%s\n' "$reason"; return; fi
  src=$(source_of "$rule")
  [ "$(grep -v '^ticket-workflow-copy-sha256:' "$file" | sha256)" = "$recorded_copy" ] || states+=",edited"
  [ "$(sha256 < "$root/$src")" = "$recorded_src" ] || states+=",source-changed"
  local want have
  want=$(paths_of "$rule")
  have=$(awk '/^---$/ { n++; next } n == 1 && /^  - / { sub(/^  - "?/, ""); sub(/"$/, ""); print }' "$file")
  [ "$want" = "$have" ] || states+=",paths-changed"
  states=${states#,}
  printf '%s\t%s\n' "${states:-current}" "${file#"$repo"/}"
}

cmd=${1:-}
case $cmd in
  status)
    for rule in $rules; do printf '%s\t%s\n' "$rule" "$(state_of "$rule")"; done
    ;;
  diff)
    rule=${2:-}; source_of "$rule" > /dev/null
    file="$dest/$rule.md"
    [ -f "$file" ] || die "$rule has no copy"
    diff -u --label "copy: ${file#"$repo"/}" --label "new copy" "$file" <(new_copy "$rule") || true
    ;;
  write | replace)
    rule=${2:-}; source_of "$rule" > /dev/null
    file="$dest/$rule.md"
    state=$(state_of "$rule" | cut -f 1)
    case $cmd:$state in
      write:missing) ;;
      write:*) echo "copy-rules.sh: $rule is $state. write changes only a missing copy." >&2; exit 1 ;;
      replace:not-ours | replace:skipped | replace:missing)
        echo "copy-rules.sh: $rule is $state. replace changes only a copy that setup wrote." >&2; exit 1 ;;
    esac
    if [ "$cmd:$state" = replace:not-needed ]; then
      rm "$file"
      echo "removed ${file#"$repo"/}"
    else
      mkdir -p "$dest"
      new_copy "$rule" > "$file"
      echo "wrote ${file#"$repo"/}"
    fi
    ;;
  *)
    die "usage: status | diff <rule> | write <rule> | replace <rule>"
    ;;
esac
