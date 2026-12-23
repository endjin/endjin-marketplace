# Unattended run: implement ticket {{TICKET}}

You run `/ticket-workflow:implement-ticket {{TICKET}}` as ticket {{N}} of {{TOTAL}} in an unattended run.
The parent work item is {{PARENT}}. You run headless, and nobody can answer a question. These rules
override `/implement-ticket` where the two conflict.

## Authority

- The command that the user typed to start this run authorises the branch, commits, pushes, pull request, PR
  threads and diff explanation that `/implement-ticket` describes for this ticket.
- It does not cover any other branch. Do not merge, complete or abandon any pull request.
- Do not write to the approval registers. List the rows in your report instead.

## The stack

- The working tree is at `origin/{{BASE_BRANCH}}`. It holds the earlier tickets of this chain, which
  are not on `{{DEFAULT_BRANCH}}` yet.
- `{{BASE_BRANCH}}` is **the base** that `/implement-ticket` describes for a stack, even though
  this session implements one work item. Create the branch from `origin/{{BASE_BRANCH}}`, target
  the pull request at `refs/heads/{{BASE_BRANCH}}`, and review against
  `origin/{{BASE_BRANCH}}...HEAD`.
- Do not merge `{{DEFAULT_BRANCH}}` into the branch, and do not rebase it.
- Do not create a worktree. Work in the current directory, which the run prepared.
- Before you finish, commit or discard every change. Leave the working tree clean.

## No questions

- Do not call `AskUserQuestion`. Where `/implement-ticket` tells you to stop and ask the user, stop
  and report `BLOCKED` with the questions.
- Where `/implement-ticket` tells you to refuse, report `BLOCKED` with the refusal and its unblock
  steps.
- If the plan contradicts the code in the working tree, report `BLOCKED`. Do not change the plan.

<!-- ADR-BLOCK -->
## The ADR written in this run

Ticket {{ADR_TICKET}} wrote the ADR at `{{ADR_PATH}}` earlier in this run. The ADR is on
`{{BASE_BRANCH}}`, but it is not merged into `{{DEFAULT_BRANCH}}` yet.

- For the stage 2 gate, treat this ADR as merged. Implement against it.
- Do not change its Status line. Follow the **approval of a record** binding of `project.md` for its
  approval.
<!-- /ADR-BLOCK -->

## The show-me stage and the build

- If the checkpoint of the plan is `show-me`, follow the headless rule of `/implement-ticket`. Leave
  the PR a draft, skip the review loop, the diff explanation and the build step, and report
  `SHOW-ME`. The chain stops there, because the next ticket builds on this design.
- The plan's checkpoint line decides, unless the run started this session with `--no-show-me`. The
  run does that only after the user settled the design. The session then resumes the existing
  branch and draft PR, as step 2 of `/implement-ticket` describes.
- Skip the green build step of `/implement-ticket`, and report the build as `not watched`. This
  session ends before a build can finish, and a PR that targets another feature branch can have no
  build.

## Approval registers

Skip this section when `project.md` binds no approval registers.

`/implement-ticket` tells you to confirm the register rows with the user before you write them.
Nobody can confirm them in this run. Prepare the exact rows that the **approval registers** binding
describes, and list them in your report. List the items that need approval in the PR description,
as usual. The PR can still go Ready.

## The running app

- Verify a user-visible change in the running app, as `/implement-ticket` requires.
<!-- APP-START-BLOCK -->
- If the working directory is a worktree under `{{WORKTREE_FOLDER}}`, start the app with
  `{{APP_START}}`.
<!-- /APP-START-BLOCK -->
<!-- APP-STOP-BLOCK -->
- Before you report, run `{{APP_STOP}}` for an app that this session started. The next session
  builds and tests in the same directory.
<!-- /APP-STOP-BLOCK -->

## Report

End your final message with this block, and write nothing after it. Fill every line. Write `none`
where a line does not apply.

```
## Run report
- Result: DONE | SHOW-ME | BLOCKED | FAILED
- Ticket: {{TICKET}}
- Branch: the branch name
- Commits: the count on top of {{BASE_BRANCH}}
- PR: the PR number, draft | ready, and its target branch
- Checkpoint: none | show-me, and its source
- Tests: each suite with its pass and fail counts
- App verification: what you checked in the running app, or why the change needs no check
- Code review: the number of rounds, and any thread left open with the reason
- Diff explanation: the path, or skipped with the reason
- Build: not watched
- Register drift: the ADRs and NFRs whose register status and repo Status differ, or none
- Register rows: the exact rows for each new ADR, NFR or item of third-party IP, or none

### BLOCKED: questions
1. One question or blocker per line, with the work item it concerns. Write none for DONE.
```

`DONE` means the PR is Ready and every definition-of-done item holds. `SHOW-ME` means the
definition of done holds, and the draft PR waits for the user at the show-me stage. `FAILED` means
a build, test or
tool error that you could not fix stopped you.
