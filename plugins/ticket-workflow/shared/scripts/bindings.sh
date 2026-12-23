#!/usr/bin/env bash
# Reads the bindings block of project.md. Source this file; do not run it.
#
#   . "$(dirname "$0")/bindings.sh"
#   org=$(require_binding ado.organisation_url) || exit 2
#   board=$(binding ado.board)
#
# The block is the fenced code block with the info string `bindings` in project.md. Each line is
# `key = value`. A value that is empty or `none` counts as missing.
#
# The file is .claude/ticket-workflow/project.md in the consuming repo: at the top of the git work tree
# of the current directory, or else under CLAUDE_PROJECT_DIR, or else under the current directory. The
# plugin holds no bindings, because an update replaces its folder. Set TICKET_WORKFLOW_BINDINGS to the
# path of another file, for example in a test.

BINDINGS_PATH=.claude/ticket-workflow/project.md

bindings_file() {
  if [[ -n ${TICKET_WORKFLOW_BINDINGS:-} ]]; then
    printf '%s\n' "$TICKET_WORKFLOW_BINDINGS"
    return
  fi
  local top
  top=$(git rev-parse --show-toplevel 2> /dev/null) || top=${CLAUDE_PROJECT_DIR:-$PWD}
  printf '%s/%s\n' "$top" "$BINDINGS_PATH"
}

# The template of the bindings file, in the plugin.
bindings_template() { printf '%s\n' "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/project-template.md"; }

# The name of the script that reports an error.
bindings_caller() { basename "${BINDINGS_CALLER:-$0}"; }

# Prints the value of one key, or nothing when the key is missing, empty or `none`.
binding() {
  local file
  file=$(bindings_file)
  if [[ ! -f $file ]]; then
    echo "$(bindings_caller): the bindings file is missing: $file" >&2
    echo "Run /ticket-workflow:setup to write it, or copy $(bindings_template) to that path and replace each example value. Commit the file." >&2
    return 2
  fi
  awk -v key="$1" '
    { sub(/\r$/, "") }
    /^```bindings[[:space:]]*$/ { inside = 1; next }
    inside && /^```/ { exit }
    inside {
      i = index($0, "=")
      if (i == 0) next
      k = substr($0, 1, i - 1); v = substr($0, i + 1)
      gsub(/^[ \t]+|[ \t]+$/, "", k); gsub(/^[ \t]+|[ \t]+$/, "", v)
      if (k == key) { if (v != "none") print v; exit }
    }' "$file"
}

# Prints the value of one key. Fails with a message that names the key when the value is missing.
require_binding() {
  local value
  value=$(binding "$1") || return 2
  if [[ -z $value ]]; then
    echo "$(bindings_caller): the binding '$1' is missing. Add it to the bindings block of $(bindings_file)." >&2
    return 2
  fi
  printf '%s\n' "$value"
}

# Prints the items of a comma-separated binding as a JSON array of strings.
binding_list_json() {
  printf '%s' "$1" | jq -R -c 'split(",") | map(gsub("^\\s+|\\s+$"; "")) | map(select(. != ""))'
}
