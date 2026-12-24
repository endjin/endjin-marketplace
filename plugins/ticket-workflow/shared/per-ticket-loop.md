# The per-ticket loop of an unattended run

<!-- cspell:ignore oneline -->

`/implement-batch` and `/deliver-iteration` both run this loop. It takes one **chain**: an ordered
list of tickets that become one stack, as [Stacks](conventions.md#stacks) defines. For each ticket
it runs a `/plan-ticket` session and then an `/implement-ticket` session. Each session is a **fresh
headless Claude session**, so no ticket inherits the context of another.

**You are the orchestrator.** You launch the sessions, verify what they claim, and keep the ledger.
**You do not write product code.**

## What the caller sets

| Name | Meaning |
| --- | --- |
| `RUN_DIR` | The folder of the run, under the run directory root, `folders.run` of `project.md`. It holds the ledger `state.md` and one log for each session. |
| `WORK_DIR` | The working directory of the chain: a worktree of its own, or the shared checkout. Two chains never share one. |
| `BASE_BRANCH` | The branch that the next ticket stacks on. It starts as the chain's start base, which is the default branch unless the caller names another branch. |
| `PARENT` | The parent work item of the tickets, or `none`. |
| Skip planning | When set, the loop launches no plan session. |
| The in-run ADR | The ticket that writes an ADR, the ADR's path, and the later tickets that depend on it. See [ADRs written inside the run](#adrs-written-inside-the-run). |

**Write the ledger after every step**, not at the end. The run outlives your context window, and a
resumed session reads the ledger to continue. Record the ticket order of each chain, `BASE_BRANCH`,
the in-run ADR, the state of each ticket and the outcome of each session.

A caller that runs several chains runs each chain as its own state machine. Start the session of one
chain in the background, and advance the chain whose session exits. The steps below describe one
chain.

## ADRs written inside the run

A chain often carries its own architectural decision. One ticket writes an ADR, and later tickets
implement against it. That is a question of **order, not a blocker**.

A ticket writes an ADR when its title starts `ADR:`, when its title or body says so, or when its
plan names a new ADR file. Put the ADR ticket **before** every dependent ticket, in the same chain,
with or without a Predecessor link.

The tickets stack, so the ADR file is on `BASE_BRANCH` and is **in the working tree** of every later
ticket. So:

- Dependent tickets **treat the ADR as merged** and implement against it. They do not wait, and they
  do not record it as a blocker.
- **No ticket changes the ADR's Status line.** Its approval follows the **approval of a record**
  binding of `project.md`.
- If the **ADR ticket fails**, the chain **stops**.

An ADR that **no ticket in the chain writes** stays a blocker. So does a **new** ADR that a plan
session finds it needs during the run. Nobody put that ADR in the order, so its session reports
`BLOCKED`, and the chain stops.

## 1. Before each session

Put the working directory on the stack:

```bash
cd "$WORK_DIR" && git fetch origin && git switch --detach origin/<BASE_BRANCH>
```

Check that `git status --porcelain` is empty first. A session that left uncommitted changes is a
failure.

## 2. Build the override text

Each session gets an override prompt from a template in this folder:

- [`overrides-plan.md`](overrides-plan.md) for the `/plan-ticket` session;
- [`overrides-implement.md`](overrides-implement.md) for the `/implement-ticket` session.

Build the files with the script. Do not substitute the placeholders by hand:

```bash
export TICKET=<id>
N=<position> TOTAL=<count> PARENT=<parent-id or "none"> BASE_BRANCH=<branch> \
ADR_PATH=<path or empty> ADR_TICKET=<id or empty> \
  bash "<plugin root>/shared/scripts/build-override.sh" plan "$RUN_DIR/$TICKET-overrides-plan.txt"
```

Set `TICKET` on a line of its own, before the command. The shell expands `$TICKET` in the file name
before the command runs, so an assignment on the command line itself gives the file the name
`-overrides-plan.txt`. A shell keeps no variable from one tool call to the next: set `TICKET`,
`RUN_DIR` and `WORK_DIR` again in each call that uses them.

Use `implement` in place of `plan` for the implement override. Leave `ADR_PATH` and `ADR_TICKET`
empty when the ticket has **no dependency on an in-run ADR**, and the script removes the ADR
section. The script fails when a variable is missing or a placeholder survives. Fix the input and
run it again. The script fills the facts of the project, such as the default branch and the app
commands, from the bindings block of `project.md`.

When the run skips planning, build the **implement** override only.

A caller can append text to an override file after the script writes it, such as the answers of the
user to the questions of a blocked plan session.

## 3. Launch the plan session

**Skip this step when the run skips planning, or when the ticket already has a plan that passes the
checks of step 4.** Say in the ledger which one applied.

```bash
cd "$WORK_DIR" && claude -p "/ticket-workflow:plan-ticket <TICKET>" --model opus \
  --plugin-dir "<plugin root>" \
  --permission-mode bypassPermissions \
  --output-format stream-json --verbose \
  --append-system-prompt "$(cat "$RUN_DIR/$TICKET-overrides-plan.txt")" \
  > "$RUN_DIR/$TICKET-plan.jsonl" 2> "$RUN_DIR/$TICKET-plan.err"
```

A headless session cannot answer a permission prompt, so it needs `bypassPermissions`.
`--plugin-dir` loads the plugin from the copy that you run, so the session runs the same version of
the skills as you, in any worktree.

Run it **in the background** (`run_in_background`). A foreground call stops after ten minutes, and
these sessions run much longer. The harness calls you again when the session exits. Do not poll it
on a timer. If the user asks for progress, `tail -n 3` the log. Do **not** pass `--max-budget-usd`:
a cutoff in the middle of an implementation leaves a half-finished branch.

**Read the session's report** from the last event in its log:

```bash
jq -r 'select(.type == "result") | .result' "$RUN_DIR/$TICKET-plan.jsonl"
```

The report ends with the report block that the override defines. A log with no `result` event, or a
report with no block, is a failure. So is a session that did not load the plugin. Check its `init`
event:

```bash
jq -r 'select(.type == "system" and .subtype == "init") | .plugins[].name' "$RUN_DIR/$TICKET-plan.jsonl"
```

The list must hold `ticket-workflow`.

## 4. Verify the plan; do not trust the report

Read the ticket yourself before you implement it. **Continue only if** all of these hold:

- The plan field has the plan heading.
- **Every** `Review round` comment ends `: RESOLVED`.
- The ticket does not have the `needs-review` tag.
- When the ticket has no `Review round` comment and has a parent, the parent passes the same two
  checks. This is stage 1c of `/implement-ticket`.

If the plan depends on an **in-run ADR**, also check that the file exists:
`git show origin/<BASE_BRANCH>:<ADR_PATH>`. A plan that builds on an ADR that nobody wrote must stop.

Read the plan's `**Implementation model:**` and `**Checkpoint:**` lines, and record them in the
ledger.

**When the run skips planning**, no plan session can repair a ticket that fails a check. Stop the
chain and report the ticket and the failed condition. The user makes the repair: adds the plan
heading, resolves the open round or removes the tag, or runs `/ticket-workflow:plan-ticket <id>`. A plan also ages
under that flag. A session whose plan contradicts the working tree reports `BLOCKED`. Do not plan
the ticket again.

## 5. Launch the implement session

Use the step 3 command with `/ticket-workflow:implement-ticket <TICKET>`, the **implement** override file, and the
log names `$TICKET-implement.jsonl` and `$TICKET-implement.err`. Set `--model` from the plan's
implementation model line: `--model sonnet` or `--model opus`. Use `opus` when the plan has no such
line. Do not pass `--worktree` to `/implement-ticket`: the working directory is already set.

## 6. Verify the outcome; do not trust the report

Check the report after `git fetch origin`:

- The branch exists on the remote and carries commits:
  `git log --oneline origin/<BASE_BRANCH>..origin/<branch>`.
- The local branch, if one exists, matches `origin/<branch>`, so every commit is pushed.
- `get-pr` shows that the PR exists, targets `<BASE_BRANCH>`, links the ticket, and has the draft
  state that the report claims.

Then detach the working directory, so that it no longer holds the branch:

```bash
git -C "$WORK_DIR" switch --detach
```

Git lets only one worktree check out a branch. While the chain's worktree holds it, the user cannot
check it out in the shared checkout to try or review the PR, for example at the show-me stage.

Record all of it in the ledger. For a `DONE` ticket, set `BASE_BRANCH` to this ticket's branch, and
go to the next ticket.

## 7. A ticket that stops at the show-me stage

A session that reports **`SHOW-ME`** did not fail. Its plan has the checkpoint `show-me`, so the
ticket introduces a design that the user refines after they see it. Verify the outcome as step 6
describes, with a **draft** PR.

**Stop the chain there**, even when no later ticket has a Predecessor link to it. A later ticket of
the stack builds on the code of this one. Do not plan the next ticket.

The chain continues after the user settles the design and the PR is Ready with its review done. The
caller decides how that happens.

## 8. When a ticket fails

A ticket **fails** when any of these happen:

- Its session reports `BLOCKED` or `FAILED`, or gives no report.
- Its session exits with a non-zero code, or leaves uncommitted changes.
- Your check in step 4 or 6 contradicts its report.

**Stop the chain** if any of these hold:

- The failed ticket **left commits on its branch**. The stack then has a broken link, and a ticket
  stacked on a half-finished branch carries the break forward.
- A remaining ticket of the chain has a **Predecessor** link to the failed ticket.
- The failed ticket **writes an in-run ADR** that a remaining ticket depends on.
- The order that the user or the parent set puts a remaining ticket **after** the failed ticket.
- You are **not sure** whether a remaining ticket depends on it. Uncertainty stops the chain.

**Otherwise**, the failure left no commits and no remaining ticket depends on it. Record the ticket
as skipped, keep `BASE_BRANCH` on the **last good branch**, and continue with the next ticket. Never
drop a ticket silently.

In both cases, tell the user about the failure **when it happens**. Quote the session's
`BLOCKED: questions` section word for word, if it has one. Do not answer those questions yourself and
run the session again.

A stop of one chain does not stop another chain of the same run.

## What the sessions leave for the caller

- **Register rows.** A headless session writes nothing to the approval registers. Each session lists
  the exact rows that its ticket needs. Collect them, show them to the user in one table, and write
  them only after the user confirms.
- **The PR build.** A headless implement session does not watch the build of its PR. The caller
  watches it, or tells the user that nobody does.
- **Register drift.** Collect the drift that the sessions report, and list it once.
