---
name: explain-diff-html
description: Use when the user asks for a rich explanation of a code change, diff, branch, or PR. Produces one self-contained HTML page with a background, the intuition, a walkthrough of the code and a quiz. Another skill can call it with the diff, the output path and the facts of the change.
---

# Explain a code change as an HTML page

Make a rich, interactive explanation of a code change, as one HTML page.

This skill reads no project file. It reads the diff with `git`, reads the code around the change,
and writes one file. When a caller gives the diff command, the skill makes no call to a code host.
It calls the host only to find the two branches of a PR that the user names directly, as
[Find the branches of a PR](#find-the-branches-of-a-pr) describes.

## 1. Find the inputs

A calling skill, such as `ticket-workflow:explain-pr`, gives some or all of these, in its arguments
or in the conversation. When the user asks directly, find each one yourself.

| Input | When nobody gives it |
| --- | --- |
| **The diff command**, such as `git diff origin/main...origin/feature/x` | Ask the user what to explain: a PR, a branch or the local changes. For a PR, see [Find the branches of a PR](#find-the-branches-of-a-pr). For a branch, fetch, then diff it against the remote branch of its target, such as `git diff origin/main...HEAD`. A local `main` can be stale. |
| **The output path** | `.explanations/YYYY-MM-DD-explanation-<slug>.html` at the root of the repo, with today's date. See [5. Save](#5-save). |
| **The facts of the change**: the PR number and title, the author, the source and target branches, the work items | Read the ones that the diff and `git log` give. Leave out the others. |
| **The product name and the repo name** | The name of the root folder of the repo, for both. |
| **A glossary** | None. |

Always read the diff with the command that you have. Never explain `HEAD` or a local `main` when
the change is a PR: you are often not on its branch, and a stale local `main` moves the merge base.
Both errors are silent, and the page then explains the wrong change.

### Find the branches of a PR

When the user names a PR, such as `PR 42`, and no caller gave a diff command, `git` cannot give the
branches of the PR from its number. Find the source branch and the target branch in this order:

1. **The CLI of the code host**, when the `origin` remote is on that host and the CLI is signed in:
   - GitHub: `gh pr view 42 --json number,title,author,headRefName,baseRefName`.
   - Azure DevOps: `az repos pr show --id 42 --query '{title: title, author: createdBy.displayName, source: sourceRefName, target: targetRefName}'`,
     with the `azure-devops` extension of the Azure CLI. Remove `refs/heads/` from each branch.

   The call only reads. It also gives the title and the author for the facts of the change.
2. **The user.** With no such CLI, or when the call fails, ask the user for the two branches. Do not
   guess them from the branch names of the repo.

Then fetch both branches, and diff them: `git diff origin/{target}...origin/{source}`.

## 2. Write the sections

The page has four sections, in this order, matching the shell.

1. **Background.** Explain the existing system that the change touches. Explore the surrounding code
   broadly for this. The reader's knowledge is unknown, so give a deep background for beginners
   first, and say that a familiar reader can skip it. Then narrow to the background directly
   relevant to the change.
2. **Intuition.** Explain the core intuition for the change: the essence, not the full detail. Use
   concrete examples with toy data. Use figures and diagrams liberally.
3. **The code.** Walk through the changes at a high level. Group and order them so they tell a story.
   File order is rarely that story.
4. **Quiz.** Five multiple-choice questions that test the reader's understanding of the change. See
   [3. Write the quiz](#3-write-the-quiz).

Write with the clarity and flow of Martin Kleppmann: engaging, in classic style, with smooth
transitions between sections. When the caller names a glossary, use its terms, and do not coin
synonyms.

### Diagrams

Pick a small number of diagram families and reuse them across the page to explain different cases.
Useful kinds:

- A very simplified version of the UI that the user sees, to explain UI changes. The shell's `.ui`
  classes cover this.
- A system diagram of the data flow or communication between components. Include example data.

Use simple HTML designs for diagrams, and HTML lists for lists. Never use ASCII diagrams. Use
callouts for key concepts and definitions (`.def`), edge cases (`.edge`) and hazards (`.trap`).

## 3. Write the quiz

Pitch the questions at medium difficulty: hard enough that the reader must understand the substance
of the change, but not gotchas. The goal is to let the reader check that they have understood. When
the reader clicks an option, the page says whether it is correct and gives feedback.

- **Test comprehension, not trivia.** Prefer "what happens if…", "why was X necessary" and "what
  would break without this" over recall of names, numbers or file paths.
- **Write content and position separately.** First write, for each question, the correct answer and
  three plausible distractors. Make each distractor a common misconception or near-miss, with
  feedback that explains why it is wrong on its own terms.
- **Then assign positions.** Only after all five questions are drafted, place the correct answer in
  each. Spread them across A–D so that no letter is correct more than twice and the sequence has no
  pattern: not all the same, not sequential, not alternating. If you write the correct answer first
  in the data, it ends up in position A every time. A reader who notices scores 5/5 without
  understanding anything.
- **Reorder the option data in the source.** Do not shuffle at render time. The file must match what
  the reader sees.
- **Never refer to option letters or positions** in question or feedback text ("as in A", "the first
  option"). Feedback must survive reordering.
- **Check before you save.** List the five correct-answer indices and confirm they show no pattern.
  If they do, reorder and check again.

## 4. Build the page

Start from [`shell.html`](shell.html), at `${CLAUDE_SKILL_DIR}/shell.html`. Read its opening comment
first. Fill the `{{PLACEHOLDERS}}`, and add your own diagram classes below the marker in its
stylesheet. The shell carries the masthead, the sticky table-of-contents rail, the
`.callout` / `figure` / `pre` / `.ui` vocabulary and the quiz renderer.

**Write the page with the file tools.** Read the whole shell with the Read tool. Then write the whole
page, the shell with your content in it, in one call of the Write tool. Do not build the page with a
script or a shell pipeline, such as `python3`, `sed` or `cat`: a session can refuse those commands,
and `python3` is not always installed. Keep each part of the shell that you do not change, such as
the stylesheet and the quiz renderer, as the shell has it.

- **One self-contained HTML file**, with all CSS and JavaScript inline. No external stylesheet,
  script, font or image, and no link to a shared stylesheet. These files travel outside their
  folder: they are attached to reviews and pasted into chats. A missing relative stylesheet degrades
  the page to unstyled text and reports **no** failed request, so nothing signals that it is broken.
- **One long page** with section headers and a table of contents. No tabs for the top-level
  structure. It must be readable on a phone. The shell gives all of this.
- **Give the quiz container its own id.** Keep `id="quiz"` on the `<h2>` for the table of contents,
  and use `id="quiz-cards"` on the container. If both carry `id="quiz"`, `getElementById('quiz')`
  returns the heading, and every question card goes into the `<h2>`.
- **Code blocks are `<pre>`.** A custom styled `div` must have `white-space: pre-wrap`, or the
  browser collapses every newline. Before you save, check that each code block's CSS includes
  `white-space: pre` or `pre-wrap`.
- **The masthead records facts that stay true:** the PR number, the author, the source branch, the
  size and the work items, when the change has them. Leave out a fact that it does not have.
- **Do not record the status of a PR.** Every explanation is written while the PR is open, so the
  field would read the same on every page, and it is wrong from the moment the PR merges. Date the
  page in the footer instead. A date does not rot.

## 5. Save

- **When the caller gives the output path**, write the file there. If a file with that path exists,
  overwrite it. Do not touch `.gitignore`. The caller decides whether to commit the file.
- **Otherwise**, save it in a `.explanations/` folder at the root of the repo, and create the folder
  if needed. Start the filename with today's date in the form `YYYY-MM-DD-`, so that the files sort
  by time: for example, `.explanations/2026-01-12-explanation-<slug>.html`. The file must be inside
  the repo, because the Simple Browser of VS Code does not open a file outside the trusted workspace.
  Keep the folder out of version control: add a `.explanations/` line to `.gitignore` if it has
  none.

Then tell the user the full path of the file. They can open it in the Simple Browser of VS Code or
in their own browser.
