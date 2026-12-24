---
name: review-adr
description: Reviews a documentation-only change, such as a new or edited ADR or NFR, in four passes sized to what each needs - mechanical checks by script, a fact check, a consistency check and an adversarial decision review - and returns classified findings. Use when /implement-ticket reaches its review step on a documentation-only PR, or when the user runs /review-adr. Do not use for a change to code.
argument-hint: "<base-ref> [--round N]"
---

# Review an ADR

**Plugin root:** `${CLAUDE_PLUGIN_ROOT}`. **Bindings file:** `.claude/ticket-workflow/project.md` at
the top of the repo. This skill calls it `project.md`. **Before anything else, check that the file
exists.** If it does not, stop, and give the user the message of [The installed
plugin](../../shared/conventions.md#the-installed-plugin). That section also says how to use the
plugin root.

Review the documentation that the current branch changes against `<base-ref>`, for example
`origin/main`, with the default branch that the `branch.default` binding gives. This skill finds
problems and classifies them. The caller records and fixes them: `/implement-ticket` step 4 posts
each finding as a PR thread.

**Read [`../../shared/conventions.md`](../../shared/conventions.md#cost-controls)
first**, for the round cap, the 30-day rule for dated claims and the reviewer agents. Read the
**documentation profile** of `project.md` too.
**Level of detail** below means the reference that its `docs.level_of_detail` key gives, or the
plugin's [`level-of-detail.md`](../../shared/level-of-detail.md) when the key is empty.

## Why not `code-review`

`code-review` looks for defects in code. On a long design document, at high effort, it treats every
design choice as a defect. Each fix then gives the next round more to question, and the loop does
not converge. A Proposed ADR also goes to the reviewers who sign off the document, which is where
design choices are settled. This skill separates errors, which the loop fixes, from design
questions, which the document records for those reviewers.

## Finding classes

Classify every finding as one of these. The class decides what the caller does with it.

| Class | Meaning | What the caller does |
| --- | --- | --- |
| **error** | A false fact, a logic error, a contradiction inside the change or with an Accepted document, a decision that cannot meet a driver, or a broken check from the script. | Fix it. |
| **detail** | Content below decision level, as **Level of detail** defines it. | Cut it, and propose a destination in the implementing story. |
| **design-question** | A choice that a reasonable reviewer could make differently, with no error in it, whose answer could change the preferred option. | Add it to the document's open questions, and resolve the thread with that reference. |
| **deferred** | A problem whose fix belongs to another work item, such as a story that owns the component. This includes every finding whose fix is a mechanism: a lock, a retry, a recovery step, a grant or a test. | Name that work item, with its title and id, and resolve the thread. |

A design choice that could not change the preferred option is not a finding. Drop it.

Never fix a finding by adding a mechanism to an ADR. If the ADR must promise something, state it as
an outcome, such as "a retry writes no second entry", and defer the mechanism. A finding that would
fix an earlier round's fix is suspect. Prefer to remove or narrow the earlier fix.

## Round 1

Run the four passes. Passes 2, 3 and 4 are independent, so launch them in one message.

Passes 2, 3 and 4 run in the reviewer agents of the plugin, as
[Reviewer agents](../../shared/conventions.md#reviewer-agents) describes. Give each agent only the
facts of this run, in the prompt. The agents cannot run `git`, so give each one:

- the base ref and the list of changed files: `git diff --name-only <base-ref>...HEAD`;
- the diff of the changed files: `git diff <base-ref>...HEAD -- <changed files>`. Use the three
  dots, as pass 1 does, so that the diff holds only the changes of this branch. For a new file, its
  path is enough.

1. **Mechanical checks.** From the repo root, run:

   ```bash
   bash "${CLAUDE_SKILL_DIR}/scripts/check-docs.sh" <base-ref>
   ```

   It runs the checks that the documentation profile turns on: links and anchors always, and the
   wiki rules for paths and headings, sentence length in new files, the ADR
   layout and index row, the ADR size, and spelling when their keys are set. Each `ERROR` is an
   **error** finding. Treat a sentence-length `WARN` as an error only when the sentence breaks the
   sentence rules of the **Writing register** binding. With none, use
   `${CLAUDE_PLUGIN_ROOT}/rules/writing-ste100.md`. A size `WARN` means that the ADR probably holds
   detail: give the `WARN` to pass 4.
2. **Fact check.** Launch the `ticket-workflow:adr-fact-checker` agent. Also give it the date of
   today. Each row of its report is an **error** finding.
3. **Consistency check.** Launch the `ticket-workflow:adr-consistency-checker` agent. Also give it:
   - the paths of the decision records of the **decision records** binding, of the NFR files of
     the `docs.nfr_glob` binding and of the index files;
   - the path of the glossary that the `docs.glossary` binding gives, if it gives one;
   - the text at the base of each decision record, NFR file and index file that the change edits,
     renames or deletes. Read it with `git show <base-ref>:<path>`. The agent reads only the working
     tree, so it does not otherwise see the accepted text;
   - the text and the date of each work item that the change names. Read each one with
     `read-item`, and write nothing;
   - the text and the date of each draft document on the branch or the open PR of one of those work
     items. Read it with `git show origin/{branch}:{path}`.
4. **Adversarial decision review.** Launch the `ticket-workflow:adr-decision-reviewer` agent. Also
   give it the path of **Level of detail**, and each size `WARN` of pass 1.

Then **verify and merge**. Read the cited lines for each finding, and drop a finding that the text
does not support. Merge duplicates across the passes. Return the list, most severe first, with each
finding's class, file, line, summary and failure scenario.

## Later rounds

From round 2, review the fixes, not the whole document.

- Run pass 1 again in full, because it costs no model tokens.
- Run pass 2 only on claims that a fix added or changed.
- Skip pass 3, unless a fix changed which documents or work items the change cites.
- Run pass 4 again. Also give the agent the previous round's findings and the diff of the commits
  that fixed them. The agent then checks the fixes and what they added, and reports at most 5.

Stop at the round cap in Cost controls. A round whose only findings are design-questions or
deferred items ends the loop. A round that makes an ADR longer is a warning sign: report the word
count before and after the round's fixes.
