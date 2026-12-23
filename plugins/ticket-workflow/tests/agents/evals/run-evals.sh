#!/usr/bin/env bash
# Run the eval cases of the adversarial reviewer agents.
#
#   bash plugins/ticket-workflow/tests/agents/evals/run-evals.sh [model ...]
#
# Each case is one headless session of one agent: `claude -p --agent ticket-workflow:<agent>`. The
# session loads the plugin that holds this file with --plugin-dir, so it runs the agent of this copy,
# not an installed copy. The agent then sets the system prompt, the tools and the model of the
# session. The model `agent` keeps the model of the agent file, and is the default. Give another
# model, such as `sonnet`, to compare. The script exits 1 if any case fails.
#
# Each case runs in a scratch repo with two commits on `main`: the base folder of its fixture, and
# the change folder laid over it. The query gets the diff of the second commit and the input files.
#
# grade.sh gives the grade. It is mechanical: each required pattern must match a different row of the
# report, no forbidden pattern can match, the report can have at most max_findings rows, and the
# agent must leave the repo clean.
#
# The wording of a model's answer varies between runs, so one pass is weak evidence. Set RUNS=3
# before you trust a green result:  RUNS=3 run-evals.sh
#
# Set CASE to a case name to run that case only:  CASE=plan-faults run-evals.sh
#
# Needs claude, git, jq and perl. The sessions call a model, so they cost tokens.
set -uo pipefail

for tool in claude git jq perl; do
  command -v "$tool" >/dev/null || { echo "run-evals.sh: $tool is not on the PATH" >&2; exit 2; }
done

HERE=$(cd "$(dirname "$0")" && pwd)
CASES="$HERE/cases.json"
PLUGIN=$(cd "$HERE/../../.." && pwd)
RUNS=${RUNS:-1}
[[ $RUNS =~ ^[1-9][0-9]*$ ]] || { echo "run-evals.sh: RUNS must be a whole number of 1 or more, not '$RUNS'" >&2; exit 2; }
if [ -n "${CASE:-}" ] && ! jq -e --arg n "$CASE" 'any(.cases[]; .name == $n)' "$CASES" >/dev/null; then
  echo "run-evals.sh: no case named '$CASE'. The cases are: $(jq -r '[.cases[].name] | join(", ")' "$CASES")" >&2
  exit 2
fi
# A review reads a few files and writes one table. 600 seconds allows for a slow start and an Opus
# review at high effort, and still stops a hung session.
TIMEOUT=${TIMEOUT:-600}
MODELS=("$@")
[ ${#MODELS[@]} -eq 0 ] && MODELS=(agent)

OUT=$(mktemp -d "${TMPDIR:-/tmp}/reviewer-evals.XXXXXX")

# make_repo <fixture> <repo>: the base commit, then the change commit when the fixture has one.
make_repo() {
  local fx="$HERE/fixtures/$1" repo=$2
  mkdir -p "$repo"
  git -C "$repo" init -q -b main
  git -C "$repo" config user.name "Eval"
  git -C "$repo" config user.email "eval@example.invalid"
  cp -R "$fx/base/." "$repo/"
  # The ADR fixture reads the level of detail of the plugin, so that the copy cannot drift.
  [ -d "$repo/docs" ] && cp "$PLUGIN/shared/level-of-detail.md" "$repo/docs/level-of-detail.md"
  git -C "$repo" add -A && git -C "$repo" commit -qm "The base"
  # The base commit is also origin/main, as on a real branch, so that origin/main...HEAD is the change.
  git -C "$repo" update-ref refs/remotes/origin/main HEAD
  if [ -d "$fx/change" ]; then
    cp -R "$fx/change/." "$repo/"
    git -C "$repo" add -A && git -C "$repo" commit -qm "The change"
  fi
}

# build_query <case-index> <repo>: the query with each placeholder replaced.
build_query() {
  local i=$1 repo=$2 query fx name diff
  query=$(jq -r ".cases[$i].query" "$CASES")
  fx="$HERE/fixtures/$(jq -r ".cases[$i].fixture" "$CASES")"
  if [[ $query == *"{{DIFF}}"* ]]; then
    diff=$(git -C "$repo" diff HEAD~1 HEAD)
    query=${query//"{{DIFF}}"/$diff}
  fi
  for name in $(grep -o '{{INPUT:[^}]*}}' <<<"$query" | sort -u | sed 's/{{INPUT:\(.*\)}}/\1/'); do
    query=${query//"{{INPUT:$name}}"/$(cat "$fx/inputs/$name")}
  done
  printf '%s' "$query"
}

fail=0
total=0
count=$(jq '.cases | length' "$CASES")

for model in "${MODELS[@]}"; do
  echo "=== model: $model ==="
  for i in $(seq 0 $((count - 1))); do
    name=$(jq -r ".cases[$i].name" "$CASES")
    [ -n "${CASE:-}" ] && [ "$name" != "$CASE" ] && continue
    agent=$(jq -r ".cases[$i].agent" "$CASES")
    [ -f "$PLUGIN/agents/$agent.md" ] || { echo "run-evals.sh: case $name names an unknown agent: $agent" >&2; exit 2; }
    for run in $(seq 1 "$RUNS"); do
      repo="$OUT/$model-$name-$run"
      make_repo "$(jq -r ".cases[$i].fixture" "$CASES")" "$repo"
      query=$(build_query "$i" "$repo")
      args=(-p "$query" --agent "ticket-workflow:$agent" --output-format json --plugin-dir "$PLUGIN")
      [ "$model" != "agent" ] && args+=(--model "$model")
      # A case can allow tools that need a permission, such as the git commands of code-reviewer.
      # A headless session cannot answer a permission prompt, so it denies any other such call.
      while IFS= read -r t; do args+=(--allowedTools "$t"); done < <(jq -r ".cases[$i].allowed_tools[]?" "$CASES")

      resp="$OUT/$model-$name-$run.txt"
      (cd "$repo" && timeout "$TIMEOUT" claude "${args[@]}" < /dev/null) 2>"$resp.err" > "$resp.json"
      jq -r '.result // ""' "$resp.json" > "$resp" 2>/dev/null
      verdict=$(bash "$HERE/grade.sh" "$name" "$resp" "$repo")

      total=$((total + 1))
      [[ $verdict == PASS* ]] || fail=$((fail + 1))
      printf '  %-24s %s\n' "$name" "$verdict"
    done
  done
done

# A run that grades no case proves nothing, so it does not pass.
[ "$total" -gt 0 ] || { echo "run-evals.sh: no case ran" >&2; exit 2; }
echo
echo "$((total - fail))/$total passed. Responses are in $OUT"
[ $fail -eq 0 ] || exit 1
