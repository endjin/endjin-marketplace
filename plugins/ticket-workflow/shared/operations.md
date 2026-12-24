# Platform operations

The ticket skills do each action on the work-tracking platform through one of the operations below.
The skills use only these names. They name no tool, no API and no field.

The **Platform** binding in `project.md` names the adapter of the project. The adapter
gives, for each operation, the tool or the command that does it, its arguments, and the traps of the
platform. Read the adapter before the first operation of a session.

| Platform | Adapter |
| --- | --- |
| Azure DevOps | [`platform-ado.md`](platform-ado.md) |
| GitHub | [`platform-github.md`](platform-github.md) |

A **work item** is the unit that the platform tracks: a ticket, a story, a bug or an issue. The
**plan field** and the **criteria field** of each type come from `project.md`. A field is a field of
its own, or a marked section of one long-text field, as the adapter says.

An adapter maps each operation that its platform has. It lists each operation that does not apply,
and the operation that replaces it.

Each adapter also has a **Stack upkeep** section. It maps the values of `branch.merge_method` to the
merge types of the platform, and says what the platform does by itself after a PR of a stack merges.
The `stacked-prs` skill reads it.

## Work items

| Operation | What it does |
| --- | --- |
| `read-item` | Reads one work item: every field, the format of each long-text field, and its links to other work items. |
| `read-item-summary` | Reads a small set of named fields of one work item, such as the state and the tags, with no links. Use it for a cheap gate. |
| `read-items` | Reads several work items in one call, with the fields that the caller names. |
| `read-links` | Reads the links of one kind from several work items: parent, child, predecessor, successor or related. |
| `find-items` | Finds work items from a text search, or the work items that are assigned to the user. |
| `write-plan` | Writes the plan field of a work item. |
| `write-criteria` | Writes the criteria field of a work item. |
| `move-item` | Changes the state of a work item, and its board column when the project has a board. It does not write when the work item changed after the caller read it: the write itself tests the revision, or a read just before the write compares it. |
| `add-tag` | Adds one tag to a work item, and keeps the other tags. |
| `remove-tag` | Removes one tag from a work item, and keeps the other tags. |
| `create-sub-item` | Creates a work item of a named type as a child of another work item. |
| `link-items` | Adds a link between two work items: related, or predecessor and successor. |

## Comments on a work item

| Operation | What it does |
| --- | --- |
| `list-comments` | Reads every comment of a work item, oldest first, with the id of each comment. |
| `add-comment` | Adds a markdown comment to a work item. |
| `edit-comment` | Replaces the text of one comment in place. |

## Iterations and the board

| Operation | What it does |
| --- | --- |
| `current-iteration` | Gives the current iteration, with the full name that `list-iteration-items` takes. |
| `list-iteration-items` | Lists the work items under an iteration, in backlog order. Filters: the types, the board column, and the work items that are assigned to the user. |
| `read-board-columns` | Reads the columns of the board, in order, with the state that each column maps for each type when the platform maps one. |

## Project setup

The `setup` skill reads these facts to write `project.md` and to verify it. Each operation only
reads. The scripts of `setup` do them, so the adapter maps each one to a command that a script can
run. A platform has only some of these facts: the adapter lists the operations that do not apply.

| Operation | What it does |
| --- | --- |
| `list-projects` | Reads the first project of the organisation, to show that the organisation answers. |
| `read-project` | Reads one project, with its default team. |
| `read-process` | Reads the processes of the organisation, with the projects of each, and the parent of an inherited process. |
| `list-item-types` | Reads the work-item types of the project: the name of each, whether it is disabled, and its fields. |
| `read-type-categories` | Reads the categories of the work-item types, such as the bug category. |
| `read-type-states` | Reads the states of one work-item type, with the state category of each. |
| `read-field` | Reads one field of the project. |
| `read-team` | Reads one team of the project. |
| `read-team-settings` | Reads the settings of the team: the bug behaviour, and the backlog levels that the team shows. |
| `read-backlog-levels` | Reads the backlog levels of the team: the types of each level, and the field of the backlog order. |
| `list-boards` | Reads the boards of the team. |
| `list-iterations` | Reads the iterations of the team, with the path of each. |
| `read-iteration-node` | Reads one node of the iteration tree of the project. |
| `read-repo` | Reads one repo of the project: its id, its name and its default branch, and the merge methods that it allows when the platform gives them. |
| `list-issue-types` | Reads the issue types that the repo can use. |
| `list-labels` | Reads the labels of the repo. |
| `list-milestones` | Reads the milestones of the repo, with the state and the due date of each. |
| `read-board-fields` | Reads the fields of a board that is a Project: each single-select field with its options, and each iteration field with its iterations. |

`read-board-columns`, above, gives the columns of the board.

## Pull requests

| Operation | What it does |
| --- | --- |
| `get-pr` | Reads one pull request: its title, its source and target branches, its draft state, its author and the work items that it links. |
| `list-branch-prs` | Lists the active pull requests whose source is a branch. |
| `open-pr` | Opens a pull request from a branch to a target branch, as a draft or ready, and links its work item. The target is a branch name, and the adapter gives the form that the platform takes. The adapter also gives the most characters of a description. |
| `update-pr` | Changes the draft state or the target branch of a pull request. |
| `comment-pr` | Adds a comment thread to a pull request. The thread can anchor to one line of one file. On some platforms, the thread can be resolved when it is created. |
| `list-pr-threads` | Reads every comment thread of a pull request, with each comment of the thread, and whether the thread is open or resolved. A pull request with many threads needs more than one call: the adapter says how to read them all. |
| `reply-pr-thread` | Adds a reply to a comment thread. |
| `resolve-pr-thread` | Resolves a comment thread as fixed or as won't fix. When the platform records no reason, a reply first gives it. |

## Builds

| Operation | What it does |
| --- | --- |
| `wait-pr-build` | Waits for the build of a pull request after a push, and gives its result. A script does it. |
| `get-build` | Reads the state of a build, and the steps that failed. |
| `read-build-log` | Reads the log of one step of a build. |
| `retry-build` | Runs the failed part of a build again: a stage or the failed jobs. |
