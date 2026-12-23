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
- `git`, `bash`, `jq` and `awk`.
- The `code-review-tools` plugin of this marketplace. `explain-pr` runs its `explain-diff-html` skill.
  Claude Code installs it with this plugin, as a dependency.
- For Azure DevOps:
  - the Azure CLI, signed in with `az login`, because the scripts call `az rest`;
  - an MCP server named `azure-devops`, because the skills read and write work items and pull
    requests through it.
- For GitHub:
  - the GitHub CLI, `gh`, signed in with `gh auth login`, because the skills and the scripts call it;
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

| Command | Purpose |
| --- | --- |
| `/ticket-workflow:plan-ticket` | Refines a work item and writes a reviewed implementation plan onto it. |
| `/ticket-workflow:implement-ticket` | Implements a planned work item, and raises and reviews its pull request. |
| `/ticket-workflow:deliver-ticket` | Runs `plan-ticket` and then `implement-ticket` in one session. |
| `/ticket-workflow:implement-batch` | Plans and implements the children of a work item in headless sessions, as a stack of branches. |
| `/ticket-workflow:deliver-iteration` | Runs the tickets of an iteration as parallel stacks, until the work merges. |
| `/ticket-workflow:ready-for-dev` | Moves the unblocked stories of an iteration to the ready column. |
| `/ticket-workflow:stacked-prs` | Keeps a stack of pull requests correct as each one merges. |
| `/ticket-workflow:review-adr` | Reviews a documentation-only change, such as an ADR. |
| `/ticket-workflow:explain-pr` | Writes the HTML diff explanation of a pull request, with `code-review-tools:explain-diff-html`. |
| `/ticket-workflow:setup` | Writes and verifies the bindings file of the repo, and copies the scoped writing rules. |

Each skill writes to a work item or a pull request only for the item that you name when you run it.
No skill merges, approves or abandons a pull request.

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
