# Platform adapter: Azure DevOps

This file maps each operation of [`operations.md`](operations.md) to Azure DevOps. A project uses it
when the **Platform** binding of `project.md` names it. The organisation, the
project, the repo and the repository id come from `project.md`.

## Access

- **The MCP server is `azure-devops`.** Call its tools by their fully qualified names, such as
  `azure-devops:wit_work_item`. It is the server of Microsoft, the npm package `@azure-devops/mcp`,
  under that name in the MCP configuration. This file uses the tool names of version 2.9.0, where
  one tool takes an `action`. An older version has one tool for each action, with other names.
- **The remote is Azure DevOps, not GitHub.** Do not use `gh`. Do not use the GitHub posting options
  of a review skill. Post its findings with `comment-pr`.
- **A script cannot call the MCP server.** The scripts in `scripts/ado/` read Azure DevOps through
  `az rest`, with the Azure CLI sign-in. They read the organisation, the project and the repo from
  the bindings block of `project.md`. The resource of each call is `499b84ac-1321-427f-aa17-267ca6975798`, the
  application id of Azure DevOps, which every tenant shares.
- **The PR calls need the repository id**, the `ado.repository_id` binding, as `repositoryId`.

## Field names

| Meaning | Field |
| --- | --- |
| Id | `System.Id` |
| Title | `System.Title` |
| Type | `System.WorkItemType` |
| State | `System.State` |
| Tags | `System.Tags` |
| Board column | `System.BoardColumn` |
| Done half of the board column | `System.BoardColumnDone` |
| Parent | `System.Parent` |
| Revision | `System.Rev` |
| Comment count | `System.CommentCount` |
| Iteration path | `System.IterationPath` |
| Assigned to | `System.AssignedTo` |

The plan field and the criteria field of each type are bindings. `project.md` gives them.

**State categories.** Each state of a work-item type belongs to a category, such as Proposed,
InProgress, Resolved, Completed or Removed. The done rule of `project.md` uses the categories. The
states of a type, with the category of each, come from:

```text
GET {organisation url}/{project}/_apis/wit/workitemtypes/{type}/states?api-version=7.1
```

## Link types

| Link | Link type |
| --- | --- |
| Child (from the parent) | `System.LinkTypes.Hierarchy-Forward` |
| Parent (from the child) | `System.LinkTypes.Hierarchy-Reverse` |
| Successor (from the predecessor) | `System.LinkTypes.Dependency-Forward` |
| Predecessor (from the successor) | `System.LinkTypes.Dependency-Reverse` |
| Related | `System.LinkTypes.Related` |

## Work items

### `read-item`

`azure-devops:wit_work_item`, `action: "get"`, with `expand: "Relations"`. It returns every field,
and the parent, child, predecessor, successor and related links.

- **The API rejects `expand` combined with `fields`.** Do not add a projection.
- **The format of each long-text field** is in `multilineFieldsFormat`: `markdown` or `html`. Only
  an unprojected fetch fills it. A `fields`-projected fetch returns it empty.

### `read-item-summary`

`azure-devops:wit_work_item`, `action: "get"`, with `fields`, such as
`fields: [System.State, System.Tags]`. A missing `System.Tags` key means that the work item has no
tags.

### `read-items`

`azure-devops:wit_work_item`, `action: "get_batch"`, with the ids and the `fields`. The call takes at
most 200 ids.

### `read-links`

Run one link query for all the work items, with `azure-devops:wit_query` (`action: "wiql"`). Use the
link type of the table above. For example, for the predecessors:

```sql
SELECT [System.Id] FROM WorkItemLinks
WHERE [Source].[System.Id] IN ({ids})
  AND [System.Links.LinkType] = 'System.LinkTypes.Dependency-Reverse'
MODE (MayContain)
```

`MayContain` also returns the work items with no link of that type. A row with `rel: null` names a
work item in its `target`. A row with `rel` set has the work item in `source`, and the linked work
item in `target`. A work item with only a `rel: null` row has no link of that type.

For the links of one work item, `read-item` is enough: its `relations` hold every link.

### `find-items`

- **A text search:** `azure-devops:search_workitem`.
- **The work items of the user:** `azure-devops:wit_work_item`, `action: "my"`.

### `write-plan` and `write-criteria`

`azure-devops:wit_work_item_write`, `action: "update"`, with the field that `project.md` gives for
the type. Write in the format that `read-item` gave for that field.

### `move-item`

`azure-devops:wit_work_item_write`, `action: "update"`, with a JSON patch. Test the revision from the
last `read-item`, so that a concurrent edit makes the update fail instead of overwriting it. In this
example, 5 is that revision:

```json
[
  {"op": "test", "path": "/rev", "value": 5},
  {"op": "add", "path": "/fields/System.State", "value": "{state}"},
  {"op": "add", "path": "/fields/WEF_{guid}_Kanban.Column", "value": "{column}"}
]
```

- **The board stores the column in a field named `WEF_{guid}_Kanban.Column`.** The guid is different
  for each board. Find the field in a `read-item` of the work item: it is the key that ends
  `_Kanban.Column`, not `_Kanban.Column.Done`.
- **Check the result.** The response shows the new column in `System.BoardColumn`.

### `add-tag` and `remove-tag`

`azure-devops:wit_work_item_write`, `action: "update"`, on `System.Tags`.

- **A `System.Tags` write replaces the whole field.** To add a tag, read the list, append the tag to
  the `;`-separated list, and write the list back. To remove a tag, write the list without it.
- **Match tags as exact tokens** after a split on `;` and a trim, never by substring.

### `create-sub-item`

`azure-devops:wit_work_item_write`, `action: "create"`, with `workItemType` set to the type. Then
`action: "add_child"` with the `parentId`.

### `link-items`

`azure-devops:wit_work_item_link_write`, `action: "link"`, with `type: "related"` for a related link,
or the predecessor type for a dependency.

## Comments on a work item

### `list-comments`

`azure-devops:wit_work_item`, `action: "list_comments"`.

### `add-comment` and `edit-comment`

`azure-devops:wit_work_item_comment_write`, `action: "add"`, with `format: Markdown`. To edit in
place, use `action: "update"` with the `commentId`.

- **The sanitiser strips angle-bracket tokens.** Escape generics (`&lt;T&gt;`), or put them in code
  spans. Never put angle-bracket placeholders in comment text.
- **The sanitiser rewrites stored HTML**, for example by adding whitespace before closing tags. Do
  not match headings byte for byte.

### Comments that the platform adds

Azure DevOps adds the comment `Mentioned in !N` when pull request N mentions the work item. N is a
pull request number in digits. The resolved test of the conventions passes this comment.

## Iterations

### `current-iteration`

`azure-devops:work`, `action: "list_team_iterations"`, `timeframe: "current"`, for the team of the
`ado.team` binding.

### `list-iteration-items`

`azure-devops:wit_query`, `action: "wiql"`, `top: 200`. Replace `{path}` with the full iteration
path. Leave out each filter that the caller does not set:

```sql
SELECT [System.Id] FROM WorkItems
WHERE [System.TeamProject] = @project
  AND [System.IterationPath] UNDER '{path}'
  AND [System.AssignedTo] = @me
  AND [System.WorkItemType] IN ({types})
  AND [System.BoardColumn] = '{column}'
ORDER BY [{rank field}]
```

`UNDER` includes the child iterations. WIQL quotes a string with single quotes, and doubles a quote
inside it. The rank field is the `fields.rank` binding.

### `read-board-columns`

Read the board columns with `az rest`, as the skills did before this adapter. Set `ORG` to the
organisation URL, `P` to the project name with `%20` for each space, `TEAM_NAME` to `ado.team` and
`BOARD` to `ado.board`, from `project.md`:

```bash
R=499b84ac-1321-427f-aa17-267ca6975798
TEAM=$(az rest --resource "$R" --url "$ORG/_apis/projects/$P/teams?api-version=7.1" \
  | jq -r --arg t "$TEAM_NAME" '.value[] | select(.name == $t) | .id')
az rest --resource "$R" \
  --url "$ORG/$P/$TEAM/_apis/work/boards/$BOARD/columns?api-version=7.1" \
  | jq -r '.value[] | "\(.name)\t\(.stateMappings | tostring)"'
```

Each line gives a column name and its `stateMappings`: the state of each type in that column. Use
`jq` to read the result.

## Project setup

The scripts of the `setup` skill do these operations with `az rest`, because a script cannot call
the MCP server. The MCP server also has no tool for most of them: the process, the list of
work-item types, the backlog levels and the board columns. Each call is a `GET` with
`api-version=7.1` and the resource of [Access](#access). In the URLs, `{org}` is the organisation
URL, and `{project}`, `{team}`, `{type}`, `{field}`, `{board}` and `{repo}` are URL-encoded. A team
or a board can be given by its name.

`skills/setup/scripts/ado/read-platform.sh` of the plugin does the reads, and saves each answer.
`skills/setup/scripts/ado/derive.sh` turns the answers into bindings: its header gives each rule.
`skills/setup/scripts/ado/verify.sh` verifies each binding with one of these calls.

`list-issue-types`, `list-labels`, `list-milestones` and `read-board-fields` do not apply. On Azure
DevOps, `list-item-types` gives the types, a tag needs no definition, and `list-iterations` and
`read-board-columns` give the iterations and the columns.

| Operation | Call | What the scripts read | Reference |
| --- | --- | --- | --- |
| `list-projects` | `{org}/_apis/projects?$top=1` | That the call succeeds. | [Projects - List](https://learn.microsoft.com/en-us/rest/api/azure/devops/core/projects/list?view=azure-devops-rest-7.1) |
| `read-project` | `{org}/_apis/projects/{project}` | `name`, `id`, `defaultTeam.name`. | [Projects - Get](https://learn.microsoft.com/en-us/rest/api/azure/devops/core/projects/get?view=azure-devops-rest-7.1) |
| `read-process` | `{org}/_apis/work/processes?$expand=projects` | For each process: `typeId`, `name`, `customizationType`, `parentProcessTypeId` and `projects`. | [Processes - List](https://learn.microsoft.com/en-us/rest/api/azure/devops/processes/processes/list?view=azure-devops-rest-7.1) |
| `list-item-types` | `{org}/{project}/_apis/wit/workitemtypes` | For each type: `name`, `isDisabled`, and the `referenceName` of each of its `fields`. | [Work Item Types - List](https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/work-item-types/list?view=azure-devops-rest-7.1) |
| `read-type-categories` | `{org}/{project}/_apis/wit/workitemtypecategories` | The `workItemTypes` of the category whose `referenceName` is `Microsoft.BugCategory`. | [Work Item Type Categories - List](https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/work-item-type-categories/list?view=azure-devops-rest-7.1) |
| `read-type-states` | `{org}/{project}/_apis/wit/workitemtypes/{type}/states` | The `name` and the `category` of each state. | [Work Item Type States - List](https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/work-item-type-states/list?view=azure-devops-rest-7.1) |
| `read-field` | `{org}/{project}/_apis/wit/fields/{field}` | That the call succeeds. | [Fields - Get](https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/fields/get?view=azure-devops-rest-7.1) |
| `read-team` | `{org}/_apis/projects/{project}/teams/{team}` | `name`. | [Teams - Get](https://learn.microsoft.com/en-us/rest/api/azure/devops/core/teams/get?view=azure-devops-rest-7.1) |
| `read-team-settings` | `{org}/{project}/{team}/_apis/work/teamsettings` | `bugsBehavior`: `off`, `asRequirements` or `asTasks`. `backlogVisibilities`: `false` for a backlog level that the team hides. | [Teamsettings - Get](https://learn.microsoft.com/en-us/rest/api/azure/devops/work/teamsettings/get?view=azure-devops-rest-7.1) |
| `read-backlog-levels` | `{org}/{project}/{team}/_apis/work/backlogconfiguration` | `portfolioBacklogs`, `requirementBacklog` and `taskBacklog`, each with `id`, `name`, `rank`, `workItemTypes` and `defaultWorkItemType`. `hiddenBacklogs`. `backlogFields.typeFields.Order`, the rank field. | [Backlog Configuration - Get](https://learn.microsoft.com/en-us/rest/api/azure/devops/work/backlogconfiguration/get?view=azure-devops-rest-7.1) |
| `list-boards` | `{org}/{project}/{team}/_apis/work/boards` | The `name` of each board. | [Boards - List](https://learn.microsoft.com/en-us/rest/api/azure/devops/work/boards/list?view=azure-devops-rest-7.1) |
| `read-board-columns` | `{org}/{project}/{team}/_apis/work/boards/{board}/columns` | The `name`, `isSplit` and `stateMappings` of each column. | [Columns - List](https://learn.microsoft.com/en-us/rest/api/azure/devops/work/columns/list?view=azure-devops-rest-7.1) |
| `list-iterations` | `{org}/{project}/{team}/_apis/work/teamsettings/iterations` | The `path` of each iteration. | [Iterations - List](https://learn.microsoft.com/en-us/rest/api/azure/devops/work/iterations/list?view=azure-devops-rest-7.1) |
| `read-iteration-node` | `{org}/{project}/_apis/wit/classificationnodes/iterations/{path}?$depth=1` | That the call succeeds. `{path}` is the iteration path under the project, with `/` between its parts. | [Classification Nodes - Get](https://learn.microsoft.com/en-us/rest/api/azure/devops/wit/classification-nodes/get?view=azure-devops-rest-7.1) |
| `read-repo` | `{org}/{project}/_apis/git/repositories/{repo}` | `id`, `name` and `defaultBranch`, which has the form `refs/heads/{branch}`. `{repo}` is the name or the id. | [Repositories - Get Repository](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/repositories/get-repository?view=azure-devops-rest-7.1) |

### Setup

The `setup` skill follows this section in its steps 2 to 4.

- **The location.** When the remote does not give it, ask for the organisation URL, the project and
  the repo. Run `setup-run location "<url>" "<project>" "<repo>"`.
- **The sign-in.** The scripts call Azure DevOps with `az rest`, so they need the Azure CLI, signed
  in with `az login`.
- **The argument of `read`** is a team. Without it, the scripts use the default team of the project.
- **The roles** come from the backlog levels of the process, with no question.
- **The Done column** is a split column. Write `The Done half of the **<column>** column.`
- **The build capacity** is the limit of the build agents.
- **The questions:**
  1. **The wiki.** Ask whether the docs root is published as an Azure DevOps wiki. A note on
     `.order` files suggests yes. With yes, set `docs.wiki = yes`, and set `docs.wiki_max_path` to
     235 minus the length of the URL of the repo.

**The traps.** The documentation was read on 2026-12-08. No call was made to a live organisation, so
check these on the first run:

- **`customizationType`.** The reference lists `system`, `inherited` and `custom`, but its samples
  give `System` and `Inherited`. Compare it with no regard to case.
- **The parent of an inherited process.** The sample of Processes - List gives an inherited process
  with an empty `parentProcessTypeId`. With no parent, `setup` says only that the process is
  inherited.
- **The states of a type.** The reference of Work Item Types - List names a `states` property, but
  its sample has none. Read the states with `read-type-states`.
- **The order of the backlog levels.** `portfolioBacklogs` is not in rank order in the sample. Sort
  it by `rank`, the highest first.
- **The iterations of a team.** The sample of Iterations - List puts the list in `values`, not
  `value`. Read either.
- **A board.** A board has the name of its backlog level, such as `Stories`. `ado.board` is the name
  of the requirement backlog level.

## Pull requests

### `get-pr`

`azure-devops:repo_pull_request`, `action: "get"`, with the `pullRequestId`, the `repositoryId` and
`includeWorkItemRefs: true`. The draft state is `isDraft`. The branches are `sourceRefName` and
`targetRefName`, in the form `refs/heads/{branch}`.

### `list-branch-prs`

`azure-devops:repo_pull_request`, `action: "list"`, with `sourceRefName` set to
`refs/heads/{branch}` and `status: Active`.

### `open-pr`

`azure-devops:repo_pull_request_write`, `action: "create"`, with `isDraft`, `targetRefName` set to
`refs/heads/{target}`, and the work item linked through `workItems`.

- **A PR description holds at most 4000 characters.** Put any overflow in a comment thread.
- **The target is `refs/heads/{target}`.** A skill gives the branch name only.

### `update-pr`

`azure-devops:repo_pull_request_write`, `action: "update"`, with the `pullRequestId` and the
`repositoryId`. Set `isDraft: false` to mark the PR Ready. Set `targetRefName` to
`refs/heads/{branch}` to retarget it.

### `comment-pr`

`azure-devops:repo_pull_request_thread_write`, `action: "create"`.

- **To anchor a thread to a line**, set `filePath`, `rightFileStartLine`, `rightFileEndLine` (the
  same line), `rightFileStartOffset: 1` and `rightFileEndOffset: 2`. The API rejects a thread that
  sets a line without both offsets.
- **To post a finding that is already fixed**, set `status` at creation. That is one call instead of
  three.

### `list-pr-threads`

The scripts read the threads with `az rest`:

```text
GET {organisation url}/{project}/_apis/git/repositories/{repo}/pullRequests/{id}/threads?api-version=7.1
```

A thread is open when its `status` is `active`. Ignore a thread with `isDeleted` set, and a thread
whose first comment has the `commentType` `system`. The call gives every thread, with each comment
of the thread in `comments`, so it needs no second page.

### `reply-pr-thread`

`azure-devops:repo_pull_request_thread_write`, `action: "reply"`.

### `resolve-pr-thread`

`azure-devops:repo_pull_request_thread_write`, `action: "update_status"`, with `status: "Fixed"` or
`status: "WontFix"`. The status records the reason, so no reply is needed for it.

### The review signal

An unattended run reads the **vote** of a pull request to know that a person finished a review.
`scripts/ado/iteration-snapshot.sh` gives it from the votes of the reviewers:

| Vote of a reviewer | `<vote>` of the snapshot |
| --- | --- |
| **Rejected** (-10) | `rejected` |
| **Waiting for the author** (-5) | `waiting` |
| **Approved** (10) or **Approved with suggestions** (5) | `approved` |
| No vote | `none` |

The creator of a pull request can vote on it. So a person who reviews the pull requests of their
own run sets **Waiting for the author** when the review is complete.

### Stack upkeep

The `stacked-prs` skill reads this section after each merge of a PR of a stack.

- **The merge types.** A person picks the merge type when the PR completes. **Merge (no fast
  forward)** is `merge` in `branch.merge_method`. **Squash commit** is `squash`. **Rebase and
  fast-forward** and **Semi-linear merge** are `rebase`: each one puts new copies of the commits of
  the PR on the target. A branch policy can limit the types. Reference: [Complete, abandon, or revert
  pull
  requests](https://learn.microsoft.com/en-us/azure/devops/repos/git/complete-pull-requests).
- **Azure DevOps does not retarget the PR above.** The documentation says nothing about the PRs
  that target a deleted source branch. Complete the PR below with **Delete source branch** off.
  Retarget the PR above with `update-pr`, then delete the branch.
- **Check the PR** with `get-pr`: the target must be the default branch. After a retarget, the PR
  page offers **Restart merge**, which makes a new preview of the merge. A push queues the PR build
  again, and a reset policy can reset the votes.

## Builds

### `wait-pr-build`

Run [`scripts/wait-for-pr-build.sh`](scripts/wait-for-pr-build.sh), which runs
[`scripts/ado/wait-for-pr-build.sh`](scripts/ado/wait-for-pr-build.sh). Its header gives the arguments
and the result lines. A build of a pull request runs on `refs/pull/{pr}/merge`. The build id of a
result line is the id of one build.

- **A pull request can have a build of more than one pipeline**, when the branch policy has more
  than one build validation. The script waits for the newest build of each pipeline. A failed build
  wins over a passed one, and its id is the id of the result line.

### `get-build`

`azure-devops:pipelines_build`, `action: "get_status"`, with the `buildId`.

### `read-build-log`

`azure-devops:pipelines_build_log`, `action: "list"` to find the logs of the build, then
`action: "get_content"` for the log of the failed step.

### `retry-build`

`azure-devops:pipelines_write`, `action: "update_build_stage"`, with the `buildId`, the `stageName`
and `status: "Retry"`.

## The wiki

When the `docs.wiki` binding is `yes`, the docs root is published as an Azure DevOps code wiki. The
file names and the headings then follow [`platform-ado-wiki.md`](platform-ado-wiki.md).
