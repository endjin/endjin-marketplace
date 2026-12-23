#!/usr/bin/env bash
# The SessionStart hook of the plugin. It adds the sentence rules and the ticket register to the
# context of the session, because a plugin cannot load a rule from .claude/rules/.
#
# The hook reads the bindings block of .claude/ticket-workflow/project.md in the project, as
# bindings.sh finds it. It adds nothing when:
#   - the bindings file is missing;
#   - writing.session_rules is not `yes`.
# For each rule, the bound file (writing.sentence_rules, writing.ticket_register) replaces the
# default in rules/ of the plugin. A relative path is relative to the repo root. The hook skips a
# rule that Claude Code loads already: a file in .claude/rules/ of the repo or a subfolder, or a default file whose
# name is in .claude/rules/. It also skips a missing file, and a file that would take the output
# over the limit of one hook output, 10,000 characters. It reports each skipped file on stderr.
#
# The hook always exits 0, so that it never stops a session from starting.
set -uo pipefail

root=${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}
repo=${CLAUDE_PROJECT_DIR:-$PWD}
limit=${SESSION_RULES_LIMIT:-10000}
BINDINGS_CALLER=session-rules.sh
# shellcheck source=../shared/scripts/bindings.sh
. "$root/shared/scripts/bindings.sh" || exit 0

bindings=$(bindings_file)
[ -f "$bindings" ] || exit 0
[ "$(binding writing.session_rules 2> /dev/null)" = "yes" ] || exit 0

note() { echo "session-rules.sh: $*" >&2; }
rules_dir="$repo/.claude/rules"

out="The ticket-workflow plugin adds these writing rules, because writing.session_rules is yes in $bindings."
add() {
  local key=$1 default=$2 path bound
  bound=$(binding "$key" 2> /dev/null)
  if [ -n "$bound" ]; then
    case $bound in /*) path=$bound ;; *) path="$repo/$bound" ;; esac
  else
    path="$root/rules/$default"
    # Claude Code loads the rules of .claude/rules/ and its subfolders.
    if [ -d "$rules_dir" ] && [ -n "$(find "$rules_dir" -name "$default" -print -quit)" ]; then
      note "skipped $default: the repo has it in .claude/rules/"
      return
    fi
  fi
  if [ ! -f "$path" ]; then note "skipped $key: file not found: $path"; return; fi
  local dir
  dir=$(cd "$(dirname "$path")" && pwd -P)
  if [ -d "$rules_dir" ] && [[ "$dir/" == "$(cd "$rules_dir" && pwd -P)/"* ]]; then
    note "skipped $key: Claude Code loads $path already"
    return
  fi
  local text
  text="<!-- $key: $path -->"$'\n'"$(cat "$path")"
  if [ $((${#out} + ${#text} + 2)) -gt "$limit" ]; then
    note "skipped $key: $path would take the output over $limit characters"
    return
  fi
  out+=$'\n\n'"$text"
  added=$((added + 1))
}

added=0
add writing.sentence_rules writing-ste100.md
add writing.ticket_register writing-tickets.md
[ "$added" -gt 0 ] && printf '%s\n' "$out"
exit 0
