---
name: stacked-prs
description: "Keeps a stack of dependent pull requests correct as each one merges into main, by a retarget and, after a squash or a rebase merge, a merge of main into the branch above, never a rebase or a force-push. After each merge, only the PR directly above the merged one needs work. Use when a PR below another has just merged, when a PR's diff shows files from a ticket that already merged, or when asked to restack, retarget or bring a stacked branch up to date. Use it also to explain why that happens or to advise on a fix, even when the user asks for no commands. For example: \"PR 21 is merged, sort out the rest of the stack\", \"why does my PR show PR 21's files?\", \"can I just retarget PR 22 at main?\". Covers the stacks that /implement-ticket builds for several work items and /implement-batch builds, and stacks built by hand."
---

# Stacked pull requests

**Plugin root:** `${CLAUDE_PLUGIN_ROOT}`. **Bindings file:** `.claude/ticket-workflow/project.md` at
the top of the repo. This skill calls it `project.md`. **Before anything else, check that the file
exists.** If it does not, stop, and give the user the message of [The installed
plugin](../../shared/conventions.md#the-installed-plugin). That section also says how to use the
plugin root.

A **stack** is a chain of dependent PRs. Ticket 1's branch comes off `main`. Ticket 2's branch comes
off ticket 1's branch, and its PR **targets ticket 1's branch**. Each later ticket follows the same
pattern. `/implement-ticket` builds a stack this way for several work items, and so does
`/implement-batch`. Developers also build stacks by hand.

Do every PR operation through the platform operations of
[`operations.md`](../../shared/operations.md), such as `update-pr`, as the adapter that `project.md`
names maps them. `main` below means the default branch, as the `branch.default` binding gives it.

**Read two things first:**

- the `branch.merge_method` binding of `project.md`: `squash`, `rebase` or `merge`. It is the method
  that a person uses to merge each PR of the stack. With none, use `squash`.
- the **Stack upkeep** section of the adapter. It says what the platform does by itself after a
  merge, such as a retarget, and how to check the PR there.

**Retargets and pushes are visible to other people.** The project instructions say to ask before you
push. A user request to restack, retarget or "sort out" the stack is that permission for the PRs it
names. If you found the problem yourself, confirm with the user before you change anything.

## The rule on every platform

After PR N merges into `main`, **only PR N+1 needs work**, and the work has two parts:

1. **PR N+1 must target `main`.** Its old target, PR N's branch, is merged.
2. **The merge base of PR N+1 must hold PR N's change.** A PR shows the diff from the merge base of
   its branch and its target. Until `main` is an ancestor of the branch, the diff can show PR N's
   change again.

**Never rebase, and never force-push**, a branch of a stack. `/implement-ticket` forbids a rebase of a
shared branch, and the fix needs neither.

The merge method decides part 2:

| `branch.merge_method` | What `main` gets | Part 2 |
| --- | --- | --- |
| `squash` | One **new** commit that holds PR N's change. | Merge `main` into PR N+1's branch. |
| `rebase` | A **new** copy of each commit of PR N. | Merge `main` into PR N+1's branch. |
| `merge` | A merge commit whose parents include PR N's own commits. | Nothing. PR N's commits are already ancestors of PR N+1's branch. |

## The problem: a squash or a rebase merge breaks the chain

Take `main` at `M0`, `feature/t1` with commits A and B, and `feature/t2` off `feature/t1` with
commits C and D. PR 1 merges with a squash, and `main` becomes `M0 → S1`. `S1` holds A and B as one
commit. A rebase merge gives `M0 → A' → B'` instead, with the same problem.

`feature/t2` still contains the original A and B commits, and knows nothing about `S1`. So
`git merge-base feature/t2 main` is still **`M0`**. A PR from `feature/t2` to `main` shows the diff
`M0..t2`, which is **A, B, C and D**.

**A retarget of the PR at `main` does not fix this.** The retarget succeeds, and any build runs. The
reviewer then reads a diff that contains the whole of the merged ticket's change. Nothing reports an
error. This skill exists for this trap.

**The fix: merge `main` into the branch.** A merge of `main` into `feature/t2` makes `S1` an
**ancestor** of `feature/t2`. The merge base moves from `M0` to `S1`, and the PR diff narrows to
`S1..t2`, which is exactly C and D. The merge commit disappears when this PR merges with a squash in
its turn, so `main` stays linear.

The merge usually **resolves automatically**. `S1` has the same content as `feature/t1`, and
`feature/t2` already carries those changes, so git sees the same edit on both sides. Expect conflicts
only in three cases:

- `feature/t1` got review commits **after** `feature/t2` forked from it.
- Another PR merged into `main` and changed the same lines.
- PR N **created a file**, and PR N+1 changed it. The old merge base has no such file, so git reports
  an add/add conflict.

Each conflict has the same resolution. Start from the `origin/main` copy of the file: it has PR N's
final content, with its review fixes. Then apply this ticket's own edits to it: each line that this
ticket added, changed or removed. `git log -p <branch> -- <file>` shows them, in the commits of this
ticket. Never keep only one side. The branch copy drops the review fixes of PR N, and the
`origin/main` copy drops the edits of this ticket.

**With a merge commit**, `main` gets `M1` with the parents `M0` and B. A and B are then ancestors of
both branches, so the merge base of `feature/t2` and `main` is B, and the diff is C and D. Only the
retarget is needed. A merge of `main` into the branch does no harm, and brings in the other changes
of `main`.

## Procedure after each PR merges

Do this **once per merge**, for the **one** PR directly above the merged one. The next section
explains why the other PRs need nothing.

Copy this checklist and track your progress:

```
- [ ] 1. PR above targets main
- [ ] 2. main merged into its branch (squash or rebase), or not needed (merge)
- [ ] 3. Conflicts resolved (or none)
- [ ] 4. Branch pushed without force, or not needed (merge)
- [ ] 5. Diff checked: only this ticket's files
- [ ] 6. PR checked on the platform
```

1. **Make the PR above target `main`.** Read it with `get-pr`. The **Stack upkeep** section of the
   adapter says whether the platform retargeted it already. If its target is still the merged
   branch, retarget it with `update-pr`.
2. **Update the branch**, for `squash` and `rebase`. Start from a clean working tree:

   ```bash
   git fetch origin
   git switch <branch>            # for example feature/t2
   git merge origin/main
   ```

   For `merge`, skip this step, step 3 and step 4, unless the user asks for the newest `main`. The
   branch did not change, so there is nothing to push.
3. **Resolve any conflicts**, then `git commit`. For a file of the merged ticket that this ticket
   did not change, keep the version from `origin/main`. Your branch's copy is the original from
   before the review. For a file that both tickets changed, start from `origin/main` and apply this
   ticket's edits, as [the conflicts above](#the-problem-a-squash-or-a-rebase-merge-breaks-the-chain)
   say.
4. **Push normally** with `git push origin <branch>`, from the branch of step 2. Never use `--force`
   or `--force-with-lease`.
5. **Check that the diff now holds only this ticket's change.** Do not skip this step. It is the
   point of the procedure, for each merge method:

   ```bash
   git fetch origin
   git diff origin/main...origin/<branch> --stat    # three dots: the diff that the PR shows
   ```

   Every file in the list must belong to this ticket. If a file from the merged ticket still
   appears, the merge did not take. Do not give the PR to a reviewer.
6. **Check the PR on the platform**, as the **Stack upkeep** section of the adapter says. A push
   starts the build again, and required approvals can reset.

## Only one PR needs work per merge

After PR 1 merges and you fix `feature/t2`, **PR 3 needs nothing**. PR 3 targets `feature/t2`, which
only moved *forward*. The merge base of `feature/t3` and `feature/t2` does not change, so PR 3's diff
is still exactly ticket 3's change.

Work the stack **from the bottom up, one PR per merge**. Do not retarget the whole stack at `main` in
advance. That gives every PR above the first a wrong diff at the same time.

## Order of operations and the source branch

Merge PR N, then make PR N+1 target `main` **promptly**. Between those two steps, PR N+1 shows a
wrong diff, or targets a branch that is gone.

A platform can delete a branch when its PR merges. The **Stack upkeep** section of the adapter says
whether that deletion retargets PR N+1 or closes it. Where it can close it, merge PR N with the
deletion of the source branch off, retarget PR N+1, and then delete the branch.

## What does not need redoing

- **The committed diff explanation** in the folder of the **Diff explanations** bindings stays valid.
  The merge moves the base but does not change the PR's content diff. Run
  `/ticket-workflow:explain-pr` again **only** if the conflict resolution changed code.
- **Work-item links, the PR title and the PR description** do not change when you retarget.

## When the stack is beyond repair

Sometimes a branch's history diverges badly: the wrong base, an accidental rewrite, or a wrong merge
resolution that was pushed. Do not try to unpick it. Do these steps instead:

1. Create a fresh branch from `main`, with the same `feature/<id>-<slug>` name pattern.
2. Apply the ticket's change again. Use `git diff` against the old branch as the reference.
3. Open a replacement PR, linked to the same work item.
4. Tell the user that the old PR can close, with the reason. No skill abandons a PR.
