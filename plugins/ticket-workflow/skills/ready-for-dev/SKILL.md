---
name: ready-for-dev
description: Finds the user's units of work in the "from" column of the Ready binding in an iteration that no unfinished predecessor blocks, and moves them to the "to" column. Use when the user runs /ready-for-dev.
argument-hint: "[iteration-path]"
disable-model-invocation: true
---

# Move the unblocked work items to the ready column

**Plugin root:** `${CLAUDE_PLUGIN_ROOT}`. **Bindings file:** `.claude/ticket-workflow/project.md` at
the top of the repo. This skill calls it `project.md`. **Before anything else, check that the file
exists.** If it does not, stop, and give the user the message of [The installed
plugin](../../shared/conventions.md#the-installed-plugin). That section also says how to use the
plugin root.

Find the user's units of work that nothing blocks, and move them from the **from** column to the
**to** column of the **Ready** binding. `project.md` gives the
binding, the team, the board, the roles and the done rule.

**Arguments.** `$ARGUMENTS` is an optional iteration path, either in full or relative to the project
root. The **Iteration paths** binding of `project.md` gives the form of the paths. Without it, use the team's current iteration
(`current-iteration`). If the team has no current iteration, ask the user for one.

Do each action on the platform through the operations of
[`operations.md`](../../shared/operations.md), as the adapter that `project.md` names maps
them. Write the report in the ticket register, as the **Writing register** binding of `project.md`
gives it. With none, use `${CLAUDE_PLUGIN_ROOT}/rules/writing-tickets.md`. In chat, name each work
item by its title, with the number in brackets after it.

Copy this checklist and track your progress:

```
- [ ] 1. Candidates found
- [ ] 2. Predecessors checked
- [ ] 3. Board column checked
- [ ] 4. Moves confirmed and made
- [ ] 5. Reported to the user
```

## Rules

- **No board.** When the **From** or the **To** binding is none, the project has no ready column. Stop
  before step 1, and tell the user that the skill needs both bindings.
- **Candidates.** A candidate is a work item whose type is one of the **types of the unit of work
  role** in `project.md`. The filter is by type only, so a split story is a candidate too. It is
  assigned to the user (`@me`), is under the iteration path, and is in the **from** column.
- **Done.** A predecessor is done as `project.md` defines done, with the **Done states** and the
  **Done column** bindings. Any other state or column blocks.
- **Unblocked.** A candidate is unblocked when every one of its predecessors is done. A candidate
  with no predecessors is unblocked.

## 1. Find the candidates

List the candidates with `list-iteration-items`, under the full iteration path, with these filters:
assigned to the user, the types of the unit of work role, and the **from** column. The list is in
backlog order, by the rank field, `fields.rank`. The iteration includes its child
iterations. If the list is empty, still do step 3, so that a wrong column binding stops the run with
its message, and then skip to step 5.

## 2. Check the predecessors

Read the predecessor links of all the candidates in one call (`read-links`).

Get the predecessors in one call (`read-items`) with the title, the state, the board column and the
Done half of the board column. Apply the **Done** and **Unblocked** rules to each candidate. For a
blocked candidate, record the predecessors that are not done, with their states.

For each blocking predecessor, read its child links (`read-links`). Get the children (`read-items`)
with the state, the board column and the Done half of the board column. If every child is done, note
the predecessor for the report.

For each unblocked candidate, read the work item with `read-item`. The step 4 update needs this
read: it gives the revision and the board's column field. Also use it to check readiness for
`/implement-ticket`. Report these checks, but do not block the move on them:

- the `needs-review` tag, matched as an exact token;
- a plan heading ("Implementation plan") in the plan field that `project.md` names for the type;
- a candidate with no predecessors, so the user can check that it has no missing link.

## 3. Check the board column

Read the live columns of the board with `read-board-columns`, because a team can change them. Find
the **to** column and the state that it maps for each candidate's type. When the board maps no
state, the state stays as it is.

**If the board has no column with the name of the to column, stop.** Move nothing. Tell the user the
name of the binding, the name that it gives, the board, and the columns that the board has. Do the
same for the **from** column. The user corrects the binding or the board.

## 4. Confirm and move

The project instructions require confirmation before a work-item change, because other people see
it. Show the
user a table of the unblocked candidates, with each title, its predecessors and its readiness notes.
Ask once, with `AskUserQuestion`, whether to move them all. Move only the ones the user confirms.

Move each confirmed candidate with `move-item`, to the **to** column and the state that step 3
found for its type. Check the revision from the step 2 `read-item`, as the adapter says, so that a
concurrent edit stops the update instead of being overwritten. Check that the response shows the **to** column. If the
revision test fails, read the item again, apply the rules again, and retry once.

## 5. Report

Start with one line that names the iteration of the run. Then give two lists, in this order. Name
every work item by its title, with the number in brackets after it, in both lists and in every
blocker. Never give a bare number.

**Moved.** One bullet for each work item that moved, in backlog order. Add its readiness notes after
the title, such as a missing plan, which `/plan-ticket` fixes. If no work item moved, write "None".

**Not moved.** One bullet for each candidate that stays in the **from** column, in backlog order.
Give the reason:

- **Blocked.** List each predecessor that is not done, with its state and board column. If every
  child of the predecessor is done, say so. Its work is probably merged, and a move of the
  predecessor to done unblocks the candidate on the next run.
- **Declined.** The candidate was unblocked, but the user did not confirm the move.
- **Update failed.** Give the error, for example a revision test that failed twice.

If every candidate moved, write "None".

For example, where `{state}` and `{column}` stand for the values that the board gives:

```markdown
Iteration: Example Product\Sprints\Sprint 1

**Moved**

- Export the monthly report as a spreadsheet (#12). It has no implementation plan yet, so run
  `/plan-ticket` first.

**Not moved**

- Show the report history to an auditor (#14). Blocked by Store each report run (#13): {state},
  {column}.
- Send the report by email (#16). Blocked by Choose the mail provider (#15): {state}, {column}.
```
