# Changelog

This file lists the changes of the `ticket-workflow` plugin. The plugin has no version number, so
each commit to `main` is an update. The changes are under the date of their PR, newest
first. [Updates](README.md#updates) gives the policy.

Each change says what a consuming repo must do, if anything. A change marked **Action** needs an
edit in the consuming repo, such as a new key in `.claude/ticket-workflow/project.md`.

## 2026-12-23

This entry is the first release of the plugin in the endjin marketplace. It holds each change since
0.1.0, which was the version in the repository that the plugin came from. From this date, the plugin
has no version number.

The plugin has no `explain-diff-html` skill. The part of `explain-pr` that writes the page is the
`explain-diff-html` skill of the `code-review-tools` plugin, which Claude Code installs with this
one. [The changelog of `code-review-tools`](../code-review-tools/CHANGELOG.md) lists the changes to
that skill.

### Added

- One entry script for the offline tests, `tests/run-all.sh`. It runs each `run-tests.sh` under the
  plugin, even after a failure, and gives one line for each suite. A new suite runs with no other
  change. `tests/run-all/` tests the script. A consuming repo needs no change.
- A **review signal** section in each adapter. It says what a person does on the platform to tell an
  unattended run that a review is complete. On GitHub, the author of a pull request cannot request
  changes on it, so a person who reviews the pull requests of their own run submits a review with
  **Comment** and a summary. The GitHub snapshot gives the vote `waiting` for it.
- A `<thread activity>` column in each pull request row of the iteration snapshot: the time of the
  last change in the open review threads. A reply in a thread now changes the row, so
  `deliver-iteration` sees the answer of the user to a question of a session. See **Action**.
- A row for the vote `rejected` in the check of `deliver-iteration`: the chain stops, and the run
  tells the user. Only Azure DevOps has this vote.
- The README states what the plugin needs: `perl`, bash 4.4 or later, `gh` 2.94.0 or later, and the
  `@azure-devops/mcp` server at version 2.9.0 or later. It lists the arguments of each command, the
  marks that the skills leave on a ticket, the differences between the platforms, and the risks,
  the limits and the cost of an unattended run.
- Eval cases for the two paths of `code-reviewer`: `code-faults`, where the skill runs, and
  `code-faults-no-skill`, where the bound skill does not exist. A case can now give `allowed_tools`
  for the headless session, and `required_text_patterns` for a line outside the table.
  Each scratch repo of the evals now has `origin/main` at its base commit, as a real branch has.
- The reviewer agents, in `agents/`: `adr-fact-checker`, `adr-consistency-checker`,
  `adr-decision-reviewer`, `plan-reviewer` and `code-reviewer`. Each agent file holds the brief, the
  model and a read-only tool list of one reviewer. A consuming repo needs no change.
  `code-reviewer` is the one exception to the read-only tools. It runs the code review skill that the
  project binds, on the model of its agent file, then adds checks for a weak test and for a mismatch
  with the plan. When the skill is unavailable, it makes the full review itself. From round 2, the
  skill and the checks review only the commits since the previous round. It has `Bash` for
  the git commands of the skill, and no tool that edits a file. In an interactive session, a
  permission rule can prompt for its git commands.
- The offline tests of the reviewer agents, `tests/agents/run-tests.sh`. They check that each agent
  has a model and read-only tools, and that no skill holds a reviewer brief or a model for a
  reviewer. The CI workflow runs them.
- The evals of the adversarial reviewer agents, `tests/agents/evals/run-evals.sh`. Each case gives
  one agent a document with known faults, and checks that the agent reports each fault with the
  right class. `grade.sh` gives the grade: each fault must have its own row, with the words that show
  the fault. The offline tests grade the sample reports in `grading/`, complete ones and incomplete
  ones, so a pattern that is too loose fails without a model.
  Markdown in the class or severity cell, such as backticks, does not change the grade. `run-evals.sh`
  stops with an error when no case runs, for example for an unknown `CASE` or `RUNS=0`.
- The GitHub adapter, `shared/platform-github.md`. It maps each operation to a `gh` command or an
  API call, with its reference. The issue types, the labels or a Project field give the roles. The
  plan and the acceptance criteria are marked sections of the issue body. A milestone or the
  iteration field of a Project is an iteration.
- GitHub support in `/ticket-workflow:setup`: the scripts `github/read-platform.sh`, `github/derive.sh`
  and `github/verify.sh`, and the command `setup-run location-github`.
- The bindings `github.repo`, `github.roles`, `github.role_field`, `github.iteration`,
  `github.project`, `github.iteration_field` and `github.status_field`.
- The read operations `list-issue-types`, `list-labels`, `list-milestones` and `read-board-fields`.
- The GitHub implementations of the scripts: `shared/scripts/github/iteration-snapshot.sh` reads a
  milestone or the iteration field of a Project, and `shared/scripts/github/wait-for-pr-build.sh`
  waits for the checks of the head commit of a PR. Both give the output of the Azure DevOps scripts.
  With no `github.project`, the snapshot reads no Project field, so it needs no `read:project` scope.
- A meaning for the **Build capacity** binding: the most PR builds that run at the same time.
  `deliver-iteration` launches no session that pushes while the builds of the run are at the
  capacity. The GitHub adapter says how to count it for GitHub Actions.
- The binding `branch.merge_method`: `squash`, `rebase` or `merge`. `setup` derives it from the
  merge methods of a GitHub repo, and verifies it.
- A **Stack upkeep** section in each adapter. It maps each merge method, and says whether the
  platform retargets the PR above after a merge.
- GitHub cases in the evals of `stacked-prs`, and an Azure DevOps case for a merge commit. Each case
  names the bindings that it runs against.
- The `setup` skill, `/ticket-workflow:setup`. It writes `.claude/ticket-workflow/project.md` from
  the repo and from the Azure DevOps project, verifies each binding with one read call, and copies
  the scoped writing rules into `.claude/rules/ticket-workflow/`. A second run changes a value only
  when the user agrees. The skill writes nothing to the platform.
- The read operations of project setup in `shared/operations.md`, and their Azure DevOps calls in
  `shared/platform-ado.md`.

### Fixed

- The Azure DevOps wait for a PR build, and the Azure DevOps snapshot, look at the newest build of
  each pipeline of the pull request. Before, they took the one newest build, so a build that passed
  hid a failed build of another pipeline.
- The Azure DevOps snapshot gives `inProgress` for a build that waits in the queue. Before, it gave
  `notStarted`, and `deliver-iteration` did not count the build towards the **Build capacity**. It
  reads the builds of each active pull request, not the newest 200 builds of the project.
- The Azure DevOps snapshot reads the child iterations of the iteration path, as
  `list-iteration-items` does, and drops a child work item whose type is in no role, as the GitHub
  snapshot does. The scripts encode the project and the repo in each URL.
- The GitHub wait for a PR build prints `succeeded` only when two reads in a row give the same
  checks, all passed. Before, a read between the end of one job and the start of the next gave an
  early `succeeded`.
- The GitHub snapshot gives a vote when the target branch has no review rule, and does not count the
  thread of a review that is not submitted yet.
- The GitHub adapter: `list-pr-threads` reads every page of the threads, and each comment of a
  thread. Before, it read the first 100 threads and the first comment of each, so a follow-up
  session did not see a reply. The comment `Related to #n.` of `link-items` passes the resolved test.
  `open-pr` gives the limit of a description.
- `check-docs.sh` reads no link, anchor or heading of a fenced code block. Before, it read them all,
  and an example in a block failed the review. It decodes the URL escapes of a link target, such as
  `%20`. It no longer uses `mapfile`.
- The grade of a reviewer eval is an error when a pattern of the case is not a valid regular
  expression. Before, the grade was `PASS`.
- The `SessionStart` hook finds a bound rule file from the repo root when the session starts in a
  subfolder. Before, it skipped the rule.
- `build-override.sh` keeps `{{...}}` in a bound command, such as a Go template. Before, it failed.
- The per-ticket loop sets `TICKET` before the command that names the override file. Before, the
  file could get the name `-overrides-plan.txt`.
- The override prompts name no platform: the target of a pull request is a branch name, and a thread
  is resolved as won't fix.
- The iteration snapshot runs with the jq of the GitHub runner. It split the ids into chunks with
  `_nwise`, an undocumented function that this jq does not define.
- The GitHub adapter: `comment-pr` and `reply-pr-thread` read the body from the file with `-F`. With
  `-f`, the body was the name of the file.
- The GitHub adapter: `list-iteration-items` keeps only the issues of `github.repo` from a Project,
  and in `milestone` mode reads the Project fields before it filters by a column or sorts.
- `setup-run read`: a second run with no known `origin` remote takes the platform from the bindings
  file. Before, it used Azure DevOps.
- The GitHub iteration snapshot drops a parent and a sub-issue of another repo, gives the PRs of
  the tickets that it prints only, and counts the open review threads of every page.
- The GitHub wait for a PR build treats a stale check as cancelled. Before, it was a success.

### Changed

- The plugin moved to the endjin marketplace, `endjin/endjin-marketplace`, as `ticket-workflow@endjin`.
  `homepage` and `repository` in `plugin.json` point at the marketplace. See **Action**.
- `explain-pr` now runs the `explain-diff-html` skill of the `code-review-tools` plugin of the
  marketplace to write the page. Before, `explain-pr` wrote the page itself, from its `authoring.md`.
  `ticket-workflow` depends on `code-review-tools`, so Claude Code installs both. A consuming repo
  needs no change.
- `explain-pr` commits the page only to the source branch of the pull request. On another branch, it
  asks before it switches, and it stops in a headless session. Before, it committed to the current
  branch, which could be the default branch.
- `setup-run.sh` makes its run folder readable by the user only, and refuses a folder at that path
  that another user made.
- The plugin has no `version` in `plugin.json` now. Claude Code uses the git commit as the version,
  so each commit to `main` is an update. The changelog lists the changes by date, not by version.
  `plugin.json` also gives `"license": "MIT"` and the author URL. A consuming repo needs no change.
- `README.md` and `CHANGELOG.md` of the plugin are now in `plugins/ticket-workflow/`, so that they
  move with the plugin. The plugin README states that the plugin needs Claude Code. The root README
  now describes only this repository.
- The evals of `stacked-prs` now run with `claude plugin eval`. The eight cases are in
  `evals/stacked-prs/`, each with a scaffold that makes its scratch repo. `skills/stacked-prs/evals/run-evals.sh` and
  `cases.json` are removed. The warn patterns are removed, because a grader of `plugin eval` has no
  warn level, and they did not change the grade. The cause pattern of `wrong-diff-symptom` now also
  takes "split point", "shared history" and "common commit", as a correct answer can use them.
  `tests/evals/` tests the cases offline. A consuming repo needs no change.
- The CI workflow and the README run the offline tests with `tests/run-all.sh`, in place of a list
  of the suites.
- `explain-pr` is now a wrapper. It resolves the PR, picks the diff, the path and the facts from the
  bindings, runs `code-review-tools:explain-diff-html`, then commits the page and comments on the PR.
- `review-adr` launches the reviewer agents for the fact check, the consistency check and the
  decision review, and gives each one only the facts of the run. It now reads the work items and
  the draft documents of other branches itself, because the agents cannot run `git` or read the
  platform.
- `review-adr` gives the reviewer agents the diff of `<base-ref>...HEAD`, as pass 1 uses, so that the
  agents see only the changes of the branch. It also gives the consistency check the text at the base
  of each decision record, NFR file and index file that the change edits or deletes, and the
  consistency check compares the change with that accepted text.
- `plan-ticket` launches the `plan-reviewer` agent for each round of the plan review. It gives the
  agent the **When a decision needs a record** rule of `project.md`, or the fact that the project
  keeps no decision records. Then the agent asks for an ADR sub-item only as the project rule says.
- `implement-ticket` launches the `code-reviewer` agent for each round of the code review, from a
  session on any model. Each round now runs the bound code review skill on the model of the agent
  file, with the same process. Before, a session on another model ran round 1 in a `general-purpose`
  subagent with an inline brief, and later rounds ran the skill on the session's model.
- The conventions name the reviewer agents in place of the reviewer models.
- `stacked-prs` now holds the rule for every platform and the steps for each merge method. It
  reads the platform steps from the adapter. After a merge commit, the PR above needs only a
  retarget. It also names the add/add conflict that a file created by the merged PR gives.
- `implement-ticket` and `implement-batch` no longer assume a squash merge.
- `stacked-prs` resolves a conflict in a file that both tickets changed from the `origin/main` copy,
  with this ticket's edits applied. Before, it kept one side, and lost the review fixes of the PR
  below or the edits of this ticket. After a merge commit, it also skips the push, and it pushes
  the named branch only.
- The GitHub `verify.sh` checks `squash` against the repo when `branch.merge_method` is absent.
- `wait-for-pr-build.sh` exits 1, with the error on stderr, when the reads of the platform still fail
  at the end of the wait. Before, it printed `no-build`, and `implement-ticket` skipped the build.
- `deliver-iteration` counts a session that pushes towards the **Build capacity** from its launch
  until the next snapshot.
- `deliver-iteration` launches a `build` follow-up for a failed build of any Ready PR, not only of a
  PR into `main`. On GitHub, each PR of a stack has checks. A failure that comes from the PR below
  is fixed there, and merged up.
- The operations that had the shape of Azure DevOps: `move-item` checks the revision in the write or
  with a read just before it, `comment-pr` can create a resolved thread only where the platform
  allows it, `resolve-pr-thread` gives its reason in a reply where the platform records none,
  `read-board-columns` maps a state only where the platform does, and `current-iteration` and
  `retry-build` name no team and no stage.
- The skill descriptions and the skill text name no platform. The platform steps of `setup` are in
  the **Setup** section of each adapter.
- `ready-for-dev` stops when the **From** or the **To** binding is none.
- Each binding of the template is now a key of the bindings block, or a row of a table with the
  columns `Binding` and `Value`. The fields, the rank field and two roles are new keys:
  `types.container`, `types.defect`, `fields.plan`, `fields.criteria` and `fields.rank`. The done
  states, the done column, the iteration paths, the split and the docs conventions are new rows.
- `implement-ticket --worktree` now creates a detached worktree at `origin/{base}`, then creates
  the branch in it, as `implement-batch` and `deliver-iteration` do. Before, it created the worktree
  with the branch, at `origin/main`.
- A worktree of the skills holds a branch only while a session works on it. The per-ticket loop
  detaches the worktree after each session, `deliver-iteration` after each follow-up, and
  `implement-ticket --worktree` after its last push. The user can then check out the branch of a
  PR in the shared checkout, for example at the show-me stage. Before, the worktree kept the branch
  of its last session, and `git switch` to that branch failed.

### Action

- Check the versions: `gh` 2.94.0 or later on GitHub, and `@azure-devops/mcp` 2.9.0 or later on
  Azure DevOps. [What you need](README.md#what-you-need) gives the full list.
- A `deliver-iteration` run that started before this update: its first check prints each pull request
  row as `CHANGED`, because the row has a new column. Read the rows as usual. No edit is needed.
- On GitHub, to tell a `deliver-iteration` run that your review of a pull request is complete, submit
  the review with **Request changes**, or, on a pull request that your own sign-in opened, with
  **Comment** and a summary that is not empty.
- Install the plugin from the endjin marketplace. Remove the marketplace `ticket-workflow-dev`, then
  run `/plugin marketplace add endjin/endjin-marketplace` and
  `/plugin install ticket-workflow@endjin --scope project`. In `.claude/settings.json` of the repo,
  `ticket-workflow@endjin` replaces `ticket-workflow@ticket-workflow-dev`. Commit that file.
- Add the keys `github.repo`, `github.roles`, `github.role_field`, `github.iteration`,
  `github.project`, `github.iteration_field` and `github.status_field` to the bindings block, each
  with the value `none`, on Azure DevOps. A second run of `/ticket-workflow:setup` adds them.
- Optional: write the **Build capacity** binding as `At most **<n>** PR builds run at the same time.`
  With none, an unattended run does not count builds, as before.
- Add `branch.merge_method = squash` to the bindings block, or the method that the repo uses. With
  none, `stacked-prs` assumes `squash`, as before. Change the **Merge** row to the text of the
  template.
- Run `/ticket-workflow:setup` again, or edit `.claude/ticket-workflow/project.md` by hand: add the
  keys `types.container`, `types.defect`, `fields.plan`, `fields.criteria` and `fields.rank` to the
  bindings block, and the rows of the template that the file does not have. A file without them
  still works while its text gives the same facts.

## 0.1.0 (2026-12-08)

The first version of the plugin. It packages the ticket workflow skills, separated from the project
that they came from.

### Added

- The skills `plan-ticket`, `implement-ticket`, `deliver-ticket`, `implement-batch`,
  `deliver-iteration`, `ready-for-dev`, `stacked-prs`, `review-adr` and `explain-pr`. Each command
  has the prefix `ticket-workflow:`, such as `/ticket-workflow:plan-ticket`.
- The platform operations, and the Azure DevOps adapter that maps them.
- The work-item roles, which replace the type names in the skills.
- The documentation profile of `review-adr` and its script `check-docs.sh`.
- The default writing rules in `rules/`, and a `SessionStart` hook that adds the sentence rules and
  the ticket register to each session when `writing.session_rules` is `yes`.
- The template of the bindings file, `shared/project-template.md`.
- A test marketplace in this repository, `ticket-workflow-dev`.

### Action

- Write the bindings file at `.claude/ticket-workflow/project.md` in the consuming repo, from the
  template, and commit it. Each skill stops when the file is missing.
