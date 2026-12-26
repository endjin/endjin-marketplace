# Changelog

All notable changes to the wip plugin are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-26

The first release of the plugin. The entries under Fixed are defects found and
fixed in review before the release, kept here so the review record stands.

### Added

- A WIP pane, opened with `/wip`, that lists the defects, issues, tasks
  and decisions sessions turn up, grouped as Decisions, Defects, Issues and
  Tasks and sorted critical to low. Each heading folds its section to the
  heading and count, and the choice is kept across sessions.
- **Show closed** lists the 50 most recently closed items, and 50 more with
  each press of **Show more closed**, so a long history does not slow the pane.
- The pane opens by itself at session start only where the terminal docks it
  beside the transcript (the fullscreen layout). On the main screen it opens
  when asked, as a box above the prompt as tall as the list needs, up to what
  the screen can spare.
- A detail view with the item's full context, Claude's recommendation and its
  options, where you pick an option, accept the recommendation, direct the
  work, fix it now, change its priority, mark it done, dismiss, reopen or
  release it. Acting on an item sends it to the session as a prompt.
- Three tools for Claude: `mcp__wip__add` records one or more items and
  refreshes an open item with the same title instead of duplicating it;
  `mcp__wip__update` changes an item's status, priority, category or
  title, sets a resolution or appends a note; `mcp__wip__list` lists the
  WIP items or reads one item in full.
- Several items in one `mcp__wip__update` call, as `items`: the folder is
  listed once, one record is written per item, the pane is redrawn once, and
  each entry is answered in the order given.
- A system-prompt section that tells Claude to record what a piece of work
  leaves behind, to write each item so it stands alone, to mark an item in
  progress when it takes it up, done when it settles it, and open again with
  a note when it stops work unfinished.
- Marks for what is being worked on and what is new: `»` for an item in
  progress, with a line in its detail view saying which session holds it, and
  `●` for an open item recorded in the last ten minutes. A claim held for a
  day or more shows its age.
- A row above the prompt on the terminal and desktop with the current
  project's counts, `wip: 4 open, » 1 in progress, ● 2 new, 1 to decide`;
  pressing `wip:` opens or closes the pane. VS Code and mobile show the
  counts on the status line, including when they attach to a terminal
  session.
- Item ids in Claude's replies drawn as links that open the pane on the item,
  on the desktop and in the fullscreen terminal.
- Append-only storage under `~/.claude/wip/items/`, shared by every
  session: each change is a file of its own, an item is its records folded in
  time order, and two sessions can change one item without a lock. Items kept
  in the earlier one-file format are still read.
- Compaction of closed items: an item at rest for an hour has its records
  folded into one file and the rest removed, three items a poll, with the
  removal retried ten minutes after a refusal.
- Fewer folder listings while idle: after twelve polls that find nothing new,
  the folder is listed every thirty seconds until something changes or a
  prompt is sent.
- A move of the records kept under the plugin's earlier name: each session
  start copies the files of `~/.claude/backlog/items/` into the WIP folder,
  removes them once every copy is written, and removes the old folders when
  they are empty.
- A session that ends sets the items it had in progress back to open, each
  with a note; a Release button on an item in progress does the same by hand.
- Limits enforced by refusing with the reason rather than cutting text: 50
  items a call, a 200-character title, nine options, 20,000 characters of
  detail and 10,000 of a note. `add` skips an item over a limit and records
  the rest; a batch `update` does the same.
- Failure reporting on every write: a batch whose write fails part way says
  what was recorded and what to send again, and a pane action the folder
  refuses says why in a toast and leaves the item as it was.
- An archive, `~/.claude/wip/archive/`, for items closed over a week ago. They
  leave the folder every session reads, up to 200 to a file, and are read only
  when asked for. Changing or reopening one brings it back.

### Fixed

- Files are removed with Claude Code's own file call instead of `rm`, `del` and
  `rmdir`, so the plugin starts no other program. A file another session removed
  first counts as removed.
- Polls piled up when the folder took over five seconds to list, each listing
  it again, and every call and press waited behind them. A poll that comes due
  while one is queued or running is skipped.
- `/wip`, the `wip:` button and a pressed id waited for the folder before
  opening the pane. The pane opens at once from the items as last read.
- `mcp__wip__list` waited as long as the folder took. After three seconds it
  answers with the items as last read and says they may be out of date.
- Claude's calls, presses in the pane, compaction and the folder's reads waited in
  one queue, so one slow or hung disk call held up everything. Records are now
  written apart from the reads, compaction runs beside both, a wait for the
  folder ends after three seconds and one for a write after six, and a hung
  listing is given up after thirty.
- A session's first prompt waited for the whole folder to be read, one record
  at a time. It waits three seconds at most, and records are read 32 at a time.
- A record was written straight under its name, so a write cut off left an empty
  file and lost the change. It is written under a temporary name and renamed,
  a compacted file is read back before the files it replaces are removed, and
  files that hold no record are named in the log. This needs Claude Code
  2.1.333.
- A session that ended on a slow disk ran out of time re-reading the folder and
  left its items in progress. It releases them from memory, and a release never
  ends another session's claim.
- A failure to redraw the pane after a write was answered as nothing recorded.
  The write is reported, and the next poll brings the pane level.
- Every change copied every item, closed ones and details included, to the
  session's state, and the band read them all back to show four counts. The
  state holds the counts and a revision number, and the items stay in the
  module. A session's own record is no longer published a second time when it
  is read back.
- A record whose read failed once, as while another process held the file, was
  passed over for the rest of the session. It is read again on the next
  listing, and its item is not compacted meanwhile.
- Tool calls that waited in the plugin's queue behind a slow folder listing
  outran their budget, were answered as not in time, then ran anyway and had
  the host end the plugin as a runaway. A call given up by the host is no
  longer run, and a call that queued behind a listing reuses it instead of
  listing again.
- A session rooted at `/` was recorded with an empty project, and one at
  `C:\` with `C:`. A filesystem root keeps its separator and is named as
  itself.
- A refresh of an item recorded again under the same title could restore a
  status or resolution another session had since changed.
- Two sessions could mint the same item id; ids are now eight random
  characters checked against the folder as re-read before minting.
- Inner whitespace in a project path was collapsed, so `/work/my  app` and
  `/work/my app` were one project.
- An item was marked in progress before its prompt had entered the session,
  so a dropped or rejected prompt still showed "Sent to Claude".
- A note appended past the detail limit was cut on the next read while the
  update reported success.
- The detail view hid everything past 9,000 characters, including later
  notes.
- A resumed session whose start-up state was gone showed an empty WIP list
  though every record was on disk.
- With no home directory set, or an empty `USERPROFILE`, records were written
  under the filesystem root.
- A code block longer than one drawn piece was split with unbalanced fences.
- A change record with a time of null, an empty string, an empty list or a
  boolean was accepted and sorted before every real record.
- The counts went to a surface chosen once at session start, so a phone or
  VS Code attached later showed nothing.
- `mcp__wip__add` given the title of an open item refreshed everything
  but its category, so a defect recorded again as a decision stayed a defect.
- Resolutions the pane writes, `Accepted the recommendation: ...` and
  `Directed: ...`, were cut at 200 characters; they are kept whole up to
  2,000.
- The hook on Claude's replies read state on nearly every streaming flush and
  subscribed every transcript row to it, so each item added redrew every
  reply; it now screens blocks against a local mirror of known ids.
- A reload into a version with folded sections threw on a view an earlier
  version wrote, leaving the pane blank until the next reload.

[Unreleased]: https://github.com/endjin/endjin-marketplace/commits/main/plugins/wip
[1.0.0]: https://github.com/endjin/endjin-marketplace/pull/12
