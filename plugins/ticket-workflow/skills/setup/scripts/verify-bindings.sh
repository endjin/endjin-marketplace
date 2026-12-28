#!/usr/bin/env bash
# Verifies the bindings file of the repo. Each binding of the platform gets one read call to the
# platform. Each binding of the repo gets a check of the repo, with no call. It only reads.
#
#   verify-bindings.sh
#
# It reads the file that shared/scripts/bindings.sh finds, and prints one line for each binding that
# it checks:
#
#   ok<TAB><binding><TAB><what the check showed>
#   FAILED<TAB><binding><TAB><call or check><TAB><why>
#   skipped<TAB><binding><TAB><why>
#
# A binding that is not in the list below is text for the skills, such as a review skill or a
# command. The script cannot check it, and does not print it.
#
# The checks of the repo:
#   platform                  The plugin has an adapter for it.
#   branch.default            refs/remotes/origin/<branch> exists. Run `git fetch` first.
#   branch.merge_method       squash, rebase or merge.
#   docs.root                 The folder exists.
#   docs.glossary, docs.adr_index, docs.level_of_detail, writing.sentence_rules,
#   writing.ticket_register, writing.docs_register
#                             The file exists.
#   docs.adr_glob, docs.nfr_glob
#                             The glob is valid. A glob that matches no file yet passes, with a note.
#
# Exit status: 0 when no check fails, 1 when a check fails, 2 on an error.
set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../.." && pwd)
BINDINGS_CALLER=verify-bindings.sh
# shellcheck source=../../../shared/scripts/bindings.sh
. "$root/shared/scripts/bindings.sh"

file=$(bindings_file)
[ -f "$file" ] || { echo "verify-bindings.sh: the bindings file is missing: $file" >&2; exit 2; }
repo=$(git rev-parse --show-toplevel 2> /dev/null) || repo=${CLAUDE_PROJECT_DIR:-$PWD}

values=$(mktemp)
out=$(mktemp)
trap 'rm -f "$values" "$out"' EXIT
bash "$here/render-bindings.sh" values "$file" > "$values" || exit 2

{
  platform=$(binding platform)
  case $platform in
    ado) printf 'ok\tplatform\tthe adapter is shared/platform-ado.md\n' ;;
    github) printf 'ok\tplatform\tthe adapter is shared/platform-github.md\n' ;;
    "") printf 'FAILED\tplatform\tcheck\tthe binding is empty\n' ;;
    *) printf 'FAILED\tplatform\tcheck\tthe plugin has no adapter for %s\n' "$platform" ;;
  esac

  branch=$(binding branch.default)
  if [ -z "$branch" ]; then printf 'FAILED\tbranch.default\tcheck\tthe binding is empty\n'
  elif git -C "$repo" rev-parse --verify --quiet "refs/remotes/origin/$branch" > /dev/null; then
    printf 'ok\tbranch.default\torigin/%s exists\n' "$branch"
  else printf 'FAILED\tbranch.default\tgit rev-parse --verify refs/remotes/origin/%s\tthe remote has no such branch. Run git fetch, and check the name.\n' "$branch"; fi

  method=$(binding branch.merge_method)
  case $method in
    "") ;;
    squash|rebase|merge) printf 'ok\tbranch.merge_method\t%s is a merge method\n' "$method" ;;
    *) printf 'FAILED\tbranch.merge_method\tcheck\t%s is not squash, rebase or merge\n' "$method" ;;
  esac

  root_dir=$(binding docs.root)
  if [ -n "$root_dir" ]; then
    if [ -d "$repo/$root_dir" ]; then printf 'ok\tdocs.root\tthe folder exists\n'
    else printf 'FAILED\tdocs.root\ttest -d %s\tthe folder does not exist\n' "$root_dir"; fi
  fi

  for key in docs.glossary docs.adr_index docs.level_of_detail writing.sentence_rules writing.ticket_register writing.docs_register; do
    value=$(binding "$key")
    [ -n "$value" ] || continue
    case $value in /*) path=$value ;; *) path="$repo/$value" ;; esac
    if [ -f "$path" ]; then printf 'ok\t%s\tthe file exists\n' "$key"
    else printf 'FAILED\t%s\ttest -f %s\tthe file does not exist\n' "$key" "$value"; fi
  done

  for key in docs.adr_glob docs.nfr_glob; do
    value=$(binding "$key")
    [ -n "$value" ] || continue
    count=$(cd "$repo" && compgen -G "$value" | wc -l | tr -d ' ')
    if [ "$count" -gt 0 ]; then printf 'ok\t%s\tthe glob matches %s files\n' "$key" "$count"
    else printf 'ok\t%s\tthe glob matches no file yet\n' "$key"; fi
  done

  case $platform in
    ado)
      if command -v az > /dev/null; then bash "$here/ado/verify.sh" "$values"
      else printf 'skipped\tado.*\tthe Azure CLI is not installed, so no call was made\n'; fi
      ;;
    github)
      if command -v gh > /dev/null; then bash "$here/github/verify.sh" "$values"
      else printf 'skipped\tgithub.*\tthe GitHub CLI is not installed, so no call was made\n'; fi
      ;;
  esac
} | tee "$out"

grep -q '^FAILED' "$out" && exit 1
exit 0
