#!/usr/bin/env bash
# Runs the steps of the setup skill in the repo of the current directory. The skill runs only this
# script, so that each command is `bash "<this script>" <command>`, with no redirect: the permission
# system then sees no write outside the working directory.
#
# The files of a run are in one folder outside the repo: ${TMPDIR:-/tmp}/ticket-workflow-setup-<id>,
# where <id> comes from the path of the repo. The script finds it again on each command, because the
# shell of the skill keeps no variable from one command to the next. Only the user can read the
# folder, and the script refuses a folder or a link that another user made at that path. Two
# sessions that run the skill in one work tree at the same time share the folder: run one at a time.
#
#   setup-run.sh start                   Start a run: empty the folder. Print `first` or `second`.
#   setup-run.sh detect                  Detect the repo (detect-repo.sh). Print the values.
#   setup-run.sh location <org-url> <project> <repo>
#                                        Give the Azure DevOps location that the remote does not.
#   setup-run.sh location-github <owner/name>
#                                        Give the GitHub repo that the remote does not.
#   setup-run.sh read [team | project]   Read the platform (<platform>/read-platform.sh), and derive
#                                        the bindings (<platform>/derive.sh). Print the calls and
#                                        the values. On Azure DevOps the argument is a team. On
#                                        GitHub it is a Project of the board, as <owner>/<number>.
#   setup-run.sh answer '<line>'...      Record answers, one values line each: `key = value` or
#                                        `row:Name = value`. A later answer wins.
#   setup-run.sh propose                 Print each binding that the run must ask about: a value
#                                        that comes only from defaults.values, and an empty value.
#   setup-run.sh compare                 Second run: print each binding whose value changed, and
#                                        each binding of the template that the file does not have.
#   setup-run.sh render                  Write the new file in the folder, and print it.
#   setup-run.sh diff                    Print the difference between the file and the new file.
#   setup-run.sh write                   Copy the new file to .claude/ticket-workflow/project.md.
#   setup-run.sh verify                  Verify the bindings file (verify-bindings.sh).
#   setup-run.sh rules <command> [rule]  Run copy-rules.sh: status, diff, write or replace.
#   setup-run.sh finish                  Remove the folder.
#
# Exit status: the status of the step. 2 on a usage error.
set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd)
plugin=$(cd "$here/../../.." && pwd)
skill=$(cd "$here/.." && pwd)
template="$plugin/shared/project-template.md"
render="$here/render-bindings.sh"

die() { echo "setup-run.sh: $*" >&2; exit 2; }

top=$(git rev-parse --show-toplevel 2> /dev/null) || die "run it in a git repo"
cd "$top" || exit 2
file="$top/.claude/ticket-workflow/project.md"
if command -v sha256sum > /dev/null; then id=$(printf '%s' "$top" | sha256sum | cut -c 1-12)
else id=$(printf '%s' "$top" | shasum -a 256 | cut -c 1-12); fi
d="${TMPDIR:-/tmp}/ticket-workflow-setup-$id"

# The name of the folder is predictable, so another user of the machine can make it first.
if [ -e "$d" ] || [ -L "$d" ]; then
  { [ -d "$d" ] && [ ! -L "$d" ] && [ -O "$d" ]; } || die "the run folder $d is not a folder of this user. Remove it, or set TMPDIR to a folder of your own."
fi

need() { [ -f "$d/$1" ] || die "run '$2' first"; }
touch_all() { mkdir -p -m 700 "$d"; touch "$d/detected" "$d/derived" "$d/answers"; }

# The value of one binding in a values file.
value() { awk -v k="$2" 'index($0, k " = ") == 1 { v = substr($0, length(k) + 4) } END { print v }' "$1"; }

cmd=${1:-}; [ $# -eq 0 ] || shift
case $cmd in
  start)
    rm -rf "$d"
    touch_all
    if [ -f "$file" ]; then echo second; else echo first; fi
    echo "run folder: $d"
    ;;
  detect)
    touch_all
    bash "$here/detect-repo.sh" > "$d/detected" || exit $?
    cat "$d/detected"
    ;;
  location)
    [ $# -eq 3 ] || die "usage: location <organisation-url> <project> <repo>"
    touch_all
    grep -vE '^(platform|ado\.(organisation_url|project|repo)) = ' "$d/detected" > "$d/detected.new"
    printf 'platform = ado\nado.organisation_url = %s\nado.project = %s\nado.repo = %s\n' "$1" "$2" "$3" >> "$d/detected.new"
    mv "$d/detected.new" "$d/detected"
    cat "$d/detected"
    ;;
  location-github)
    [ $# -eq 1 ] || die "usage: location-github <owner/name>"
    case $1 in */*) ;; *) die "the repo must be <owner>/<name>: $1" ;; esac
    touch_all
    grep -vE '^(platform|github\.repo) = ' "$d/detected" > "$d/detected.new"
    printf 'platform = github\ngithub.repo = %s\n' "$1" >> "$d/detected.new"
    mv "$d/detected.new" "$d/detected"
    cat "$d/detected"
    ;;
  read)
    need detected detect
    # The location: the repo first, then the bindings file of a second run. `platform = unknown`
    # from detect is no location, so the bindings file gives the platform.
    loc() {
      local v; v=$(value "$d/detected" "$1")
      [ "$1" = platform ] && [ "$v" = unknown ] && v=""
      if [ -z "$v" ] && [ -f "$file" ]; then v=$(value <("$render" values "$file") "$1"); fi
      [ "$v" = none ] && v=""
      printf '%s' "$v"
    }
    platform=$(loc platform)
    if [ "$platform" = github ]; then
      gh_repo=$(loc github.repo)
      [ -n "$gh_repo" ] || die "the repo is not known. Run 'location-github' first."
      board=${1:-}
      if [ -z "$board" ] && [ -f "$file" ]; then board=$(value <("$render" values "$file") github.project); [ "$board" = none ] && board=""; fi
      rm -rf "${d:?}/platform"
      bash "$here/github/read-platform.sh" "$gh_repo" "$d/platform" ${board:+"$board"}
      status=$?
      bash "$here/github/derive.sh" "$d/platform" > "$d/derived" || exit $?
      echo
      cat "$d/derived"
      exit $status
    fi
    org=$(loc ado.organisation_url) project=$(loc ado.project) repo=$(loc ado.repo)
    [ -n "$org" ] && [ -n "$project" ] && [ -n "$repo" ] || die "the location is not known. Run 'location' first."
    team=${1:-}
    if [ -z "$team" ] && [ -f "$file" ]; then team=$(value <("$render" values "$file") ado.team); [ "$team" = none ] && team=""; fi
    rm -rf "$d/platform"
    bash "$here/ado/read-platform.sh" "$org" "$project" "$repo" "$d/platform" ${team:+"$team"}
    status=$?
    bash "$here/ado/derive.sh" "$d/platform" > "$d/derived" || exit $?
    echo
    cat "$d/derived"
    exit $status
    ;;
  answer)
    [ $# -ge 1 ] || die "usage: answer '<key = value>'..."
    touch_all
    for line in "$@"; do
      case $line in *' = '*) printf '%s\n' "$line" >> "$d/answers" ;; *) die "an answer has the form 'key = value': $line" ;; esac
    done
    "$render" merge "$d/answers" > "$d/answers.new" && mv "$d/answers.new" "$d/answers"
    cat "$d/answers"
    ;;
  propose)
    touch_all
    "$render" merge "$skill/defaults.values" "$d/detected" "$d/derived" "$d/answers" > "$d/proposed" || exit $?
    "$render" merge "$d/detected" "$d/derived" "$d/answers" > "$d/found" || exit $?
    echo "# Each binding that the run must ask about, with the proposal."
    while IFS= read -r line; do
      n=${line%% = *} v=${line#* = }
      [ "$v" = default ] && continue
      if ! grep -q "^$(printf '%s' "$n" | sed 's/[][\.*^$/]/\\&/g') = " "$d/found"; then
        echo "ask: $line"
      fi
    done < "$d/proposed"
    "$render" names "$template" | while IFS= read -r name; do
      n=${name#key:}
      grep -q "^$(printf '%s' "$n" | sed 's/[][\.*^$/]/\\&/g') = " "$d/proposed" || echo "missing: $n"
    done
    ;;
  compare)
    [ -f "$file" ] || die "the repo has no bindings file. This is a first run."
    touch_all
    "$render" merge "$d/detected" "$d/derived" > "$d/found" || exit $?
    "$render" compare "$file" "$d/found" | grep -v '^same' | grep -v '^new'
    "$render" names "$file" > "$d/names-file"
    "$render" names "$template" | while IFS= read -r name; do
      grep -qxF -- "$name" "$d/names-file" && continue
      n=${name#key:}
      proposal=$(value "$d/found" "$n"); [ -n "$proposal" ] || proposal=$(value "$skill/defaults.values" "$n")
      printf 'new\t%s\t\t%s\n' "$n" "$proposal"
    done
    ;;
  render)
    touch_all
    if [ -f "$file" ]; then
      lacks=$(comm -23 <("$render" names "$template" | sort) <("$render" names "$file" | sort))
      if [ -n "$lacks" ]; then
        echo "# The file does not have each binding of the template. This is the file again from the template, with each value of the file and of the answers. The other text of the file is not kept."
        "$render" upgrade "$file" "$d/answers" > "$d/project.md" || exit $?
      else
        "$render" render "$file" "$d/answers" > "$d/project.md" || exit $?
      fi
    else
      "$render" merge "$skill/defaults.values" "$d/detected" "$d/derived" "$d/answers" > "$d/proposed" || exit $?
      "$render" render --complete "$template" "$d/proposed" > "$d/project.md" || exit $?
    fi
    cat "$d/project.md"
    ;;
  diff)
    need project.md render
    if [ -f "$file" ]; then diff -u --label "$file" --label "new file" "$file" "$d/project.md"; else echo "The repo has no bindings file yet."; fi
    exit 0
    ;;
  write)
    need project.md render
    mkdir -p "$(dirname "$file")"
    cp "$d/project.md" "$file"
    echo "wrote ${file#"$top"/}"
    ;;
  verify)
    bash "$here/verify-bindings.sh"
    ;;
  rules)
    bash "$here/copy-rules.sh" "$@"
    ;;
  finish)
    rm -rf "$d"
    echo "removed the run folder"
    ;;
  *)
    die "usage: start | detect | location | location-github | read | answer | propose | compare | render | diff | write | verify | rules | finish (see the header)"
    ;;
esac
