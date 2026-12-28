# Platform adapter: GitHub

This file maps each operation of [`operations.md`](operations.md) to GitHub. A project uses it when
the **Platform** binding of `project.md` is `github`. The `github.*` keys of the bindings block give
the repo, the source of the roles, the iterations and the Project.

The documentation was read on 2026-12-10, with `gh` 2.106.1. The **Reference** of each operation
names the page of the `gh` manual or of the GitHub API that gives the command.

**The adapter needs `gh` 2.94.0 or later.** That release added the issue type, the sub-issues and
the blocked-by relationship to `gh issue`: `--type`, `--parent` and `--add-blocked-by`. An older
`gh` fails on `create-sub-item` and `link-items` with `unknown flag`. `gh --version` gives the
version.

## Access

- **Use the GitHub CLI, `gh`.** Sign in with `gh auth login`. Each command below takes the repo of
  the `github.repo` binding, `{owner}/{name}`, with `-R {repo}` or in the API path. `gh api` sends
  the API version header and the sign-in of `gh`.
- **A Project needs the `project` scope.** The issues, the milestones and the pull requests need
  only the `repo` scope. When `github.project` is set, run `gh auth refresh -s project`. With only
  `read:project`, the reads work and `move-item` fails.
- **A script calls `gh` too.** The scripts in `scripts/github/` read GitHub with `gh api` and
  `gh api graphql`, and read the bindings block of `project.md`.
- **A work item is an issue.** Its id is the issue number. Many API calls take the **node id** or the
  **database id** of the issue instead. `gh issue view {n} -R {repo} --json id` gives the node id,
  and `gh api repos/{repo}/issues/{n} --jq .id` gives the database id.
- **The format of each long-text field is `markdown`.** GitHub stores the body and each comment as
  markdown.

## The roles

The `github.roles` binding says how the types of the roles of `project.md` are filled. Each name in
the `types.*` keys is then one of these:

| `github.roles` | A name in `types.*` is | The type of an issue is | `create-sub-item` sets the type with |
| --- | --- | --- | --- |
| `type` | An issue type of the owner, such as `Task`, `Bug` or `Feature`. | `issueType.name`. | `--type {type}` |
| `label` | A label of the repo, such as `story`. | The first label of the issue that is in a `types.*` key. | `--label {type}` |
| `field` | An option of the single-select field of the Project that `github.role_field` names. | The value of that field on the item of the issue in the Project. | `move-item` on that field, after the create. |

- **Issue types** belong to an organisation or a user account, and every repo of the owner shares
  them. The default types are `Task`, `Bug` and `Feature`. Reference: [Managing issue types in an
  organization](https://docs.github.com/en/issues/tracking-your-work-with-issues/configuring-issues/managing-issue-types-in-an-organization).
- **Prefer `type`.** A label can be removed by anyone who triages, and a Project field holds a value
  only for an issue that is in the Project.

## The fields

GitHub has one long-text field for each issue: the **body**. The plan and the acceptance criteria are
**marked sections** of the body:

```markdown
The problem statement, outside the marked sections.

<!-- ticket-workflow:criteria -->
## Acceptance criteria

- ...
<!-- /ticket-workflow:criteria -->

<!-- ticket-workflow:plan -->
## Implementation plan

...
<!-- /ticket-workflow:plan -->
```

- **The bindings.** `fields.plan = body` and `fields.criteria = body#criteria`. An item with no
  `Type:` applies to every type. "The plan field" is then the body, and the plan section is the
  marked `plan` section. The criteria field is the marked `criteria` section.
- **Markers.** Each marker is an HTML comment on a line of its own. GitHub does not show it. Never
  write a second section of the same name.
- **A body with no criteria markers.** Read the criteria from the `## Acceptance criteria` section,
  up to the next heading of the same level. The first write of the criteria puts the markers around
  that section.
- **Keep the rest of the body.** Each write changes only the text between the two markers of its
  section, and keeps every other byte of the body.

| Meaning | `gh issue view --json` field |
| --- | --- |
| Id | `number` |
| Title | `title` |
| Type | `issueType`, `labels` or the Project field, as [The roles](#the-roles) gives |
| State | `state`: `OPEN` or `CLOSED`. `stateReason`: `COMPLETED`, `NOT_PLANNED`, `DUPLICATE` or `REOPENED`. |
| Tags | `labels` |
| Board column | The value of the field of `github.status_field` on the item of the issue in the Project. |
| Parent | `parent` |
| Revision | `updatedAt` |
| Comment count | `comments` (a list: count it) |
| Iteration | `milestone`, or the field of `github.iteration_field` in the Project |
| Assigned to | `assignees` |

**Done.** An issue is in a done state when it is `CLOSED`, with any reason. The **Done states**
binding is then `Each type: Closed.` A Project can add a **Done column**: an option of the
`github.status_field` field. GitHub has no Done half of a column, so the Done half of a column is the
column itself.

## Link types

| Link | GitHub | Reference |
| --- | --- | --- |
| Parent and child | A sub-issue. An issue has at most one parent. | [Adding sub-issues](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/adding-sub-issues) |
| Predecessor and successor | An issue dependency. The successor is **blocked by** the predecessor. | [Creating issue dependencies](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-issue-dependencies) |
| Related | No documented link. A comment `Related to #{n}.` on each issue. GitHub shows the reference on the other issue. | [gh issue comment](https://cli.github.com/manual/gh_issue_comment) |

## Work items

### `read-item`

```bash
gh issue view {n} -R {repo} --json number,title,body,state,stateReason,issueType,labels,milestone,assignees,parent,blockedBy,blocking,projectItems,updatedAt,url
gh api repos/{repo}/issues/{n}/sub_issues --paginate --jq '.[].number'
```

The first command gives every field, the parent and the dependencies. The second gives the children.
Reference: [gh issue view](https://cli.github.com/manual/gh_issue_view), [List
sub-issues](https://docs.github.com/en/rest/issues/sub-issues).

- **The Project fields.** `projectItems` gives the Project and its `status` only. For another field,
  such as the iteration, use the GraphQL query of [`read-items`](#read-items).
- **The comments.** `read-item` does not read them. Use `list-comments`.

### `read-item-summary`

`gh issue view {n} -R {repo} --json state,labels`, with the fields that the caller names. Reference:
[gh issue view](https://cli.github.com/manual/gh_issue_view).

### `read-items`

One GraphQL call for all the numbers, with an alias for each issue:

```bash
gh api graphql -f query='
  query($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {
      i101: issue(number: 101) { ...f }
      i102: issue(number: 102) { ...f }
    }
  }
  fragment f on Issue {
    number title state stateReason updatedAt
    issueType { name }
    labels(first: 50) { nodes { name } }
    parent { number }
    projectItems(first: 10) { nodes { project { number }
      status: fieldValueByName(name: "{github.status_field}") { ... on ProjectV2ItemFieldSingleSelectValue { name } } } }
  }' -F owner={owner} -F name={name}
```

Ask for the fields that the caller names. Keep a call to at most 100 issues. Reference: [gh
api](https://cli.github.com/manual/gh_api), [GraphQL objects:
Issue](https://docs.github.com/en/graphql/reference/objects#issue).

### `read-links`

| Link | Call |
| --- | --- |
| Parent | `gh issue view {n} -R {repo} --json parent` |
| Child | `gh api repos/{repo}/issues/{n}/sub_issues --paginate` |
| Predecessor | `gh api repos/{repo}/issues/{n}/dependencies/blocked_by --paginate` |
| Successor | `gh api repos/{repo}/issues/{n}/dependencies/blocking --paginate` |
| Related | The comments that match `Related to #{n}.` |

For several issues, ask for `parent`, `subIssues(first: 100)`, `blockedBy(first: 100)` or
`blocking(first: 100)` in the fragment of `read-items`. Reference: [Sub-issues](https://docs.github.com/en/rest/issues/sub-issues),
[Issue dependencies](https://docs.github.com/en/rest/issues/issue-dependencies).

### `find-items`

- **A text search:** `gh search issues "{text}" -R {repo} --json number,title,state`.
- **The work items of the user:** `gh issue list -R {repo} --assignee @me --state open`.

Reference: [gh search issues](https://cli.github.com/manual/gh_search_issues), [gh issue
list](https://cli.github.com/manual/gh_issue_list).

### `write-plan` and `write-criteria`

1. Read the body and `updatedAt` with `gh issue view {n} -R {repo} --json body,updatedAt`.
2. Replace the text between the markers of the section, as [The fields](#the-fields) gives. With no
   markers, add the marked section at the end of the body. Put the criteria before the plan.
3. Read `updatedAt` again. If it changed, start again from item 1.
4. Write the whole body: `gh issue edit {n} -R {repo} --body-file {file}`.

Reference: [gh issue edit](https://cli.github.com/manual/gh_issue_edit).

- **`gh issue edit` replaces the whole body.** A write that starts from an old read loses the edit
  of another person. Item 3 makes that window small, but GitHub has no test of the revision.

### `move-item`

The state and the board column are two writes.

1. **Check the revision.** Read `updatedAt` with `read-item-summary`. If it is newer than the
   `updatedAt` of the last `read-item`, stop and read the item again.
2. **The state.** `gh issue close {n} -R {repo} --reason completed`, or `gh issue reopen {n} -R
   {repo}`. Skip it when the state does not change.
3. **The board column.** Set the option of the `github.status_field` field on the item of the issue
   in the Project:

   ```bash
   gh api graphql -f query='
     mutation($p: ID!, $i: ID!, $f: ID!, $o: String!) {
       updateProjectV2ItemFieldValue(input: {projectId: $p, itemId: $i, fieldId: $f,
         value: {singleSelectOptionId: $o}}) { projectV2Item { id } }
     }' -F p={project id} -F i={item id} -F f={field id} -F o={option id}
   ```

   `read-board-columns` gives the project id, the field id and the option ids. `read-item` gives the
   item id in `projectItems`. An issue that is not in the Project has no item: add it first with
   `gh project item-add {number} --owner {owner} --url {issue url}`.

Reference: [gh issue close](https://cli.github.com/manual/gh_issue_close), [Using the API to manage
Projects](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-api-to-manage-projects).

- **The check is not atomic.** GitHub has no test of a revision in the write. Do the read of item 1
  just before the writes.
- **A Project workflow can change the column.** The default workflows of a Project set the status to
  `Done` when an issue closes. Read the item again after the writes.
- **With no `github.status_field`, the project has no board.** `move-item` then changes the state
  only, and the operations on board columns do not apply.

### `add-tag` and `remove-tag`

`gh issue edit {n} -R {repo} --add-label {tag}`, or `--remove-label {tag}`. Each call keeps the
other labels. Reference: [gh issue edit](https://cli.github.com/manual/gh_issue_edit).

- **A label must exist in the repo before an issue can have it.** If `--add-label` fails because the
  label does not exist, create it with `gh label create {tag} -R {repo} --force`, and add it again.
  Reference: [gh label create](https://cli.github.com/manual/gh_label_create).
- **Match labels as exact names.** GitHub compares label names with no regard to case.

### `create-sub-item`

```bash
gh issue create -R {repo} --title "{title}" --body-file {file} --parent {parent} --type {type}
```

Set the type as [The roles](#the-roles) gives: `--type` for `type`, `--label` for `label`. Add
`--milestone "{iteration}"` when the parent is in a milestone. Reference: [gh issue
create](https://cli.github.com/manual/gh_issue_create).

- **The parent and the child must have the same owner.** A child in another repo of the owner is
  allowed.

### `link-items`

- **Predecessor and successor:** `gh issue edit {successor} -R {repo} --add-blocked-by
  {predecessor}`.
- **Related:** `add-comment` on each of the two issues, with the text `Related to #{n}.`

Reference: [gh issue edit](https://cli.github.com/manual/gh_issue_edit).

## Comments on a work item

### `list-comments`

```bash
gh api repos/{repo}/issues/{n}/comments --paginate --jq '.[] | {id, created_at, body}'
```

The API gives the comments oldest first. `id` is the id that `edit-comment` takes. Reference: [Issue
comments](https://docs.github.com/en/rest/issues/comments).

### `add-comment` and `edit-comment`

- **Add:** `gh issue comment {n} -R {repo} --body-file {file}`.
- **Edit in place:** `gh api -X PATCH repos/{repo}/issues/comments/{id} -F body=@{file}`.

Reference: [gh issue comment](https://cli.github.com/manual/gh_issue_comment), [Issue
comments](https://docs.github.com/en/rest/issues/comments).

- **GitHub keeps the markdown as written.** An angle-bracket token that is not in a code span can
  render as HTML. Put generics and placeholders in code spans.
- **`gh issue comment --edit-last` edits the last comment of the user**, which can be the wrong one.
  Edit a comment by its id.

### Comments that the platform adds

GitHub adds no comment to an issue when a pull request names it. It adds a timeline event, which
`list-comments` does not read.

**The related-link comment of `link-items` counts as a comment that the platform adds.** GitHub has
no related link, so this adapter writes one as a comment. The resolved test of the conventions
passes a comment whose whole text is `Related to #{n}.`, where `{n}` is an issue number in digits.
A comment with any other text after that line does not pass.

## Iterations

`github.iteration` says what an iteration is. The **iteration path** of the skills is the title of
the milestone, or the title of the iteration of the Project.

| `github.iteration` | An iteration is | Reference |
| --- | --- | --- |
| `milestone` | A milestone of the repo. | [Milestones](https://docs.github.com/en/rest/issues/milestones) |
| `project` | An iteration of the field `github.iteration_field` of the Project `github.project`. | [About iteration fields](https://docs.github.com/en/issues/planning-and-tracking-with-projects/understanding-fields/about-iteration-fields) |

A milestone and an iteration field are different APIs. A milestone has no start date, and an
iteration has no state.

### `current-iteration`

- **`milestone`:** the open milestone with the earliest due date that is today or later. If no open
  milestone has such a date, and exactly one milestone is open, use it. Else ask the user.

  ```bash
  gh api 'repos/{repo}/milestones?state=open&sort=due_on&direction=asc' --jq '.[] | {number, title, due_on}'
  ```

- **`project`:** the iteration whose `startDate` is today or earlier, and whose `startDate` plus
  `duration` days is later than today. `read-board-columns` gives the iterations.

### `list-iteration-items`

[`scripts/github/iteration-snapshot.sh`](scripts/github/iteration-snapshot.sh) holds the queries that
an unattended run uses. For one call by hand, run one of these:

- **`milestone`:** `gh issue list -R {repo} --milestone "{title}" --state all --limit 500 --json
  number,title,state,issueType,labels,assignees`.
- **`project`:** `gh project item-list {number} --owner {owner} --format json --limit 500`. Keep
  only the items whose `content.type` is `Issue` and whose `content.repository` is `github.repo`. A
  Project can also hold pull requests, draft issues and issues of other repos, and the other
  operations read a number in `github.repo` only. Then keep the items whose iteration field has the
  title.

In `milestone` mode with a `github.project`, the result has no Project field. When the caller filters
by the board column, or by a role from `github.role_field`, or sorts by a Project field, first read
those fields with [`read-items`](#read-items). An issue that is not in the Project has no column.

Apply each filter of the caller to the result: the role of [The roles](#the-roles), the board column
from `github.status_field`, and `assignees` for the user.

- **The backlog order.** In `project` mode, keep the order of the Project items, which is the order
  of the Project view. In `milestone` mode, GitHub has no order: sort by the field of `fields.rank`
  when it is a number field of the Project, else by the issue number. Reference: [gh issue
  list](https://cli.github.com/manual/gh_issue_list), [gh project
  item-list](https://cli.github.com/manual/gh_project_item-list).
- **No child iterations.** A milestone has no children. The `UNDER` rule of an iteration path does
  not apply.

### `read-board-columns`

The columns are the options of the single-select field `github.status_field` of the Project:

```bash
gh api graphql -f query='
  query($owner: String!, $number: Int!) {
    repositoryOwner(login: $owner) { ... on ProjectV2Owner { projectV2(number: $number) {
      id
      fields(first: 50) { nodes {
        ... on ProjectV2SingleSelectField { id name options { id name } }
        ... on ProjectV2IterationField { id name configuration { iterations { id title startDate duration } } }
      } }
    } } }
  }' -F owner={project owner} -F number={project number}
```

`github.project` gives the owner and the number as `{owner}/{number}`. Reference: [Using the API to
manage Projects](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-api-to-manage-projects).

- **An option maps no state.** A column of a Project is a value of a field, not a state. The state
  of an issue that moves stays as it is, unless the column is the **Done column**: then close the
  issue too.

## Project setup

The scripts of the `setup` skill do these operations with `gh api`. Each call only reads.

`skills/setup/scripts/github/read-platform.sh` of the plugin does the reads, and saves each answer.
`skills/setup/scripts/github/derive.sh` turns the answers into bindings: its header gives each rule.
`skills/setup/scripts/github/verify.sh` verifies each binding with one of these calls.

| Operation | Call | What the scripts read | Reference |
| --- | --- | --- | --- |
| `read-repo` | `gh api repos/{repo}` | `full_name`, `default_branch`, `owner.type`, `delete_branch_on_merge` and the merge methods: `allow_squash_merge`, `allow_merge_commit`, `allow_rebase_merge`. | [Get a repository](https://docs.github.com/en/rest/repos/repos#get-a-repository) |
| `list-issue-types` | `gh api graphql`: `repository { issueTypes(first: 50) { nodes { name isEnabled } } }` | The `name` of each enabled type. | [GraphQL objects: Repository](https://docs.github.com/en/graphql/reference/objects#repository) |
| `list-labels` | `gh api repos/{repo}/labels --paginate` | The `name` of each label. | [Labels](https://docs.github.com/en/rest/issues/labels) |
| `list-milestones` | `gh api 'repos/{repo}/milestones?state=all' --paginate` | The `title`, `state` and `due_on` of each milestone. | [Milestones](https://docs.github.com/en/rest/issues/milestones) |
| `read-board-fields` | The query of [`read-board-columns`](#read-board-columns) | The name of each single-select field with its options, and of each iteration field with its iterations. | [Using the API to manage Projects](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-api-to-manage-projects) |

`list-projects`, `read-project`, `read-process`, `list-item-types`, `read-type-categories`,
`read-type-states`, `read-field`, `read-team`, `read-team-settings`, `read-backlog-levels`,
`list-boards`, `list-iterations` and `read-iteration-node` do not apply: GitHub has no process, no
team and no backlog levels. `list-issue-types` and `list-labels` replace `list-item-types`, and
`list-milestones` and `read-board-fields` replace `list-iterations`.

### Setup

The `setup` skill follows this section in its steps 2 to 4.

- **The location.** When the remote does not give it, ask for the repo as `<owner>/<name>`. Run
  `setup-run location-github "<owner>/<name>"`.
- **The sign-in.** The scripts call GitHub with `gh api`, so they need the GitHub CLI, signed in with
  `gh auth login`. A Project also needs `gh auth refresh -s read:project`.
- **The argument of `read`** is the Project of the board, as `<owner>/<number>`. Without it, the
  project has no board, and an iteration is a milestone. On a second run, the run reads the Project
  of `github.project`.
- **The roles** come from the issue types when the repo can use one, else from the labels. The
  header of `github/derive.sh` gives each rule.
- **The Done column** is an option of the status field. Write `The **<option>** column of the board.`
- **The build capacity** is the count of PR builds that GitHub Actions can run at the same time.
  [Build capacity](#build-capacity) says how to count it.
- **The questions:**
  1. **The roles.** Show the types of each role. Ask whether they are right, and whether the roles
     come from issue types or from labels. A change of the source changes the names in `types.*`.
  2. **The iterations.** When the repo has milestones and the Project has an iteration field, ask
     which one is the iteration: `github.iteration = milestone` or `project`. Ask for the form of the
     titles when the note says that they have no common form.

**The traps.**

- **The issue types of a repo.** The REST call `orgs/{org}/issue-types` needs the `read:org` scope,
  and works only for an organisation. The GraphQL field `repository.issueTypes` works for each owner
  with the `repo` scope.
- **A Project with no `project` scope.** The query fails with `INSUFFICIENT_SCOPES`. The run says to
  run `gh auth refresh -s read:project`, and leaves the Project bindings empty.

## Pull requests

### `get-pr`

```bash
gh pr view {pr} -R {repo} --json number,title,body,state,isDraft,author,headRefName,baseRefName,closingIssuesReferences,url
```

The branches are `headRefName` (the source) and `baseRefName` (the target), with no `refs/heads/`.
`closingIssuesReferences` gives the issues that the PR links. Reference: [gh pr
view](https://cli.github.com/manual/gh_pr_view).

### `list-branch-prs`

`gh pr list -R {repo} --head {branch} --state open --json number,title,isDraft,baseRefName`.
Reference: [gh pr list](https://cli.github.com/manual/gh_pr_list).

### `open-pr`

```bash
gh pr create -R {repo} --head {branch} --base {target} --draft --title "{title}" --body-file {file}
```

Leave out `--draft` for a Ready PR. **To link the work item**, start the body with `Closes #{n}`.
GitHub then closes the issue when the PR merges into the default branch, and shows the link on both.
Reference: [gh pr create](https://cli.github.com/manual/gh_pr_create), [Linking a pull request to an
issue](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/linking-a-pull-request-to-an-issue).

- **A PR description holds at most 65,536 characters.** Put any overflow in a comment thread.
- **The target is the branch name**, with no `refs/heads/`.
- **A PR into a branch that is not the default branch closes nothing.** The `Closes` line still links
  the issue. A PR of a stack closes its issue when GitHub retargets it at the default branch and it
  merges.

### `update-pr`

- **Mark the PR Ready:** `gh pr ready {pr} -R {repo}`.
- **Retarget it:** `gh pr edit {pr} -R {repo} --base {branch}`.

Reference: [gh pr ready](https://cli.github.com/manual/gh_pr_ready), [gh pr
edit](https://cli.github.com/manual/gh_pr_edit).

### `comment-pr`

- **A thread on one line** is a review comment:

  ```bash
  gh api repos/{repo}/pulls/{pr}/comments -F body=@{file} -f commit_id={head sha} \
    -f path={file path} -F line={line} -f side=RIGHT
  ```

  `{head sha}` is `headRefOid` of `gh pr view --json headRefOid`. The line must be in the diff of the
  PR.
- **A comment on the whole PR:** `gh pr comment {pr} -R {repo} --body-file {file}`. It is not a
  thread, and nobody can resolve it.
- **A finding that is already fixed** is two calls: the review comment, then `resolve-pr-thread`.
  GitHub cannot create a thread that is resolved.

Reference: [Pull request review comments](https://docs.github.com/en/rest/pulls/comments), [gh pr
comment](https://cli.github.com/manual/gh_pr_comment).

### `list-pr-threads`

```bash
gh api graphql --paginate --slurp -f query='
  query($owner: String!, $name: String!, $pr: Int!, $endCursor: String) {
    repository(owner: $owner, name: $name) { pullRequest(number: $pr) {
      reviewThreads(first: 100, after: $endCursor) {
        pageInfo { hasNextPage endCursor }
        nodes { id isResolved isOutdated path line
          comments(first: 100) { pageInfo { hasNextPage }
            nodes { databaseId author { login } createdAt body } } } }
    } }
  }' -F owner={owner} -F name={name} -F pr={pr}
```

A thread is open when `isResolved` is `false`. `id` is the thread id that `resolve-pr-thread` takes.
The `databaseId` of the **first** comment is the id that `reply-pr-thread` takes. The later comments
are the replies, oldest first: read them all, because a reply can answer a question or change the
request. Reference: [GraphQL
objects: PullRequestReviewThread](https://docs.github.com/en/graphql/reference/objects#pullrequestreviewthread).

- **`--paginate` reads every page of the threads.** It needs the `$endCursor` variable and the
  `pageInfo` fields of the query. With `--slurp`, the answer is an array with one object for each
  page. Without `--paginate`, the call gives only the first 100 threads. Reference: [gh
  api](https://cli.github.com/manual/gh_api).
- **A thread with more than 100 comments** has `hasNextPage` set on its `comments`. Read the rest
  with `gh api repos/{repo}/pulls/{pr}/comments --paginate`: a reply has the `databaseId` of the
  first comment of its thread in `in_reply_to_id`.

### `reply-pr-thread`

`gh api repos/{repo}/pulls/{pr}/comments/{comment id}/replies -F body=@{file}`. Reference: [Pull
request review comments](https://docs.github.com/en/rest/pulls/comments#create-a-reply-for-a-review-comment).

### `resolve-pr-thread`

```bash
gh api graphql -f query='mutation($t: ID!) { resolveReviewThread(input: {threadId: $t}) { thread { isResolved } } }' -F t={thread id}
```

GitHub records no reason. **Reply first** with `Fixed: {what changed}` or `Won't fix: {reason}`, so
that the thread holds the reason. Reference: [GraphQL mutations:
resolveReviewThread](https://docs.github.com/en/graphql/reference/mutations#resolvereviewthread).

### The review signal

An unattended run reads the **vote** of a pull request to know that a person finished a review.
`scripts/github/iteration-snapshot.sh` gives it:

| On GitHub | `<vote>` of the snapshot |
| --- | --- |
| A reviewer submitted a review with **Request changes**. | `waiting` |
| The user of the `gh` sign-in submitted a review with **Comment** and a summary, and no open thread is newer than that review. | `waiting` |
| A reviewer submitted a review with **Approve**, and nobody requests changes. | `approved` |
| Anything else. | `none` |

- **GitHub does not let the author of a pull request request changes on it.** The sessions of a run
  open each pull request with the sign-in of the user, so the user is the author. A person who
  reviews the pull requests of their own run gives the signal in this way: **Start a review**, add
  the comments, then **Submit review** with **Comment** and a summary, such as `Review done.` The
  text of the summary does not matter, but it must not be empty.
- **A review with no summary gives no signal.** Each `comment-pr` and each `reply-pr-thread` of a
  session is such a review, with the same sign-in.
- **A thread that is newer than the review with a summary gives no signal.** The user started
  another round. The vote is `waiting` again when they submit the next review with a summary.
- **A comment of a review that is not submitted yet is a draft.** The snapshot does not count its
  thread.
- **GitHub has no vote that rejects a pull request.** The snapshot never gives `rejected`. Close
  the pull request to stop its chain.
- **`reviewDecision` alone is not enough.** It follows the review rule of the target branch. The
  snapshot also reads the last review of each reviewer, so the vote does not need such a rule.

Reference: [About pull request
reviews](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/about-pull-request-reviews),
[GraphQL objects:
PullRequest](https://docs.github.com/en/graphql/reference/objects#pullrequest).

### Stack upkeep

The `stacked-prs` skill reads this section after each merge of a PR of a stack.

- **The merge methods.** GitHub merges a PR with a merge commit, a squash or a rebase. These are the
  values `merge`, `squash` and `rebase` of `branch.merge_method`. `read-repo` gives the methods that
  the repo allows. Reference: [About merge methods on
  GitHub](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/about-merge-methods-on-github).
- **GitHub retargets the PR above when the merged branch is deleted.** When the head branch of a
  merged PR is deleted, GitHub changes the base of each open PR that targets that branch to the base
  of the merged PR. The deletion is automatic when `delete_branch_on_merge` of `read-repo` is true.
  Else a person deletes the branch, or retargets the PR above with `update-pr`. Reference: [Merging a
  pull
  request](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/merging-a-pull-request).
- **The retarget does not move the merge base.** After a squash or a rebase merge, the PR above still
  needs a merge of the default branch into its branch.
- **Check the PR** with `gh pr view {pr} -R {repo} --json baseRefName,mergeable,files`. The base must
  be the default branch, and `files` must hold only the files of the ticket. A push starts the checks
  again. When the branch protection dismisses stale approvals, the push also dismisses the approvals.
  Reference: [About protected
  branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches).
- **The issue closes on the last merge.** A PR closes its issue only when it merges into the default
  branch. After the retarget, the `Closes` line of the PR above takes effect.

## Builds

The build of a pull request is the set of **checks** on the head commit of the PR: the GitHub
Actions jobs, and each status that another service reports. The id of a build is the SHA of that
commit.

### `wait-pr-build`

Run [`scripts/wait-for-pr-build.sh`](scripts/wait-for-pr-build.sh), which runs
[`scripts/github/wait-for-pr-build.sh`](scripts/github/wait-for-pr-build.sh). Its header gives the
arguments and the result lines. It reads the checks of the head commit with `gh pr view --json
headRefOid,statusCheckRollup`. The build id of a result line is the SHA of the head commit. Reference:
[gh pr view](https://cli.github.com/manual/gh_pr_view).

- **A PR into another branch than the default branch has checks too**, when the workflow runs on
  `pull_request` with no `branches` filter. Then `no-build` means that no workflow ran.
- **GitHub has no partial success.** The script never prints `partiallySucceeded`.
- **GitHub creates the checks one after the other.** A job that needs another job, a matrix job or a
  second workflow can appear after the first check ended. The script prints `succeeded` only when
  two reads in a row, 30 seconds apart at most, give the same checks, all passed. A workflow that
  starts later than that, such as one that another workflow triggers, is not part of the result.

### Build capacity

GitHub Actions runs the jobs of each repo of the owner from one pool. The plan of the owner limits the
jobs that run at the same time: 20 on Free, 40 on Pro, 60 on Team and 500 on Enterprise. A macOS job
also counts against a limit of 5, or 50 on Enterprise. A job over the limit waits in the queue.
Reference: [Actions limits](https://docs.github.com/en/actions/reference/limits).

- **The binding.** Write the **Build capacity** binding as the count of PR builds, not of jobs: the
  limit of the plan, less the jobs that other repos and other workflows of the owner need, divided
  by the jobs of one PR build. For example, a Free plan that the repo shares with one other busy repo
  gives 10 jobs, and a workflow of 2 jobs gives `At most **5** PR builds run at the same time.`
- **A self-hosted runner** runs one job at a time. Count the runners, not the plan.
- **A new push cancels nothing by default.** A workflow with a `concurrency` group for each PR and
  `cancel-in-progress: true` cancels the build of the old commit. The wait then prints the result of
  the new build. Reference: [Control the concurrency of workflows and
  jobs](https://docs.github.com/en/actions/writing-workflows/choosing-what-your-workflow-does/control-the-concurrency-of-workflows-and-jobs).

### `get-build`

```bash
gh run list -R {repo} --commit {sha} --json databaseId,name,status,conclusion,url
gh run view {run id} -R {repo} --json jobs
```

The first command gives the workflow runs of the commit. The second gives the jobs and the steps of
one run, with the `conclusion` of each. A check that is not a workflow run has only its link: `gh pr
checks {pr} -R {repo} --json name,state,link`. Reference: [gh run
list](https://cli.github.com/manual/gh_run_list), [gh run view](https://cli.github.com/manual/gh_run_view).

### `read-build-log`

`gh run view {run id} -R {repo} --log-failed` gives the log of each failed step. Reference: [gh run
view](https://cli.github.com/manual/gh_run_view).

### `retry-build`

`gh run rerun {run id} -R {repo} --failed` runs the failed jobs of the run again. Reference: [gh run
rerun](https://cli.github.com/manual/gh_run_rerun).

## The wiki

GitHub has no code wiki. `docs.wiki` is `no` on GitHub.
