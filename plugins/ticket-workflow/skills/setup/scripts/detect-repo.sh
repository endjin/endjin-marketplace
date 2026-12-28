#!/usr/bin/env bash
# Detects the bindings that the repo itself shows, with no call to the platform. The setup skill runs
# it in the repo of the current directory.
#
#   detect-repo.sh
#
# It prints a values file, as render-bindings.sh reads it: `key = value` and `row:Name = value`. It
# prints only the bindings that it detects. A line `# <text>` is a note for the user. The first line
# is `platform = <name>`, or `platform = unknown` when the remote is not a known platform.
#
# The rules:
#   - platform and location: the URL of the `origin` remote.
#       https://dev.azure.com/{org}/{project}/_git/{repo}, https://{user}@dev.azure.com/...,
#       https://{org}.visualstudio.com/[DefaultCollection/]{project}/_git/{repo} and
#       git@ssh.dev.azure.com:v3/{org}/{project}/{repo} give `ado`.
#       https://github.com/{owner}/{repo} and git@github.com:{owner}/{repo} give `github`, and
#       github.repo = {owner}/{repo}.
#   - branch.default: the branch of refs/remotes/origin/HEAD.
#   - Agent instructions file: AGENTS.md, else CLAUDE.md, else .claude/CLAUDE.md.
#   - Commands: when the agent instructions file names a build or a test command, that file. Else the
#     commands of the build files at the top of the repo.
#   - Tool restore: `dotnet tool restore` when .config/dotnet-tools.json exists.
#   - docs.root: the `docs` folder. Documentation paths follow it.
#   - Decision records: the first folder named adr, adrs, decisions or decision-records, at most three
#     levels down. Its files give docs.adr_glob, docs.adr_status, docs.adr_sections and docs.adr_index.
#   - docs.glossary: a file under the docs root whose name starts with `glossary`.
#   - docs.wiki: a note only. A `.order` file under the docs root suggests an Azure DevOps wiki.
set -euo pipefail

top=$(git rev-parse --show-toplevel 2> /dev/null) || { echo "detect-repo.sh: run it in a git repo" >&2; exit 2; }
cd "$top"

urldecode() { printf '%b' "${1//%/\\x}"; }

# --- Platform and location ------------------------------------------------------------------------

remote=$(git remote get-url origin 2> /dev/null || true)
org="" project="" repo=""
case $remote in
  https://*dev.azure.com/*)
    path=${remote#*dev.azure.com/}
    org=${path%%/*}; path=${path#*/}
    project=${path%%/_git/*}; repo=${path#*/_git/}
    platform=ado; org_url="https://dev.azure.com/$org"
    ;;
  https://*.visualstudio.com/*)
    host=${remote#https://}; host=${host#*@}; org=${host%%.visualstudio.com*}
    path=${remote#*.visualstudio.com/}; path=${path#DefaultCollection/}
    project=${path%%/_git/*}; repo=${path#*/_git/}
    platform=ado; org_url="https://$org.visualstudio.com"
    ;;
  git@ssh.dev.azure.com:v3/* | ssh://git@ssh.dev.azure.com/v3/* | *@vs-ssh.visualstudio.com:v3/*)
    path=${remote#*v3/}
    org=${path%%/*}; path=${path#*/}
    project=${path%%/*}; repo=${path#*/}
    platform=ado; org_url="https://dev.azure.com/$org"
    ;;
  https://github.com/* | https://*@github.com/* | git@github.com:* | ssh://git@github.com/*)
    path=${remote#*github.com}; path=${path#[:/]}; path=${path%.git}; path=${path%/}
    platform=github
    ;;
  "")
    platform=unknown
    echo "# The repo has no origin remote."
    ;;
  *)
    platform=unknown
    echo "# The origin remote is not a platform that the plugin knows: $remote"
    ;;
esac
echo "platform = $platform"
if [ "$platform" = ado ]; then
  repo=${repo%.git}; repo=${repo%%/*}
  echo "ado.organisation_url = $org_url"
  echo "ado.project = $(urldecode "$project")"
  echo "ado.repo = $(urldecode "$repo")"
fi
if [ "$platform" = github ]; then
  echo "github.repo = $path"
fi

# --- The default branch ---------------------------------------------------------------------------

head=$(git symbolic-ref --quiet refs/remotes/origin/HEAD 2> /dev/null || true)
if [ -n "$head" ]; then
  echo "branch.default = ${head#refs/remotes/origin/}"
else
  echo "# origin/HEAD is not set, so the default branch is not detected. 'git remote set-head origin --auto' sets it."
fi

# --- Agent instructions and commands --------------------------------------------------------------

agents=""
for f in AGENTS.md CLAUDE.md .claude/CLAUDE.md; do
  if [ -f "$f" ]; then agents=$f; break; fi
done
if [ -n "$agents" ]; then
  echo "row:Agent instructions file = \`$agents\`."
fi

commands=()
if [ -f package.json ] && command -v jq > /dev/null; then
  for s in build lint format test; do
    if jq -e --arg s "$s" '.scripts[$s] // empty' package.json > /dev/null 2>&1; then commands+=("\`npm run $s\`"); fi
  done
fi
if compgen -G '*.sln' > /dev/null || compgen -G '*.slnx' > /dev/null; then commands+=("\`dotnet build\`" "\`dotnet test\`"); fi
if [ -f Makefile ]; then
  for t in build lint test; do
    if grep -qE "^$t:" Makefile; then commands+=("\`make $t\`"); fi
  done
fi
if [ -f Cargo.toml ]; then commands+=("\`cargo build\`" "\`cargo test\`"); fi
if [ -f go.mod ]; then commands+=("\`go build ./...\`" "\`go test ./...\`"); fi

if [ -n "$agents" ] && grep -qiE '(^|[^a-z])(build|test)[a-z]*([^a-z]|$).*`[^`]+`|`[^`]*(build|test)[^`]*`' "$agents"; then
  echo "row:Commands = The agent instructions file gives the build, lint, format, test and run commands."
elif [ ${#commands[@]} -gt 0 ]; then
  list=$(printf '%s, ' "${commands[@]}"); list=${list%, }
  echo "row:Commands = $list."
  echo "# The commands come from the build files of the repo. Check them."
fi

if [ -f .config/dotnet-tools.json ]; then echo "row:Tool restore = \`dotnet tool restore\`."; fi

# --- Documentation and decision records -----------------------------------------------------------

docs=""
if [ -d docs ]; then
  docs=docs
  echo "docs.root = docs"
  echo "row:Documentation paths = \`docs/\`."
  glossary=$(find docs -maxdepth 3 -type f -iname 'glossary*.md' | sort | head -n 1)
  [ -z "$glossary" ] || echo "docs.glossary = $glossary"
  if [ -n "$(find docs -name .order -print -quit)" ]; then
    echo "# The docs root has .order files. Azure DevOps uses them for a code wiki, so the repo can publish a wiki."
  fi
  [ ! -f docs/README.md ] || echo "# docs/README.md can give the docs conventions."
fi

adr_dir=$(find . -maxdepth 3 -type d \( -iname adr -o -iname adrs -o -iname decisions -o -iname decision-records \) \
  -not -path './.git/*' -not -path './node_modules/*' | sed 's#^\./##' | sort | head -n 1)
if [ -n "$adr_dir" ]; then
  adrs=()
  while IFS= read -r f; do adrs+=("$f"); done < <(find "$adr_dir" -maxdepth 1 -type f -name '*.md' ! -iname 'README.md' ! -iname 'index.md' ! -iname 'template*.md' | sort)
  if [ ${#adrs[@]} -gt 0 ]; then
    names=$(printf '%s\n' "${adrs[@]}" | xargs -n 1 basename)
    if [ -z "$(grep -vE '^[0-9]{4}-[0-9]{2}-[0-9]{2}-' <<< "$names")" ]; then
      glob="$adr_dir/2*.md"
    elif [ -z "$(grep -vE '^[0-9]+-' <<< "$names")" ]; then
      glob="$adr_dir/[0-9]*.md"
    else
      glob="$adr_dir/*.md"
    fi
    echo "docs.adr_glob = $glob"
    # The status line: the form that most of the records use.
    status=$(grep -hoE '^(\*\*)?Status(\*\*)?:(\*\*)?' "${adrs[@]}" 2> /dev/null | sort | uniq -c | sort -rn | awk 'NR == 1 { print $2 }' || true)
    [ -z "$status" ] || echo "docs.adr_status = $status"
    # The sections: the `##` headings that every record has, in the order of the first record.
    sections=$(awk '
      FNR == 1 { files++ }
      /^## / { h = substr($0, 4); gsub(/^[ \t]+|[ \t]+$/, "", h); key = files SUBSEP h
        if (!(key in seen)) { seen[key] = 1; count[h]++; if (files == 1) order[++n] = h } }
      END { out = ""; for (i = 1; i <= n; i++) if (count[order[i]] == files) out = out (out == "" ? "" : ", ") order[i]; print out }
    ' "${adrs[@]}")
    [ -z "$sections" ] || echo "docs.adr_sections = $sections"
  else
    echo "docs.adr_glob = $adr_dir/*.md"
    echo "# $adr_dir has no decision record yet. Check the glob."
  fi
  index=""
  for f in README.md index.md; do [ -f "$adr_dir/$f" ] && { index="$adr_dir/$f"; break; }; done
  if [ -n "$index" ]; then
    echo "docs.adr_index = $index"
    echo "row:Decision records = Decision records in \`$adr_dir/\`. \`$index\` gives the house layout. A new record also needs a row in that index."
  else
    echo "row:Decision records = Decision records in \`$adr_dir/\`."
  fi
fi
exit 0
