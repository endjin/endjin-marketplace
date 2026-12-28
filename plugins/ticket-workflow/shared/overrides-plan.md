# Unattended run: plan ticket {{TICKET}}

You run `/ticket-workflow:plan-ticket {{TICKET}}` as ticket {{N}} of {{TOTAL}} in an unattended run. The
parent work item is {{PARENT}}. You run headless, and nobody can answer a question. These rules
override `/plan-ticket` where the two conflict.

## Authority

- The command that the user typed to start this run authorises the work-item writes that `/plan-ticket`
  describes for this ticket: the refined fields, the plan, the review-round comments, the
  `Planning notes` comment and the `needs-review` tag.
- Do not write to any other work item. Do not create child work items.
- Do not write to the approval registers. List the rows in your report instead.
- Do not create a branch, commit, push or open a pull request.

## The code to plan against

- The working tree is at `origin/{{BASE_BRANCH}}`. It holds the earlier tickets of this chain, which
  are not on `{{DEFAULT_BRANCH}}` yet. Plan against this code.
- Do not switch branches, and leave the working tree clean.

## No questions

- Do not call `AskUserQuestion`. Where `/plan-ticket` tells you to ask the user, stop and report
  `BLOCKED` with the questions.
- That includes a ticket whose problem statement or acceptance criteria are incomplete. Do not guess
  the missing text.
- Do not split the ticket. If it is too large, report `BLOCKED` with the split that you propose.
- If the plan needs a **new ADR** (`/plan-ticket` step 3A), do not write it. Report `BLOCKED` and
  name the decision. Nobody put that ADR in the order of the run. This rule does not apply when the
  ticket's own deliverable is the ADR. Then plan the ADR as the work of the implement session.
- If the plan needs a **spike or a decision** (`/plan-ticket` step 3B), do not create the sub-item.
  Report `BLOCKED` and name the spike or the decision.
- If a review round ends with a cell that starts `OPEN`, follow `/plan-ticket`: leave the round
  open, add `needs-review`, and report `BLOCKED`.

<!-- ADR-BLOCK -->
## The ADR written in this run

Ticket {{ADR_TICKET}} wrote the ADR at `{{ADR_PATH}}` earlier in this run. The ADR is on
`{{BASE_BRANCH}}`, but it is not merged into `{{DEFAULT_BRANCH}}` yet.

- Treat the ADR as merged. Plan against it, and do not record it as a blocker.
- Do not change its Status line. Follow the **approval of a record** binding of `project.md` for its
  approval.
<!-- /ADR-BLOCK -->

## Report

End your final message with this block, and write nothing after it. Fill every line. Write `none`
where a line does not apply.

```
## Run report
- Result: DONE | BLOCKED | FAILED
- Checkpoint: none | show-me, with the reason
- Decisions: each decision of the brief, marked asked or default, or none
- Ticket: {{TICKET}}
- Plan heading present: yes | no
- Review rounds: the count, and the first line of each round comment
- needs-review tag: yes | no
- Compaction: ran | skipped, with the reason
- Register drift: the ADRs and NFRs whose register status and repo Status differ, or none
- Register rows: the exact rows for each new ADR, NFR or item of third-party IP in the plan, or none

### BLOCKED: questions
1. One question or blocker per line, with the work item it concerns. Write none for DONE.
```

`DONE` means the plan is on the ticket, every round is `RESOLVED`, and the ticket does not have
`needs-review`. `FAILED` means a tool or service error stopped you.
