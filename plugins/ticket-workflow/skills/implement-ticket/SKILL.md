---
name: implement-ticket
description: Implements one or more planned work items, each on its own feature branch with its own pull request, and takes each PR through code review to Ready and a green build, with a diff explanation for any change beyond documentation. It can stop to show a new design to the user before the review. Several work items, such as the sub-items of a split unit of work, become a stack of PRs. Use when the user runs /implement-ticket with work-item ids.
argument-hint: "<work-item-id>... [--worktree] [--show-me | --no-show-me]"
disable-model-invocation: true
---

# Implement a ticket

**Plugin root:** `${CLAUDE_PLUGIN_ROOT}`. **Bindings file:** `.claude/ticket-workflow/project.md` at
the top of the repo. This skill calls it `project.md`. **Before anything else, check that the file
exists.** If it does not, stop, and give the user the message of [The installed
plugin](../../shared/conventions.md#the-installed-plugin). That section also says how to use the
plugin root.

Implement the work items named in `$ARGUMENTS`. Do all ticket and PR interaction through the
platform operations of [`operations.md`](../../shared/operations.md), as the adapter that
`project.md` names maps them.

**Arguments.** `$ARGUMENTS` holds one or more work-item ids, optionally followed by
**`--worktree`** and by **`--show-me`** or **`--no-show-me`**. If no id is given, ask the user which
work item to implement first. With `--worktree`, do the work in an isolated git worktree (step 2).
The other two flags override the plan's checkpoint (stage 4 of step 1). With several ids, each work item
gets its own branch and PR, and the PRs stack, as "Several work items: a stack of PRs" below
describes.

**Running this skill authorises its pushes.** The project instructions say to ask before you push.
The user's
`/implement-ticket` command is that permission for the feature branches and pull requests that this
skill creates. It does not cover any other branch.

**Read [`../../shared/conventions.md`](../../shared/conventions.md) and
`project.md` first.** The first
defines the tag rules, the stack rules and the review-round markers that the
gate below checks. The second gives the platform and its location, the plan field for each
work-item type, and the branch names.

Copy this checklist and track your progress:

```
- [ ] 1. Preconditions pass for every work item
- [ ] 2. Implemented on a feature branch; draft PR open
- [ ] 3. Definition of done met; shown to the user where the checkpoint says; PR Ready
- [ ] 4. Review loop ended clean
- [ ] 5. Diff explanation committed (or skipped, with the reason)
- [ ] 6. PR build green (or skipped, with the reason)
- [ ] 7. Reported to the user
```

With several work items, repeat steps 2 to 6 for each item, and track each item separately.

## 1. Check the preconditions

Run the stages in order, **for each work item**, cheapest first. **Refuse at the first failure**:
stop, tell the user, and do not start coding. Do not fetch the full work item until stages 1a to 1c
pass.

**Stage 1a — state and tags.** Read the state and the tags with `read-item-summary`, or with
`read-items` for several ids. **Refuse** if the `needs-review` tag is present.

**Stage 1b — the review rounds.** List the comments (`list-comments`) and normalise each
first line as `conventions.md` defines. Fail closed:

- **If any first line starts `Review round`**, proceed only if every such line ends `: RESOLVED`.
  Any other ending refuses: `: OPEN`, a suffix after the marker, or anything unrecognised.
  Comments **newer than the newest round comment** may record fresh blocks: apply the resolved test
  to each, and refuse on any failure. Ignore older non-round comments.
- **Otherwise**, apply the resolved test to every comment. Any comment that fails refuses. Quote the
  offending first lines, truncated, so the user can judge them at a glance.

**Stage 1c — the parent, when the review ran there.** Apply this stage **only** when the ticket has
**no** `Review round` comment of its own and has a parent link. The
plan was then reviewed on the parent. Apply stages 1a and 1b to the parent's tags and round comments,
and **refuse** if the parent carries `needs-review` or has a round that is not `: RESOLVED`. Name the
parent in the refusal. Ignore the parent's free-text comments: they are its own discussion.

**Stage 2 — the plan.** Once stages 1a to 1c pass, make two calls:

1. `read-item`. This returns every field and the child and Related links.
2. `read-items` with the state, the type and the title of the prerequisite candidates, and with
   the board column and the Done half of the board column, because the done rule can use them.
   These are the child sub-items of the ticket. When the **sub-item under a sub-item** binding of
   `project.md` is set and the ticket is a sub-item, they are its Related work items, because
   `/plan-ticket` then puts the prerequisites under the parent with a Related link. Skip the call
   when there are none.

Refuse if:

- the plan field has no plan heading;
- the plan references an ADR that is **not yet merged into `main`**; or
- a prerequisite sub-item is **not yet done**, as `project.md` defines done: an `ADR:` sub-item, or
  a spike or decision sub-item that the plan names as blocking.

**A refusal names what blocked and how to unblock it:** run `/ticket-workflow:plan-ticket {id}`, or follow the
unblock steps in `conventions.md`.

Read the full comment thread only when the plan is ambiguous. It is not part of the default intake.

**Stage 3 — the model.** Read the `**Implementation model:**` line under the plan heading, and
compare it with your own model, as
[Session models](../../shared/conventions.md#session-models) describes. If they differ,
say so, and ask the user whether to continue or to switch with `/model` and run the skill again. If
the plan has no such line, apply the criteria in Session models, and tell the user which model you
recommend and why. Do not refuse on a mismatch. With several work items, check each plan, and ask
once.

**Stage 4 — the checkpoint.** Read the `**Checkpoint:**` line under the plan heading, as
[Checkpoints](../../shared/conventions.md#checkpoints) defines. A plan with no such line
has the checkpoint `none`. A flag in `$ARGUMENTS` overrides the line for every work item of the
run: `--show-me` sets `show-me`, and `--no-show-me` sets `none`. Tell the user the checkpoint of each
work item, and its source, before you start.

In a stack, a `show-me` item stops the stack. Do not branch the next item until the user settles
the design, because the next item builds on it.

## Several work items: a stack of PRs

With several work items, such as the sub-items of a split unit of work, give **each work item its own branch
and PR**, and **stack** them. Never open several PRs that all target `main`. Each later PR then
either repeats the earlier items' changes in its diff, or fails to build without them.

- **Order.** Use the order that the parent's plan sets. Otherwise, use the Predecessor links between
  the items, and then the order of `$ARGUMENTS`. Tell the user which source you used.
- **The base.** The first item's branch comes from `origin/main`, and its PR targets `main`. Each
  later item's branch comes from the previous item's branch, and its PR targets that branch. In the
  steps below, **the base** means `main` for the first item, and the previous item's branch for each
  later item. With one work item, the base is always `main`.
- **One item at a time.** Finish steps 2 to 6 for an item before you branch the next item. The
  review fixes are then in the base before the next item starts.
- **Stop on a failure.** If an item cannot reach Ready, do not stack the next item on it. Stop, and
  report the stack so far.
- **Merging.** The user completes the PRs from the bottom of the stack up. After each merge, the PR
  above needs a retarget at `main`. After a squash or a rebase merge, it also needs a merge of `main`
  into its branch. The `stacked-prs` skill owns those steps.

## 2. Branch and implement

**Resume a run that stopped at the show-me stage.** If `origin` already has the work item's branch
with an active PR, do not branch again. Switch to that branch, read what changed since the earlier
run, and continue at step 3.

1. **Branch.** Fetch `origin`, then create the branch from `origin/{base}`. Name it as the
   **Branch name** binding of `project.md` gives, such as `feature/{id}-{slug}`, or
   `bugfix/{id}-{slug}` for a defect, a type of `types.defect`. `{id}` is the id of the work item that the branch implements,
   and `{slug}` is a short kebab-case name. `{branch}` below means that name. Never work directly on
   `main`, and do not rebase a shared branch.

   With **`--worktree`**, create a detached worktree under the **worktree folder** that
   `project.md` gives, then create the branch in it:

   ```bash
   git worktree add --detach {worktree folder}/{id}-{slug} origin/{base}
   cd {worktree folder}/{id}-{slug}
   git switch -c {branch} origin/{base}
   ```

   The worktree is detached, and it holds a branch only while you work on it. Git lets only one
   worktree check out a branch, so a branch that a worktree holds cannot be checked out in the
   shared checkout, where the user tries and reviews a PR. Step 7 detaches it. Do all the work in that
   directory. Create each later branch of a stack in the same worktree, with the same
   `git switch -c {branch} origin/{base}`. Use a worktree for a risky change, or to run
   several implementations in parallel.
2. **Implement the plan.** Follow the plan section, the agent instructions file of `project.md`,
   the scoped rules of the repo for the files you touch, and the accepted decision
   records that the **decision records** binding gives. Do not cite a work-item id in a code
   comment. The branch, the commits and the PR hold that link, and a comment must stay true after
   the work item closes.
3. **Write the tests with the code.** Add or extend the tests that the plan calls for, at every level
   the change touches.
4. **Commit in small steps.** Before **every** commit, the code must be lint and format clean, and
   the relevant tests must pass. Split non-trivial work into several commits, and push after each
   one. End each commit message with the `Co-Authored-By` trailer that your session's attribution
   settings specify.
5. **Open a draft PR after the first push**, so progress is visible early: `open-pr`, as a draft,
   with the base as its target, and the branch's work item linked. In a stack, say in the PR
   description which PR it stacks on.

**Build, lint and test commands** come from the **commands** binding of `project.md`. If it gives no
command for a part of the system that the change touches, stop and ask the user. Do not invent one.

## 3. Meet the definition of done

Do **not** mark the PR Ready until all of these hold:

- The code is lint and format clean.
- Every test suite that the change touches passes. A run that reports zero tests is a failure, not a
  pass.
- A user-visible change is **verified in the running app**, with the tools that the **app
  verification** binding of `project.md` names. With none, verify it as the project instructions
  say.
- Any documentation the plan requires is written. When `project.md` binds an agent instructions
  file, update it if the change affects how the repo is built, run or tested. With none, name the
  change in the PR description. Follow the **Docs conventions** binding of `project.md` for the name and
  the place of a new document. Read the documentation register, `writing.docs_register` of the
  **Writing register** binding, before you create a file under the documentation paths, because a path-scoped rule fires on read,
  not on write. With none, read `${CLAUDE_PLUGIN_ROOT}/rules/writing-docs.md`. When `docs.wiki` is
  `yes`, read the wiki rules of the adapter too.
- A new or changed decision record has had a **trim pass**, before the review loop starts. Re-read
  the draft against **Level of detail**, as the `docs.level_of_detail` binding gives it, and cut each
  fact that does not change which option wins or what the signer agrees to. For each cut fact that the implementer
  needs, propose a destination: the acceptance criteria or plan of its implementing story. Show the
  proposals to the user, and write nothing to another work item until the user confirms. A draft over
  the word budget of the `docs.adr_max_words` binding usually needs a second pass.
- **When `project.md` binds approval registers**, every new piece of third-party IP, and every new
  ADR or NFR, has a row in its approval register. The PR description lists the items that still
  need approval. Follow the **approval registers** binding: confirm the rows with the user before
  you write them. The PR can be Ready, but it must not merge until each item is approved.

Write the PR description and every ticket or PR comment in the ticket register, as the **Writing
register** binding gives it. With none, use `${CLAUDE_PLUGIN_ROOT}/rules/writing-tickets.md`. Keep the PR description within the limit that the adapter gives
for `open-pr`. Put any overflow in a PR comment thread.

When all of these hold, push. If no PR exists yet, create it as a draft.

### Show the work to the user

Apply this stage when the checkpoint from stage 4 of the preconditions is **`show-me`**. Skip it
when the checkpoint is `none`.

The user refines a new design after they see it. The review loop and the diff explanation cost the
most, so they run on the design that the user accepts, not on the first draft.

1. **Keep the PR a draft.** Start the app if the change is user-visible, and leave it running.
2. **Show the design, not the diff.** Tell the user, in at most 300 words:
   - each decision of the plan's brief, and where the code departs from it;
   - the new seams, schema changes, routes and URLs;
   - each new page or component, with the URL to open it and a screenshot;
   - each place where you kept a parallel path beside existing code, and the refactor that removes
     it.
3. **Stop, and wait for the user.** Make each change that the user asks for, with its tests, and
   keep the definition of done true. Record each change of a decision in the plan's brief. If the
   user states a design preference that applies beyond this ticket, and `project.md` binds a **design
   principles** file, propose a line for that file, and
   add it when the user agrees.
4. **Continue when the user says the design is settled.** Do not take silence, or a question, as
   that answer.

**A headless session cannot stop.** It leaves the PR a draft, skips steps 4 to 6, and reports the
checkpoint as its override describes. The work that depends on this ticket waits for the user.

**To resume**, the user runs `/ticket-workflow:implement-ticket {id} --no-show-me` after they refine the design.
Step 2 then finds the branch and the draft PR, and the run continues from here.

### Mark the PR Ready

Mark the PR Ready with `update-pr`.

## 4. Run the review loop

Repeat until a pass finds **no further significant issues**, or until the round cap in
[Cost controls](../../shared/conventions.md#cost-controls) is reached. Minor nits may remain:
use judgement.

**A documentation-only PR** changes only files under the **documentation paths** of `project.md`.
When `project.md` binds a **documentation review** skill, review such a PR with that skill
(`{skill} origin/{base} --round N`) instead of the code review. With no such binding, use the code
review of item 1. A documentation review such as `review-adr` classifies each finding as
an error, a detail, a design-question or a deferred item. Fix each error. Cut each detail, and
propose its destination as the trim pass does. Add each design-question to the document's open
questions, then reply on its thread with that reference and resolve it as won't fix.
Handle a deferred item as step 3 describes. Never fix a finding by adding a mechanism to an ADR:
state the outcome that must hold, and defer the mechanism to the implementing story.

1. **Review.** For any other PR, launch the `ticket-workflow:code-reviewer` agent in each
   round, as [Reviewer agents](../../shared/conventions.md#reviewer-agents) describes. Do not run
   the code review skill in this session. The agent runs the **code review** skill that
   `project.md` binds, such as `code-review`, against the branch's changes
   (`origin/{base}...HEAD`), on the model of its agent file. Thus each round has the same process
   and the same model, whatever the session's model. The agent then adds checks for a weak test and
   for a mismatch with the plan. When the skill is unavailable, the agent makes the full review
   itself, and the last line of its report is `Skill run: no`. Say once in your output that the
   bound skill did not run, with the reason.

   Give the agent the name of the code review skill, the effort of the round, the base, the list of
   changed files and the plan. From round 2, also give it the previous round's findings, the commits
   that fixed them, and the head commit that the previous round reviewed. The agent then reviews
   only the commits since that head, as Review rounds in Cost controls asks.
   - **Round 1** runs at `xhigh` effort. Use `max` only when the PR changes security, access
     control, concurrency or a migration that changes data.
   - **Later rounds** run at `high` effort, with the re-review brief in Cost controls: the previous
     round's findings, and the commits that fixed them.

   Post the findings with the platform operations below, not with the skill's own posting options.
   Never start an `ultra` review yourself: it is a billed cloud review that the user triggers.
   Suggest it if a deeper pass seems worthwhile.
2. **Record.** Post each finding as its own PR thread with `comment-pr`, anchored to the file and
   line.

   When you fix a finding before you post it, post one thread that holds the finding and its
   resolution, and resolve it as fixed. The adapter says whether the thread can be resolved when it
   is created.
3. **Address each finding.**
   - **Fix it.** Apply the fix and push. Reply on the thread (`reply-pr-thread`) with what changed,
     then resolve it as fixed (`resolve-pr-thread`).
   - **False positive or won't fix.** Reply with the justification, and resolve it as won't fix.
     Never leave a finding silently open.
   - **Owned by another work item.** Reply with that work item's title and id, as Cost controls
     describes, and resolve the thread as won't fix.
4. **Re-review** once every finding from the pass is addressed and pushed. If the last round was the
   last one that the cap allows, do not review again. Ask the user whether to run one more round, and
   say in step 7 that the last round's fixes were not re-reviewed. A headless session cannot ask, so
   it only reports this.

## 5. Generate the diff explanation

**Gate: documentation changes need none.** Skip this step when every file that the PR changes is
under the **documentation paths** of `project.md`. An ADR, an NFR or a glossary change is prose
that a reviewer reads directly, so an explanation adds nothing. Say in step 7 that you skipped it,
and why. Also skip it when `project.md` binds no **diff explanation** skill.

**Gate: Ready only.** Read the draft state with `get-pr`. If
the PR is still a draft, skip this step, and say in step 7 that you skipped it and why.

When the PR is Ready, run the **diff explanation** skill of `project.md`, such as `explain-pr`, with
the PR number. It generates the
explanation, commits it, and comments on the PR. Do not restate or apply its conventions here:
that skill is their only source.

## 6. Get a green build

A PR is not finished while its build is red. Watch the build of the Ready PR after the **last
push**, and fix each failure, until one build of the final commit is green.

**Gate: Ready only.** Skip this step for a draft PR, and say so in step 7.

**Gate: a PR build.** Skip this step when `project.md` binds no **PR build**, and say in step 7 that
no build was watched.

1. **Wait for the build** (`wait-pr-build`). Note the time of the last push, in UTC. Run the script
   **in the background** (`run_in_background`), because a build takes longer than a foreground call
   allows:

   ```bash
   bash "${CLAUDE_PLUGIN_ROOT}/shared/scripts/wait-for-pr-build.sh" {pr-number} {push-time, as 2026-12-04T12:59:00Z}
   ```

   The harness calls you again when the script exits. Do not poll it. A build can wait a long time
   for a free agent, and that wait is not a failure. The script prints one line:

   - **`succeeded {build-id}`** ends this step.
   - **`no-build`** means that no build was queued in ten minutes. A PR that targets another
     feature branch can have no build policy. Skip the step, and say in step 7 that the build runs
     after the PR is retargeted at `main`.
   - **Exit status 1, with no line,** means that the script could not read the platform. A build
     can exist. Stop, and report the error that the script printed.
   - **`failed`**, **`partiallySucceeded`** or **`canceled`**, with the build id, goes to item 2. For
     `canceled`, first check whether a person cancelled the build. If so, stop and report it.
2. **Find the cause before you change anything.** Read the build with `get-build`. Then read the
   log of each failed step with `read-build-log`. State the cause in
   one sentence, with the log line that proves it. Reproduce it locally when a local command can.
3. **Fix the cause.**
   - **The change caused it.** Fix the code or the test, run the failed suite locally, and push.
   - **A test that fails only sometimes.** That is a defect, not bad luck. If the PR added or
     changed the test, fix it. If not, retry the stage once, and tell the user the test name and
     the build id, so that they can decide on a bug.
   - **The infrastructure caused it**, such as a lost agent or a failed package download. Retry the
     stage once with `retry-build`.

   Never get a green build by weakening the check. Do not skip or delete a test, loosen an
   assertion, raise a timeout with no measured reason, or suppress a warning.
4. **Review a fix to product code.** Run one review round over the fix commits, with the re-review
   brief in [Cost controls](../../shared/conventions.md#cost-controls). A fix to a test or
   to the build needs no round. Regenerate the diff explanation only when the fix changes what the
   explanation says.
5. **Wait again**, from item 1, with the time of the new push or the retry.

**Stop after three failed builds**, or sooner when a build fails for the same cause after its fix.
Explain what you tried, and ask the user how to continue. A headless session cannot ask, so it
reports the failing build and the cause.

Stop the watch when the PR completes or is abandoned.

## 7. Report

Under `--worktree`, detach the worktree after the last push, so that the user can check out each
branch in the shared checkout: `git switch --detach`. Leave the worktree in place.

Tell the user, for each work item:

- the PR link, its target branch, and whether it is Ready or still a draft;
- the test results, and what you verified in the running app;
- the model the session ran on, and the model that the plan recommended;
- how many review rounds it took, the number of significant findings in each round, and any threads
  left open, with the justification;
- the path of the diff explanation, or why it was skipped;
- the build: the id of the green build, each failure with its cause and fix, or why the step was
  skipped;
- the checkpoint, and each design change that the user made at the show-me stage.

For a stack, list the PRs in merge order, from the bottom up. Remind the user that each PR needs the
`stacked-prs` steps after the PR below it merges.
