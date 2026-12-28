---
name: setup
description: Writes and verifies the bindings file of the ticket-workflow plugin, .claude/ticket-workflow/project.md, from the repo and from its work-tracking platform, and copies the scoped writing rules into .claude/rules/. Use when the user runs /setup in a repo that uses the plugin, the first time or again after an update.
argument-hint: "[team | project]"
disable-model-invocation: true
---

# Set up the bindings of a repo

**Plugin root:** `${CLAUDE_PLUGIN_ROOT}`. **Bindings file:** `.claude/ticket-workflow/project.md` at
the top of the repo. This skill calls it `project.md`.

Write `project.md` for this repo, verify it, and copy the scoped writing rules. The template
[`project-template.md`](../../shared/project-template.md) gives each binding and its meaning. Read
it first.

**Arguments.** `$ARGUMENTS` is optional. It is the argument of `setup-run read`, such as a team or
a board. The **Setup** section of the adapter says what it is, and what the run does without it.

## Rules

- **Write only two things:** `project.md`, and the copies in `.claude/rules/ticket-workflow/`. Write
  each one only after the user agrees. Do not commit, and do not push.
- **Write nothing to the platform.** Each call of this skill only reads. The scripts do each call as
  an operation of [`operations.md`](../../shared/operations.md), as the adapter maps it.
- **Ask only for what you cannot find.** Detect a value in the repo, or read it from the platform,
  before you ask. Never invent a value.
- **Never change a value without asking.** A second run shows each value that it would change, and
  changes only the values that the user accepts.
- **The user must answer.** In a headless session, nobody can answer. Run the steps until the first
  question or the first write. Then stop, and report `BLOCKED` with the question and "Run
  /ticket-workflow:setup in an interactive session." A second run that finds nothing to change asks
  nothing, so it can end in a headless session.
- **One script.** Run each step with this command, and no other shell command:

  ```bash
  bash "${CLAUDE_SKILL_DIR}/scripts/setup-run.sh" <command>
  ```

  `setup-run.sh` keeps the files of the run in a temporary folder outside the repo, and finds the
  folder again on each command. Its header gives each command. Below, `setup-run` means this
  command.
- **The writing.** Write the questions and the report in the ticket register:
  `${CLAUDE_PLUGIN_ROOT}/rules/writing-tickets.md`, on top of
  `${CLAUDE_PLUGIN_ROOT}/rules/writing-ste100.md`.

A values line has the form `key = value` for a key of the bindings block, and `row:Name = value` for
a row of a `Binding` table. A line that starts with `#` is a note for the user.

Copy this checklist and track your progress:

```
- [ ] 1. Run started: first run or second run
- [ ] 2. Repo detected
- [ ] 3. Platform read
- [ ] 4. Questions answered
- [ ] 5. File shown and written
- [ ] 6. Bindings verified
- [ ] 7. Rules copied
- [ ] 8. Reported to the user
```

## 1. Start the run

Run `setup-run start`. If the directory is not in a git repo, it fails: stop, and say so.

- **`first`:** the repo has no `project.md`. Step 5 writes the file from the template.
- **`second`:** `project.md` exists. Step 5 changes only the values that the user accepts, and keeps
  the other text of the file.

## 2. Detect the repo

Run `setup-run detect`. It prints the bindings that the repo shows. Show the user each note line.
Then act on the `platform` line:

- **A platform with an adapter**, such as `ado` or `github`: read the **Setup** section of the
  adapter that [`operations.md`](../../shared/operations.md) names for it. Go on to step 3.
- **`unknown`:** on a second run, `project.md` gives the platform and the location: go on to step 3.
  Else ask the user which platform holds the work items, from the adapters of `operations.md`. Then
  give the location with the command that the **Setup** section of that adapter names. If no adapter
  fits, stop. Tell the user: "The plugin has no adapter for this platform. This run wrote nothing."
  Run `setup-run finish`.

## 3. Read the platform

The **Setup** section of the adapter says what the scripts need to sign in, and what the argument of
`read` is.

Run `setup-run read`, or `setup-run read "<argument>"` with the argument of `$ARGUMENTS`. It reads the
platform and prints a line for each call, then the bindings that it derives.

- **A failed call.** A `FAILED` line gives the operation, the call and the error. Show each one. A
  failed call leaves its bindings empty. If each call failed with a sign-in error, stop, and tell
  the user the sign-in command of the adapter. Else ask the user whether to stop, or to go on and
  give those values in step 4.
- **The notes.** Show the user each note, such as the source of the roles, the iterations and the
  columns of the board.

The roles come from the platform, as the header of `<platform>/derive.sh` gives each rule. Show the
roles, the fields and the split, so that the user can see them.

## 4. Ask for what you cannot find

**On a second run, skip this step.** Step 5 asks about each value that changed, and about each new
binding.

Run `setup-run propose`. Each `ask:` line is a binding that neither the repo nor the platform gave,
with the proposal of [`defaults.values`](defaults.values). Each `missing:` line is a binding with no
value at all.

Ask with `AskUserQuestion`: at most four questions in one call, each with two to four options. Put
the proposal first. The user can give another value with `Other`. Ask about these, in this order:

1. **The questions of the adapter.** The **Setup** section of the adapter lists them, such as the
   source of the iterations.
2. **The board columns.** When the platform has a board, give its columns from the note of step 3
   as the options.
   - **From** and **To** of the Ready binding: the column where a new unit of work waits, and the
     column where it is ready for development. Write `The **<column>** column of the board.`
   - **Done column**: the column where the team puts merged work, or none. The **Setup** section of
     the adapter gives the form of the value.
3. **The capacity.** **Parallel chains**: how many chains of an unattended run work at the same
   time. Write `At most **<n>** chains of an unattended run work at the same time.` **Build
   capacity**: none, or the limit of the builds, as the **Setup** section of the adapter describes it.
4. **The optional bindings.** List the other `ask:` lines. Ask whether to keep them all, or which to
   change. Then ask for each one that the user wants to change. Propose these values:
   - **Documentation review**: `` The `ticket-workflow:review-adr` skill. `` when the repo has a
     docs root.
   - **Product name**: the name of the repo.
   - **Folder**: `<docs.root>/pr-diff-explanations/` when **Diff explanation** is set. Add the same
     path to `docs.exclude`.
5. **The writing rules.** Ask whether each session gets the sentence rules and the ticket register
   (`writing.session_rules`, default `no`). Ask whether the repo has its own register files.
6. **What is still missing.** Ask for each `missing:` line.

Record each answer: `setup-run answer '<line>' ['<line>'...]`. Run `setup-run propose` again until it
gives no `missing:` line.

## 5. Show the file, and write it

**On a second run**, run `setup-run compare` first. Compare the file only with what the repo and the
platform give now, never with the defaults: a value that the user chose stays.

- **`changed`.** Each line gives the binding, the value of the file and the new value. Ask whether
  to keep the value of the file or to take the new value. Record each new value that the user takes
  with `setup-run answer`.
- **`new`.** A binding of the template that the file does not have comes from an update of the
  plugin. The line gives a proposal. Ask as in step 4, and record the answer.
- **No line.** Say that the file is current, and go to step 6.

Then, on each run:

1. Run `setup-run render`. It writes the new file in the run folder, and prints it. On a first run,
   it fails, and names each binding with no value: ask for each one, record it, and run `render`
   again. On a second run with a file that does not have each row of the template, it writes the
   file again from the template, with each value of the file and of the answers. It prints a note
   that the other text of the file is not kept. Tell the user.
2. Show the user the **whole** new file in a fenced block. On a second run, show `setup-run diff`
   too.
3. Ask whether to write it. Run `setup-run write` only when the user agrees.

## 6. Verify the bindings

Run `setup-run verify`. Each `FAILED` line names the binding, the call or the check that failed, and
why. Report each one to the user with the binding and the call. Do not change the file for a
failure. If the user gives a correct value, record it, and go back to step 5.

A binding that a skill uses as text, such as a review skill or a command, has no check. Say so.

## 7. Copy the scoped rules

The documentation register, the ADR rule and the wiki rules load only for the files of their
`paths:`. A plugin cannot load them, so this step copies them into `.claude/rules/ticket-workflow/`
of the repo. Each copy records the SHA-256 of its source, so that a later run can see a change.

Run `setup-run rules status`. Act on the state of each rule:

| State | Do this |
| --- | --- |
| `missing` | List the rule and its `paths:`. Run `setup-run rules write <rule>` after the user agrees. |
| `current` | Nothing. |
| `source-changed`, `paths-changed` | Show `setup-run rules diff <rule>`. Run `setup-run rules replace <rule>` only when the user agrees. |
| `edited` | A person changed the copy. Show the difference, and say that a replace loses the change. Replace it only when the user agrees. Otherwise keep it. |
| `not-needed` | The bindings no longer select the rule. Ask whether to remove it. `setup-run rules replace <rule>` removes it. |
| `not-ours` | A file of the same name has no mark of this skill. Report it, and never change it. |
| `skipped` | Nothing. Give the reason. |

A state can have more than one value, such as `edited,source-changed`. Report each value.

## 8. Report

Run `setup-run finish`. Tell the user, in this order:

- whether `project.md` was written or changed, with each changed binding;
- each binding that failed its check, with the call;
- each rule that was copied, replaced or kept, and each one that is behind;
- what to commit: `.claude/ticket-workflow/project.md` and `.claude/rules/ticket-workflow/`, so that
  each clone and each worktree has them.
