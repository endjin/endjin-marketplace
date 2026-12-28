# Ticket workflow conventions

Shared by the ticket skills: `/plan-ticket`, `/implement-ticket`, `/deliver-ticket`,
`/implement-batch` and `/deliver-iteration`. `/plan-ticket` writes the markers below, and the other
skills gate on them. Change a convention here only, so that the skills cannot drift apart.

This file holds the workflow, which is the same for any project. `project.md` holds
the facts of this project: the platform and its location, the field for each work-item type, the
branch names and the build. **Read both files before you follow a ticket skill.**

## The installed plugin

The skills run from the installed copy of the `ticket-workflow` plugin. An update of the plugin
replaces that copy, so the copy holds no fact of a project.

- **The bindings file.** `project.md`, in the skills and in this folder, means the bindings file of
  the repo: `.claude/ticket-workflow/project.md` at the top of the repo. In a worktree, read the
  file of the worktree. The plugin holds only a template of it, `shared/project-template.md`. Never
  read a fact of the project from the template.
- **No bindings file.** If the repo has no bindings file, stop before the first step of the skill,
  and tell the user: "This repo has no ticket-workflow bindings. Run `/ticket-workflow:setup` to
  write `.claude/ticket-workflow/project.md`, or copy `<plugin root>/shared/project-template.md`
  there, replace each example value, and commit the file." A headless session reports `BLOCKED`
  with the same text.
- **The plugin root.** Each skill gives the plugin root as an absolute path. The shared files write
  `<plugin root>` for it. Replace it with that path in each command that you run, because a shell
  command does not get the plugin root from Claude Code. Put the full path of a script in double
  quotes, because the plugin root can contain spaces.
- **The command names.** Claude Code gives each skill of the plugin the prefix `ticket-workflow:`.
  The text names a skill by its short name, such as `/plan-ticket`. In a command that you run, and
  in a message that tells the user what to run, write the full name, such as
  `/ticket-workflow:plan-ticket`.

## Platform operations

The skills do each action on the platform through an operation of
[`operations.md`](operations.md), such as `read-item` or `open-pr`. The adapter that `project.md`
names maps each operation to a tool or a command, and holds the traps of the platform. Never call a
platform tool that the adapter does not name.

## What a typed command authorises

The project instructions say to confirm a change to a work item or a PR, and to ask before a push.
Each ticket skill runs only when the user types it, and the typed command is that confirmation, for
exactly these writes:

| Command | Authorises |
| --- | --- |
| `/plan-ticket` | The refined fields, the plan, the review-round comments, the `Planning notes` comment and the `needs-review` tag of the named work item, and the child sub-items that the skill describes. |
| `/implement-ticket` | The feature branch, the commits, the pushes, the pull request, the PR threads and the diff explanation of each named work item. |
| `/deliver-ticket` | Both rows above, for the one named work item. |
| `/implement-batch` | Both rows above, for the tickets that the user confirms at the start of the run. |
| `/deliver-iteration` | Both rows above, for each ticket that is in the iteration when the run reaches it, and the stack upkeep after a merge. |

No command authorises a write to the approval registers, a merge, an approval, or a push to a branch
that the skill did not create. A headless session creates no work item.

## Headless sessions

An unattended run starts each stage as a headless session, with an override prompt from this
folder. Nobody can answer a headless session. These rules apply wherever a skill says to ask the
user, to stop, or to refuse:

- **Do not ask, and do not guess.** Report the question, word for word, in the report block that
  the override defines.
- **Do not create work items**, and do not write to the approval registers. List what is needed.
- **Leave the working tree clean**, and stop any app that the session started.
- **End with the report block**, and write nothing after it.

A headless session ends with one of these results:

| Result | Meaning | What the run does |
| --- | --- | --- |
| `DONE` | The stage finished, and every gate of its skill holds. | Continues. |
| `SHOW-ME` | The implementation meets the definition of done, and the draft PR waits for the user at the show-me stage. | Stops the chain. This is not a failure. |
| `BLOCKED` | The stage needs an answer or a prerequisite. | Stops the chain, and relays the questions. |
| `FAILED` | A build, test, tool or service error stopped the stage. | Stops the chain. |

The orchestrator verifies each report against the ticket, the branch and the PR. A report is a
claim, not a fact.

## The default branch

The skills and the shared files write `main` for the default branch of the repo. Read each `main`,
and each `origin/main`, as the `branch.default` binding of `project.md` gives it. A
repo whose default branch has another name needs no other change.

## Stacks

Several dependent work items become a **stack**: one branch and one PR for each item.

- **The base.** The first item branches from the default branch, and its PR targets it. Each later
  item branches from the item before it, and its PR targets that branch. Never open several
  dependent PRs that all target the default branch.
- **One item at a time.** Finish an item, with its review fixes, before you branch the next one.
- **Plan just in time.** In an unattended run, plan item N only after item N-1 is on its branch, so
  that the plan describes code that exists.
- **Stop at a break.** Do not stack on an item that failed, that is blocked, or that waits at the
  show-me stage. The next item would build on a design that can still change.
- **No rebase.** Do not rebase or force-push a branch of a stack.
- **Merging.** A person completes the PRs from the bottom up. After each merge, the PR above needs
  the stack upkeep that `project.md` names.

A set of independent items is not a stack. Each one branches from the default branch, in its own
worktree, and they can run at the same time. Two items are dependent when one needs the code of the
other, or when both add a database migration to the same context.

## Writing the plan field

**The fields.** The "Fields by work-item type" section of `project.md` gives the plan field
(`fields.plan`) and the acceptance criteria field (`fields.criteria`) for each work-item type.


- **Format.** Read the format of the field with `read-item`. A cheaper read can leave the format
  out, as the adapter says.
  - `markdown`: write markdown under a `## Implementation plan` heading.
  - `html`: write an `<h2>Implementation plan</h2>` heading, entity-escape `<`, `>` and `&`, and use
    no markdown-only constructs. Tables and blockquotes do not survive the HTML pass.
- **Never mix formats.** Do not write markdown into an HTML field, or HTML into a markdown field.
- **Match headings tolerantly.** The platform can rewrite stored HTML, as the adapter says. Do not
  match headings byte for byte.
- **One plan heading.** The plan heading occurs once per plan field. A second heading breaks the
  compaction precheck and the implement gate.

## The start of the plan

A plan starts with two header lines and the decision brief, in this order. The user reads this part,
and often nothing else, so it comes before every other part of the plan.

1. `**Implementation model:** {Opus or Sonnet}. {reason}`, as [Session models](#session-models)
   sets.
2. `**Checkpoint:** {none or show-me}. {reason}`, as [Checkpoints](#checkpoints) sets.
3. A `Decisions` sub-heading, with the [decision brief](#the-decision-brief) below it.

### The decision brief

The decision brief lists the design choices that the user would want to make. It is short enough to
read in two minutes: at most **300 words**, and usually three to seven decisions. A plan with no
such choice says `No decisions.` under the sub-heading.

**What counts as a decision.** List a choice when any of these holds:

- It is costly to reverse after the code exists: a schema or a stored format, a URL, a public seam
  between components, or a concept that later tickets build on.
- The plan keeps an **additive** option where a refactor gives a cleaner design. Examples are a
  second method, route, table or page beside an existing one that serves the same concept.
- The plan works around an accepted ADR or NFR, or reads one in a way that limits the design.
- The user sees it and no existing convention settles it: a new page layout, component or
  interaction.

Do not list a choice that an ADR, the ticket or a project convention already settles, or a choice
that is cheap to change in review.

**The format of a decision.** Write each one as a list item with these parts:

- **The choice**, in one sentence, and the alternative that the plan rejects, in one sentence.
- **`Rests on:`** the fact that makes the choice right, with its date: `Verified YYYY-MM-DD: …`.
  Check the fact in the code or the running data before you write it. A choice that rests on a
  wrong fact is the most expensive kind of error, and a plan review rarely finds it.
- **`Asked:`** the user's answer, when the user made the choice. **`Default:`** when the planner
  made it, with the reason in a few words.

**When to ask.** In an interactive session, ask the user about each decision of the first three
kinds before the review loop starts, with `AskUserQuestion`. Explain the options and their
consequences before the question. Take the fourth kind as a default, because the
[show-me checkpoint](#checkpoints) covers it. A headless session cannot ask, so it reports each
question as its skill's headless rules describe.

### Checkpoints

The checkpoint line tells `/implement-ticket` whether to stop and show the work to the user before
the review loop.

- **`show-me`** when the ticket adds a new page layout, UI component or interaction, or introduces a
  design that another ticket reuses: a new seam, a new concept in the schema, or a new pattern. The
  user refines such a design after they see it, and work that reuses it waits for that.
- **`none`** when the ticket follows a design and UI conventions that already exist in the repo.

When the choice is not clear, write `show-me`. The user can override the line in either direction
with a flag of `/implement-ticket`.

## Comments

- Post with `add-comment`, in markdown. Edit in place with `edit-comment`.
- Follow the comment traps of the adapter, such as the characters that the platform strips.
- Escape `|` as `\|` inside table cells.

## Tags

Add a tag with `add-tag`, and remove one with `remove-tag`. Match tags as exact tokens, never by
substring. The adapter says how.

The **`needs-review`** tag marks a ticket whose plan has an unresolved review finding.

## Review-round markers

Each plan review round is **one comment, edited in place**:

- The first line is exactly `Review round N: OPEN` or `Review round N: RESOLVED`. N is in digits.
  There is no emphasis on the line and nothing after the marker.
- The body is a table with the columns `id | severity | finding | resolution`, one row per finding.
- A resolution cell that starts `OPEN — reason` is unresolved.
- A pass with no findings posts `Review round N: RESOLVED` with the body `No findings.`

One **`Planning notes`** comment per ticket holds provenance that the plan does not need. Edit it;
never add a second.

### Normalising a first line

Classify every comment by its **normalised first line**: trim it, strip HTML tags and entities, and
strip `*` and `_` emphasis.

### Which comments count as resolved

A non-round comment passes if its normalised first line starts with the word `Resolved` or
`Reviewed` (any punctuation after), or with `Planning notes`. It also passes if it is a comment
that the platform adds by itself, as the adapter lists them. Any other non-round comment records a
potentially unresolved concern.

## Unblocking a stuck round

Whoever makes the missing decision records it on the round comment. They fill the `OPEN` cell, flip
the first line to `Review round N: RESOLVED`, and remove the `needs-review` tag. Re-running
`/plan-ticket` is the preferred route, because it adopts the open round and keeps the markers
machine-clean.

## Cost controls

Both skills spend most of their tokens in review loops and fact checks. These rules keep that spend
in proportion. They do not lower the bar for a finding.

### Dated claims

- A claim marked `Verified YYYY-MM-DD` stays current for **30 days**. Re-verify it only when it is
  older than that, or when a newer source contradicts it.
- Do not re-verify a claim only because the plan, the ADR or the review is dated later than the
  claim.

### Reviewer agents

Each reviewer is an agent of the plugin, in its [`agents/`](../agents/) folder. The agent file
holds the brief, the model and the tools of the reviewer. The tools are read-only, so a reviewer
cannot change what it reviews. The one exception is `code-reviewer`: it runs the code review skill,
which needs `Bash` to read the change. It has no `Edit` or `Write` tool, and its brief allows
only commands that read.

| Agent | Who launches it |
| --- | --- |
| `ticket-workflow:adr-fact-checker` | `/review-adr`, pass 2 |
| `ticket-workflow:adr-consistency-checker` | `/review-adr`, pass 3 |
| `ticket-workflow:adr-decision-reviewer` | `/review-adr`, pass 4 |
| `ticket-workflow:plan-reviewer` | `/plan-ticket`, step 4 |
| `ticket-workflow:code-reviewer` | `/implement-ticket`, step 4, each round of the code review |

- Launch a reviewer with the `Agent` tool, and give its full name as the `subagent_type`.
- Do not pass a `model`. A model in the call overrides the model of the agent file.
- Give the agent only the facts of the run, such as the diff, the plan, the work item and the paths
  of the bindings. Do not add questions or rules to the prompt, because the agent file holds the
  brief.
- An agent cannot run `git` and cannot read the platform, so give it the text. It can read the
  working tree, so the path of a file in the working tree is enough. `code-reviewer` can run `git`,
  so give it the base and not the diff.
- From round 2, give the agent the previous round's findings and the fixes, as
  [Review rounds](#review-rounds) describes.
- Read each finding in the cited lines before you act on it. A reviewer can be wrong.

### Subagent models

- The reviewer agents set their own models, as [Reviewer agents](#reviewer-agents) describes.
- Run **mechanical** subagents with `model: "sonnet"`. Mechanical work includes fact checks against
  documentation, price lookups, broad searches of the repo, and reading a long tool result to
  extract facts.
- Use `model: "haiku"` for a single lookup with a known shape, such as one price or one licence.

### Session models

A skill cannot change the session's model. Only the user can, with `/model`. A session knows its own
model from its system prompt, so it can compare that model with the one these rules recommend.

- **`/plan-ticket` runs on Opus.** Refining the ticket, finding prerequisites and judging review
  findings carry the most judgement in the workflow.
- **`/implement-ticket` runs on the model that the plan recommends.** The planner records it on the
  first line under the plan heading: `**Implementation model:** {Opus or Sonnet}. {reason}`.
  - **Opus** for an ADR or NFR, an open design question, a new pattern or dependency, concurrency,
    security or access control, or a migration that changes data.
  - **Sonnet** for code work that follows patterns already in the repo, with a plan that names its
    components and tests, a decision brief with no open choice, and the checkpoint `none`.
- **A reviewer agent runs on the model of its agent file**, whatever the session's model, because
  the reasoning of a review is where its quality comes from.
- When the session is on another model, say so, and ask the user whether to continue or to switch
  with `/model` and run the skill again. A headless session cannot ask, so it reports the mismatch
  and continues.
- **Sonnet for implementation is on trial.** `/implement-ticket` reports the model it ran on, the
  number of review rounds and the significant findings in each round, so that the user can compare
  the models over several tickets.

### Review rounds

- **Cap.** `/plan-ticket` runs at most **3** plan review rounds. `/implement-ticket` runs at most
  **3** code-review rounds for each PR. When the cap is reached and significant findings remain, stop
  the loop. Explain to the user why the review does not converge, list what remains, and ask whether
  to run another round, narrow the change or split the ticket. A headless session cannot ask, so it
  follows the skill's rule for an unresolved finding.
- **Re-review the fixes.** From round 2, give the reviewer the previous round's findings and the
  edits or commits that fixed them. Ask it to verify each fix, and to find problems that the fixes
  introduced. Do not ask for a fresh review of the whole change.
- **Prefer the narrower fix.** When a finding comes from an earlier round's fix, prefer to remove or
  narrow that fix rather than add another mechanism.
- **Respect other tickets' scope.** A finding that belongs to another work item's scope does not
  grow this plan or PR. Resolve it by naming the work item that owns it, with its title and id, and
  tell the user so that they can record the finding there.
