# wip

A Claude Code mod: a side pane that tracks the defects, issues, follow-up tasks and decisions
your sessions turn up, so they stop scrolling away in the transcript.

Long-running sessions end every iteration with a list of things left over. This plugin gives
Claude a place to record them and gives you a pane to triage them: grouped by category, sorted
by priority, with a detail view where you decide, direct or dismiss each one.

WIP stands for work in progress. The list holds what your own sessions leave behind; it does not
replace a team backlog in GitHub or Azure DevOps.

## Install

```shell
/plugin install wip --marketplace endjin/endjin-marketplace
```

This needs Claude Code 2.1.333 or later, the first that lets a mod rename a file.

## What you get

| Piece | What it does |
| --- | --- |
| `/wip` | Opens and focuses the pane |
| WIP pane | Open items grouped as Decisions, Defects, Issues and Tasks, each sorted critical to low; press a heading to fold its section to the heading and its count, or to unfold it, and the choice is kept across sessions |
| **Show closed** | Lists closed items too: the 50 most recently closed at first, and 50 more with each press of **Show more closed**. Section counts include the ones not drawn yet |
| Detail view | The item's full context, Claude's recommendation, its options, and the actions below |
| Row above the prompt | `wip: 4 open, » 1 in progress, ● 2 new, 1 to decide` for the current project, on the terminal and desktop, while it has open items; press `wip:` to open or close the pane. VS Code and mobile show the counts on a plain status line instead, also when they attach to a terminal session |
| Ids in Claude's replies | On the desktop and in the fullscreen terminal, an item's id is a link that opens the pane on that item |
| `mcp__wip__add` | Claude records one or more items; an open item with the same title is refreshed, not duplicated: it takes the category, priority, detail, options and recommendation given, so a defect recorded again as a decision becomes one, and the reply says it moved |
| `mcp__wip__update` | Claude marks an item in progress or done, re-prioritises it, or appends a note; several items change in one call, as `items`, with one record written per item and the pane redrawn once |
| `mcp__wip__list` | Claude lists the WIP items, or reads one item in full; new items are flagged `new`, and an item in progress for a day or more says for how long |

A short system-prompt section tells Claude to record what a piece of work leaves behind, to
write each item so it stands alone, to mark an item in progress when it starts work on it, and
to mark items done when it settles them.

## What is being worked on, and what is new

Two marks stand before an item's title in the pane:

| Mark | Means |
| --- | --- |
| `»` | In progress: a session is working on it. Fix now, an option, Accept recommendation and Direct set this, and so does Claude when it takes up an item itself |
| `●` | New: the item is open and was recorded in the last 10 minutes, by this session or another |

An item in progress is never also marked new. A new item loses its mark on the first five-second
poll after its 10 minutes are up. Reopening an item ends its in-progress mark, and does not make
it new again unless it was recorded in the last 10 minutes.

The pane header counts what the list shows, and its marks are the legend:
`3 open, » 1 in progress, ● 2 new, 1 to decide`. The row above the prompt gives the same counts,
with the same marks, for the current project, whatever the pane shows; VS Code and mobile have no
such row, so their status line gives the counts without the marks. The row gives way to a survey,
and is not drawn while the project has nothing open.

A session can draw on several surfaces at once. The status line is set while any of them has no
row, so a phone or VS Code that attaches to a terminal session gets the counts as well, until the
last such surface leaves. One status line serves the whole session, so while one is attached the
terminal shows the counts twice: in its row and on its status line.

The detail view of an item in progress says since when, and whether this session or another one
is working on it; the later session to take it up is the one shown.

## When work on an item stops

An item in progress goes back to open in three ways, so a `»` does not outlive the work:

- **The session ends.** A session that exits, is cleared or is replaced by a resumed one gives
  back every item it has in progress, each with the note
  `Released: the session working on it ended.` It does so from memory, without reading the folder,
  so a slow disk does not use up the second and a half a session has to end in. Items another
  session has since taken up are left alone.
- **Claude stops.** Claude is told to set an item back to open, with a note saying what is left,
  when it stops work on it without finishing.
- **You release it.** A session that crashes writes nothing, so its items stay in progress. An
  item in progress for a day or more says so: `3d` before its title in the list,
  `In progress since 2026-10-03 (3 days)` in its detail view, and `in progress for 3 days` when
  Claude lists the WIP items. **Release** in the detail view sets it back to open. The age moves on
  the first five-second poll past each whole day.

## Acting on an item

Open an item in the pane, then:

- **Pick an option** on a decision, or **Accept recommendation**.
- **Fix now** on a defect, issue or task.
- Type into **Direct** to tell Claude what to do about it in your own words.
- **Mark done**, **Dismiss**, **Reopen**, or change its priority.
- **Release** an item in progress, to set it back to open.

Deciding, directing and fixing each send the item to the session whose pane you pressed the
button in, as a prompt that runs once that session is idle. The item is marked in progress, and
Claude is asked to mark it done with a one-line resolution when it finishes, or to set it back to
open with a note when it cannot.

An action the WIP folder does not take, because it cannot be read or written, changes
nothing and says why in a toast; press it again once the folder is back. When an item was sent to
Claude but could not be marked in progress, the toast says that instead.

## Ids in the transcript

Claude's replies name items by id, such as `iqzyou3r`. On the desktop and in the fullscreen
terminal, the id of every item on the WIP list, in any project and open or closed but not archived, is a link:
click it to open the pane on that item. On the terminal's main screen, and in VS Code and on
mobile, ids stay plain text: a click there would open a browser, not the pane. An id inside
a code block or a code span, or inside a link Claude already wrote, is left as it is. An item that
has left the WIP list since the reply was drawn says so in a toast.

A reply that names no item is left as the engine draws it, at no cost beyond a scan of its words,
and is not drawn again when an item is recorded: an id is named once its item exists. A reply
that names one is drawn again when the ids change, so a link to an item that has left loses it.

## One WIP list across sessions

The WIP list is a folder of change records, `~/.claude/wip/items/` (under `CLAUDE_CONFIG_DIR`
when that is set). Every session with the plugin enabled reads and writes that folder, re-reads
it every five seconds, and shows a toast when another session adds an item. After a minute of
polls that find nothing new, the folder is re-read every thirty seconds instead, until a re-read
finds a change, the session writes, or you send a prompt; the marks for new items and for the
age of a claim still move on the five-second poll, which reads no file for them. A poll that comes
due while another is still running is skipped. When the folder is slow, the pane opens at once with
the items as last read, and `mcp__wip__list` answers with them after three seconds, saying they may
be out of date. An `add`, an `update` or a press in the pane waits three seconds too, then writes its
record from the items as last read, so an `add` made then can repeat an item another session has
just recorded. A write not finished after six seconds is answered as one that may yet be recorded.
A session starts after three seconds at most and reads the rest behind the first prompt, and a
listing that has not answered after thirty seconds is given up and tried again. When none of
`CLAUDE_CONFIG_DIR`, `USERPROFILE` and `HOME` is set, an empty value counting as unset, there is
no folder: the session logs why, and Claude's calls are refused, saying nothing was recorded.
The same refusal answers a call when the folder cannot be read or written. An `add` of several
items that fails part way through is refused differently: it lists the items recorded before the
failure and names the ones to send again.

Each change to an item is a small JSON file of its own, named `<id>.<time>.<token>.json`, that
says which fields it sets and which note it appends. A file is written once and never rewritten: it is
written as `<name>.json.tmp`, which no session reads, and then renamed, so no session sees half a
record. A `.tmp` file left by a write that was cut off is removed after an hour. A file that is
empty or not a record is passed over, and named once in each session's log.
An item is its records applied in time order. So two sessions that change the same item never
overwrite each other: a note from one and a status from another both stand, and when both set
the same field the later one wins.

The folder is kept small by compaction. A closed item that has rested for an hour has its records
folded into one file, which names the files it replaces, and those are removed; a session that
sees both folds the item once. A change made meanwhile, which the compacted file does not name,
still applies after it. Three items are compacted a poll, beside the other work so a slow removal
holds up nothing. The files a compacted one replaces are removed on a later poll, once it has been
read back whole, and a removal the file system refuses is tried again ten minutes later.

The pane lists the current project's items; **All projects** shows the rest. An item from
another project says so in its detail view, because acting on it runs in the session you are in,
not the one that recorded it.

Items closed for a week move to the archive, `~/.claude/wip/archive/`, so the folder every session
reads whole does not grow with everything you ever finished. Up to 200 items go in one file, once at
least 20 are due. An archive file is written once and never rewritten, and it is read back and
compared before the records in it are removed. No session reads the archive until something asks for
an archived item: **Show closed**, `mcp__wip__list` with `includeClosed`, or an id that is not in the
folder. It is let go from memory afterwards. Changing or reopening an archived item brings it back to
the folder, and so does a change another session makes just as the item is archived. The id of an
archived item in a reply is drawn as a link only while the item is in the folder.

Items are never deleted, only marked done or dismissed. To clear the WIP list, delete the files in
`items` and `archive`.

The plugin was called `backlog` before, and kept its records in `~/.claude/backlog/items/`. Each
session start moves any records it finds there into the WIP folder. A record the WIP folder
already has is not written again. The old files are removed once every copy is written, and then
the old folders are removed if they are empty. A toast says how many records moved. A removal
the host refuses is logged and left for the next session start, which moves the records again.

Most limits are enforced when Claude writes, by refusing with the reason, so Claude can shorten
or split what it sent:

| Limit | Over it |
| --- | --- |
| 50 items in one `add` or `update` call | The call is refused whole |
| Title: 200 characters, counted with its whitespace collapsed | `add` skips that item and records the rest; `update` of one item is refused, and of several skips that item and changes the rest |
| Options: nine with a label | `add` skips that item and records the rest |
| Detail: 20,000 characters | `add` skips that item and records the rest |
| Note: 10,000 characters | `update` of one item is refused, and of several skips that item and changes the rest |

Four shorter fields are cut to their limit instead, without a message: an option's label at 120
characters, an option's detail at 1,000, and a recommendation and a resolution at 2,000 each.

A resolution the pane writes, `Accepted the recommendation: ...` or `Directed: ...`, is kept
whole up to that 2,000, and ends with an ellipsis when it is cut. The direction itself reaches
Claude whole.

## Requirements and limits

- Claude Code with mod support (function hooks). Built and tested against 2.1.358; the API is
  early access and may change between releases.
- Claude Code only. The plugin is a hooks module (`hooks/register.tsx`), which other agents that
  read this marketplace do not run.
- Where the pane sits depends on the terminal's layout:
  - **Fullscreen layout** (the default): the pane is docked beside the transcript from 110
    columns. It opens by itself at session start in a terminal at least 144 columns wide. Below
    that, run `/wip`.
  - **Main screen** (under tmux by default, or with `CLAUDE_CODE_NO_FLICKER=0`): the pane is a
    box above the prompt, never beside the transcript. It does not open by itself there, so it
    does not take over the screen at every start. Run `/wip` or press `wip:` to open it. It
    opens tall enough to show the whole list, up to what the screen can spare; when the list is
    longer, focus the pane and scroll with the arrow keys.
- The detail view has no keyboard shortcuts: use Tab, Enter and the mouse.

## Developing

```bash
claude plugin validate ./plugins/wip    # manifest, hooks and state contract
claude plugin test ./plugins/wip        # tests/wip.test.ts, against the engine
claude --plugin-dir ./plugins/wip       # load it from disk, hot-reloading on save
```

Loading it with `--plugin-dir` makes the engine write its type declarations into
`.claude-plugin/types/` (ignored by git), which `tsconfig.json` extends, so an editor and
`tsc -p plugins/wip` type-check the module.

| Path | Holds |
| --- | --- |
| `hooks/register.tsx` | The hooks module: tools, command, system-prompt section, storage, the pane and the links to items in replies |
| `types/index.d.ts` | The item and change-record shapes, and the `$.state` contract |
| `tests/wip.test.ts` | Behaviour tests over an in-memory folder, on the terminal, desktop, VS Code and mobile surfaces |
