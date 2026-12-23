---
name: plan-ticket
description: Refines a work item's problem statement and acceptance criteria, then writes an adversarially reviewed implementation plan onto the work item. Use when the user runs /plan-ticket with a work-item id.
argument-hint: "<work-item-id>"
disable-model-invocation: true
---

# Plan a ticket

**Plugin root:** `${CLAUDE_PLUGIN_ROOT}`. **Bindings file:** `.claude/ticket-workflow/project.md` at
the top of the repo. This skill calls it `project.md`. **Before anything else, check that the file
exists.** If it does not, stop, and give the user the message of [The installed
plugin](../../shared/conventions.md#the-installed-plugin). That section also says how to use the
plugin root.

Create an implementation plan for work item **$ARGUMENTS**. If `$ARGUMENTS` is empty, ask the
user which work item to plan before you do anything else.

Do each action on the work item through the platform operations of
[`operations.md`](../../shared/operations.md), as the adapter that `project.md` names maps
them:

- `read-item` and `list-comments` read.
- `write-plan`, `write-criteria`, `add-tag`, `remove-tag`, `create-sub-item` and `link-items`
  write fields and work items.
- `add-comment` and `edit-comment` write comments.

**Read [`conventions.md`](../../shared/conventions.md) and
`project.md` first.** They define the plan field for each
work-item type, the field format, the comment rules and the review-round markers. Every step below
depends on it.

Write the plan, the refined ticket text and every review comment in the ticket register, on top of
the sentence rules. The **Writing register** binding of `project.md` gives both files. When a key is
empty, read the default: `${CLAUDE_PLUGIN_ROOT}/rules/writing-tickets.md` and
`${CLAUDE_PLUGIN_ROOT}/rules/writing-ste100.md`.

**Check the session model first.** Planning runs on Opus, as
[Session models](../../shared/conventions.md#session-models) sets. If the session is on another model, say
so, and ask whether to continue or to switch with `/model` and run the skill again.

Copy this checklist and track your progress:

```
- [ ] 1. Ticket refined (problem statement and acceptance criteria clear)
- [ ] 2. Plan drafted; decisions asked
- [ ] 3. ADRs, spikes and decisions handled
- [ ] 4. Review loop ended clean
- [ ] 5. Plan compacted (or skipped, with the reason)
- [ ] 6. Reported to the user
```

## 1. Refine the problem statement and acceptance criteria

1. Fetch the work item. Read the problem statement and acceptance criteria from the fields that
   `conventions.md` gives for its type.
2. Judge whether they are complete enough to plan against. The problem, the expected behaviour and
   the done-conditions must be unambiguous.
3. If they are **missing or incomplete**, do not guess. Ask the user the specific questions that
   fill the gaps, with `AskUserQuestion` where the answer is a choice. Write the refined text back to
   the fields it belongs in.
4. If the ticket is **too large to implement as one unit**, propose a split to the user. A ticket is
   too large when it spans unrelated areas, or its acceptance criteria describe several independent
   deliverables. See [Splitting a ticket](#splitting-a-ticket).

Do not start step 2 until the ticket has a clear problem statement and acceptance criteria.

### Splitting a ticket

Split along the hierarchy that the **split** binding of `project.md` gives: a container (`types.container`)
into units of work, and a unit of work into sub-items.
With the user's agreement, create each child with `create-sub-item`, with the type that the split
gives, and carry the relevant criteria onto it.

These are **implementation children**. The spike and decision sub-items in step 3 are different: they
block the work rather than carry it.

A split takes one of two shapes:

- **Plan each child on its own.** Each child runs this whole skill and carries its own plan and
  review rounds.
- **Plan the parent as one unit**, review it there, and write each child's share of the compacted
  plan onto the child. This suits parts that share one design, because a single review sees all of
  it.

The second shape has three requirements. If you miss one, `/implement-ticket` refuses the child with
nothing on the child to explain why.

- **Write each child's share of the plan into the child's own plan field, under the plan heading.**
  The implement gate matches the heading. A description that reads as a plan but has no heading
  fails the gate.
- **Post a `Planning notes` comment on each child** that names the parent that holds the review. The
  child has no `Review round` comment of its own, and this comment records why.
- **The parent's rounds gate the children.** No child may be implemented while the parent carries
  `needs-review` or an open round. State this in the parent's plan.

Implement the planned children with `/implement-ticket {child-id} {child-id} …`. It gives each
child its own PR, and stacks the PRs in the order of the plan.

## 2. Draft the plan

Explore the repo as far as the plan needs. Respect the agent instructions file of `project.md`, and
check the decision records that the **decision records** binding gives for decisions and
constraints that touch the affected areas. Run a delegated search or fact check on the model that
[Cost controls](../../shared/conventions.md#cost-controls) sets, and do not re-verify a claim that is still
current.

### Choose the clean design

Plan the design that you would choose if the system were built from scratch with all of its current
requirements. Do not choose a design because it changes less of the existing code.

- **Put the refactor in the plan.** When the clean design needs a change to existing code, plan that
  change. When the refactor is large, plan it as the first commits of the branch, with no change in
  behaviour, so that a reviewer can read it apart from the feature.
- **Treat an additive design as a warning.** A second method, route, table or page beside an
  existing one that serves the same concept needs a reason. One concept gets one entry point,
  whatever route the data came by.
- **Use what the system already holds.** Before the plan reads, derives or stores a value, check
  whether the system already stores it. Check the code or the running data, not a document.
- **Do not work around an accepted decision in silence.** If an accepted ADR or NFR forces a worse
  design, say so in the decision brief. The user decides whether the ADR changes.
- **Read the project's design principles**, if `project.md` binds a **design principles** file. They
  record the choices that the user made in earlier reviews.

Where the plan still keeps the additive option, the choice goes in the decision brief with the
refactor as its alternative.

### What the plan holds

The plan starts with the two header lines and the **decision brief** that
[The start of the plan](../../shared/conventions.md#the-start-of-the-plan) defines. Ask the user about
the decisions that the conventions say to ask about, before step 4. The review then tests the
design that the user chose.

After the brief, a good plan names:

- the components, types and seams that the change adds or alters, and the order of the work. Name a
  file only where the place is not obvious. The implementer reads the code, so do not list each
  edit;
- every part of the system that the change touches;
- the tests the change needs;
- data and migration concerns;
- every new piece of third-party IP (tool, extension, plugin, library, container image), with the
  licence that applies to this project's use. When `project.md` binds approval registers, each needs
  a row in the IP approval register, as the **approval registers** binding describes;
- every trap that fails silently, and every ordering dependency;
- the risks.

Keep the plan to about **1,200 words** after the brief. A longer plan usually lists edits that the
implementer can find, or holds more than one deliverable.

Also run each check of the **Extra plan checks** binding of `project.md`, and report what it finds to the user.

Append the plan to the plan field **after** the existing content, under the plan heading. If the
heading already exists from an earlier run, update that section in place. During drafting and review,
change only the plan section. Step 5 later replaces the plan section as a whole.

## 3. Handle ADRs, spikes and decisions

While you plan, look for two kinds of prerequisite.

**Where a prerequisite sub-item goes.** Add it as a child of the ticket. When the **sub-item under a
sub-item** binding of `project.md` is set and the ticket is itself a sub-item, add the prerequisite
as a child of the ticket's parent instead, and add a **Related** link from it to the ticket
(`link-items`, related). `project.md` gives the reason for the rule. If the ticket then has no
parent, ask the user where the prerequisite goes. "Child sub-item" below means the sub-item in this
position.

**A. A significant architectural decision needs a decision record.**
The **When a decision needs a record** binding of `project.md` says which decisions need one. **When `project.md` binds no
decision records**, do not create a sub-item. Record the decision in the decision brief of the plan,
and go on to B.

Do not write the ADR in this session. Split it into its own child sub-item, so that the ADR gets the
lighter plan review in step 4 and the documentation review when it is implemented. Its design
detail then stays out of this ticket's review loop.

1. Create a **child sub-item** titled `ADR: {the question it answers}` (`create-sub-item`, with the
   sub-item type). In its description, state the question, the options to compare, the
   decision drivers, and the acceptance criteria: the house layout that the decision records
   binding gives, a row in the ADR index, and a row in the ADR approval register when
   `project.md` binds one.
   Write each other criterion as a decision, as [Plan an ADR as a brief](#plan-an-adr-as-a-brief)
   describes. Name $ARGUMENTS as the work item that depends on it.
2. Plan this ticket only as far as the ADR leaves it open. Name the ADR sub-item, and write "as the
   {topic} ADR decides" wherever the plan depends on the outcome. State that implementation is
   blocked until the ADR merges, and that this plan is refined then.
3. A review finding about the decision itself belongs to the ADR sub-item. Resolve it in this ticket's
   round as deferred to that sub-item.
4. In step 6, tell the user to run `/ticket-workflow:plan-ticket` and then `/ticket-workflow:implement-ticket` on the ADR sub-item.

A ticket whose own deliverable is the ADR needs no split. Plan it with the lighter review in step 4.

### Plan an ADR as a brief

The plan for an ADR is a brief for its author, not a draft of the ADR. A plan that pre-writes the
design puts its mechanism into the ADR. Read **Level of detail**, as the `docs.level_of_detail` binding
gives it, first.

- **Hold** the question, what is in and out of scope, the options to compare, the decision drivers
  with their sources, and the evidence the decision needs, such as a spike.
- **Leave out** the preferred option, and every mechanism: API calls, table and column design, error
  handling, tests and grants. The ADR's author chooses the option, and the implementing stories
  choose the mechanism.
- **Keep it to about 500 words.** A longer brief usually holds design, or more than one decision.
- **Write each acceptance criterion as a decision**, such as "decides which store holds audit
  entries". Do not write "sets how the platform stops any user from changing an entry". That
  wording asks the author for a mechanism.
- **Split a scope that holds two decisions.** If one part of the question can be decided without
  the other, give it its own ADR sub-item.

**B. Spikes, verification steps and decisions need tracking.** The plan may depend on a technical
spike, a proof of concept, or a decision only the user or an architect can make. State each one
explicitly in the plan. Create a **child sub-item** for each (`create-sub-item`, with the sub-item type).
State in the plan that implementation is blocked until these sub-items, and any
ADR, are resolved.

## 4. Review the plan adversarially

**On entry**, list the ticket's comments (`list-comments`):

- A comment whose first line is `Review round N: OPEN` is the **current round**. Complete it in
  place. Never open a new round while one is open.
- Otherwise, the next round number is the highest existing number plus one, or 1 if there is none.
- **Sweep the free-text comments.** A non-round comment that does not pass the resolved test in
  `conventions.md` records a concern. Carry each one into the current round's table as a
  finding, unless a round table already records it. No unresolved concern may live outside the round
  tables.

Repeat this loop until a pass finds **no further significant issues**, or until the round cap in
[Cost controls](../../shared/conventions.md#cost-controls) is reached. Minor nits may remain: the bar is
"nothing meaningful left", not zero comments.

**A ticket whose deliverable is an ADR or NFR** gets a lighter plan review. The document itself gets
its full review from the documentation review when `/implement-ticket` runs, so review the plan only
for its scope, the options to compare, the decision drivers, the acceptance criteria and any spike
the decision needs. Also check it against [Plan an ADR as a brief](#plan-an-adr-as-a-brief): a
finding that the brief pre-writes the design is significant. Run at most **2** rounds, and do not
review the design in detail here.

1. **Review.** Launch a fresh `ticket-workflow:plan-reviewer` agent, as
   [Reviewer agents](../../shared/conventions.md#reviewer-agents) describes. A fresh agent does not
   anchor on the plan's own reasoning. The agent file holds the questions of the review. Give it
   only the facts of this run:
   - the problem statement and the acceptance criteria of the work item;
   - the plan, with its decision brief;
   - the paths of the decision records, the NFR files and the design principles that `project.md`
     binds;
   - the text of the **Extra review checks** binding of `project.md`;
   - the text of the **When a decision needs a record** binding of `project.md`. When `project.md`
     binds no decision records, say so in place of the rule;
   - the kind of review: `adr-brief` for a ticket whose deliverable is an ADR or NFR, and `full`
     for any other;
   - from round 2, the previous round's findings and the edits that fixed them, as Cost controls
     describes.
2. **Record the round as one comment**, in the format that `conventions.md` defines, with the
   resolution cells empty.
3. **Resolve each finding by editing that comment in place** (`edit-comment`).
   - **Valid finding.** Update the plan, then fill the row's resolution cell with what changed.
   - **Owned by another work item.** Fill the cell with `Deferred to {title} ({id})`, as Cost
     controls describes. This resolves the row.
   - **Cannot resolve** because it needs a product or architecture decision, is blocked elsewhere, or
     is out of scope with no owner. Fill the cell with `OPEN — reason`, and add the `needs-review`
     tag.
4. **Close the round.** When every cell is filled and none starts `OPEN`, change the first line to
   `Review round N: RESOLVED`. If a cell is still open, leave the header open, skip to step 6 and
   report the block.
5. **Re-review.** When every finding in the round is resolved, run the review again. If this round
   was the last one that the cap allows, do not review again. Ask the user whether to run one more
   round, and say in step 6 that the last round's fixes were not re-reviewed. A headless session
   cannot ask, so it only reports this.

## 5. Compact the plan

When the loop ends clean, rewrite the plan for an implementer who was not in the room.

**Gate on the ticket, not on your memory of the session.** List the comments again and repeat the
step 4 sweep. A comment that arrived during the loop becomes a finding in a new round. Compact only
when the sweep finds nothing new, every round's first line ends `: RESOLVED`, and the ticket does not
carry `needs-review`. Otherwise, skip compaction, keep the full plan, and say so in step 6.

**Precheck.** The plan heading occurs exactly once, and the field format is known. If not, stop and
report. Do not compact.

**Rewrite from scratch**, from the heading to the end of the plan field. Write a fresh draft, not an
edit pass. Never change anything above the heading.

- **Keep** the two header lines and the decision brief first, as
  [The start of the plan](../../shared/conventions.md#the-start-of-the-plan) defines. Update the brief
  for each decision that a review round changed. Then keep the components and types to change, the
  order, the required tests, and every constraint that changes what the implementer does. That
  includes traps that fail silently, ordering dependencies and real deadlines.
- **Cut** rejected alternatives, planning-time measurements, corrections to earlier drafts, and
  anything a later round superseded.
- **Date every empirical claim you keep**, as `Verified YYYY-MM-DD: …`. An undated claim is trusted
  long after it stops being true.
- **Move provenance worth keeping** into the single `Planning notes` comment.

**Check the rewrite.** Re-read the round tables and the step 3 outputs. Every accepted resolution
that changes what the implementer does, every ADR reference, and every blocked-until note must still
appear in the new draft.

A compacted plan that is still long means the ticket holds more than one deliverable. Propose a split
(step 1) rather than compacting harder.

## 6. Report

Tell the user:

- the final state of the ticket, and how many review rounds it took;
- the **decision brief**, word for word. Mark each decision as asked or default, so that the user
  can overrule a default before the implementation starts;
- the **checkpoint**, and why;
- the recommended implementation model, and why;
- any round left open, with `needs-review`;
- whether compaction ran;
- any `ADR:` sub-item created, with the reminder to plan and implement it first;
- any spike or decision sub-items that must be done before implementation.

If you split the ticket, list each child, and confirm that each carries the plan heading and a
`Planning notes` comment. Point the user at `/ticket-workflow:implement-ticket` with the child ids.
