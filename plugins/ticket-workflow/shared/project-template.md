# Project bindings

The ticket skills of the `ticket-workflow` plugin read every fact about the project from this file.
The skills and `shared/conventions.md` of the plugin hold the workflow, which is the same for any
project. To use the skills in a project, change this file only.

**The skills read this file at `.claude/ticket-workflow/project.md` in the repo.** Commit it there,
so that each clone and each worktree has it. The plugin holds only the template,
`shared/project-template.md`, because an update of the plugin replaces its folder.

<!-- template-only -->
**The template is an example.** Each name in it is invented: the organisation `example-org`, the
project `Example Project`, the repo `example-app` and its id. Run `/ticket-workflow:setup` to write
the file of your project. Or copy the template, replace each value with a fact of your project, and
write `none` for each optional binding that the project does not use.
<!-- /template-only -->

**The form of a binding.** Each binding is a key of the bindings block, or a row of a table with the
columns `Binding` and `Value`. The `setup` skill fills both kinds, and keeps the other text. Change
the other text only to explain a value.

## The bindings block

The scripts and the skills both read the values in this block. Each value is in this block only. The
sections below give the meaning of each key, and the rules that are not a single value.

- Write one `key = value` line for each binding. A list separates its items with commas.
- Leave a value empty, or write `none`, for an optional binding that the project does not use.
- `shared/scripts/bindings.sh` of the plugin reads the block. A script stops with a message that
  names the key when a binding that it needs is missing.

```bindings
platform = ado
ado.organisation_url = https://dev.azure.com/example-org
ado.project = Example Project
ado.repo = example-app
ado.repository_id = 00000000-0000-0000-0000-000000000000
ado.team = Example Project Team
ado.board = Stories
github.repo = none
github.roles = none
github.role_field = none
github.iteration = none
github.project = none
github.iteration_field = none
github.status_field = none
types.unit_of_work = User Story, Bug
types.sub_item = Task
types.container = Epic, Feature
types.defect = Bug
fields.plan = User Story: System.Description, Bug: Microsoft.VSTS.TCM.ReproSteps, Epic: System.Description, Feature: System.Description, Task: System.Description
fields.criteria = User Story: Microsoft.VSTS.Common.AcceptanceCriteria
fields.rank = Microsoft.VSTS.Common.StackRank
branch.default = main
branch.prefixes = feature, bugfix
branch.merge_method = squash
folders.worktree = none
folders.run = none
build.app_start = none
build.app_stop = none
docs.root = docs
docs.exclude = docs/pr-diff-explanations/
docs.wiki = no
docs.wiki_max_path = none
docs.adr_glob = docs/adr/2*.md
docs.nfr_glob = none
docs.adr_status = Status:
docs.adr_sections = Context, Considered Options, Decision, Consequences
docs.adr_index = docs/adr/README.md
docs.adr_max_words = 3000
docs.adr_max_code_spans = 50
docs.level_of_detail = none
docs.glossary = docs/glossary.md
docs.sentence_limit = 25
docs.sentence_exempt = docs/guides/
docs.product_paths = docs/guides/
docs.spelling = none
writing.session_rules = no
writing.sentence_rules = none
writing.ticket_register = none
writing.docs_register = none
```

## Platform and location

| Key | Meaning |
| --- | --- |
| `platform` | The platform adapter. `ado` is Azure DevOps, and its adapter is `shared/platform-ado.md` of the plugin. `github` is GitHub, and its adapter is `shared/platform-github.md`. The scripts run the implementation in the folder of the same name, such as `shared/scripts/ado/` of the plugin. |
| `ado.organisation_url`, `ado.project`, `ado.repo`, `ado.repository_id` | The location of the work items and the repo on Azure DevOps. |
| `ado.team` | The default team. |
| `ado.board` | The board of the unit of work role. |
| `github.repo` | The repo on GitHub, as `{owner}/{name}`. Its issues are the work items. |
| `github.roles` | How an issue gets the type of a role: `type` for an issue type, `label` for a label, or `field` for an option of the Project field of `github.role_field`. The adapter gives each one. |
| `github.role_field` | The single-select field of the Project that gives the type of an issue, when `github.roles` is `field`. |
| `github.iteration` | What an iteration is: `milestone` for a milestone of the repo, or `project` for an iteration of the field `github.iteration_field` of the Project. |
| `github.project` | The Project of the board, as `{owner}/{number}`. With none, the project has no board, and an iteration must be a milestone. |
| `github.iteration_field` | The iteration field of the Project, when `github.iteration` is `project`. |
| `github.status_field` | The single-select field of the Project whose options are the columns of the board, such as `Status`. |

The `ado.*` keys are empty on GitHub, and the `github.*` keys are empty on Azure DevOps.

The skills do each action on the platform through an operation of `shared/operations.md` of the plugin,
as the adapter maps it.

## Fields by work-item type

These keys of the bindings block give the fields of each work-item type of the roles below. Each
item of a list is `Type: field`.

| Key | Meaning |
| --- | --- |
| `fields.plan` | The **plan field** of each type. It holds the problem statement and the plan. |
| `fields.criteria` | The **criteria field** of each type that has a field of its own for the acceptance criteria. A type that is not in the list keeps its criteria in the plan field. |
| `fields.rank` | The **rank field**, which sets the backlog order. |

On GitHub, the plan and the criteria are marked sections of the issue body: `fields.plan = body` and
`fields.criteria = body#criteria`. An item with no `Type:` applies to every type. `fields.rank` is a
number field of the Project, or none for the order of the Project view or of the issue numbers. The
adapter gives the markers.

"The plan field" in the skills means the field of `fields.plan`. Never duplicate acceptance criteria
into the plan field when the type has a field of its own for them.

## Work-item roles

The skills name a work item by its role, never by its type. These bindings give the types of each
role.

| Role | Meaning | Types |
| --- | --- | --- |
| Unit of work | The types that one PR delivers. | The `types.unit_of_work` key. A sub-item is a unit of work when it carries its share of the plan of a split unit of work, as "Splitting a ticket" in `/plan-ticket` describes. A unit of work whose sub-items carry the plan is then a container. |
| Container | The types that hold units of work. | The `types.container` key, and a split unit of work. |
| Sub-item | The type for a prerequisite, a spike or a decision, and for the parts of a split unit of work. | The `types.sub_item` key. |
| Defect | The types that take the `bugfix/` branch prefix. | The `types.defect` key. |

| Binding | Value |
| --- | --- |
| Split | Epic into Feature, Feature into User Story, User Story into Task. |
| Sub-item under a sub-item | Do not put a prerequisite of a sub-item under the sub-item. Put it under the parent of the sub-item, with a **Related** link to the sub-item. The Sprints Taskboard shows only the lowest Task in a chain, so a Task under a Task hides the card of its parent. |

- **Split** is the hierarchy along which a ticket splits. It comes from the backlog levels of the
  process.
- **Sub-item under a sub-item** is optional. With none, a prerequisite of any ticket goes under that
  ticket.

## Done

**Done** is defined here only. A work item is done when either of these holds:

- **State.** Its state is one of the **Done states** of its type. On Azure DevOps, these are the
  states in the **Completed**, **Resolved** or **Removed** state category. On GitHub, a closed issue
  is done.
- **Board column.** Optional. It is in the Done half of the **Done column**, where the team puts
  merged work. A column with no Done half, such as a column of a GitHub Project, counts as a whole.
  With none, only the state counts.

| Binding | Value |
| --- | --- |
| Done states | Epic, Feature, User Story, Bug: Resolved, Closed, Removed. Task: Closed, Removed. |
| Done column | The Done half of the **Active** column. |

`Resolved` covers a story whose ADR is merged but waits for approval, because `/implement-ticket`
needs an ADR to be merged, not accepted.

## Ready

The `/ready-for-dev` skill moves an unblocked unit of work from one board column to another.

| Binding | Value |
| --- | --- |
| From | The **New** column of the board. |
| To | The **Ready for Dev** column of the board. |

The state of a moved work item comes from the state mapping of the **To** column for its type.

## Iterations

An iteration holds the work that the user chose for a period. The iteration sets the scope of an
unattended run. Never add a work item to an iteration, and never do work that is outside it because
there is time left.

Read the current iteration of the default team with `current-iteration`.

| Binding | Value |
| --- | --- |
| Iteration paths | `Example Project\Sprint {n}`, such as `Example Project\Sprint 4`. |

## Git and pull requests

| Binding | Value |
| --- | --- |
| Default branch | The `branch.default` key. Never commit to it. The skills write `main` for it, and "The default branch" in `shared/conventions.md` of the plugin says to read each `main` as this key. |
| Branch name | `{prefix}/{id}-{slug}`, with a prefix of the `branch.prefixes` key: `feature/{id}-{slug}`, or `bugfix/{id}-{slug}` for a defect. |
| Merge | A person merges each PR with the method of the `branch.merge_method` key: `squash`, `rebase` or `merge`. The adapter maps each one to a merge type of the platform. No skill merges, completes, approves or abandons a PR. |
| Stack upkeep | The `ticket-workflow:stacked-prs` skill owns the steps after a PR of a stack merges. |

## Optional bindings

Each binding below is optional. **An empty binding skips its step**, as the skill that reads it
says. Write `none` for an empty binding.

### Agent instructions

| Binding | Value |
| --- | --- |
| Agent instructions file | `AGENTS.md`. |

The agent instructions file holds the project instructions, such as the build commands and the rule
to ask before a push. With none, the skills use the instructions that the session already has.

### Build and run

| Binding | Value |
| --- | --- |
| Commands | The agent instructions file gives the build, lint, format, test and run commands. |
| Tool restore | None. |
| App verification | None. |
| PR build | A build policy builds `refs/pull/{pr}/merge` for a PR that targets `main`. |

- **Commands.** With none, the skills ask the user for a command that they need, and never invent
  one.
- **Tool restore.** The command that restores the tools of the repo in a new worktree. With none,
  the skills skip it.
- **App start in a worktree** is the `build.app_start` key. Use a command that gives the app its own
  ports, so that they do not collide with an app in the shared checkout. With none, a headless
  session gets no special start command for a worktree. It still starts the app to verify a
  user-visible change, as the project instructions say.
- **App stop** is the `build.app_stop` key. Run it for an app that the session started, before a
  build or a test run, and before a headless session reports. With none, the skills skip it.
- **App verification.** With none, `implement-ticket` verifies a user-visible change in the running
  app, as the project instructions say.
- **PR build.** With none, `implement-ticket` skips the build step.

### Capacity

| Binding | Value |
| --- | --- |
| Parallel chains | At most **2** chains of an unattended run work at the same time. |
| Build capacity | None. |

- **Parallel chains.** With none, one chain works at a time.
- **Build capacity.** The most PR builds that run at the same time, such as `At most **5** PR builds
  run at the same time.` An unattended run launches no session that pushes while that many builds of
  its PRs are in progress. The adapter says how to count the limit of the platform. With none, the
  run does not count builds.

### Folders

- **Worktree folder** is the `folders.worktree` key. With none, use a `worktrees` folder beside the
  repo.
- **Run directory** is the `folders.run` key. An unattended run keeps its ledger and its session
  logs there, in one folder for each run. The folder is outside the repo, and it survives a
  container rebuild. With none, use `~/.claude/ticket-runs/`.

### Reviews and explanations

| Binding | Value |
| --- | --- |
| Code review | The `code-review` skill. |
| Documentation review | The `ticket-workflow:review-adr` skill. |
| Documentation paths | `docs/`. |
| Diff explanation | The `ticket-workflow:explain-pr` skill. |
| Design principles | None. |
| Writing register | The `writing.*` keys of the bindings block. [Writing rules](#writing-rules) gives them. |

- **Documentation review.** With none, a documentation-only PR gets the code review.
- **Documentation paths.** A PR that changes only these paths is documentation-only. With none, no
  PR is documentation-only.
- **Diff explanation.** With none, `implement-ticket` skips the diff explanation.

### Decision records

| Binding | Value |
| --- | --- |
| Decision records | ADRs in `docs/adr/`. `docs/adr/README.md` gives the house layout. A new ADR also needs a row in the ADR index of that README. |
| When a decision needs a record | A significant architectural decision: a new library or dependency, a major new pattern, or a new technology. |
| Approval of a record | A new ADR stays Proposed until the product owner approves it. No skill changes its Status line. |

- **Decision records.** The `docs.level_of_detail` key gives **Level of detail**. With none,
  `plan-ticket` records each architectural decision in the decision brief of the plan, and creates
  no ADR sub-item.
- **Approval of a record.** With none, a record has no approval step, and still no skill changes its
  Status line.

### Approval registers

| Binding | Value |
| --- | --- |
| Approval registers | None. |

With none, the skills skip every register step. A project with registers names them here: where
they are, which items need a row, and who approves a row.

### Extra plan checks

| Binding | Value |
| --- | --- |
| Extra plan checks | None. |
| Extra review checks | The plan review also looks for anything that could expose the data of one customer to another. |

## Documentation profile

The `review-adr` skill and its script `check-docs.sh` read these keys of the bindings block. The
other skills read the glossary and the level of detail. Each key is optional. **A check whose key is
empty does not run.** With every key empty, `check-docs.sh` checks only the links and the anchors of
each changed Markdown file.

| Key | Meaning |
| --- | --- |
| `docs.root` | The folder of the documentation. With none, the script checks each changed Markdown file of the repo. |
| `docs.exclude` | Paths under the root that the script does not check, separated by commas. |
| `docs.wiki` | `yes` when the root is published as an Azure DevOps wiki. The script then checks the wiki rules: a path under the limit of `docs.wiki_max_path` characters, no space in a path, and no punctuation in a heading. |
| `docs.wiki_max_path` | The limit of a repo-relative path on the wiki. A path must be shorter. Set it to 235 minus the length of the repo URL. With none, 130. |
| `docs.adr_glob` | The ADR files. A new file that matches it gets the ADR checks below. |
| `docs.nfr_glob` | The NFR files. The consistency pass of `review-adr` reads them. |
| `docs.adr_status` | The text that starts the status line of an ADR. |
| `docs.adr_sections` | The `##` sections that each new ADR must have. |
| `docs.adr_index` | The file that has a row for each ADR. |
| `docs.adr_max_words`, `docs.adr_max_code_spans` | The size budget of an ADR. A larger ADR gets a warning. |
| `docs.level_of_detail` | The reference that says what detail an ADR holds. With none, use the plugin's `shared/level-of-detail.md`. |
| `docs.glossary` | The glossary. Use its terms, and do not coin synonyms. |
| `docs.sentence_limit` | The longest sentence, in words, in a new document. |
| `docs.sentence_exempt` | Paths whose sentences have no limit, separated by commas. |
| `docs.product_paths` | The folders of the product register, separated by commas. Every other document under the root is in the technical register. |
| `docs.spelling` | The spelling command. The script adds the file names to it. Each line of its output is `file:line:column - message`. |

| Binding | Value |
| --- | --- |
| Docs conventions | `docs/README.md` gives the folder structure and the index conventions. A durable document has a kebab-case name with no prefix, such as `glossary.md`. An ADR has a date prefix: `YYYY-MM-DD-title-in-kebab-case.md`. |

**Docs conventions** are the conventions of the docs root: its structure, its index and its file
names. With none, follow the structure that the docs root has.

## Writing rules

The skills write in the registers that these keys of the bindings block give. A key that is empty
gives the default file of the plugin, in `rules/` at the plugin root. A path that is not absolute is
relative to the repo root.

| Key | Meaning | Default |
| --- | --- | --- |
| `writing.sentence_rules` | The sentence rules for each written output. | `rules/writing-ste100.md` |
| `writing.ticket_register` | The register of work items, comments and PR descriptions, on top of the sentence rules. | `rules/writing-tickets.md` |
| `writing.docs_register` | The register of the documentation in the repo. | `rules/writing-docs.md` |
| `writing.session_rules` | `yes` to add the sentence rules and the ticket register to the context of each session. | Off |

**The session rules.** A plugin cannot load a rule from `.claude/rules/`. When
`writing.session_rules` is `yes`, the `SessionStart` hook of the plugin adds the sentence rules and
the ticket register to the context of each session. The hook skips a file that is in or under
`.claude/rules/` of the repo, and a default file whose name is in `.claude/rules/`, because Claude
Code loads those files already. With no bindings file, or with the key off, the hook adds nothing.

**The scoped rules.** The ADR rule, `rules/writing-adrs.md`, and the documentation register are
scoped by `paths:`. The `setup` skill copies them into `.claude/rules/ticket-workflow/` of the repo.
When `docs.wiki` is `yes`, it also copies the wiki rules of the adapter,
`shared/platform-ado-wiki.md` of the plugin. Each copy records a hash of its source, so that a later
run of `setup` can report a copy whose source changed, or that a person edited.

## Diff explanations

The `explain-pr` skill reads these bindings.

| Binding | Value |
| --- | --- |
| Product name | `Example App`. |
| Folder | `docs/pr-diff-explanations/`. |
| Filename | `{pr-number}-YYYY-MM-DD-explanation-{slug}.html`. Pad `{pr-number}` with leading zeros to **four digits**: PR 4 is `0004`, and PR 123 is `0123`. The padding makes a name sort match PR order. The number ties the file to its review, and the date records the first generation. Match an existing file on the padded number, for example `0004-*`. |
| File naming rules | When `docs.wiki` is `yes` and the folder is under the docs root, the wiki rules of `shared/platform-ado-wiki.md` of the plugin apply to the name. |
| Index | None. The folder has no `README.md`, on purpose. An index file that every PR changes gives a merge conflict on almost every pair of parallel branches. The padded number sorts the folder in PR order. |

The **Product name** fills `{{PRODUCT}}` in the page shell. The repo of the bindings block fills
`{{REPO}}`.
