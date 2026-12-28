---
name: implement-batch
description: Plans and implements a sequence of related work items in one unattended run. Each ticket runs /plan-ticket and /implement-ticket in a fresh headless Claude session, and the branches and pull requests stack on each other. Use when the user runs /implement-batch with a parent work item, a list of work-item ids or a description of the work.
argument-hint: "<parent-id | work-item-id... | description> [--worktree] [--skip-planning]"
disable-model-invocation: true
---

<!-- cspell:ignore workitem oneline -->

# Implement a batch of tickets

**Plugin root:** `${CLAUDE_PLUGIN_ROOT}`. **Bindings file:** `.claude/ticket-workflow/project.md` at
the top of the repo. This skill calls it `project.md`. **Before anything else, check that the file
exists.** If it does not, stop, and give the user the message of [The installed
plugin](../../shared/conventions.md#the-installed-plugin). That section also says how to use the
plugin root.

Run a **sequence** of tickets end to end: the work that `$ARGUMENTS` describes.

**Read [`../../shared/conventions.md`](../../shared/conventions.md) and
`project.md` first.** The first holds the
markers, the stack rules and the rules of a headless session. The second holds the platform and its
location, and the other facts of this project. Do each action on the platform through the
operations of [`operations.md`](../../shared/operations.md), as the adapter maps them.

Each ticket gets a **`/plan-ticket`** session and then an **`/implement-ticket`** session. Each
session is a **fresh headless Claude session**, so no ticket inherits the context of another.

The usual input is a **parent work item** whose children are the batch. That is a container with its
units of work, or a unit of work with its sub-items, as the roles of `project.md` give them.

**You are the orchestrator.** You resolve the order, check the gates, launch the sessions, verify
what they claim, and report. **You do not write product code.** A session that runs
`/implement-ticket` makes every code change.

**Running this skill authorises the sessions' writes.** The project instructions say to confirm
work-item and PR changes and to ask before a push. The user's `/implement-batch` command, and the
go-ahead in step 3, are that permission for the plans, branches, pushes and PRs of the confirmed
tickets. They do not cover the approval registers. Step 7 handles those.

In chat, name each work item by its title, with the id in brackets after it. Never give a bare id.

Copy this checklist and track your progress:

```
- [ ] 1. Ticket set resolved
- [ ] 2. Order set; no blocker on the parent
- [ ] 3. User confirmed the run
- [ ] 4. Run directory, ledger and checkout ready
- [ ] 5. Every ticket planned, implemented and verified (or skipped)
- [ ] 6. Failures handled
- [ ] 7. Reported to the user
```

## Arguments

`$ARGUMENTS` is **one of** these: a parent work-item id, a list of work-item ids, or a free-text
description of the work. Two flags can follow it, and each flag applies to the **whole run**:

- **`--worktree`** runs the batch in one isolated git worktree (step 4).
- **`--skip-planning`** launches no plan sessions (step 5).

If `$ARGUMENTS` is empty, ask the user what to implement before you do anything else.

## Scope

This skill **plans and implements**. It does not merge or complete a PR. The user completes every PR
after the run, with the `stacked-prs` skill.

## 1. Resolve the ticket set

- **Parent id.** Read the parent with `read-item`. Then read the children with `read-items`, with
  the title, the state, the type, the tags, the board column and the Done half of the board column.
- **Id list.** Fetch those ids. If they share a parent, read the parent too.
- **Description.** Search with `find-items`, by text or for the work items of the user. Propose the
  set that you found, and confirm it with the user before you go on.

**Drop** each child that is already done, as `project.md` defines
done, and say so.

## 2. Read the parent for the order and the blockers

Read the parent's description, acceptance criteria and **comments**. They hold the real instructions
for the run: the order, the phase boundaries, and constraints that the children do not repeat.

**Set the order** from the first of these sources that applies:

1. An order that the parent states, such as a numbered phase list or "PR 1 of 4".
2. **Predecessor** and **Successor** links between the children, from the links of each child
   (`read-links`). Sort them topologically.
3. The order in which the platform returned the children.

Tell the user which source you used.

**Then look for documented blockers on the parent.** A blocker is any of these:

- The parent has the **`needs-review`** tag, or a comment whose first line is
  `Review round N: OPEN`. [`../../shared/conventions.md`](../../shared/conventions.md)
  defines these markers.
- The parent names an **ADR that is not yet merged into `main`**, and **no ticket in this batch
  writes it**. The next subsection covers an ADR that the batch writes.
- The parent has a **child sub-item for a spike or a decision** that is not done, and that sub-item is
  not in the batch. `/plan-ticket` step 3 creates these sub-items.
- The parent has a **Predecessor** link to a work item that is not done, by the step 1 rule.
- The parent's text states a dependency on another team, an environment or a date.

If a blocker exists, **report it to the user and stop.** Do not launch any session. Name the blocker,
the work item that holds it, and what would clear it. This step does not check blockers on a
**child**. `/plan-ticket` and `/implement-ticket` check those for each ticket.

### ADRs written inside the batch

A batch often carries its own architectural decision: one child writes an ADR, and later children
implement against it. That is a question of **order, not a blocker**.
[ADRs written inside the run](../../shared/per-ticket-loop.md#adrs-written-inside-the-run)
has the rules. Put the ADR ticket before every dependent ticket, and record the three facts of the
in-run ADR in the ledger.

## 3. Confirm the run

Show the user these items, and get a go-ahead before you spend anything:

- the ordered ticket list, with the title, type and current state of each ticket;
- the source of the order;
- the **branch stack** that the run will build (step 4);
- the cost: a plan session and an implement session per ticket, or an implement session only under
  `--skip-planning`. Say that the run is long either way.

## 4. Set up the run

**Preconditions.** Without `--worktree`, the shared checkout must be clean, with `main` checked out
and level with `origin/main`. With `--worktree`, the worktree path must not exist yet. Refuse
otherwise, because a batch run over a dirty tree cannot recover.

**Run directory.** Create `batch-<run-id>/` under the run directory root that `project.md` gives. `<run-id>` is
`<parent-id>-$(date +%Y%m%d-%H%M%S)`, or the first ticket id when there is no parent. The folder
holds one log per session and a `state.md` ledger.

**Write the ledger after every step**, not at the end. The run outlives your context window, and a
resumed session reads the ledger to continue. Record the flags, the ticket order, the in-batch ADR,
`BASE_BRANCH`, and the outcome of each session. A resumed session must not plan a run that started
with `--skip-planning`.

**Branch stack.** Ticket 1 branches from `main`. Ticket N branches from ticket N-1's branch, and its
PR **targets ticket N-1's branch**. `BASE_BRANCH` names the branch that the next ticket stacks on.
It starts as `main`. Nothing waits for a merge, so the run needs nobody to watch it. The user merges
the stack from the bottom up afterwards.

**`--worktree`.** Create **one** worktree for the whole run, in the **worktree folder** that
`project.md` gives:

```bash
git fetch origin
git worktree add --detach {worktree folder}/batch-<run-id> origin/main
```

The worktree is detached, and it holds a branch only while a session works on it. Git lets only one
worktree check out a branch, so a branch that a worktree holds cannot be checked out in the shared
checkout, where the user tries and reviews a PR.

Run the **tool restore** command of `project.md` in it once, before the first session, if the
binding has one. Launch every session with the worktree as its working directory. The sessions start
the app there with the **app start in a worktree** command of `project.md`, so its ports do not
collide with an app in the shared checkout.

Without the flag, the run uses the shared checkout, and the sessions switch its branch as they go.
An app that already runs from the shared checkout then serves the wrong code. Suggest `--worktree`
if the user keeps working in the shared checkout during the run.

## 5. Run the per-ticket loop

Read [`../../shared/per-ticket-loop.md`](../../shared/per-ticket-loop.md), and follow
it for the whole batch as **one chain**. That file holds the steps for each ticket: the override
text, the plan session, the plan check, the implement session, the outcome check, the show-me stop
and the failure rules.

Set its inputs like this:

- **`RUN_DIR`** is the run directory of step 4.
- **`WORK_DIR`** is the run's worktree under `--worktree`, and the repo root otherwise.
- **`BASE_BRANCH`** starts as `main`.
- **`PARENT`** is the parent work item, or `none`.
- **Skip planning** is set under `--skip-planning`. The flag asserts that every ticket already has
  a reviewed plan. One common case is a parent planned as one unit, as `/plan-ticket` describes in
  "Splitting a ticket".

## 6. When the chain stops

A batch is one stack, so a stop of the chain ends the run. Go to step 7.

- **A failure or a block.** Report the ticket, the reason and what would clear it.
- **A show-me stop.** Name the draft PR, and tell the user how to continue: refine the design on the
  branch, run `/ticket-workflow:implement-ticket {id} --no-show-me` to finish that PR, and then run
  `/ticket-workflow:implement-batch` again for the tickets that remain. The new run stacks on `main`, so the user
  merges the finished PRs first, or stacks the new run by hand.

This skill does not watch the PR builds. Say so in step 7.

## 7. Report

Under `--worktree`, leave the worktree in place. Otherwise, switch the shared checkout back to `main`
once every branch is pushed. Then report:

- the **branch stack** and the **PR for each ticket**, in merge order from the bottom up, with the
  target branch and the draft or Ready state of each PR;
- the tickets that were **skipped or blocked**, and what would unblock each one;
- for each ticket, the test results, what the session verified in the running app, and the path of
  its diff explanation, from the session reports;
- any **ADR written during the run**: its path, the ticket that wrote it and its PR. When `project.md`
  binds an **approval of a record**, remind the user that the record waits for that approval;
- anything that the extra plan checks of a session reported, such as register drift, listed
  once;
- the **run directory** path, so that the user can read the logs and the ledger later;
- a reminder that **nothing is merged**. Each PR merges into `main` by the method of
  `branch.merge_method`. After each merge, the PR above needs a retarget, and after a squash or a
  rebase merge it **also** needs a merge of `main` into its branch. A retarget alone then leaves the
  merged ticket's changes in the next PR's diff. Point the user at the **`stacked-prs`** skill,
  which owns these steps. Do not restate them.

**Register rows come last.** Skip this part when `project.md` binds no approval registers. The
sessions do not write to the approval registers, because a headless session cannot get the
confirmation that the project instructions require. Each session lists the exact rows that its
ticket needs: an ADR, an NFR, or new third-party IP. Collect them, and show them to the user in one
table. Write them only after the user confirms, as the **approval registers** binding describes. A
PR must not merge before its items are approved.
