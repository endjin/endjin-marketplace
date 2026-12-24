---
name: explain-pr
description: Generates the committed HTML diff explanation for a pull request and comments on the PR. Use when the user runs /explain-pr, or when /implement-ticket reaches its diff-explanation step. For an explanation of local changes or a branch with no PR, use code-review-tools:explain-diff-html.
argument-hint: "[pr-number]"
---

# Explain a PR

**Plugin root:** `${CLAUDE_PLUGIN_ROOT}`. **Bindings file:** `.claude/ticket-workflow/project.md` at
the top of the repo. This skill calls it `project.md`. **Before anything else, check that the file
exists.** If it does not, stop, and give the user the message of [The installed
plugin](../../shared/conventions.md#the-installed-plugin). That section also says how to use the
plugin root.

Generate this repo's **diff explanation** for a pull request, commit it, and point the PR at it.
Do all PR interaction through the platform operations of
[`operations.md`](../../shared/operations.md), as the adapter that
`project.md` names maps them. `project.md` also gives the repo, the
product name and the **Diff explanations** bindings: the folder, the filename pattern and the index
rule.

`/implement-ticket` runs this skill at its step 5. You can also run it on any PR, including one that
no Claude workflow raised.

This skill is the wrapper for a PR. It resolves the PR, picks the diff, the path and the facts, and
commits the page. The page itself comes from the
`code-review-tools:explain-diff-html` skill, which knows nothing of
the bindings or of the platform.

## 1. Resolve the PR

If `$ARGUMENTS` names a PR number, fetch it with `get-pr`.

Otherwise, find the active PR for the current branch with `list-branch-prs`. Then:

- **No match.** Stop. Tell the user that the branch has no active PR, and that an explanation needs
  one for its number.
- **Several matches.** Ask the user which PR to explain. Do not guess.

## 2. Check the state

Read the draft state of the resolved PR. A draft PR is still worth explaining on request, so do **not**
refuse. Warn the user that the code may still change, then continue.

`/implement-ticket` applies a stricter gate of its own: it skips this skill while the PR is a draft.
That gate stays there, not here.

**Check the branch now, before you write a file.** The explanation is a commit on the **source
branch** of the PR, so that the PR holds the page that its comment names. Compare the current
branch (`git branch --show-current`) with the source branch of the PR:

- **The same branch.** Continue. This is the case when `/implement-ticket` runs the skill.
- **Another branch**, such as the default branch or the branch of other work. Do not commit there:
  the PR would not hold the page, and a push could go to the default branch. Tell the user which
  branch you are on, and ask whether to switch to the source branch of the PR. Switch only when the
  user agrees and `git status --porcelain` is empty: fetch, `git switch {source branch}`, and bring
  it up to `origin/{source branch}` with a fast-forward. If the user declines, or the tree is not
  clean, stop. In a headless session, where nobody can answer, stop and report it.
- **The source branch is in a fork** that you cannot push to. Stop, and tell the user.

## 3. Diff the PR's own branches

Take the source branch and the target branch from the PR. Fetch both from `origin`, then diff:

```bash
git diff origin/{target branch}...origin/{source branch}
```

**Never diff `HEAD`, and never diff a local `main`.** You are usually not on the PR's branch, so
`HEAD` explains your own work instead. A stale local `main` moves the merge base. Both failures are
silent: the page reads as confident and correct. Here `main` means the default branch, as the
`branch.default` binding of `project.md` gives it.

## 4. Generate

1. **Choose the path.** The **Diff explanations** bindings of `project.md` give the folder and the
   filename pattern. Take the slug from the **PR title**, in kebab-case, shortened to about four
   words. Apply the file naming rules that the bindings name.

   **One PR has one explanation.** If a file for this PR number already exists, use its existing
   path, so that the skill overwrites it. Match on the PR number as the filename pattern writes it.
   A rename would break the path in the PR comment of step 5.
2. **Run the `code-review-tools:explain-diff-html` skill** with the `Skill` tool. Give it:
   - the diff command of step 3;
   - the path of item 1;
   - the PR number and title, the author, the source and target branches, and the work items that
     the PR links;
   - the product name and the repo that `project.md` gives;
   - the glossary that `project.md` names, if it names one.

   The page uses the voice of that skill. Its voice takes precedence over the sentence rules of the
   **Writing register** binding for these pages.
3. **The index.** Follow the index rule of the bindings. When the rule says that the folder has no
   index, do not add an index or an entry anywhere.

## 5. Commit and report

1. **Check the branch again.** `git branch --show-current` must give the source branch of the PR, as
   step 2 requires. If it does not, stop: never commit the page to another branch.
2. **Commit and push.** Commit the explanation in its own commit. **Commit the
   file** — never gitignore it, because a gitignored file never reaches the reviewer. Push to the
   source branch of the PR, and to no other branch. Tell the user the branch and the commit.
3. **Comment on the PR** with `comment-pr`, giving the file's repo-relative path:

   > A diff explanation for this PR is committed at `{folder}/{filename}`. Open it
   > from a local checkout with the VS Code Live Preview extension.

4. **Report** the path to the user. Live Preview chooses its own port, so do not promise a URL you
   have not checked.
