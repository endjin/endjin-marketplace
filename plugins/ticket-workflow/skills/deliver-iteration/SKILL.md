---
name: deliver-iteration
description: Sequences, plans and implements the work items of an iteration in one long unattended run. It builds a dependency graph, runs independent chains of tickets in parallel worktrees as PR stacks, stops each chain where the user must decide, and keeps checking the iteration and the PRs so that it picks up answers, merges, failed builds, review comments and new tickets. Use when the user runs /deliver-iteration.
argument-hint: "[iteration name or path] [--width <n>] [--stop]"
disable-model-invocation: true
---

# Deliver an iteration

**Plugin root:** `${CLAUDE_PLUGIN_ROOT}`. **Bindings file:** `.claude/ticket-workflow/project.md` at
the top of the repo. This skill calls it `project.md`. **Before anything else, check that the file
exists.** If it does not, stop, and give the user the message of [The installed
plugin](../../shared/conventions.md#the-installed-plugin). That section also says how to use the
plugin root.

Deliver the work of one iteration: the tickets that `$ARGUMENTS` names by its iteration, or the
current iteration when `$ARGUMENTS` names none.

**Read these three files first.** Every step depends on them.

- [`../../shared/conventions.md`](../../shared/conventions.md): the markers, the stack
  rules, the results of a headless session, and what this command authorises.
- `project.md`: the platform and its location, the
  iteration rule, the worktree folder, the width of a run and the run directory root.
- [`../../shared/per-ticket-loop.md`](../../shared/per-ticket-loop.md): the steps that
  plan and implement each ticket of a chain in headless sessions.

**You are the orchestrator.** You build the graph, launch the sessions, verify what they claim, keep
the ledger, and bring the user what needs a person. **You do not write product code**, and you do
not plan a ticket yourself.

**The iteration is the scope.** The user chose its contents. Never add a ticket to it, never work on
a ticket outside it, and never suggest more work because there is capacity. A ticket that the user
adds to the iteration during the run is in scope from that moment.

**The run is a loop, not a list.** It compares the iteration and its PRs with the ledger, and acts on
each difference. A first start, a later start and a timed check are the same operation. So the user
can leave the run overnight, make decisions in the morning while it still works, and add a ticket
without starting again.

In chat, name each work item by its title, with the id in brackets after it.

Copy this checklist and track your progress:

```
- [ ] 1. Run found or created
- [ ] 2. Iteration read; tickets scoped
- [ ] 3. Graph built: chains, gates, order
- [ ] 4. User confirmed the run (first start only)
- [ ] 5. Worktrees, ledger and timer ready
- [ ] 6. Chains running
- [ ] 7. Check: differences acted on (repeats)
- [ ] 8. Run ended, or stopped; reported
```

## Arguments

- **The iteration.** A name such as `Iteration 2.3`, or a full iteration path. With none, use the
  current iteration, as `project.md` describes.
- **`--width <n>`** sets how many chains work at the same time. The default is the **Parallel chains** binding of
  `project.md`.
- **`--stop`** ends the run of the iteration (step 8). It starts nothing.

## 1. Find or create the run

The run directory is `iteration-<slug>/` under the run directory root, where `<slug>` is the
iteration name in kebab-case. One iteration has one run, so the name does not hold a date.

- **No directory.** This is a first start. Create it, and go to step 2.
- **A directory whose ledger has a heartbeat from this session**, or a heartbeat older than
  **90 minutes**. Adopt the run: read the ledger `state.md`, and go to step 7. A changed `--width`
  replaces the ledger's value.
- **A directory with a newer heartbeat from another session.** A run is live there. Do not start a
  second orchestrator: two of them would launch sessions in the same worktrees. Tell the user that
  the live run picks up their changes at its next check, and stop.

Write the heartbeat, with the time in UTC, at the end of every step 7.

## 2. Read the iteration and scope the tickets

Read the iteration. The script takes the platform and its location from the bindings block of
`project.md`:

```bash
bash "${CLAUDE_PLUGIN_ROOT}/shared/scripts/iteration-snapshot.sh" changes "$RUN_DIR" "<iteration path>"
```

The script prints one row for each ticket and each PR that differs from the accepted snapshot. On a
first start, every row is `ADDED`. Its header comment gives the columns.

**The units of work.** Each work item of the iteration whose type is in the **unit of work** role of
`project.md` is one unit. A unit of work whose child sub-items carry the plan,
as "Splitting a ticket" in `/plan-ticket` describes, is not a unit: its sub-items are. Drop each unit
that is done, as `project.md` defines done, and say so.

**Scope each unit**, without planning it. Read its description and acceptance criteria, its plan if
it has one, and its links. Look at the code only as far as these questions need. Run a broad search
as a mechanical subagent, as [Cost controls](../../shared/conventions.md#cost-controls) sets.
Record in the ledger:

- the areas of the system that it touches;
- whether it adds a database migration, and to which context;
- whether it changes the UI;
- whether it **introduces a design that another unit of the iteration reuses**: a new seam, a new
  concept in the schema, a new page pattern or component;
- each unit that it depends on, with the reason;
- each prerequisite that no unit of the iteration provides: an ADR that is not merged, a spike, a
  decision, or a ticket outside the iteration.

A unit that is too vague to scope is not a failure. Record it as **needs the user**, with the
question.

## 3. Build the graph

**Dependencies.** Unit B depends on unit A when a Predecessor link says so, when B needs the code of
A, when B reuses a design that A introduces, or when both add a migration to the same context. For
two units that only share a migration context, the backlog order decides which comes first.

**Chains.** A chain is a set of units that depend on each other, in dependency order. It becomes one
stack, as [Stacks](../../shared/conventions.md#stacks) defines. Two chains share no
dependency, so they can run at the same time. A unit with no dependency in either direction is a
chain of one.

**Gates.** A unit that introduces a reused design is a gate. The units that reuse it wait until the
user has seen and settled that design. Expect its plan to carry the checkpoint `show-me`. The
plan's checkpoint line is the authority: a chain stops wherever a session reports `SHOW-ME`, and
your scoping only predicts it.

**Order.** Within a chain, the dependency order rules. Between chains, the backlog order rules: the
chain that holds the highest-ranked unit starts first. When a branch of the graph forks, with two
units that both depend on one unit and not on each other, put them in one chain in backlog order. A
stack is a line, and a fork would need a merge of two stacks later.

**Blocked from the start.** A unit with an unmet prerequisite does not start, and neither does a
unit that depends on it. Record what would clear it.

## 4. Confirm the run

On a first start, show the user the graph, and get a go-ahead before you spend anything:

- each chain, with its units in order, and the title, type and state of each unit;
- each dependency, with its reason, so that the user can correct one that you inferred;
- the predicted gates, and what the user must do at each;
- the units that cannot start, and what would clear each one;
- the width, and the cost: a plan session and an implement session for each unit, and follow-up
  sessions for failed builds and review comments. Say that the run is long.

Then ask, with `AskUserQuestion`, whether to write the confirmed dependencies to the platform as
**Predecessor links** (`link-items`). The links make the order visible
on the board, and other people can see them. Without them, the graph lives in the ledger only.

An adopted run does not confirm again. A unit that the user adds to the iteration later needs no
confirmation either: its place in the iteration is the user's authorisation. Tell the user where
you put it.

## 5. Set up the run

**Ledger.** Write `state.md` in the run directory after every step, as the per-ticket loop requires.
It holds the iteration path, the width, the graph, the timer's job id, the heartbeat, and for each
unit: its chain, its state, its branch, its PR, the sessions that ran with their results, the
questions that are open, and the count of build fixes. A unit is in one of these states:

`waiting` · `planning` · `implementing` · `show-me` · `blocked` · `failed` · `ready` · `merged` ·
`removed`

**Status file.** Keep `status.md` beside the ledger: one table for the user, with a row for each
unit that gives its state, its PR and **what it needs from the user**. Rewrite it at every check.

**Worktrees.** Create one worktree for each chain when the chain first starts, in the worktree
folder that `project.md` gives, and run the tool restore that `project.md` names in it once:

```bash
git fetch origin
git worktree add --detach <worktree folder>/iteration-<slug>-c<n> origin/main
```

The worktree is detached, and it holds a branch only while a session works on it. Git lets only one
worktree check out a branch, so a branch that a worktree holds cannot be checked out in the shared
checkout, where the user tries and reviews a PR. A chain keeps its
worktree for the whole run. Never run two sessions in one worktree at the same
time. Do not use the shared checkout: the user works there.

**Timer.** Create one recurring job with `CronCreate`, every 30 minutes at minutes that are not 0
or 30, with this prompt:

> Check the deliver-iteration run in `<RUN_DIR>`. Read `${CLAUDE_PLUGIN_ROOT}/skills/deliver-iteration/SKILL.md`
> and follow its step 7. Do nothing else.

Record the job id in the ledger. Tell the user that the timer lives only while this session lives,
that it fires only when the session is idle, and that it expires after 30 days. A run that is
adopted in a new session creates a new timer, and deletes the old id if `CronList` still shows it.

## 6. Run the chains

Start chains until the count of running sessions reaches the width. For each chain, follow the
per-ticket loop with these inputs:

- **`RUN_DIR`** is the run directory, and **`WORK_DIR`** is the chain's worktree.
- **`BASE_BRANCH`** starts as `main`. For a chain that continues after its gate, it is the branch of
  the gate unit, or `main` when that PR has merged.
- **`PARENT`** is the parent of the unit, or `none`.
- **Skip planning** is never set. A unit that already has a plan that passes the checks skips its
  plan session, as the loop describes.

Every session of the run counts towards the width: plan, implement and follow-up sessions alike.

**The build capacity.** When `project.md` binds a **Build capacity**, count the PRs of the run whose
`<build>` is `inProgress` in the last snapshot. On each platform, `inProgress` covers a build that
runs and a build that waits in the queue. Add one for each session that pushes and that you
launched after that snapshot, because the snapshot does not show its build yet. The next snapshot
replaces these reservations. While the count is at the capacity, launch no session that pushes: an
implement session or a follow-up. Record it as pending work, and launch it at a later check. A plan
session pushes nothing, so it can start.

**Answers to a blocked plan.** When the user answers the questions of a `BLOCKED` plan session,
write the questions and the answers, word for word, to `$RUN_DIR/<id>-answers.txt`. Launch the plan
session again with that file appended to its override text, under the heading
`## Answers from the user`. The session records each answer in the decision brief. Never answer a
question yourself.

When a session exits, the harness calls you. Do step 7 then, because a check costs little and a
session exit is the most likely time for a change.

## 7. The check

Do this step on every wake: a session exit, a timer prompt, or a message from the user that reports
a change. First advance each chain whose session exited, as the per-ticket loop describes. Then read
the differences with the step 2 command, and act on each row. When every row is handled, accept the
snapshot:

```bash
bash "${CLAUDE_PLUGIN_ROOT}/shared/scripts/iteration-snapshot.sh" accept "$RUN_DIR"
```

A row that you cannot handle yet, because its chain is busy or the width is full, goes in the ledger
as pending work. Accept the snapshot anyway, so that the next check does not report it twice.

The words of the table are the words of the snapshot rows: the `<status>` values `active`,
`completed` and `abandoned`, the `<vote>` values `waiting`, `approved` and `rejected`, and the
`<build>` values. The header of `shared/scripts/iteration-snapshot.sh` defines each one, and the
**review signal** section of the adapter says what a person does on the platform to give each
vote. Tell the user that signal when the first PR of the run is Ready for review.

| Difference | Action |
| --- | --- |
| A ticket is `ADDED` | Scope it (step 2) and place it (step 3): a new chain, or the end of the chain that it depends on. Tell the user its place. |
| A ticket is `REMOVED` | It left the iteration. Launch nothing more for it, or for a unit that depends on it. Keep its branch and PR. Record `removed`. |
| A blocked ticket changed | Read it. If its round is now `RESOLVED` and `needs-review` is gone, or its prerequisite is now done, continue its chain at that unit. |
| A ticket became done | Record it. If nobody merged a PR for it, tell the user. |
| A `show-me` PR is no longer a draft | The user settled the design. If the branch has no diff explanation for the PR, launch `/ticket-workflow:implement-ticket <id> --no-show-me` with the implement override, to run the review and the explanation. When that is `DONE`, continue the chain. |
| A Ready PR has a `failed` build | Launch a `build` follow-up. After the third fix for one PR, stop and tell the user. A PR into another PR's branch has a build only when the platform builds it. When the PR below has the same failure, fix the PR below only, then launch a `merge-up` follow-up for this PR. |
| A PR has the vote `waiting` and active threads | The user finished a review. Launch a `threads` follow-up. Then launch a `merge-up` follow-up for each PR above it in the chain, from the bottom up. |
| The `<thread activity>` of a PR with the vote `waiting` changed | A person added a thread or replied in one, for example with the answer to a question of a session. Launch a `threads` follow-up, as the row above. Do nothing when the time is not later than the end of the last `threads` follow-up of that PR: that session made the change. |
| A PR has the vote `rejected` | The reviewer rejected the change. Launch nothing for this PR, or for a unit above it in its chain, and tell the user. Continue the chain when the vote changes. Only Azure DevOps has this vote. |
| A PR is `completed` | Record `merged`. Launch a `restack` follow-up for the PR directly above it in the chain. When the last PR of a chain merges, remove the chain's worktree. |
| A PR is `abandoned` | Stop its chain, and tell the user. |
| A PR is `approved` | Nothing. The user merges. |

**Follow-up sessions.** Launch each one as the per-ticket loop launches a session, in the chain's
worktree, with [`overrides-follow-up.md`](../../shared/overrides-follow-up.md) as the override
text. Add one line at its end: `The plugin root is ${CLAUDE_PLUGIN_ROOT}.` Change nothing else. The prompt is one line that names the kind, the PR, the branch and the work item,
and for `build` the build id, and for `merge-up` the lower branch. Read and verify its report as the
loop describes, and detach the worktree after it as step 6 of the loop does.

**One session for each chain.** When a chain has several things to do, do them in this order: a
`restack`, a `build` fix, a `threads` follow-up with its `merge-up` sessions, a finish after a
show-me stop, and then the next unit.

**Do not touch a branch that the user is working on.** A draft PR at the show-me stage belongs to
the user until they mark it Ready. A Ready PR with active threads and no `waiting` vote belongs to
the user too: they may still be writing the review. Wait for the signal.

**Tell the user only what changed.** After a check that changed nothing, say nothing, or one line
for a timer prompt. After a change, give the changed rows of `status.md`. When the user returns
after a long gap, give the whole table, with what each unit needs from them first.

Collect the register rows and the register drift that the sessions report, as the per-ticket loop
describes. Show them with the status, and write a row only after the user confirms it.

## 8. End or stop the run

**The run ends** when every unit of the iteration is `merged` or `removed`. Delete the timer with
`CronDelete`, remove the worktrees that remain, and give the final report: each unit with its PR,
the sessions that it took, the questions that the user answered, and the build fixes.

**`--stop`**, or a request to stop, ends the run early. Delete the timer. Do not stop a session that
is running unless the user asks: a half-finished branch is worse than a finished one. Leave the
worktrees, the branches and the PRs. Say in the report what each chain was doing, so that a later
`/deliver-iteration` can adopt the run.

A unit is never closed by this skill. The state of a work item changes only as the project's process
sets.

## Limits

- **The session must stay alive.** The timer and the session exits wake this session only. If the
  machine sleeps or the session ends, the run pauses, and a missed timer does not fire later. Start
  `/deliver-iteration` again to adopt the run.
- **The sign-in can expire.** The scripts and the platform tools use the sign-in that the adapter
  names. When a read fails for that reason, stop launching sessions, tell the user, and check again
  at the next timer.
- **Builds queue.** A follow-up that pushes adds a build, so a wide run can wait on builds more than on
  sessions. The **Build capacity** binding keeps the run under the limit of the platform.
- **The graph is a prediction.** Scoping reads tickets, not plans. When a plan session finds a
  dependency that the graph missed, its report says so. Move the unit, and tell the user.
