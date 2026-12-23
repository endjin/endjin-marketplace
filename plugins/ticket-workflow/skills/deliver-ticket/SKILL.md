---
name: deliver-ticket
description: Plans one work item and then implements it in the same session, with a decision point between the two stages. It runs the plan-ticket and implement-ticket skills, and stops after the plan only when the plan needs the user. Use when the user runs /deliver-ticket with a work-item id.
argument-hint: "<work-item-id> [--stop-after-plan] [--worktree] [--show-me | --no-show-me]"
disable-model-invocation: true
---

# Deliver a ticket

**Plugin root:** `${CLAUDE_PLUGIN_ROOT}`. **Bindings file:** `.claude/ticket-workflow/project.md` at
the top of the repo. This skill calls it `project.md`. **Before anything else, check that the file
exists.** If it does not, stop, and give the user the message of [The installed
plugin](../../shared/conventions.md#the-installed-plugin). That section also says how to use the
plugin root.

Plan work item **$ARGUMENTS**, and then implement it, in one session. This skill adds only the
decision point between the two stages. `/plan-ticket` and `/implement-ticket` hold every rule of
their own stage, so do not restate or change those rules here.

**Arguments.** `$ARGUMENTS` holds **one** work-item id, and these optional flags:

- **`--stop-after-plan`** always stops at the decision point.
- **`--worktree`**, **`--show-me`** and **`--no-show-me`** pass to the implement stage unchanged.

If no id is given, ask the user which work item to deliver. For several work items, tell the user to
run `/ticket-workflow:implement-batch`, which plans each ticket against the code of the ticket before it.

**Running this skill authorises both stages.** The user's `/deliver-ticket` command is the permission
for the work-item writes that `/plan-ticket` describes, and for the branch, pushes and pull request
that `/implement-ticket` describes. It covers no other work item and no other branch.

Copy this checklist and track your progress:

```
- [ ] 1. Planned, by the plan-ticket skill
- [ ] 2. Decision point: continue or stop
- [ ] 3. Implemented, by the implement-ticket skill (or stopped, with the reason)
- [ ] 4. Reported to the user
```

## 1. Plan

**If the ticket already has a plan that passes the implement gate**, do not plan it again. Read the
plan's header lines and decision brief, and go to step 2.

Otherwise, read [`../plan-ticket/SKILL.md`](../plan-ticket/SKILL.md), and follow it in full with the
work-item id as its argument. Both ticket skills run only when the user types them, so you cannot
start them with the `Skill` tool. Reading the file and following it is the way to run each stage.

Keep the plan stage's own questions. It asks the user about the decisions that
[The decision brief](../../shared/conventions.md#the-decision-brief) says to ask about, and
about a ticket that is incomplete. Those answers come before the decision point.

## 2. The decision point

**Stop** here when any of these holds. Report as step 4 describes, and do not implement.

- The user passed `--stop-after-plan`.
- The implement gate would refuse the ticket: a round is open, the ticket has `needs-review`, or
  the plan has no plan heading.
- The plan depends on an ADR that is not merged, or on a spike or decision sub-item that is not
  done.
- The plan stage split the ticket. The children are separate deliveries.
- The plan stage ended a review at the round cap with significant findings left.

**Otherwise, continue.** Before you do, show the user the decision brief word for word, and name
each decision that is a default. Do not wait for an answer: the user can interrupt, and the show-me
stage of the implement step stops for a design that the user must see.

**The model.** The plan recommends an implementation model, and this session keeps the model that it
planned on. Do not ask about a mismatch. Say in step 4 which model the plan recommended and which
one ran.

## 3. Implement

Read [`../implement-ticket/SKILL.md`](../implement-ticket/SKILL.md), and follow it in full, with the
work-item id and the passed flags as its arguments. Its preconditions run as written. They read the
ticket again, so a plan that this session wrote gets the same gate as any other plan.

Its show-me stage, its review loop, its diff explanation and its green build step all apply.

## 4. Report

Give the report of each stage that ran, as its skill describes. Start with one line that says where
the run ended: implemented, stopped at the decision point, or stopped at the show-me stage. For a
stop, name the reason and the command that continues the work:

- `/plan-ticket {id}`, after the user resolves what blocked the plan;
- `/implement-ticket {id}`, after a stop that the user asked for with `--stop-after-plan`;
- `/implement-ticket {id} --no-show-me`, after the user settles the design at the show-me stage of a
  headless run.
