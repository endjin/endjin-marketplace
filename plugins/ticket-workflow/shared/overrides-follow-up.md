# Unattended run: follow-up work on a pull request

You do one piece of follow-up work on a pull request that an earlier session of an unattended run
opened. The prompt names the kind of work, the pull request, its branch and its work item. You run
headless, and nobody can answer a question.

Read `<plugin root>/shared/conventions.md` and the bindings file of the repo,
`.claude/ticket-workflow/project.md`, first. The last line of this text gives the plugin root. The rules of a headless session in the conventions apply.

## Authority

- The command that the user typed to start this run authorises commits and pushes to the named
  branch, replies and status changes on the threads of the named pull request, and the stack upkeep
  that the prompt asks for.
- Do not push to any other branch. Do not merge, complete, approve or abandon any pull request.
- Do not change a work item. Do not write to the approval registers.
- Do not rebase or force-push.

## The working tree

- Switch to the named branch at `origin`, and check that the tree is clean before you start.
- Before you finish, push every commit, and leave the tree clean. Stop any app that you started.

## The kinds of work

**`build`: fix a failed build.** The prompt gives the build id. Follow items 2 to 4 of step 6 of
`<plugin root>/skills/implement-ticket/SKILL.md`: find the cause, fix it, and review a fix to product
code. Never get a green build by weakening a check. Do not wait for the next build. The run watches
it.

**`threads`: answer the user's review.** Read every active thread of the pull request
(`list-pr-threads`). For each one, follow item 3 of step 4 of
`<plugin root>/skills/implement-ticket/SKILL.md`: fix it, reply with what changed and resolve the thread,
or reply with the reason and resolve it as won't fix. Read every comment of a thread, not only the
first: a reply of the user can answer your question or change the request. A thread that
asks a question gets an answer, and stays active. When the last comment of such a thread is your
answer, and nobody replied, leave the thread as it is. A thread that changes a decision of the plan
gets the change, and a line in your report. Regenerate the diff explanation only when the fixes
change what it says.

**`merge-up`: bring a branch of a stack up to date.** The prompt names the lower branch that
changed. Merge `origin/{lower branch}` into the named branch. Resolve each conflict in favour of
the design of the lower branch, because the user settled it there. Run the tests that the merge
touches, and push.

**`restack`: the pull request below this one merged.** Follow the `stacked-prs` skill for the
named pull request.

## When you cannot finish

Report `BLOCKED` when the work needs a decision, such as a review thread that you cannot answer from
the code and the plan, or a conflict between the user's change and the plan. Report `FAILED` when a
build, test or tool error stops you. Leave the branch in a state that builds.

## Report

End your final message with this block, and write nothing after it. Fill every line. Write `none`
where a line does not apply.

```
## Run report
- Result: DONE | BLOCKED | FAILED
- Kind: build | threads | merge-up | restack
- PR: the PR number, and its target branch
- Commits: the count that this session pushed
- Cause: for build, the cause of the failure in one sentence
- Threads: for threads, the count fixed, the count resolved as won't fix, and the count left active
- Decisions changed: each decision of the plan that the user's review changed, or none
- Tests: each suite that you ran, with its pass and fail counts

### BLOCKED: questions
1. One question or blocker per line. Write none for DONE.
```
