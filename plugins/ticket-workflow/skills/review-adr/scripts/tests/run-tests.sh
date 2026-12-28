#!/usr/bin/env bash
# Tests for check-docs.sh. They need bash, git, perl, awk and sed, and no network. Each test builds a
# scratch git repo, and reads a documentation profile from a fixture in this folder.
#
#   bash scripts/tests/run-tests.sh
#
# The script prints one line for each test, and exits 1 when a test fails.
set -uo pipefail

tests=$(cd "$(dirname "$0")" && pwd)
script="$tests/../check-docs.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

passed=0
failed=0
check() { if eval "$2"; then passed=$((passed + 1)); echo "PASS  $1"; else failed=$((failed + 1)); echo "FAIL  $1"; fi; }

# A stub spelling command: it reports one unknown word in each file that holds "teh".
mkdir -p "$work/bin"
cat > "$work/bin/fake-spell" <<'STUB'
#!/usr/bin/env bash
for f in "$@"; do [ -f "$f" ] && grep -q teh "$f" && echo "$f:1:1 - Unknown word (teh)"; done
exit 0
STUB
chmod +x "$work/bin/fake-spell"
export PATH="$work/bin:$PATH"

# repo <dir>: a base commit, and a branch that adds documentation with problems.
repo() {
  local d=$1
  mkdir -p "$d" && cd "$d" || exit 2
  git init -q -b trunk && git config user.email test@example.com && git config user.name test
  mkdir -p handbook/decisions handbook/guides handbook/generated handbook/notes
  printf '# Decision index\n\n| Decision |\n| --- |\n| [listed](2026-01-01-listed.md) |\n' > handbook/decisions/index.md
  printf '# Old note\n\n## Keep this\n\nText.\n' > handbook/notes/old.md
  git add -A && git commit -qm base && git switch -qc change
  printf '# New note\n\n## A heading (with punctuation)\n\nThis new note has one sentence that runs on for far more than twenty words so that the limit of the profile trips.\n\n[ok](old.md#keep-this) [bad anchor](old.md#nope) [missing](gone.md) [web](https://example.com)\n\nteh\n' > handbook/notes/new.md
  printf '# Guide\n\nThis guide has one sentence that runs on for far more than twenty words but guides are exempt from it.\n' > handbook/guides/guide.md
  printf '# A space\n' > "handbook/notes/has space.md"
  printf '# Generated\n\n## Bad (heading)\n\n[missing](gone.md)\n' > handbook/generated/page.md
  { printf '# Decision\n\n## Context\n\n'; for i in $(seq 1 1300); do printf 'word '; done; for i in $(seq 1 11); do printf '`c%s` ' "$i"; done; printf '\n'; } > handbook/decisions/2026-02-02-big.md
  printf '# Decision\n\nStatus: Proposed\n\n## Context\n\n## Options\n\n## Outcome\n' > handbook/decisions/2026-01-01-listed.md
  printf '# Outside\n\n[missing](nowhere.md)\n' > outside.md
  # A fenced block holds examples: a link, an anchor and a heading that no check must read.
  printf '# Fenced\n\n```markdown\n## An example (heading)\n\n[example](no-such-file.md) [example](old.md#no-such-anchor)\n```\n\n[after the block](gone-after.md)\n\n```\n## Second (block)\n```\n' > handbook/notes/fenced.md
  # A link target with URL escapes. The wiki check reports the space in the path of the target.
  printf '# Escaped\n\n[space](has%%20space.md) [missing](no%%20file.md) [anchor](old.md#keep-this)\n' > handbook/notes/escaped.md
  git add -A && git commit -qm change
}

# --- A full profile ---------------------------------------------------------------------------

repo "$work/full"
out=$(TICKET_WORKFLOW_BINDINGS="$tests/profile-full.md" bash "$script" trunk 2>&1); rc=$?
check "full: exits 1 on an error" '[ $rc -eq 1 ]'
check "full: checks a link" '[[ $out == *"handbook/notes/new.md:7: ERROR link target not found: gone.md"* ]]'
check "full: reads no link, anchor or heading of a fenced code block" \
  '[[ $out != *"no-such-file.md"* ]] && [[ $out != *"no-such-anchor"* ]] && [[ $out != *"An example (heading)"* ]] && [[ $out != *"Second (block)"* ]]'
check "full: checks a link after a fenced code block" '[[ $out == *"handbook/notes/fenced.md:9: ERROR link target not found: gone-after.md"* ]]'
check "full: decodes the URL escapes of a link target" \
  '[[ $out != *"link target not found: has%20space.md"* ]] && [[ $out == *"handbook/notes/escaped.md:3: ERROR link target not found: no%20file.md"* ]]'
check "full: checks an anchor" '[[ $out == *"handbook/notes/new.md:7: ERROR anchor not found: old.md#nope"* ]]'
check "full: the wiki switch checks a space in a path" '[[ $out == *"handbook/notes/has space.md: ERROR path contains a space"* ]]'
check "full: the wiki switch checks heading punctuation" '[[ $out == *"ERROR heading has punctuation: ## A heading (with punctuation)"* ]]'
check "full: uses the sentence limit of the profile" '[[ $out == *"handbook/notes/new.md: WARN sentence over 20 words"* ]]'
check "full: skips an exempt path" '[[ $out != *"guides/guide.md: WARN"* ]]'
check "full: skips an excluded path" '[[ $out != *"generated/page.md"* ]]'
check "full: skips a file outside the root" '[[ $out != *"outside.md"* ]]'
check "full: checks the status line of a new ADR" '[[ $out == *"2026-02-02-big.md: ERROR no Status: line"* ]]'
check "full: checks the sections of a new ADR" '[[ $out == *"ERROR missing section: ## Options"* ]] && [[ $out == *"ERROR missing section: ## Outcome"* ]] && [[ $out != *"missing section: ## Context"* ]]'
check "full: checks the index row of a new ADR" '[[ $out == *"2026-02-02-big.md: ERROR no row in handbook/decisions/index.md"* ]] && [[ $out != *"listed.md: ERROR"* ]]'
check "full: uses the word budget of the profile" '[[ $out == *"WARN ADR has 1315 words; the budget is about 1,200, so look for implementation detail"* ]]'
check "full: uses the code span budget of the profile" '[[ $out == *"WARN ADR has 11 code spans"* ]]'
check "full: runs the spelling command of the profile" '[[ $out == *"handbook/notes/new.md:1:1: ERROR Unknown word (teh)"* ]]'

# --- An empty profile -------------------------------------------------------------------------

cd "$work/full" || exit 2
out=$(TICKET_WORKFLOW_BINDINGS="$tests/profile-empty.md" bash "$script" trunk 2>&1); rc=$?
check "empty: exits 1 on a broken link" '[ $rc -eq 1 ]'
check "empty: checks the links and the anchors of every changed Markdown file" '[[ $out == *"new.md:7: ERROR link target not found: gone.md"* ]] && [[ $out == *"ERROR anchor not found: old.md#nope"* ]] && [[ $out == *"outside.md:3: ERROR link target not found: nowhere.md"* ]]'
check "empty: runs no other check" '[ "$(printf "%s\n" "$out" | grep -c -v -e "link target not found" -e "anchor not found" -e "^Checked ")" -eq 0 ]'

mkdir -p "$work/clean" && cd "$work/clean" && git init -q -b trunk && git config user.email test@example.com && git config user.name test
printf '# Base\n\n## Part one\n' > base.md && git add -A && git commit -qm base && git switch -qc change
printf '# Long Note (with punctuation)\n\n## What'"'"'s next?\n\nSee [next](#whats-next).\n\nThis clean change has a sentence that runs on for far more than twenty five words, which no check of an empty profile looks at.\n\n[base](base.md#part-one)\n' > "a note.md"
git add -A && git commit -qm change
out=$(TICKET_WORKFLOW_BINDINGS="$tests/profile-empty.md" bash "$script" trunk 2>&1); rc=$?
check "empty: exits 0 on a clean change" '[ $rc -eq 0 ] && [[ $out == "Checked 1 file(s): 0 error(s)." ]]'

# --- Another profile --------------------------------------------------------------------------

# quote-spell fails unless its config argument arrives as one word.
cat > "$work/bin/quote-spell" <<'STUB'
#!/usr/bin/env bash
[ "$1" = "--config" ] && [ "$2" = "spell config.json" ] || { echo "bad arguments: $*" >&2; exit 2; }
exit 0
STUB
printf '#!/usr/bin/env bash\necho "cannot read the config" >&2\nexit 3\n' > "$work/bin/fail-spell"
chmod +x "$work/bin/quote-spell" "$work/bin/fail-spell"

mkdir -p "$work/alt" && cd "$work/alt" || exit 2
git init -q -b trunk && git config user.email test@example.com && git config user.name test
mkdir -p handbook/decisions/drafts && printf '# Index\n\n- [one](decisions/2026-04-04-one.md)\n' > handbook/index.md
git add -A && git commit -qm base && git switch -qc change
printf '# One\n\nStatus: Proposed\n' > handbook/decisions/2026-04-04-one.md
printf '# Draft\n' > handbook/decisions/drafts/2026-05-05-draft.md
git add -A && git commit -qm change
out=$(TICKET_WORKFLOW_BINDINGS="$tests/profile-alt.md" bash "$script" trunk 2>&1); rc=$?
check "alt: finds the index row of an ADR in another folder" '[[ $out != *"no row"* ]]'
check "alt: gives an excluded ADR no ADR checks" '[[ $out != *"draft.md"* ]]'
check "alt: keeps a quoted argument of the spelling command together" '[ $rc -eq 0 ] && [[ $out == "Checked 1 file(s): 0 error(s)." ]]'
out=$(TICKET_WORKFLOW_BINDINGS="$tests/profile-failing-spell.md" bash "$script" trunk 2>&1); rc=$?
check "alt: reports a spelling command that fails" '[ $rc -eq 1 ] && [[ $out == *"ERROR the spelling command failed with exit code 3: cannot read the config"* ]]'


# The path limit of the wiki comes from docs.wiki_max_path, or is 130.
mkdir -p "$work/paths" && cd "$work/paths" || exit 2
git init -q -b trunk && git config user.email test@example.com && git config user.name test
mkdir -p handbook && printf '# Base\n' > handbook/base.md && git add -A && git commit -qm base && git switch -qc change
long="handbook/$(printf 'a%.0s' $(seq 1 140)).md"; printf '# Long\n' > "$long"; git add -A && git commit -qm change
printf '```bindings\ndocs.root = handbook\ndocs.wiki = yes\n```\n' > "$work/wiki-default.md"
printf '```bindings\ndocs.root = handbook\ndocs.wiki = yes\ndocs.wiki_max_path = 200\n```\n' > "$work/wiki-200.md"
out=$(TICKET_WORKFLOW_BINDINGS="$work/wiki-default.md" bash "$script" trunk 2>&1)
check "wiki: with no limit bound, a path of 152 characters is an error at 130" '[[ $out == *"path is 152 characters; keep it under 130"* ]]'
out=$(TICKET_WORKFLOW_BINDINGS="$work/wiki-200.md" bash "$script" trunk 2>&1); rc=$?
check "wiki: the bound limit allows a path of 152 characters" '[ $rc -eq 0 ] && [[ $out != *"path is"* ]]'


echo
echo "$passed passed, $failed failed."
[ "$failed" -eq 0 ]
