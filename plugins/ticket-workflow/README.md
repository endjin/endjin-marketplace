# Ticket workflow plugin for Claude Code

The `ticket-workflow` plugin takes a ticket from a work item to a pull request that is ready to
merge. Its skills refine and plan the ticket, implement it, review it and explain the diff. Two
skills run a sequence of tickets, or a whole iteration, in unattended sessions, as a stack of pull
requests.

## Status

- **Platform.** The plugin works with Azure DevOps and with GitHub. The `platform` binding names the
  adapter of a repo.
- **Setup.** `/ticket-workflow:setup` writes the bindings file of a repo on Azure DevOps or on GitHub.
- **Claude Code only.** The plugin needs Claude Code. It uses a `SessionStart` hook, and reviewer
  agents that each set a model. The unattended runs start headless `claude -p` sessions. GitHub
  Copilot CLI can read a Claude Code marketplace, but it ignores the `model` field of an agent. Nobody
  has tested the plugin in Copilot CLI.
- **Updates.** The plugin has no version number. Each commit to `main` is an update.
  [`CHANGELOG.md`](CHANGELOG.md) lists the changes by date. Read it before you update, as
  [Updates](#updates) describes.

## What you need

- Claude Code, with plugin support. The plugin was tested on version 2.1.339.
- Access to the Opus and the Sonnet models. The plan sessions and three of the reviewer agents run
  on Opus, as [Reviewer agents](#reviewer-agents) and [Unattended runs](#unattended-runs) describe.
- `git`, `jq`, `awk`, `sed` and `perl`. `review-adr` runs `check-docs.sh`, which needs `perl`.
- `bash` 4.4 or later. The scripts are tested on bash 5. macOS has bash 3.2 at `/bin/bash`: install
  a newer bash, for example with Homebrew, and put it first on the `PATH`.
- The `code-review-tools` plugin of this marketplace. `explain-pr` runs its `explain-diff-html` skill.
  Claude Code installs it with this plugin, as a dependency.
- For Azure DevOps:
  - the Azure CLI, signed in with `az login`, because the scripts call `az rest`;
  - the Azure DevOps MCP server of Microsoft, the npm package `@azure-devops/mcp`, version 2.9.0 or
    later, under the name `azure-devops` in your MCP configuration. The skills read and write work
    items and pull requests through it. The adapter uses the tool names of that version, such as
    `wit_work_item` with an `action`. An older version has other tool names, and does not work.
- For GitHub:
  - the GitHub CLI, `gh`, version 2.94.0 or later, signed in with `gh auth login`, because the
    skills and the scripts call it. That version added `--type`, `--parent` and `--add-blocked-by`
    to `gh issue`. Check yours with `gh --version`: the package of a Linux distribution can be older;
  - the `project` scope, with `gh auth refresh -s project`, when the board or the iterations are in a
    GitHub Project. The issues, the milestones and the pull requests need only the `repo` scope.

## Install the plugin

Add the endjin marketplace, and install the plugin from it. In a Claude Code session:

```text
/plugin marketplace add endjin/endjin-marketplace
/plugin install ticket-workflow@endjin
```

Or from your shell, in the repo that uses the plugin:

```bash
claude plugin marketplace add endjin/endjin-marketplace
claude plugin install ticket-workflow@endjin --scope project
```

- `--scope project` writes the plugin to `.claude/settings.json` of the repo. Commit that file, so
  that each person who clones the repo gets the plugin. Each person still runs the install once.
- To test a local clone, give its path to `marketplace add`. Claude Code then loads the plugin from
  that folder, and each change takes effect when a session starts.

Claude Code puts the prefix `ticket-workflow:` before each skill of the plugin. Run
`/ticket-workflow:plan-ticket`, not `/plan-ticket`.

## Write the bindings file

The skills read every fact about your project from one file: `.claude/ticket-workflow/project.md`
at the top of your repo. The plugin cannot hold this file, because an update replaces the plugin's
folder.

Run `/ticket-workflow:setup` in your repo, in an interactive session. The skill:

1. detects the platform from the `origin` remote, and the default branch, the agent instructions
   file, the build and test commands, the docs root and the decision records from the repo;
2. reads the platform:
   - on Azure DevOps, with `az rest`: the process, the work-item types with their states and fields,
     the backlog levels, the bug behaviour, the rank field, the board columns and the iterations;
   - on GitHub, with `gh api`: the repo, the issue types, the labels, the milestones and, when you
     name one, the fields of a Project.

   It fills the work-item roles from them;
3. asks only for what it cannot find, such as the ready columns, the source of the iterations, the
   wiki and the capacity;
4. shows the whole file, and writes it when you agree;
5. verifies each binding with one read call, and names each one that fails;
6. copies the scoped writing rules into `.claude/rules/ticket-workflow/`, as
   [Writing rules](#writing-rules) describes.

The skill writes nothing to the platform. Commit `.claude/ticket-workflow/project.md` and
`.claude/rules/ticket-workflow/`, so that each clone and each worktree has them.

**Run it again** after an update of the plugin, or after a change of the project. A second run
shows each value that it would change, and changes only the values that you accept. It also reports
each new binding of the template, and each copied rule whose source changed or that a person edited.

**To write the file by hand:**

1. Copy the template of the plugin, [`shared/project-template.md`](shared/project-template.md), to
   `.claude/ticket-workflow/project.md` in your repo.
2. Replace each example value with a fact of your project. Each name in the template is invented.
   Write `none` for each optional binding that the project does not use.
3. Commit the file. Each clone and each worktree then has it.

A skill stops, and tells you what to do, when the file is missing. A script stops with a message
that names the binding that it needs.

## The skills

Each command has the prefix `/ticket-workflow:`. An argument in `<>` is required, and one in `[]`
is optional.

| Command | Arguments | Purpose |
| --- | --- | --- |
| `plan-ticket` | `<work-item-id>` | Refines a work item and writes a reviewed implementation plan onto it. |
| `implement-ticket` | `<work-item-id>... [--worktree] [--show-me \| --no-show-me]` | Implements a planned work item, and raises and reviews its pull request. Several ids give a stack. |
| `deliver-ticket` | `<work-item-id> [--stop-after-plan] [--worktree] [--show-me \| --no-show-me]` | Runs `plan-ticket` and then `implement-ticket` in one session. |
| `implement-batch` | `<parent-id \| work-item-id... \| description> [--worktree] [--skip-planning]` | Plans and implements the children of a work item in headless sessions, as a stack of branches. |
| `deliver-iteration` | `[iteration name or path] [--width <n>] [--stop]` | Runs the tickets of an iteration as parallel stacks, until the work merges. |
| `ready-for-dev` | `[iteration-path]` | Moves the unblocked stories of an iteration to the ready column. |
| `stacked-prs` | None. Say which pull request merged. | Keeps a stack of pull requests correct as each one merges. |
| `review-adr` | `<base-ref> [--round N]` | Reviews a documentation-only change, such as an ADR, against a base such as `origin/main`. |
| `explain-pr` | `[pr-number]` | Writes the HTML diff explanation of a pull request, with `code-review-tools:explain-diff-html`, and commits it to the branch of the pull request. |
| `setup` | `[team \| project]` | Writes and verifies the bindings file of the repo, and copies the scoped writing rules. The argument is a team on Azure DevOps, and a Project as `<owner>/<number>` on GitHub. |

| Option | Effect |
| --- | --- |
| `--worktree` | Does the work in a new git worktree, in the worktree folder of `project.md`, and not in your checkout. |
| `--show-me` | Stops after the implementation, with a draft pull request, so that you can try the work before the review. It overrides the checkpoint line of the plan. |
| `--no-show-me` | Does not stop there. Use it also to continue after a show-me stop. |
| `--stop-after-plan` | Stops `deliver-ticket` after the plan, before any code. |
| `--skip-planning` | Starts no plan session in `implement-batch`. Each ticket must have a plan already. |
| `--width <n>` | Sets how many chains of `deliver-iteration` work at the same time. The default is the **Parallel chains** binding. |
| `--stop` | Ends the `deliver-iteration` run of the iteration. It starts nothing. |
| `--round N` | Gives the round of a `review-adr` review. `implement-ticket` sets it. |

With no iteration, `deliver-iteration` and `ready-for-dev` use the current iteration. With no
number, `explain-pr` uses the pull request of the current branch.

Each skill writes to a work item or a pull request only for the item that you name when you run it.
No skill merges, approves or abandons a pull request.

## What you see on a ticket

The skills leave these marks on a work item and on a pull request. A person reads them, and the
next skill reads them too, so do not change their form.
[`shared/conventions.md`](shared/conventions.md) gives the exact rules.

| Mark | Where | Meaning |
| --- | --- | --- |
| `**Implementation model:**` line | The first line of the plan. | The model that implements the ticket: Opus or Sonnet, with the reason. |
| `**Checkpoint:**` line | The second line of the plan. | `show-me` or `none`: whether `implement-ticket` stops with a draft pull request so that you can try the work. |
| The decision brief | Under the heading `Decisions`, at the top of the plan. | The design choices that you would want to make, each with the answer that you gave or the default that the planner took. |
| `Review round N: OPEN` or `RESOLVED` comment | A comment on the work item, one for each round of the plan review. The skill edits it in place. | The findings of the round, with the resolution of each. `OPEN` means that a finding needs a decision. |
| `needs-review` tag | The work item. A label on GitHub. | The plan has a finding that is not resolved. `implement-ticket` refuses the ticket. To continue, fill the open cell, set the first line to `RESOLVED` and remove the tag, or run `plan-ticket` again. |
| `Planning notes` comment | One comment on the work item. | The history of the plan that the plan itself does not need. |
| Comment threads | The pull request. | The findings of the code review. A fixed finding has the fix and is resolved. |
| Diff explanation comment | The pull request. | The path of the HTML explanation that `explain-pr` committed to the branch. |

A comment on a work item that is not one of these marks counts as a concern that nobody resolved,
and `implement-ticket` stops on it. Start the first line with `Resolved` or `Reviewed` when a
comment needs no action.

## Azure DevOps and GitHub

The skills are the same on each platform. The adapter of the platform,
[`shared/platform-ado.md`](shared/platform-ado.md) or
[`shared/platform-github.md`](shared/platform-github.md), maps each operation. These are the
differences that you see:

| | Azure DevOps | GitHub |
| --- | --- | --- |
| Access | The `azure-devops` MCP server for the skills, and `az rest` for the scripts. | `gh` for both. |
| A work item | A work item, with one field for the plan and one for the acceptance criteria. | An issue. The plan and the criteria are marked sections of the issue body. |
| The work-item roles | The backlog levels of the process. | The issue types, the labels or a field of a Project, as `github.roles` says. |
| An iteration | An iteration path. A parent path includes its child iterations. | A milestone, or an iteration of a Project field, as `github.iteration` says. |
| The board | The columns of the board of the team. A column can have a Done half. | The status field of a Project, when `github.project` names one. With none, there is no board, and `ready-for-dev` has no column to move to. |
| A related link | A link of the work item. | A comment `Related to #n.` on each issue. |
| A resolved PR thread | The status records the reason: fixed or won't fix. | A reply gives the reason, then the thread is resolved. |
| The PR description | 4,000 characters at most. | 65,536 characters at most. |
| The build of a PR | The newest build of each pipeline of the branch policy. It can end as `partiallySucceeded`. | The checks of the head commit. |
| "I finished my review" in an unattended run | The vote **Waiting for the author**. The creator of a PR can vote on it. | **Request changes**. On a PR that your own sign-in opened, GitHub does not allow it: submit the review with **Comment** and a summary that is not empty. |
| "I reject this change" | The vote **Rejected** stops the chain. | No such vote. Close the PR. |
| After a merge in a stack | You retarget the PR above. | GitHub retargets the PR above when the merged branch is deleted. |
| The wiki rules | Apply when `docs.wiki` is `yes`. | None. GitHub has no code wiki. |
| What `setup` verifies | Each binding, with the done states and the split column. It cannot read the merge types that the branch policy allows. | Each binding, with the merge method of the repo. An issue has no done state other than Closed, and a Project column has no Done half. |

The tests of the scripts run against recorded answers of each platform, not against a live
project. Read the first unattended run on a new project with care.

## Reviewer agents

The reviews run in the agents of [`agents/`](agents/). Each agent file holds the brief,
the model and the tools of one reviewer. The tools are read-only, so a reviewer cannot change what it
reviews. The one exception is `code-reviewer`, which needs `Bash` to run the code review skill. It has
no tool that edits a file, and its brief allows only git commands that read. The skills stay as the
orchestrators: they launch each agent with the facts of the run, and they act on its findings.

| Agent | Model | Launched by |
| --- | --- | --- |
| `ticket-workflow:adr-fact-checker` | Sonnet | `review-adr`, the fact check |
| `ticket-workflow:adr-consistency-checker` | Sonnet | `review-adr`, the consistency check |
| `ticket-workflow:adr-decision-reviewer` | Opus | `review-adr`, the decision review |
| `ticket-workflow:plan-reviewer` | Opus | `plan-ticket`, the plan review |
| `ticket-workflow:code-reviewer` | Opus | `implement-ticket`, each round of the code review |

**The code review has two paths.** `implement-ticket` launches `code-reviewer` in each round, from a
session on any model. Thus each round has the same process and the same model.

| | The skill runs | The skill is unavailable |
| --- | --- | --- |
| When | The usual case. | The `Code review` binding names a skill that is not installed, or the host has no such skill. |
| Correctness review | The bound skill, such as `code-review`, at the effort of the round, on Opus. | The agent makes the review with its own checklist: logic, broken contracts, security, races and migrations. |
| Checks of this plugin | The agent checks the plan and the tests. The skill does not make these checks. | The same checks. |
| Last line of the report | `Skill run: yes` | `Skill run: no - <reason>` |

The model of a reviewer is part of the plugin, not a binding. An update of the plugin replaces the
agent files, so change a model in the plugin, with a line in the changelog.

## Unattended runs

`implement-batch` and `deliver-iteration` start each ticket in a new headless session
(`claude -p`). Each session loads the plugin from the copy that the run uses, with `--plugin-dir`, so
every session runs the same version of the skills. A headless session runs with
`--permission-mode bypassPermissions`, because nobody can answer a permission prompt.

> **Warning: a headless session runs every command with no permission prompt, and it reads text
> that other people wrote.** The session reads the description and the comments of each work item,
> and the threads of each pull request. A person who can write there can try to give the session
> instructions: a prompt injection. With `bypassPermissions`, nothing stops a command that such
> text causes. On a public GitHub repo, anybody can write an issue or a comment.
>
> - Run the unattended skills in a container, a dev container or a sandbox that holds only what the
>   run needs: no other repos, and no credentials beyond the sign-in of the platform.
> - Run them only on work items and pull requests whose authors you trust. Do not run them on a
>   public repo that takes issues or comments from anybody.
> - Give the sign-in of the run the least access that the work needs. A session can do whatever that
>   sign-in can do.
>
> `plan-ticket`, `implement-ticket` and `deliver-ticket` run in your own session, with your
> permission mode. This warning is about `implement-batch` and `deliver-iteration`.

**The limits of a run.**

- **The session that started the run must stay alive.** It is the orchestrator. Each headless
  session wakes it when it exits. If the machine sleeps or the session ends, the run pauses. Run
  the command again to adopt the run.
- **`deliver-iteration` also checks on a timer**, every 30 minutes. The timer lives only in that
  session, fires only while the session is idle, and expires after 30 days. A missed timer does not
  fire later.
- **The sign-in of the platform can expire** during a long run. The run then stops launching
  sessions, and tells you.
- **A run signals nothing to you outside the session.** Read `status.md` in the run directory, or
  the session, to see what each ticket needs from you.

**Where a run writes.**

| What | Where |
| --- | --- |
| The run directory: the ledger `state.md`, `status.md` for `deliver-iteration`, the override prompts and one log for each session. | `batch-<run-id>/` or `iteration-<name>/` under the `folders.run` binding. With none, under `~/.claude/ticket-runs/`. It is outside the repo. |
| The worktrees: one for each chain of `deliver-iteration`, and one for `implement-batch --worktree`. | Under the `folders.worktree` binding. With none, in a `worktrees` folder beside the repo. |
| The branches and the pull requests. | The platform. A run never merges, and it leaves them when it stops. |

**What a run costs.** Each ticket is at least two sessions: a plan session on Opus, and an
implement session on the model of the **Implementation model** line of the plan, Opus or Sonnet.
Each plan review and each round of the code review also runs a reviewer agent on Opus.
`deliver-iteration` adds a follow-up session for each failed build, each review that you finish and
each merge in a stack. The **Parallel chains** binding and `--width` set how many sessions run at
the same time, and thus how fast the run spends. Start with one small ticket to see the cost on
your project.

## Writing rules

The skills write in the registers of [`rules/`](rules/): the sentence rules, the ticket
register, the documentation register and the ADR rule. A binding of `project.md` can replace each
file with a file of your repo.

When `writing.session_rules` is `yes`, a `SessionStart` hook adds the sentence rules and the ticket
register to each session. A plugin cannot load a rule from `.claude/rules/`, so the hook does it.

The documentation register, the ADR rule and the wiki rules of the adapter load only for the files
of their `paths:`. `/ticket-workflow:setup` copies them into `.claude/rules/ticket-workflow/` of your
repo, with `paths:` from the documentation profile of `project.md`:

| Rule | Copied when | `paths:` from |
| --- | --- | --- |
| `rules/writing-docs.md` | `writing.docs_register` is `none` | `docs.root` |
| `rules/writing-adrs.md` | `docs.adr_glob` is set | `docs.adr_glob` |
| `shared/platform-ado-wiki.md` | `docs.wiki` is `yes` | `docs.root` |

Each copy records the SHA-256 of its source and of itself. A later run of `setup` reports each copy
whose source changed, and each copy that a person edited. It replaces a copy only when you agree.

The sentence rules are a subset of the core rules of `writing-tools:clear-technical-writing`, in this
marketplace. You can install both plugins. When both load, the rules of this plugin are the house
style, and `clear-technical-writing` defers to a house style. To review one document in more depth,
run `/writing-tools:clear-technical-writing` on it.

## Updates

The plugin has no `version` in [`plugin.json`](.claude-plugin/plugin.json). Claude Code then uses the
git commit as the version, so each commit to `main` is an update. There are no releases and no tags.

To get the changes, update the marketplace in a Claude Code session, then reload the plugins:

```text
/plugin marketplace update endjin
/reload-plugins
```

Before you update, read [`CHANGELOG.md`](CHANGELOG.md). It lists the changes under the date of
their PR, newest first. A change marked **Action** needs an edit in your repo, such as a new
binding. After an update, run `/ticket-workflow:setup` again. It reports each new binding of the
template, and each copied rule whose source changed.

The contract of the plugin is what a consuming repo depends on: the bindings file, the command names
and their arguments, and what each command writes. A change to the contract always has an **Action**
line.

## Licence

The plugin is under the MIT licence, as the `license` field of `plugin.json` states.

## Develop the plugin

| Path | Holds |
| --- | --- |
| `.claude-plugin/plugin.json` | The plugin manifest. |
| `skills/` | The skills, one folder each. |
| `shared/` | What the skills share: the conventions, the platform operations and their adapters, the template of the bindings file, the per-ticket loop, the override prompts and the scripts. |
| `rules/` | The default writing rules. |
| `agents/` | The reviewer agents, one file each. |
| `hooks/` | The `SessionStart` hook. |
| `tests/run-all.sh` | The entry script that runs each offline suite. Its own tests are in `tests/run-all/`. |
| `evals/` | The eval cases that `claude plugin eval` runs: the cases of `stacked-prs`. Their offline tests are in `tests/evals/`. |
| `tests/agents/` | The offline tests of the reviewer agents, and their evals. |
| `CHANGELOG.md` | The changes of the plugin, by date. |

The commands below run from the root of the repository that holds the plugin. Load your working copy
in one session, with no install:

```bash
claude --plugin-dir plugins/ticket-workflow
```

Check the manifest, and run the offline tests:

```bash
claude plugin validate plugins/ticket-workflow
bash plugins/ticket-workflow/tests/run-all.sh
```

The offline tests need `jq`, `perl` and GNU `grep`. The evals of the reviewer agents also need
`timeout`, of GNU coreutils.

`run-all.sh` runs each file named `run-tests.sh` under `plugins/ticket-workflow/`, and gives one line
for each suite at the end. A new suite runs with no change to the script or to CI. To run one suite,
give its path to `bash`, such as `bash plugins/ticket-workflow/hooks/tests/run-tests.sh`.

**The changelog.** Each PR that changes the plugin adds a line to [`CHANGELOG.md`](CHANGELOG.md),
under the heading of the date of the PR, `## YYYY-MM-DD`. If the top heading has that date, add the
line to it. Otherwise add a new heading at the top. A change that needs an edit in the consuming
repo goes under **Action**, with the edit.

### Evals

The evals of `stacked-prs` call a model, so they cost tokens. `claude plugin eval` runs them. It
needs Claude Code 2.1.269 or later. Each case has a scaffold that makes a scratch repo with bindings
for Azure DevOps or for GitHub. The scaffold runs only with `--scaffold`:

```bash
claude plugin eval plugins/ticket-workflow --scaffold --no-publish
```

- Each case runs 3 times. Add `--case <name>` to run one case, and `--model haiku` to run on another
  model.
- With no `--ablation none`, each case also runs with no plugin, and the report shows the difference
  that the skill makes. This doubles the cost.
- `--no-publish` keeps the HTML report on your machine. With no `--no-publish`, a run from a terminal
  that is signed in to claude.ai publishes the report as a private artifact.
- The results go to `plugins/ticket-workflow/evals/results/`, which git ignores.
- `--keep-temp` keeps the folders of each run, and makes some of them read-only. Make them writable
  before you delete them.

The evals of the adversarial reviewer agents call a model too. Each case gives one agent a document
with known faults, and checks that the agent reports each fault with the right class, in its own row:
`bash plugins/ticket-workflow/tests/agents/evals/run-evals.sh`. The offline suite of the agents also
grades the sample reports in `tests/agents/evals/grading/`, so a grading pattern that is too loose
fails without a model.

These evals keep their own runner, not `plugin eval`. The graders of `plugin eval` cannot require a
different row for each fault, cannot limit the number of rows, and cannot check that the repo stays
clean. Also, a case of `plugin eval` cannot run an agent as the main session.
