import { atom, read, update } from 'claude-code'
import type {
  ElementConstructor,
  EngineInterface,
  Register,
  RenderSurface,
  TextProps,
  Timer,
} from 'claude-code'

import type {
  WipCategory,
  WipChange,
  WipCounts,
  WipFields,
  WipItem,
  WipOption,
  WipPriority,
  WipStatus,
  WipView,
} from '../types'

const PANE = 'wip'
const POLL_MS = 5000
// After this many polls in a row that list the folder and find nothing new,
// it is listed on every SLOW_EVERY-th poll alone (every thirty seconds), until
// a listing finds a change, this session writes, or the person sends a prompt.
// The other checks of a poll, which read no file, run on every one.
const IDLE_POLLS = 12
const SLOW_EVERY = 6
// How long a call, a press or the session's start waits for the folder to be
// read before it goes on with the items as last read. The read itself goes on.
const SYNC_WAIT_MS = 3000
// How long one record's write is waited for. With the wait above it stays under
// the ten seconds a press, and on older engines a tool call, may take.
const WRITE_WAIT_MS = 6000
// How long the folder's listing, or one batch of reads, may take before it is
// taken for hung and given up, so the next poll can try again.
const HUNG_MS = 30000
// The records read at one time.
const READ_MAX = 32
// Said of a write still running when it is no longer waited for.
// A record is written under its name and this, which no session reads, then
// renamed. A rename the host refuses, as while a virus scanner holds the new
// file, is tried again this many times, this long apart; a file left behind is
// removed after an hour.
const TEMP = '.tmp'
const RENAME_TRIES = 5
const RENAME_WAIT_MS = 200
const TEMP_AFTER_MS = 60 * 60 * 1000
const LATE_WRITE = 'the write is still running and may yet be recorded'
const BATCH_MAX = 50
const TITLE_MAX = 200
const OPTIONS_MAX = 9
const DETAIL_MAX = 20000
const NOTE_MAX = 10000
const RESOLUTION_MAX = 2000
// A Markdown element draws at most 10,000 characters: longer text is drawn as
// several, cut at paragraph breaks.
const MARKDOWN_MAX = 10000
const CHUNK = 9000

const CATEGORIES = ['decision', 'defect', 'issue', 'task'] as const
const PRIORITIES = ['critical', 'high', 'medium', 'low'] as const
const STATUSES = ['open', 'in_progress', 'done', 'dismissed'] as const

const HEADING: Record<WipCategory, string> = {
  decision: 'Decisions',
  defect: 'Defects',
  issue: 'Issues',
  task: 'Tasks',
}
const TAG: Record<WipPriority, string> = {
  critical: 'CRIT',
  high: 'HIGH',
  medium: 'MED ',
  low: 'LOW ',
}
const STATUS: Record<WipStatus, string> = {
  open: 'open',
  in_progress: 'in progress',
  done: 'done',
  dismissed: 'dismissed',
}
const MARK: Record<WipStatus, string> = {
  open: '',
  in_progress: '',
  done: '✓ ',
  dismissed: 'x ',
}
// Drawn before a row's title, and in the header's counts as their legend. The
// glyph carries the meaning; the colour only adds to it.
const WORKING = { mark: '»', color: 'suggestion' } as const
const FRESH = { mark: '●', color: 'success' } as const
// The surfaces that raise the band above the prompt, where the counts are
// drawn in place of the status line.
const BANDED: readonly RenderSurface[] = ['terminal', 'desktop']
// An open item is new for this long after it was recorded.
const FRESH_MS = 10 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
// The note a session leaves on each item it had in progress when it ends.
const RELEASED = 'Released: the session working on it ended.'

// A closed item's records are folded into one file once the item has rested
// this long, a few items a poll; a removal the host refuses is tried again
// after a wait.
const COMPACT_AFTER_MS = 60 * 60 * 1000
const COMPACT_MAX = 3
const COMPACT_RETRY_MS = 10 * 60 * 1000
// An item closed this long moves to the archive, many to a file, once enough
// have come due to be worth one. A file is held well under the 4 MiB the host
// reads at once, whatever its characters take in bytes.
const ARCHIVE_AFTER_MS = 7 * DAY_MS
const ARCHIVE_MIN = 20
const ARCHIVE_MAX = 200
const ARCHIVE_CHARS = 1_000_000
// Files removed at a time.
const REMOVE_MAX = 40
// The rows an item's detail view asks for while inline above the prompt: more
// than most screens spare, so it takes what the layout gives.
const DETAIL_ROWS = 60
// The closed items the list draws at first, and how many more each press of
// Show more adds: every row is drawn again on each change to any item.
const CLOSED_PAGE = 50
// Where no mod answers the press, the surface opens this page: a link not
// https, http or file draws as text.
const HREF_BASE =
  'https://github.com/endjin/endjin-marketplace/blob/main/plugins/wip/README.md'
// The most links one Markdown answers, the engine's own limit.
const LINKS_MAX = 256
// The longest reply linked here: the engine draws 100,000 characters in one
// drawing, and linking adds about 95 per id.
const DRAW_MAX = 90000
// The bullet opening a reply, drawn here as the engine draws its own. It
// mirrors the engine's, not read from it: check it live.
const BULLET = '⏺ '

const GUIDANCE = `# Work in progress

The person keeps a work-in-progress (WIP) list in a side pane, shared by all their Claude Code sessions. When a piece of work ends and leaves defects, issues, follow-up tasks or decisions only the person can make, record each with mcp__wip__add as well as mentioning it in your reply; do the same when you reach a choice that is theirs to make. Do not record what you are about to do in this same turn.

The person reads an item later, away from this conversation, and may act on it from another session. Write its detail to stand alone: what you observed, where (file and line), why it matters. A decision carries its options with their trade-offs and your recommendation.

When you start work on an item that is already on the WIP list, call mcp__wip__update with status "in_progress", so the pane shows it is being worked on. When you fix or settle an item, call mcp__wip__update with status "done" and a one-line resolution. When you stop work on an item without finishing it, set its status back to "open" with a note saying what is left. Several items changing at once go in one mcp__wip__update call, as \`items\`, not one call per item.`

const rev = atom({ plugin: 'wip', key: 'rev' } as const, 0)
const counted = atom({ plugin: 'wip', key: 'counts' } as const, {
  open: 0,
  working: 0,
  recent: 0,
  decisions: 0,
})
const view = atom({ plugin: 'wip', key: 'view' } as const, {
  selected: null,
  scope: 'project',
  showClosed: false,
  collapsed: [],
})

// The store key under which the folded sections are kept across sessions.
const COLLAPSED = 'collapsed'

// The categories among `raw`, each once, in their fixed order.
const toCategories = (raw: unknown): WipCategory[] =>
  CATEGORIES.filter(
    category => Array.isArray(raw) && raw.includes(category),
  )

// Folds a section of the list to its heading, or unfolds it, and remembers
// the choice past the session. The view a session holds may be one an earlier
// version of this code wrote, which a reload keeps whole: the list of folded
// sections is read through `toCategories`, never trusted to be there.
const collapse = async (
  $: EngineInterface,
  category: WipCategory,
): Promise<void> => {
  const held = await update($, view, one => {
    const collapsed = toCategories(one.collapsed)

    return {
      ...one,
      collapsed: collapsed.includes(category)
        ? collapsed.filter(other => other !== category)
        : toCategories([...collapsed, category]),
    }
  })

  try {
    await $.store.set(COLLAPSED, held.collapsed)
  } catch (error) {
    $.ui.log(`wip: could not remember the folded sections: ${reason(error)}`, {
      to: 'debug',
    })
  }
}
const project = atom({ plugin: 'wip', key: 'project' } as const, '')
const fresh = atom({ plugin: 'wip', key: 'fresh' } as const, [])
const aged = atom({ plugin: 'wip', key: 'aged' } as const, {})
const ids = atom({ plugin: 'wip', key: 'ids' } as const, [])

// File name to the change record last read from it; `stamp` is the listing's
// time and size, '' for a file this session just wrote.
const records = new Map<string, { stamp: string; change: WipChange }>()
// The files that hold no record, by name, each with the stamp it had when read:
// not read again until it changes.
const unreadable = new Map<string, string>()
// The files the last listing named whose read failed, as while another process
// holds one locked: read again on every listing until one succeeds.
let unread: ReadonlySet<string> = new Set()
// The files that hold no record already said to in the log.
const reported = new Set<string>()
// Files a write left behind under its temporary name, old enough to remove.
let leftovers: string[] = []
// Whether the state is behind the records: a change was made, or a publish
// failed, since the last publish that finished.
let isBehind = false
// The items as `records` fold, kept until a record is read, written or
// dropped: a poll that finds nothing changed folds nothing.
let folded: WipItem[] | undefined
// The ids of every item as of the last publish, read by the replies that
// link ids without a trip to the host; empty until the folder was first read.
let knownIds: ReadonlySet<string> = new Set()
// The folder's path once resolved; the environment does not change in-session.
let home = ''
let hasLoaded = false
let lastAt = 0
let polling: Timer | undefined
// Whether a poll is queued or running: one that comes due meanwhile is skipped,
// so polls never pile up in the queue ahead of a call.
let isPolling = false
// Whether a compaction is running: one at a time, beside the queues.
let isCompacting = false
// Set at session start until a band drawing says whether its surface docks a
// pane: the pane opens unasked only where it would sit beside the transcript.
let isOpening = false
// Listing polls in a row that found nothing new, and polls skipped since the
// last listing while idle.
let idle = 0
let skipped = 0
// When compaction may next run: after a refused removal, not before a wait.
let compactAfter = 0
// Files a removal this session ran reported gone: one that is listed again
// is not removed again, so a file the host holds on to costs no more commands.
const swept = new Set<string>()
// The archive's files, by name, each with the items it holds: read only while
// something asks for an archived item, and let go after.
const shelf = new Map<string, WipChange[]>()
// Whether the shelf held every archive file when last read.
let isShelfOpen = false
// Records already looked up in the archive for the item they change.
const sought = new Set<string>()
// The items this session recorded: never announced as another session's.
const minted = new Set<string>()

// Listings of the folder finished so far: a call that waited in line reads
// whether one finished meanwhile, and takes it as its own.
let listed = 0

// What a piece of work is told as its turn comes.
type Turn = {
  // A listing finished while the work waited: the records are level with
  // the folder as of after the work was asked for, so it need not list again.
  isListed: boolean
}

// The error a piece of work rejects with when its call was given up before
// its turn came. The hook's handler has answered by then; nothing reads it.
const abandoned = (): Error =>
  new Error('the call was given up before its turn came')

// A line of work run one piece at a time, in the order asked for, a piece that
// fails holding up none after it.
const line = () => {
  let last: Promise<unknown> = Promise.resolve()

  return <T,>(work: () => Promise<T>): Promise<T> => {
    const run = last.then(work, work)
    last = run.catch(() => undefined)

    return run
  }
}

// Three lines, so a slow folder holds up what must read it and nothing else.
// Reads of the folder; writes of records, each a new file, which need no
// listing to have finished; and writes of the state, which touch no file. A
// piece in the first or second may wait for one in the third, never the other
// way about, nor for one in its own.
//
// Across sessions nothing needs a lock: every write is a new file.
const inReading = line()
const inWriting = line()
const inPublishing = line()

// Reads the folder in its turn. A call whose dispatch the person interrupted
// has been answered already, so its work is not run: `signal` is the hook's
// `next.signal`.
const inTurn = <T,>(
  work: (turn: Turn) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> => {
  const before = listed

  return inReading(() =>
    signal?.aborted === true
      ? Promise.reject(abandoned())
      : work({ isListed: listed > before }),
  )
}

const clean = (text: unknown, limit: number): string =>
  typeof text === 'string'
    ? text
        .replace(/\r\n?/g, '\n')
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
        .trim()
        .slice(0, limit)
    : ''

const oneLine = (text: unknown, limit: number): string =>
  clean(text, limit * 2)
    .replace(/\s+/g, ' ')
    .slice(0, limit)

const record = (raw: unknown): Record<string, unknown> =>
  typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}

// A path with forward slashes and no trailing one, except a root: `/` and
// `C:/` keep theirs, as trimmed they would name nothing, or a drive alone.
const slash = (path: string): string => {
  const trimmed = path.replace(/\\/g, '/').replace(/\/+$/, '')

  return (trimmed === '' && path !== '') || /^[A-Za-z]:$/.test(trimmed)
    ? `${trimmed}/`
    : trimmed
}

// `under` beneath `base`, with one slash between them whether or not `base`
// ends in one.
const join = (base: string, under: string): string =>
  base.endsWith('/') ? `${base}${under}` : `${base}/${under}`

// A project root as items are compared by it. A path keeps its inner
// whitespace: `/work/my  app` and `/work/my app` are two projects.
const toPath = (path: string): string => slash(clean(path, 1000))

// The options `raw` gives that have a label, the first `most` of them. A
// record read from the folder is held to the limit; a draft is counted whole,
// and refused when over it.
const toOptions = (raw: unknown, most = OPTIONS_MAX): WipOption[] =>
  (Array.isArray(raw) ? raw : [])
    .map(one => {
      const fields = typeof one === 'string' ? { label: one } : record(one)

      return {
        label: oneLine(fields.label, 120),
        detail: clean(fields.detail, 1000),
      }
    })
    .filter(option => option.label !== '')
    .slice(0, most)

// The fields `raw` names, each held to its shape; one it leaves out, or names
// with a value of the wrong kind, is left out.
const toFields = (raw: Record<string, unknown>): Partial<WipFields> => {
  const set: Partial<WipFields> = {}
  const title = oneLine(raw.title, TITLE_MAX)
  const category = CATEGORIES.find(one => one === raw.category)
  const priority = PRIORITIES.find(one => one === raw.priority)
  const status = STATUSES.find(one => one === raw.status)

  if (title !== '') {
    set.title = title
  }

  if (category !== undefined) {
    set.category = category
  }

  if (priority !== undefined) {
    set.priority = priority
  }

  if (status !== undefined) {
    set.status = status
  }

  if (typeof raw.detail === 'string') {
    set.detail = clean(raw.detail, DETAIL_MAX)
  }

  if (Array.isArray(raw.options)) {
    set.options = toOptions(raw.options)
  }

  if (typeof raw.recommendation === 'string') {
    set.recommendation = clean(raw.recommendation, RESOLUTION_MAX)
  }

  if (typeof raw.resolution === 'string') {
    set.resolution = clean(raw.resolution, RESOLUTION_MAX)
  }

  if (typeof raw.project === 'string') {
    set.project = toPath(raw.project)
  }

  return set
}

// What one update asks, as `raw` gives it: the item's id, the fields to set
// and the note to append; or why the entry is skipped, said with its id
// where it has one. The note and the title are refused over their limits,
// never cut.
const toEdit = (raw: Record<string, unknown>): Edit | { skipped: string } => {
  const id = oneLine(raw.id, 12)

  if (id === '') {
    return { skipped: 'an entry with no id' }
  }

  if (typeof raw.note === 'string' && raw.note.length > NOTE_MAX) {
    return {
      skipped: `${id}: its note is ${raw.note.length} characters and the limit is ${NOTE_MAX}`,
    }
  }

  const title = oneLine(raw.title, Infinity)

  if (title.length > TITLE_MAX) {
    return {
      skipped: `${id}: its title is ${title.length} characters and the limit is ${TITLE_MAX}`,
    }
  }

  const note = clean(raw.note, NOTE_MAX)
  const resolution = clean(raw.resolution, RESOLUTION_MAX)
  const set = toFields({
    title: raw.title,
    status: raw.status,
    priority: raw.priority,
    category: raw.category,
    ...(resolution === '' ? {} : { resolution }),
  })

  if (note === '' && Object.keys(set).length === 0) {
    return {
      skipped: `${id}: nothing to change; give a status, priority, category, title, resolution or note`,
    }
  }

  return { id, set, note }
}

const ID = /^[a-z0-9]{4,12}$/

// A time as this mod writes one: milliseconds since 1970, a number. Null, '',
// [] or true would convert to 0 or 1, and sort before every real record.
const isTime = (at: unknown): at is number =>
  typeof at === 'number' && Number.isFinite(at) && at > 0

const toChange = (raw: unknown): WipChange | undefined => {
  const fields = record(raw)
  const id = typeof fields.id === 'string' && ID.test(fields.id) ? fields.id : ''
  // The first version of this mod kept an item as one whole file, `<id>.json`,
  // rewritten on every change. Such a file reads as one record that sets every
  // field, as of its last rewrite (its creation when the rewrite has no good
  // time); changes made since are records beside it.
  const isWhole = fields.set === undefined && typeof fields.title === 'string'
  const at = (
    isWhole ? [fields.updatedAt, fields.createdAt] : [fields.at]
  ).find(isTime)

  if (id === '' || at === undefined) {
    return undefined
  }

  const change: WipChange = {
    id,
    at,
    sessionId: oneLine(fields.sessionId, 100),
    set: toFields(isWhole ? fields : record(fields.set)),
    note: isWhole ? '' : clean(fields.note, NOTE_MAX),
  }

  // A record that compacts the item replaces files of the item's own alone.
  if (Array.isArray(fields.folds)) {
    change.folds = fields.folds.filter(
      (name): name is string =>
        typeof name === 'string' &&
        name.startsWith(`${id}.`) &&
        RECORD_NAME.test(name),
    )
    change.notes = (Array.isArray(fields.notes) ? fields.notes : [])
      .map(record)
      .filter(note => isTime(note.at) && typeof note.text === 'string')
      .map(note => ({ at: note.at as number, text: clean(note.text, NOTE_MAX) }))
      .filter(note => note.text !== '')

    if (isTime(fields.createdAt)) {
      change.createdAt = fields.createdAt
    }
  }

  if (fields.isRelease === true) {
    change.isRelease = true
  }

  return change
}

// A record file's name: `<id>.<time>.<token>.json`, or the first version's
// `<id>.json`.
const RECORD_NAME = /^[a-z0-9]{4,12}(?:\.[a-z0-9]+\.[a-z0-9]+)?\.json$/

// The fields a compacting record sets: every one, as the item stands.
const fieldsOf = (item: WipItem): WipFields => ({
  title: item.title,
  category: item.category,
  priority: item.priority,
  status: item.status,
  detail: item.detail,
  options: item.options,
  recommendation: item.recommendation,
  resolution: item.resolution,
  project: item.project,
})

// Every item, each the fold of its records in `at` order. Records set only
// the fields they name, so a note from one session and a status from another
// both stand, whichever was written first. Folded once per change to
// `records`; the callers never alter what they are given.
const fold = (): WipItem[] => {
  folded ??= foldAll()

  return folded
}

// An item as it stands before any record of it applies.
const blankOf = (change: WipChange): WipItem => ({
  id: change.id,
  title: '',
  category: 'task',
  priority: 'medium',
  status: 'open',
  detail: '',
  options: [],
  recommendation: '',
  resolution: '',
  notes: [],
  project: '',
  sessionId: change.sessionId,
  createdAt: change.at,
  updatedAt: change.at,
  workingSince: 0,
  workingIn: '',
})

// The record that holds a closed item whole, in place of the files `folds`.
const wholeOf = (item: WipItem, folds: string[]): WipChange => ({
  id: item.id,
  at: item.updatedAt,
  sessionId: item.sessionId,
  set: fieldsOf(item),
  note: '',
  notes: item.notes,
  createdAt: item.createdAt,
  folds,
})

// The archived items by id, the latest copy of each: one reopened and closed
// again is archived again, and two sessions may archive the same item.
const shelved = (
  from: ReadonlyMap<string, WipChange[]> = shelf,
): Map<string, WipChange> => {
  const latest = new Map<string, WipChange>()

  for (const entry of [...from.values()].flat()) {
    if (entry.at >= (latest.get(entry.id)?.at ?? 0)) {
      latest.set(entry.id, entry)
    }
  }

  return latest
}

// The items of the folder, and of the archive those read from it that the
// folder does not have.
const everything = (kept = shelved()): WipItem[] => {
  const all = fold()

  if (kept.size === 0) {
    return all
  }

  const live = new Set(all.map(one => one.id))

  return [
    ...all,
    ...[...kept.values()]
      .filter(entry => !live.has(entry.id))
      .map(entry => ({
        ...blankOf(entry),
        ...entry.set,
        notes: entry.notes ?? [],
        createdAt: entry.createdAt ?? entry.at,
      })),
  ]
}

const foldAll = (): WipItem[] => {
  // A file a compacting record replaces applies no more, though it is still
  // listed: a session that sees both folds the item once. At one time the
  // compacting record goes first, so a change made at that moment by a
  // session that did not see it folds after it.
  const replaced = new Set<string>()

  for (const { change } of records.values()) {
    for (const name of change.folds ?? []) {
      replaced.add(name)
    }
  }

  const rank = (change: WipChange) => (change.folds === undefined ? 1 : 0)
  const ordered = [...records.entries()]
    .filter(([name]) => !replaced.has(name))
    .sort(
      ([nameA, a], [nameB, b]) =>
        a.change.at - b.change.at ||
        rank(a.change) - rank(b.change) ||
        (nameA < nameB ? -1 : 1),
    )
  const byId = new Map<string, WipItem>()

  for (const [, { change }] of ordered) {
    const found: WipItem = byId.get(change.id) ?? blankOf(change)

    // A release ends the claim of the session that wrote it, never another's.
    if (
      change.isRelease === true &&
      (found.status !== 'in_progress' || found.workingIn !== change.sessionId)
    ) {
      continue
    }

    // A compacting record carries the notes and the first time whole, in
    // place of what the files it replaced built up.
    const held: WipItem =
      change.folds === undefined
        ? found
        : {
            ...found,
            notes: change.notes ?? found.notes,
            createdAt: change.createdAt ?? found.createdAt,
          }
    // A record that names the status in progress claims the item, the later
    // claim winning; one that leaves the status out leaves the claim held.
    const isWorking = (change.set.status ?? held.status) === 'in_progress'
    const isClaim = change.set.status === 'in_progress'

    byId.set(change.id, {
      ...held,
      ...change.set,
      notes:
        change.note === ''
          ? held.notes
          : [...held.notes, { at: change.at, text: change.note }],
      updatedAt: change.at,
      workingSince: !isWorking ? 0 : isClaim ? change.at : held.workingSince,
      workingIn: !isWorking ? '' : isClaim ? change.sessionId : held.workingIn,
    })
  }

  return [...byId.values()].filter(item => item.title !== '')
}

// A project's name: the last part of its path, or the root itself for a
// session rooted at one, `/` or `C:/`.
const nameOf = (path: string): string => {
  const parts = path.split('/').filter(part => part !== '')

  return parts.length <= 1 && path.endsWith('/')
    ? path
    : (parts.at(-1) ?? path)
}

const isOpen = (item: WipItem): boolean =>
  item.status === 'open' || item.status === 'in_progress'

// Working outranks new: an item in progress is never also marked new.
const isFresh = (item: WipItem, now: number): boolean =>
  item.status === 'open' && now - item.createdAt < FRESH_MS

// How many whole days an item has been in progress, 0 under one day. A claim
// that old may be one a session left behind when it crashed.
const daysHeld = (item: WipItem, now: number): number =>
  item.status === 'in_progress' && item.workingSince > 0
    ? Math.max(0, Math.floor((now - item.workingSince) / DAY_MS))
    : 0

const days = (count: number): string =>
  `${count} ${count === 1 ? 'day' : 'days'}`

const fit = (text: string, width: number): string =>
  text.length > width ? `${text.slice(0, Math.max(1, width - 1))}…` : text

const day = (at: number): string =>
  at > 0 ? new Date(at).toISOString().slice(0, 10) : ''

const byUrgency = (a: WipItem, b: WipItem): number =>
  Number(isOpen(b)) - Number(isOpen(a)) ||
  PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) ||
  b.updatedAt - a.updatedAt

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

const token = (length: number): string =>
  [...crypto.getRandomValues(new Uint8Array(length))]
    .map(byte => ALPHABET.charAt(byte % ALPHABET.length))
    .join('')

// A code block open at some line: the run of ` or ~ that opened it, and the
// line a piece cut inside it opens it again with, '' when it cannot.
type Fence = { mark: string; reopen: string }

// The most a piece repeats of a block's opening line. A longer info string is
// cut short when repeated, and a block whose run alone is longer is cut with
// no fence lines added, so a piece is at most CHUNK + 402 characters.
const FENCE_MAX = 200

// The block open after `line`, given the one open before it, by CommonMark's
// rule: a run of three or more ` or ~ opens a block (a ` run only with no `
// after it); only a run of the same character, at least as long, with nothing
// after it but whitespace, closes it. Any indent is taken, as a fence inside a
// list item has.
const fenceAfter = (line: string, open?: Fence): Fence | undefined => {
  const [, run = '', rest = ''] = /^\s*(`{3,}|~{3,})(.*)$/.exec(line) ?? []

  if (open !== undefined) {
    return run.startsWith(open.mark) && rest.trim() === '' ? undefined : open
  }

  if (run === '' || (run.startsWith('`') && rest.includes('`'))) {
    return undefined
  }

  return {
    mark: run,
    reopen:
      run.length > FENCE_MAX
        ? ''
        : `${run}${rest}`.trim().slice(0, FENCE_MAX).trimEnd(),
  }
}

// `text` whole, in pieces a Markdown element can draw: cut at the last blank
// line outside a code block, or else before a block's opening line, or else
// between lines. A cut inside a block closes it, and the next piece opens it
// again, so each piece draws its code as code.
const chunks = (text: string, limit = CHUNK): string[] => {
  const parts: string[] = []
  let current = ''
  let safe = 0
  // Where in `current` its last line starts when that line opens a block.
  let opening = -1
  let fence: Fence | undefined
  // A block's opening line alone is no piece: the line after it joins it,
  // though the two come to more than the limit.
  const isBare = () => opening === 0 && current.length <= FENCE_MAX + 1
  const cut = (upTo: number) => {
    parts.push(current.slice(0, upTo).trimEnd())
    current = current.slice(upTo)
    opening -= upTo
    safe = 0
  }
  // Ends the piece between lines, closing the block `open` when there is one
  // to open again.
  const between = (open?: Fence) => {
    if (open === undefined || open.reopen === '') {
      cut(current.length)

      return
    }

    parts.push(`${current.trimEnd()}\n${open.mark}`)
    current = `${open.reopen}\n`
    opening = 0
    safe = 0
  }
  const end = (open?: Fence) => {
    if (safe > 0) {
      cut(safe)
    } else if (opening > 0) {
      cut(opening)
    } else {
      between(open)
    }
  }

  for (const whole of text.split('\n')) {
    const before = fence
    fence = fenceAfter(whole, fence)

    for (let from = 0; from === 0 || from < whole.length; from += limit) {
      const line = whole.slice(from, from + limit)
      // Before a line, the block open before it; within a line too long for
      // one piece, the one open after it.
      const open = from === 0 ? before : fence

      // Twice: what is left after the cut at a blank line can still be too
      // long.
      if (current.length + line.length > limit && !isBare()) {
        end(open)
      }

      if (current.length + line.length > limit && !isBare()) {
        end(open)
      }

      opening =
        from === 0 && before === undefined && fence !== undefined
          ? current.length
          : -1
      current += `${line}\n`
    }

    if (fence === undefined && whole.trim() === '') {
      safe = current.length
    }
  }

  parts.push(current.trimEnd())

  return parts.filter(part => part.trim() !== '')
}

// The runs of 4 to 12 of an id's characters standing alone in a text: what
// may name an item. Most words of prose are one.
const CANDIDATES = /(?<![a-z0-9])[a-z0-9]{4,12}(?![a-z0-9])/g

// Whether `text` names an item of `known` anywhere, code included: a cheap
// first look that spares a block naming none, which most are, the state read
// that would subscribe it to every change of the ids, and the scan.
const names = (text: string, known: ReadonlySet<string>): boolean => {
  for (const [run] of text.matchAll(CANDIDATES)) {
    if (known.has(run)) {
      return true
    }
  }

  return false
}

// What a line's scan steps over whole, and the ids it may link: an inline code
// span (its opening run not part of a longer one), a link or image already
// written (one level of brackets in its text and parentheses in its target),
// an autolink, a bare address, then a candidate id (group 2). No letter, digit,
// `_` or `-` touches the id, nor a `/`, `.`, `@`, `#` or `:` with a letter or
// digit beyond it, as in a path, a file name, a host or an address.
const SPANS =
  /(?<!`)(`+)(?!`)[^\n]*?(?<!`)\1(?!`)|!?\[(?:[^[\]\n]|\[[^[\]\n]*\])*\]\([^()\n]*(?:\([^()\n]*\)[^()\n]*)*\)|<[A-Za-z][A-Za-z0-9+.-]*:[^<>\s]*>|[A-Za-z][A-Za-z0-9+.-]*:\/\/\S+|\bwww\.\S+|(?<![A-Za-z0-9_-])(?<![A-Za-z0-9][/.@#:])([a-z0-9]{4,12})(?![A-Za-z0-9_-]|[/.@#:][A-Za-z0-9])/g

const hrefOf = (id: string): string => `${HREF_BASE}#${id}`

// The id a link this mod drew points at, '' for any other link.
const idOfHref = (href: string): string => {
  const id = href.startsWith(`${HREF_BASE}#`)
    ? href.slice(HREF_BASE.length + 1)
    : ''

  return ID.test(id) ? id : ''
}

// `text` with each id of `known` written as a link to its item, and the links'
// targets, at most LINKS_MAX of them: one Markdown's worth, as each piece of a
// reply is linked on its own. Code, in a block or a span, and links already
// written are left as they are.
const linkIds = (
  text: string,
  known: ReadonlySet<string>,
): { text: string; hrefs: string[] } => {
  const hrefs = new Set<string>()
  let fence: Fence | undefined
  const lines = text.split('\n').map(line => {
    const before = fence
    fence = fenceAfter(line, fence)

    // A block's opening and closing lines are its own too.
    if (before !== undefined || fence !== undefined) {
      return line
    }

    return line.replace(
      SPANS,
      (whole: string, _run: string | undefined, id: string | undefined) => {
        if (id === undefined || !known.has(id)) {
          return whole
        }

        const href = hrefOf(id)

        if (!hrefs.has(href) && hrefs.size >= LINKS_MAX) {
          return whole
        }

        hrefs.add(href)

        return `[${id}](${href})`
      },
    )
  })

  return { text: lines.join('\n'), hrefs: [...hrefs] }
}

// `text` cut into pieces first and each piece linked, so no link straddles a
// cut. A piece its links push past what a Markdown draws is cut again, finer.
const linkedPieces = (
  text: string,
  known: ReadonlySet<string>,
  limit = CHUNK,
): { text: string; hrefs: string[] }[] =>
  chunks(text, limit).flatMap(part => {
    const linked = linkIds(part, known)

    return linked.text.length > MARKDOWN_MAX && limit > CHUNK / 8
      ? linkedPieces(part, known, Math.floor(limit / 2))
      : [linked]
  })

// The first of these that is set and not empty holds the WIP list. With none,
// there is no WIP list: a guess, such as `/.claude`, would be a folder no other
// session reads.
const folder = async ($: EngineInterface): Promise<string> => {
  if (home !== '') {
    return home
  }

  const places = [
    [await $.env.get('CLAUDE_CONFIG_DIR'), 'wip/items'],
    [await $.env.get('USERPROFILE'), '.claude/wip/items'],
    [await $.env.get('HOME'), '.claude/wip/items'],
  ] as const

  for (const [base, under] of places) {
    if (base !== undefined && base !== '') {
      home = join(slash(base), under)

      return home
    }
  }

  throw new Error(
    'no home directory was found: CLAUDE_CONFIG_DIR, USERPROFILE and HOME are all unset or empty',
  )
}

// The folder the records were kept in while the plugin was called `backlog`,
// beside the one `folder` names.
const legacyOf = (dir: string): string =>
  `${dir.slice(0, -'wip/items'.length)}backlog/items`

// What went wrong, without the `Error:` its text starts with.
const reason = (error: unknown): string =>
  String(error).replace(/^\w*Error: /, '')

// What a hook refused `$.<call>` with, without the engine's lead naming who
// called what.
const why = (error: unknown, call: string): string => {
  const text = reason(error)
  const lead = `$.${call}: `
  const at = text.lastIndexOf(lead)

  return at < 0 ? text : text.slice(at + lead.length)
}

// Answers a tool call whose hook failed, the folder unreadable or unwritable.
// Left skipped, the hook would have the engine fail the call as having no
// implementation, which tells Claude nothing.
const refuse = (
  _: unknown,
  __: unknown,
  next: { error: { kind: 'throw' | 'timeout'; message?: string } },
) => {
  const said = reason(next.error.message ?? 'it did not answer in time')
  // Out of time, a write may have been under way.
  const isUnsure = next.error.kind === 'timeout' || said.includes(LATE_WRITE)

  return {
    deny: `The WIP list could not be read or written: ${said}. ${isUnsure ? 'It may or may not have been recorded: check with mcp__wip__list before sending it again.' : 'Nothing was recorded or changed.'}`,
  }
}

// The record a file holds, undefined when its text is not one. Rejects when
// the file cannot be read, which says nothing of what it holds.
const load = async (
  $: EngineInterface,
  path: string,
): Promise<WipChange | undefined> => {
  const text = await $.fs.read(path)

  try {
    return toChange(JSON.parse(text))
  } catch {
    return undefined
  }
}

// Keeps the session's project root in state level with the host, and says
// whether it changed. Read each time, not once at session.start: a session that
// is resumed gets its state after that hook ran, so a root written there is
// gone, and `/cd` or a worktree move changes the root.
const place = async ($: EngineInterface): Promise<boolean> => {
  const root = toPath(await $.session.root())

  if ((await read($, project)) === root) {
    return false
  }

  await update($, project, () => root)

  return true
}

// The ids of the items new as of `now`, in a stable order.
const freshOf = (all: WipItem[], now: number): string[] =>
  all
    .filter(one => isFresh(one, now))
    .map(one => one.id)
    .sort()

// Whether the host already holds `marked` as the new items. Compared with the
// host, not a copy here: a resumed session loses what it wrote while starting.
const isFreshLevel = async (
  $: EngineInterface,
  marked: string[],
): Promise<boolean> => (await read($, fresh)).join(' ') === marked.join(' ')

// How many whole days each item in progress has been so, by id in a stable
// order; an item under one day has no entry.
const agedOf = (all: WipItem[], now: number): Record<string, number> =>
  Object.fromEntries(
    all
      .map(one => [one.id, daysHeld(one, now)] as const)
      .filter(([, claimed]) => claimed > 0)
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  )

// Whether the host already holds `ages`, compared with the host as the new
// items are.
const isAgedLevel = async (
  $: EngineInterface,
  ages: Record<string, number>,
): Promise<boolean> =>
  JSON.stringify(await read($, aged)) === JSON.stringify(ages)

// How many of `open` there are, and of them in progress, new and to decide.
const tally = (open: WipItem[], freshIds: readonly string[]): WipCounts => ({
  open: open.length,
  working: open.filter(one => one.status === 'in_progress').length,
  recent: open.filter(one => freshIds.includes(one.id)).length,
  decisions: open.filter(one => one.category === 'decision').length,
})

// The counts as one line, `4 open, 1 in progress, 2 new, 1 to decide`; with
// `isMarked`, the in progress and new parts led by their marks.
const spell = (counts: WipCounts, isMarked: boolean): string =>
  [
    `${counts.open} open`,
    counts.working > 0
      ? `${isMarked ? `${WORKING.mark} ` : ''}${counts.working} in progress`
      : '',
    counts.recent > 0
      ? `${isMarked ? `${FRESH.mark} ` : ''}${counts.recent} new`
      : '',
    counts.decisions > 0 ? `${counts.decisions} to decide` : '',
  ]
    .filter(part => part !== '')
    .join(', ')

// The counts as the pane's header and the band draw them: `spell` with its
// marks, each mark in its colour.
const drawCounts = (Text: ElementConstructor<TextProps>, counts: WipCounts) => [
  `${counts.open} open`,
  counts.working > 0 && ', ',
  counts.working > 0 && <Text color={WORKING.color}>{WORKING.mark}</Text>,
  counts.working > 0 && ` ${counts.working} in progress`,
  counts.recent > 0 && ', ',
  counts.recent > 0 && <Text color={FRESH.color}>{FRESH.mark}</Text>,
  counts.recent > 0 && ` ${counts.recent} new`,
  counts.decisions > 0 && `, ${counts.decisions} to decide`,
]

// Sets the status line: this project's counts while a surface the session
// draws on has no band to show them, and nothing while every one has, or
// nothing is open. The surfaces are read each time, not once at session.start:
// a phone or an editor attaches to a terminal session, and leaves it. While
// one is attached the terminal shows the counts twice, in its band and here.
const flag = async ($: EngineInterface): Promise<void> => {
  const counts = await read($, counted)
  const surfaces = await $.session.surfaces()
  const isBanded =
    surfaces.length > 0 && surfaces.every(one => BANDED.includes(one))

  // The engine leads the line with the plugin's name.
  $.ui.status(counts.open === 0 || isBanded ? undefined : spell(counts, false))
}

// Brings the state level with `records`, and resolves the items. In a line of
// its own, so of two asked for at once the later writes the later items. Never
// rejects: the records stand whatever becomes of the state, which the next
// poll then brings level.
const publish = ($: EngineInterface): Promise<WipItem[]> =>
  inPublishing(async () => {
    isBehind = false

    try {
      return await publishNow($)
    } catch (error) {
      isBehind = true
      $.ui.log(`wip: could not bring the pane level: ${reason(error)}`, {
        to: 'debug',
      })

      return fold()
    }
  })

const publishNow = async ($: EngineInterface): Promise<WipItem[]> => {
  const all = fold()
  const now = await $.clock.now()

  // Written only when an id appears or leaves, so a change to an item does
  // not redraw every reply that links ids.
  const every = all.map(one => one.id).sort()
  knownIds = new Set(every)

  if ((await read($, ids)).join(' ') !== every.join(' ')) {
    await update($, ids, () => every)
  }

  const marked = freshOf(all, now)

  if (!(await isFreshLevel($, marked))) {
    await update($, fresh, () => marked)
  }

  const ages = agedOf(all, now)

  if (!(await isAgedLevel($, ages))) {
    await update($, aged, () => ages)
  }

  const here = await read($, project)
  const counts = tally(
    all.filter(one => isOpen(one) && one.project === here),
    marked,
  )

  if (JSON.stringify(await read($, counted)) !== JSON.stringify(counts)) {
    await update($, counted, () => counts)
  }

  await update($, rev, held => held + 1)
  await flag($)

  return all
}

// Waits for `work` up to `most` milliseconds, and says whether it finished in
// time. Rejects as `work` does, when it does in time; late, it goes on
// unwatched.
const inTime = async (
  $: EngineInterface,
  work: Promise<unknown>,
  most = SYNC_WAIT_MS,
): Promise<boolean> => {
  const stop = new AbortController()
  const done = work.then(() => true)
  // A host that refuses the timer leaves the wait without a limit.
  const late = $.clock.sleep(most, { signal: stop.signal }).then(
    () => false,
    () => done,
  )

  try {
    return await Promise.race([done, late])
  } finally {
    stop.abort()
  }
}

const writeRecord = async (
  $: EngineInterface,
  name: string,
  change: WipChange,
): Promise<void> => {
  const path = `${await folder($)}/${name}`
  await writeWhole($, path, `${path}${TEMP}`, toText(change))
}

// Writes a file whole or not at all: under `temp`, a name no session reads,
// then renamed.
const writeWhole = async (
  $: EngineInterface,
  path: string,
  temp: string,
  text: string,
): Promise<void> => {
  await $.fs.write(temp, text)

  for (let tries = 1; ; tries += 1) {
    try {
      await $.fs.rename(temp, path)

      return
    } catch (error) {
      // One that failed as it answered may have moved the file all the same.
      if (await $.fs.exists(path)) {
        return
      }

      if (tries >= RENAME_TRIES) {
        throw error
      }
    }

    await $.clock.sleep(RENAME_WAIT_MS)
  }
}

const toText = (change: WipChange): string =>
  `${JSON.stringify(change, null, 2)}\n`

// Takes a record this session wrote as read; the next listing reads it back.
const hold = (name: string, change: WipChange): void => {
  records.set(name, { stamp: '', change })
  folded = undefined
  isBehind = true
  idle = 0
}

// Gives back every item `sessionId` has in progress, as it ends: from memory,
// with no listing and no wait in line, all at once, as the engine gives every
// session.end hook a second and a half between them. Each is written in one
// call, not two: one cut short is no record, and the claim stands as it would
// have. An item another session took up unseen keeps that claim (`isRelease`).
const release = async (
  $: EngineInterface,
  sessionId: string,
): Promise<void> => {
  const mine = fold().filter(
    one => one.status === 'in_progress' && one.workingIn === sessionId,
  )

  if (mine.length === 0) {
    return
  }

  const dir = await folder($)
  const now = await $.clock.now()
  await Promise.allSettled(
    mine.map(one => {
      const at = Math.max(now, lastAt + 1, one.updatedAt + 1)
      lastAt = at
      const name = `${one.id}.${at.toString(36)}.${token(8)}.json`
      const change: WipChange = {
        id: one.id,
        at,
        sessionId,
        set: { status: 'open' },
        note: RELEASED,
        isRelease: true,
      }

      return $.fs
        .write(`${dir}/${name}`, toText(change))
        .then(() => hold(name, change))
    }),
  )
  await publish($)
}

// Writes one change as a file of its own. Its name carries 8 random
// characters, so no session's write lands on another's, and its time is past
// every record of the item this session has read, so it folds after them.
const append = async (
  $: EngineInterface,
  id: string,
  set: Partial<WipFields>,
  note = '',
): Promise<void> => {
  const seen = [...records.values()]
    .filter(held => held.change.id === id)
    .map(held => held.change.at + 1)
  const at = Math.max(await $.clock.now(), lastAt + 1, ...seen)
  lastAt = at

  const name = `${id}.${at.toString(36)}.${token(8)}.json`
  const change: WipChange = {
    id,
    at,
    sessionId: await $.session.id(),
    set,
    note,
  }
  // One that lands after it was given up is a record like any other.
  const writing = writeRecord($, name, change).then(() => hold(name, change))

  if (!(await inTime($, writing, WRITE_WAIT_MS))) {
    throw new Error(LATE_WRITE)
  }
}

// The folder's entries, none when it is not there yet.
const entriesOf = async ($: EngineInterface, dir: string) =>
  (await $.fs.exists(dir)) ? await $.fs.list(dir) : []

// Whether `found` is the record this session wrote and holds as `held`, each
// taken as a read takes it.
const isReadBack = (
  held: { stamp: string; change: WipChange } | undefined,
  found: WipChange,
): boolean =>
  held !== undefined &&
  held.stamp === '' &&
  JSON.stringify(toChange(JSON.parse(JSON.stringify(held.change)))) ===
    JSON.stringify(found)

// Brings `records` level with the folder, which every session writes to, and
// the state level with `records`; resolves whether anything changed. Without
// `isListing` the folder is taken as unchanged and the checks that read no
// file run alone. Runs inside the queue.
const level = async (
  $: EngineInterface,
  isListing = true,
): Promise<boolean> => {
  const dir = await folder($)
  // Records written while the listing runs are not in it, and are not gone.
  const known = [...records.keys()]
  let entries: Awaited<ReturnType<typeof entriesOf>> = []

  if (isListing) {
    const listing = entriesOf($, dir)

    if (!(await inTime($, listing, HUNG_MS))) {
      throw new Error('the folder had not been listed after thirty seconds')
    }

    entries = await listing
  }

  const names = new Set<string>()
  const failed = new Set<string>()
  const before = new Set(fold().map(one => one.id))
  const wasLoaded = hasLoaded
  let hasChanged = !wasLoaded || isBehind

  const changed: { name: string; stamp: string }[] = []
  const lost: string[] = []

  if (isListing) {
    const now = await $.clock.now()
    leftovers = entries
      .filter(
        entry =>
          entry.kind === 'file' &&
          entry.name.endsWith(TEMP) &&
          RECORD_NAME.test(entry.name.slice(0, -TEMP.length)) &&
          now - entry.mtimeMs > TEMP_AFTER_MS,
      )
      .map(entry => entry.name)
  }

  for (const entry of entries) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.json')) {
      continue
    }

    names.add(entry.name)
    const stamp = `${entry.mtimeMs}:${entry.size}`

    if (
      records.get(entry.name)?.stamp !== stamp &&
      unreadable.get(entry.name) !== stamp
    ) {
      changed.push({ name: entry.name, stamp })
    } else if (unreadable.has(entry.name) && !reported.has(entry.name)) {
      // Still no record a listing later, so not one being written.
      reported.add(entry.name)
      lost.push(entry.name)
    }
  }

  if (lost.length > 0) {
    $.ui.log(
      `wip: ${lost.length} ${lost.length === 1 ? 'file' : 'files'} in ${dir} ${lost.length === 1 ? 'is' : 'are'} empty or not a record, and passed over: ${lost.slice(0, 5).join(', ')}${lost.length > 5 ? ', …' : ''}`,
    )
  }

  for (let from = 0; from < changed.length; from += READ_MAX) {
    const batch = changed.slice(from, from + READ_MAX)
    // What each read came to; one that failed, or hangs, has no entry.
    const found = new Map<string, { change: WipChange | undefined }>()
    await inTime(
      $,
      Promise.all(
        batch.map(({ name }) =>
          load($, `${dir}/${name}`).then(
            change => {
              found.set(name, { change })
            },
            () => undefined,
          ),
        ),
      ),
      HUNG_MS,
    )

    for (const { name, stamp } of batch) {
      const one = found.get(name)

      if (one === undefined) {
        failed.add(name)
      } else if (one.change === undefined) {
        // Half-written, or not a record: read again once the file changes.
        unreadable.set(name, stamp)

        if (records.delete(name)) {
          folded = undefined
          hasChanged = true
        }
      } else if (isReadBack(records.get(name), one.change)) {
        // This session's own record, already folded and published.
        records.set(name, { stamp, change: one.change })
      } else {
        unreadable.delete(name)
        records.set(name, { stamp, change: one.change })
        folded = undefined
        hasChanged = true
      }
    }
  }

  for (const name of known) {
    if (isListing && !names.has(name) && records.delete(name)) {
      folded = undefined
      hasChanged = true
    }
  }

  if (isListing) {
    for (const name of [...unreadable.keys()]) {
      if (!names.has(name)) {
        unreadable.delete(name)
      }
    }

    unread = failed
    listed += 1
  }

  if (await place($)) {
    hasChanged = true
  }

  // The host holds the items for the session. A resumed session starts with
  // none, though the records here are level with the folder. The ids, one per
  // item, are the cheap value to count.
  if (!hasChanged && (await read($, ids)).length !== before.size) {
    hasChanged = true
  }

  // An item stops being new with no record written: its mark, and the counts,
  // go on the first poll past its ten minutes. A claim's age moves the same
  // way, on the first poll past each whole day.
  if (!hasChanged) {
    const now = await $.clock.now()

    if (
      !(await isFreshLevel($, freshOf(fold(), now))) ||
      !(await isAgedLevel($, agedOf(fold(), now)))
    ) {
      hasChanged = true
    }
  }

  hasLoaded = true

  if (hasChanged) {
    const arrived = (await publish($)).filter(
      one => !before.has(one.id) && !minted.has(one.id),
    )
    const first = arrived[0]

    if (wasLoaded && first !== undefined) {
      $.ui.toast(
        arrived.length === 1
          ? `WIP: ${fit(first.title, 60)} (${nameOf(first.project)})`
          : `WIP: ${arrived.length} new items from other sessions`,
      )
    }
  }

  return hasChanged
}

// Brings the state level with the folder: lists it, unless a listing finished
// while the call waited its turn, and resolves whether one had.
const sync = ($: EngineInterface, signal?: AbortSignal): Promise<boolean> =>
  inTurn(async turn => {
    await level($, !turn.isListed)

    return turn.isListed
  }, signal)

// One poll: the folder listed, or while idle on every SLOW_EVERY-th poll
// alone, then the compaction. Runs in the reading line, the compaction beside
// it: what it writes and removes is as safe beside a read as another session's.
const poll = async ($: EngineInterface): Promise<void> => {
  skipped += 1
  const isListing = idle < IDLE_POLLS || skipped >= SLOW_EVERY

  if (isListing) {
    skipped = 0
  }

  const hasChanged = await level($, isListing)

  // Closed items are shown: a session that resumed so has not read the archive
  // yet, and an item that just left the folder may be in it.
  if (
    (!isShelfOpen || (isListing && hasChanged)) &&
    (await read($, view)).showClosed
  ) {
    void refreshShelf($)
  }

  if (isListing) {
    idle = hasChanged ? 0 : idle + 1

    if (!isCompacting) {
      isCompacting = true
      void compact($)
        .then(() => mend($))
        .then(() => stow($))
        .catch((error: unknown) => {
          $.ui.log(`wip: could not tidy the WIP folder: ${reason(error)}`, {
            to: 'debug',
          })
        })
        .finally(() => {
          isCompacting = false
        })
    }
  }
}

// Removes files of the folder by name. One another session removed first counts
// as removed; one that is still there after its removal fails the call.
const remove = (
  $: EngineInterface,
  dir: string,
  names: string[],
): Promise<void> =>
  erase($, dir, names, name => {
    records.delete(name)
    unreadable.delete(name)
    swept.add(name)
  })

// Removes files of `dir` by name, as `remove` says, and calls `gone` with each
// one it finds removed.
const erase = async (
  $: EngineInterface,
  dir: string,
  names: string[],
  gone: (name: string) => void,
): Promise<void> => {
  for (let from = 0; from < names.length; from += REMOVE_MAX) {
    const batch = names.slice(from, from + REMOVE_MAX)
    const left: string[] = []
    let why = ''

    await Promise.all(
      batch.map(async name => {
        const path = `${dir}/${name}`

        try {
          await $.fs.remove(path)
        } catch (error) {
          if (await $.fs.exists(path)) {
            left.push(name)
            why = oneLine(String(error), 200)

            return
          }
        }

        gone(name)
      }),
    )

    folded = undefined

    if (left.length > 0) {
      throw new Error(
        `${left.length} of ${batch.length} files are still there after the removal (${why})`,
      )
    }
  }
}

// Moves the records kept while the plugin was called `backlog` into the folder
// it reads now, and says how many it moved. A record is written once and never
// rewritten, so each is copied whole, and skipped when the folder already has
// a file of its name. The old files are removed once every copy is written: a
// session that stops part way leaves them for the next to move. Then the old
// folder, and the one above it, go if they are empty. Runs at each session
// start, so records a session of the earlier version writes later move too.
// Runs inside the queue, before the first listing.
const migrate = async ($: EngineInterface): Promise<number> => {
  // With no folder there is nothing to move to: the first listing says why.
  const dir = await folder($).catch(() => '')
  const old = legacyOf(dir)

  if (dir === '' || !(await $.fs.exists(old))) {
    return 0
  }

  const names = (await $.fs.list(old))
    .filter(entry => entry.kind === 'file' && entry.name.endsWith('.json'))
    .map(entry => entry.name)

  for (const name of names) {
    if (!(await $.fs.exists(`${dir}/${name}`))) {
      await $.fs.write(`${dir}/${name}`, await $.fs.read(`${old}/${name}`))
    }
  }

  await erase($, old, names, () => undefined)

  // Only an empty folder is removed, so one that holds anything else stays, and
  // its refusal is not an error.
  for (const path of [old, old.slice(0, -'/items'.length)]) {
    await $.fs.remove(path).catch(() => undefined)
  }

  return names.length
}

// Folds a closed item's records into one file and removes the rest: a few
// items a poll, each once it has rested an hour, so a session changing it
// meanwhile is unlikely, and a change it does make folds after the compacted
// record or stands in a file of its own. The compacted file is written first,
// and the files it replaces are removed on a later poll, once it was read back
// from the folder whole, so a session that sees it beside the files it replaces, or a removal that
// fails part way, reads the item as it was. Runs outside the lines, one at a
// time, so a removal that hangs holds up nothing.
const compact = async ($: EngineInterface): Promise<void> => {
  const now = await $.clock.now()

  if (!hasLoaded || now < compactAfter) {
    return
  }

  const byId = new Map<string, string[]>()
  const replaced = new Set<string>()
  // Those whose compacted file was read back from the folder.
  const spare = new Set<string>()

  for (const [name, { stamp, change }] of records) {
    byId.set(change.id, [...(byId.get(change.id) ?? []), name])

    for (const gone of change.folds ?? []) {
      replaced.add(gone)

      if (stamp !== '') {
        spare.add(gone)
      }
    }
  }

  const doomed: string[] = [...leftovers]
  let written = 0

  for (const item of fold()) {
    const names = byId.get(item.id) ?? []
    const live = names.filter(name => !replaced.has(name))
    // The files a compaction already wrote off and still stand: removed again
    // once, unless this session's removal already reported them gone.
    const stale = names.filter(
      name => spare.has(name) && !swept.has(name),
    )

    if (
      isOpen(item) ||
      now - item.updatedAt < COMPACT_AFTER_MS ||
      [...unreadable.keys(), ...unread].some(name =>
        name.startsWith(`${item.id}.`),
      )
    ) {
      continue
    }

    if (live.length <= 1) {
      doomed.push(...stale)
      continue
    }

    if (written >= COMPACT_MAX) {
      continue
    }

    const name = `${item.id}.${item.updatedAt.toString(36)}.${token(8)}.json`
    const change = wholeOf(item, names)

    try {
      await writeRecord($, name, change)
    } catch (error) {
      // The folder is not taking writes: nothing more this poll.
      $.ui.log(`wip: could not compact ${item.id}: ${reason(error)}`, {
        to: 'debug',
      })
      break
    }

    records.set(name, { stamp: '', change })
    folded = undefined
    written += 1
  }

  if (doomed.length === 0) {
    return
  }

  try {
    await remove($, await folder($), doomed)
  } catch (error) {
    compactAfter = now + COMPACT_RETRY_MS
    $.ui.log(
      `wip: could not remove the records a compaction replaced: ${reason(error)}`,
      { to: 'debug' },
    )
  }
}

// The archive, beside the folder of records.
const archiveOf = (dir: string): string =>
  `${dir.slice(0, -'items'.length)}archive`

// The items an archive file holds; undefined when its text is not one.
const toEntries = (text: string): WipChange[] | undefined => {
  try {
    const { items } = record(JSON.parse(text))

    return Array.isArray(items)
      ? items
          .map(toChange)
          .filter(
            (one): one is WipChange =>
              one?.folds !== undefined && one.set.title !== undefined,
          )
      : undefined
  } catch {
    return undefined
  }
}

// Reads the archive files not read yet, as a file is written once and never
// rewritten, and resolves every archived item by id. Rejects when one cannot be
// read, so no item is taken as missing that may be in it. The answer is the
// caller's own: another may let the shelf go meanwhile.
const openShelf = async (
  $: EngineInterface,
): Promise<Map<string, WipChange>> => {
  const held = new Map(shelf)
  const dir = archiveOf(await folder($))
  const found = (await entriesOf($, dir))
    .filter(entry => entry.kind === 'file' && entry.name.endsWith('.json'))
    .map(entry => entry.name)
    .filter(name => !held.has(name))

  // One at a time: they are few, and large beside a record.
  for (const name of found) {
    const entries = toEntries(await $.fs.read(`${dir}/${name}`))

    if (entries === undefined && !reported.has(name)) {
      reported.add(name)
      $.ui.log(`wip: ${dir}/${name} is not an archive file, and passed over`)
    }

    held.set(name, entries ?? [])
  }

  for (const [name, entries] of held) {
    shelf.set(name, entries)
  }

  isShelfOpen = true

  return shelved(held)
}

// Reads the archive for the pane, and has it drawn again. Never rejects.
const refreshShelf = async ($: EngineInterface): Promise<void> => {
  try {
    await openShelf($)
    await update($, rev, held => held + 1)
  } catch (error) {
    $.ui.log(`wip: could not read the archive: ${reason(error)}`, {
      to: 'debug',
    })
  }
}

// Lets the archive go from memory, unless the pane is showing closed items or
// one that only the archive has.
const trimShelf = async ($: EngineInterface): Promise<void> => {
  const { showClosed, selected } = await read($, view)

  if (
    !showClosed &&
    (selected === null || fold().some(one => one.id === selected))
  ) {
    shelf.clear()
    isShelfOpen = false
  }
}

// Writes an archived item back to the folder as a record, for a change to
// apply to. The archive keeps its copy; the folder's is the one that counts.
const restore = async (
  $: EngineInterface,
  entry: WipChange,
): Promise<void> => {
  const name = `${entry.id}.${entry.at.toString(36)}.${token(8)}.json`
  const writing = writeRecord($, name, entry).then(() => hold(name, entry))

  if (!(await inTime($, writing, WRITE_WAIT_MS))) {
    throw new Error(LATE_WRITE)
  }
}

// Brings back from the archive each item with a change in the folder and no
// record of the item itself: a session changed it as another archived it. Each
// change is looked up once.
const mend = async ($: EngineInterface): Promise<void> => {
  const whole = new Set<string>()

  for (const { change } of records.values()) {
    if (change.set.project !== undefined) {
      whole.add(change.id)
    }
  }

  const unsure = new Set(
    [...unreadable.keys(), ...unread].map(name => name.split('.')[0]),
  )
  const stray = [...records].filter(
    ([name, { change }]) =>
      !whole.has(change.id) && !unsure.has(change.id) && !sought.has(name),
  )

  if (stray.length === 0) {
    return
  }

  const kept = await openShelf($)

  for (const id of new Set(stray.map(([, { change }]) => change.id))) {
    const entry = kept.get(id)

    if (entry !== undefined) {
      await restore($, entry)
    }
  }

  for (const [name] of stray) {
    sought.add(name)
  }

  await trimShelf($)
}

// Moves items closed for a week out of the folder, which every session reads
// whole, into one archive file, which none reads until asked. The file is
// written, read back and compared before the records in it are removed, so an
// item is always in one or the other. Sessions doing so at once write the same
// file, or at worst two that hold the same items. Runs after a compaction,
// which leaves each item one record.
const stow = async ($: EngineInterface): Promise<void> => {
  const now = await $.clock.now()

  if (!hasLoaded || now < compactAfter) {
    return
  }

  const byId = new Map<string, string[]>()

  for (const [name, { change }] of records) {
    byId.set(change.id, [...(byId.get(change.id) ?? []), name])
  }

  const unsure = new Set(
    [...unreadable.keys(), ...unread].map(name => name.split('.')[0]),
  )
  const due = fold()
    .filter(item => {
      const [name = '', ...others] = byId.get(item.id) ?? []
      const held = records.get(name)

      return (
        !isOpen(item) &&
        now - item.updatedAt >= ARCHIVE_AFTER_MS &&
        others.length === 0 &&
        held !== undefined &&
        held.stamp !== '' &&
        held.change.set.project !== undefined &&
        !swept.has(name) &&
        !unsure.has(item.id)
      )
    })
    .sort((a, b) => a.updatedAt - b.updatedAt || (a.id < b.id ? -1 : 1))

  if (due.length < ARCHIVE_MIN) {
    return
  }

  const taken: { name: string; entry: WipChange }[] = []
  let length = 0

  for (const item of due) {
    const [name = ''] = byId.get(item.id) ?? []
    const entry = wholeOf(item, [name])
    const size = JSON.stringify(entry).length

    // One too long for any file stays in the folder.
    if (size > ARCHIVE_CHARS) {
      continue
    }

    if (taken.length >= ARCHIVE_MAX || length + size > ARCHIVE_CHARS) {
      break
    }

    taken.push({ name, entry })
    length += size
  }

  const last = taken.at(-1)

  if (last === undefined) {
    return
  }

  const dir = archiveOf(await folder($))
  const text = `{"items":[\n${taken.map(one => JSON.stringify(one.entry)).join(',\n')}\n]}\n`
  // The same items give the same name, so sessions at it together write one
  // file. A name taken by other text is left alone.
  const stem = `${last.entry.at.toString(36)}.${taken.length}.${digest(text)}`
  let file = `${stem}.json`
  const standing = (await $.fs.exists(`${dir}/${file}`))
    ? await $.fs.read(`${dir}/${file}`)
    : undefined

  if (standing !== undefined && standing !== text) {
    file = `${stem}.${token(8)}.json`
  }

  if (standing !== text) {
    const path = `${dir}/${file}`
    await writeWhole($, path, `${path}.${token(8)}${TEMP}`, text)

    if ((await $.fs.read(path)) !== text) {
      throw new Error(`${path} does not read back as it was written`)
    }
  }

  if (isShelfOpen) {
    shelf.set(file, taken.map(one => one.entry))
  }

  // An item changed while its file was written stays: what it now is, is not
  // what was archived.
  const doomed = taken
    .filter(
      ({ name, entry }) =>
        records.has(name) &&
        ![...records.values()].some(
          held => held.change.id === entry.id && held.change.at > entry.at,
        ),
    )
    .map(one => one.name)

  try {
    await remove($, await folder($), doomed)
  } catch (error) {
    compactAfter = now + COMPACT_RETRY_MS
    $.ui.log(`wip: could not remove archived records: ${reason(error)}`, {
      to: 'debug',
    })
  } finally {
    isBehind = true
  }

  // What a write to the archive cut off left behind.
  for (const entry of await entriesOf($, dir)) {
    if (entry.name.endsWith(TEMP) && now - entry.mtimeMs > TEMP_AFTER_MS) {
      await $.fs.remove(`${dir}/${entry.name}`).catch(() => undefined)
    }
  }
}

// A short name for a text, the same for the same text (FNV-1a, twice).
const digest = (text: string): string => {
  let a = 0x811c9dc5
  let b = 0x01000193

  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at)
    a = Math.imul(a ^ code, 0x01000193) >>> 0
    b = Math.imul(b ^ code, 0x5bd1e995) >>> 0
  }

  return `${a.toString(36)}${b.toString(36)}`
}

// One change asked of an item: the fields to set and a note to append.
type Edit = { id: string; set: Partial<WipFields>; note: string }

// What one change came to: written, and the item as it then stands; or not,
// as no item has the id, or as its write failed or one before it did.
type Edited = {
  id: string
  item?: WipItem
  isWritten: boolean
  isMissing: boolean
}

// Changes items, each in order: the folder listed once, or its items taken as
// last read when it is slow, one record written per change, the state published
// once. Resolves what each came to, and the reason the first write to fail
// gave, '' when none: the changes after it are not tried. With nothing written
// before the failure the call rejects with it.
const editMany = async (
  $: EngineInterface,
  edits: readonly Edit[],
  signal?: AbortSignal,
): Promise<{ outcomes: Edited[]; failure: string }> => {
  const missing = () =>
    edits.filter(one => !fold().some(item => item.id === one.id))
  const reading = sync($, signal)
  let isLate = !(await inTime($, reading))

  // An id not among the records may be an item another session recorded
  // since the listing this call took as its own: listed once, now.
  if (!isLate && missing().length > 0 && (await reading)) {
    isLate = !(await inTime($, sync($, signal)))
  }

  if (isLate && missing().length > 0) {
    throw new Error(
      `the folder is slow to answer, and ${missing()
        .map(one => one.id)
        .join(', ')} has not been read yet`,
    )
  }

  // One still missing may be archived: the change brings it back.
  let kept: ReadonlyMap<string, WipChange> = new Map()

  if (missing().length > 0) {
    const opening = openShelf($)

    if (!(await inTime($, opening, WRITE_WAIT_MS))) {
      throw new Error('the archive of closed items is slow to answer')
    }

    kept = await opening
  }

  return inWriting(async () => {
    if (signal?.aborted === true) {
      throw abandoned()
    }

    const known = new Set(fold().map(item => item.id))
    const outcomes: Edited[] = []
    let written = 0
    let failure = ''

    for (const one of edits) {
      if (failure !== '') {
        outcomes.push({ id: one.id, isWritten: false, isMissing: false })
        continue
      }

      const entry = known.has(one.id) ? undefined : kept.get(one.id)

      if (!known.has(one.id) && entry === undefined) {
        outcomes.push({ id: one.id, isWritten: false, isMissing: true })
        continue
      }

      try {
        if (entry !== undefined) {
          await restore($, entry)
          known.add(one.id)
        }

        await append($, one.id, one.set, one.note)
        written += 1
        outcomes.push({ id: one.id, isWritten: true, isMissing: false })
      } catch (error) {
        if (written === 0) {
          throw error
        }

        failure = reason(error)
        outcomes.push({ id: one.id, isWritten: false, isMissing: false })
      }
    }

    if (written > 0) {
      const all = await publish($)

      for (const outcome of outcomes) {
        if (outcome.isWritten) {
          outcome.item = all.find(item => item.id === outcome.id)
        }
      }
    }

    await trimShelf($).catch(() => undefined)

    return { outcomes, failure }
  })
}

// Changes one item as `editMany` does, and resolves the item as it
// then stands; undefined when no item has the id.
const edit = async (
  $: EngineInterface,
  id: string,
  set: Partial<WipFields>,
  note = '',
  signal?: AbortSignal,
): Promise<WipItem | undefined> => {
  const { outcomes } = await editMany($, [{ id, set, note }], signal)

  return outcomes[0]?.item
}

const add = async (
  $: EngineInterface,
  drafts: readonly unknown[],
  signal?: AbortSignal,
): Promise<{ text: string; recorded: number; hasFailed: boolean }> => {
  // Level first: an item another session closed since the last poll is no
  // twin, and one it opened is. A folder slow to answer is not waited for:
  // better a twin recorded twice than an item lost.
  await inTime($, sync($, signal))

  return inWriting(async () => {
    await place($)

    if (signal?.aborted === true) {
      throw abandoned()
    }

    const here = await read($, project)
    const lines: string[] = []
    let recorded = 0
    let failure = ''
    // Every id, and this project's open items by title, kept as the batch adds
    // to them.
    const taken = new Set(fold().map(one => one.id))
    const twins = new Map<string, { id: string; category: WipCategory }>()

    for (const one of fold()) {
      const key = one.title.toLowerCase()

      if (isOpen(one) && one.project === here && !twins.has(key)) {
        twins.set(key, { id: one.id, category: one.category })
      }
    }

    // Writes one draft's record, and resolves whether the folder took it. The
    // first write to fail ends the batch: with nothing recorded the call is
    // refused whole, and otherwise it says what was recorded and what was not.
    const write = async (
      index: number,
      title: string,
      id: string,
      set: Partial<WipFields>,
      line: string,
    ): Promise<boolean> => {
      try {
        await append($, id, set)
      } catch (error) {
        if (recorded === 0) {
          throw error
        }

        const after = drafts.length - index - 1
        const others = `the ${after === 1 ? 'item' : `${after} items`} after it`
        failure = reason(error).includes(LATE_WRITE)
          ? `"${fit(title, 60)}" was not confirmed: ${LATE_WRITE}. Check with mcp__wip__list before sending it again.${after === 0 ? '' : ` Not recorded: ${others}. Send ${after === 1 ? 'it' : 'those'} again.`}`
          : `The WIP list could not be written: ${reason(error)}. Not recorded: "${fit(title, 60)}"${after === 0 ? '' : ` and ${others}`}. Send ${after === 0 ? 'it' : 'those'} again; what is listed here needs no resending.`

        return false
      }

      lines.push(`- ${id}: ${line}`)
      recorded += 1

      return true
    }

    for (const [index, draft] of drafts.entries()) {
      const fields = record(draft)
      // Whole, not cut to the limit: two long titles alike in their first
      // 200 characters are two items, and cut would be recorded as one.
      const title = oneLine(fields.title, Infinity)

      if (title === '') {
        lines.push('- skipped an item with no title')
        continue
      }

      if (title.length > TITLE_MAX) {
        lines.push(
          `- skipped "${fit(title, 60)}": its title is ${title.length} characters and the limit is ${TITLE_MAX}`,
        )
        continue
      }

      const offered = toOptions(fields.options, Infinity).length

      if (offered > OPTIONS_MAX) {
        lines.push(
          `- skipped "${fit(title, 60)}": it has ${offered} options and the limit is ${OPTIONS_MAX}`,
        )
        continue
      }

      if (
        typeof fields.detail === 'string' &&
        fields.detail.length > DETAIL_MAX
      ) {
        lines.push(
          `- skipped "${fit(title, 60)}": its detail is ${fields.detail.length} characters and the limit is ${DETAIL_MAX}`,
        )
        continue
      }

      const given = toFields({
        category: fields.category,
        priority: fields.priority,
        detail: fields.detail,
        options: fields.options,
        recommendation: fields.recommendation,
      })
      const key = title.toLowerCase()
      const twin = twins.get(key)

      if (twin !== undefined) {
        // Only what the draft gives: the twin's status, resolution and notes
        // are not this call's to set.
        const refreshed: Partial<WipFields> = {}
        // The draft is Claude's reading of the item now, and its options
        // belong to that reading: a defect given options is a decision.
        const isMoved =
          given.category !== undefined && given.category !== twin.category

        if (given.category !== undefined) {
          refreshed.category = given.category
        }

        if (given.priority !== undefined) {
          refreshed.priority = given.priority
        }

        if (given.detail !== undefined && given.detail !== '') {
          refreshed.detail = given.detail
        }

        if (given.options !== undefined && given.options.length > 0) {
          refreshed.options = given.options
        }

        if (given.recommendation !== undefined && given.recommendation !== '') {
          refreshed.recommendation = given.recommendation
        }

        const isRefreshed = await write(
          index,
          title,
          twin.id,
          refreshed,
          isMoved
            ? `already on the WIP list, refreshed, and moved from ${twin.category} to ${given.category}`
            : 'already on the WIP list, refreshed',
        )

        if (!isRefreshed) {
          break
        }

        twins.set(key, {
          id: twin.id,
          category: given.category ?? twin.category,
        })

        continue
      }

      let id = token(8)

      while (taken.has(id)) {
        id = token(8)
      }

      minted.add(id)
      const isWritten = await write(
        index,
        title,
        id,
        {
          category: 'task',
          priority: 'medium',
          detail: '',
          options: [],
          recommendation: '',
          ...given,
          title,
          status: 'open',
          resolution: '',
          project: here,
        },
        title,
      )

      if (!isWritten) {
        break
      }

      taken.add(id)
      twins.set(key, { id, category: given.category ?? 'task' })
    }

    await publish($)

    if (failure !== '') {
      return {
        text: `${failure}\nRecorded before the failure:\n${lines.join('\n')}`,
        recorded,
        hasFailed: true,
      }
    }

    return {
      text:
        lines.length === 0
          ? 'Nothing recorded: `items` was empty.'
          : `Recorded on the WIP list:\n${lines.join('\n')}`,
      recorded,
      hasFailed: false,
    }
  })
}

const describe = (item: WipItem): string =>
  [
    `WIP item ${item.id} (${item.category}, ${item.priority} priority, ${STATUS[item.status]}): ${item.title}`,
    `Recorded in ${item.project}.`,
    item.detail,
    item.options.length > 0
      ? `Options:\n${item.options
          .map(option =>
            option.detail === ''
              ? `- ${option.label}`
              : `- ${option.label}: ${option.detail}`,
          )
          .join('\n')}`
      : '',
    item.recommendation === '' ? '' : `Recommendation: ${item.recommendation}`,
    item.resolution === '' ? '' : `Resolution: ${item.resolution}`,
    ...item.notes.map(note => `Note, ${day(note.at)}: ${note.text}`),
  ]
    .filter(part => part !== '')
    .join('\n\n')

const closing = (item: WipItem): string =>
  `When this is finished, call mcp__wip__update for ${item.id} with status "done" and a one-line resolution. If it cannot be finished, set its status back to "open" with a note saying what is in the way.`

// Changes an item for a press in the pane, and resolves why the folder did
// not take the change, '' when it did. A press has no caller to refuse.
const attempt = (
  $: EngineInterface,
  id: string,
  set: Partial<WipFields>,
): Promise<string> =>
  edit($, id, set).then(
    () => '',
    (error: unknown) => fit(reason(error), 80),
  )

// The same, a failure said in a toast: the item is left as it was, its
// actions still there to press again. Resolves whether the item changed.
const change = async (
  $: EngineInterface,
  id: string,
  set: Partial<WipFields>,
): Promise<boolean> => {
  const failure = await attempt($, id, set)

  if (failure !== '') {
    $.ui.toast(
      failure.includes(LATE_WRITE)
        ? `WIP: ${id} is not changed yet: ${LATE_WRITE}.`
        : `WIP: ${id} was not changed (${failure}). Press the action again.`,
      { timeoutMs: 10000 },
    )
  }

  return failure === ''
}

// Hands an item to this session's Claude as the person's own prompt. The
// item changes only once the prompt has entered: one that did not is said so,
// and the item is left as it was, its actions still there to press again.
const send = async (
  $: EngineInterface,
  item: WipItem,
  lead: string,
  resolution?: string,
): Promise<void> => {
  let refusal = ''

  try {
    const entered = await $.prompt.submit({
      text: `${lead}\n\n${describe(item)}\n\n${closing(item)}`,
      asUser: true,
    })
    refusal = entered.drop ?? ''
  } catch (error) {
    refusal = String(error)
  }

  if (refusal !== '') {
    $.ui.toast(
      `WIP: ${item.id} was not sent to Claude (${fit(refusal, 80)}). It is unchanged: open it and press the action again.`,
      { timeoutMs: 10000 },
    )

    return
  }

  const failure = await attempt(
    $,
    item.id,
    resolution === undefined
      ? { status: 'in_progress' }
      : { status: 'in_progress', resolution },
  )

  if (failure !== '') {
    $.ui.toast(
      `WIP: ${item.id} was sent to Claude, but is not marked in progress (${failure}).`,
      { timeoutMs: 10000 },
    )

    return
  }

  $.ui.toast(`Sent to Claude: ${fit(item.title, 60)}`)
}

const show = async ($: EngineInterface, id: string | null): Promise<void> => {
  await update($, view, held => ({ ...held, selected: id }))
  await trimShelf($)
}

// The items the list shows under `held`, grouped by category, each group most
// urgent first; a category with none shown is left out.
// The sections of the list. Each holds the `members` to draw and the `total` it
// has: of the closed items, the latest closed alone are drawn, and `more` says
// how many are left out. A folded section draws none, so it takes no share.
const groupsOf = (
  all: WipItem[],
  held: WipView,
  here: string,
): {
  shown: WipItem[]
  groups: { category: WipCategory; members: WipItem[]; total: number }[]
  more: number
} => {
  const shown = all.filter(
    one =>
      (held.scope === 'all' || one.project === here) &&
      (held.showClosed || isOpen(one)),
  )
  const collapsed = toCategories(held.collapsed)
  const closed = shown
    .filter(one => !isOpen(one) && !collapsed.includes(one.category))
    .sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1))
  const left = new Set(closed.slice(held.closedMost ?? CLOSED_PAGE))
  const groups = CATEGORIES.map(category => {
    const members = shown.filter(one => one.category === category)

    return {
      category,
      members: members.filter(one => !left.has(one)).sort(byUrgency),
      total: members.length,
    }
  }).filter(group => group.total > 0)

  return { shown, groups, more: left.size }
}

// The body rows the pane asks for when it opens: seated inline above the
// prompt, it then shows the list whole, up to what the layout spares, rather
// than a third of the screen. The list's three rows of header, then for each
// group a blank row, its heading and, unfolded, a row an item; with no group,
// the two rows that say so, and with closed items left out, a blank row and
// Show more. The dock ignores the ask.
const rowsFor = async ($: EngineInterface): Promise<number> => {
  const held = await read($, view)

  if (held.selected !== null) {
    return DETAIL_ROWS
  }

  const collapsed = toCategories(held.collapsed)
  const { groups, more } = groupsOf(
    everything(),
    held,
    await read($, project),
  )

  return groups.length === 0
    ? 3 + 3
    : groups.reduce(
        (sum, group) =>
          sum +
          2 +
          (collapsed.includes(group.category) ? 0 : group.members.length),
        3 + (more > 0 ? 2 : 0),
      )
}

const tone = (
  priority: WipPriority,
): { color?: string; bold?: boolean; dimColor?: boolean } => {
  if (priority === 'critical') {
    return { color: 'error', bold: true }
  }

  if (priority === 'high') {
    return { color: 'warning' }
  }

  return priority === 'low' ? { dimColor: true } : {}
}

const ITEM_SCHEMA = {
  type: 'object',
  properties: {
    title: {
      type: 'string',
      maxLength: TITLE_MAX,
      description:
        'One line naming the item, specific enough to tell it from its neighbours in a list.',
    },
    category: {
      type: 'string',
      enum: CATEGORIES,
      description:
        'decision: needs the person to choose. defect: something is wrong. issue: a risk, gap or smell that is not a failure yet. task: follow-up work.',
    },
    priority: { type: 'string', enum: PRIORITIES },
    detail: {
      type: 'string',
      maxLength: DETAIL_MAX,
      description:
        'Markdown that stands alone for a reader who has not seen this session: what you observed, where (file:line), why it matters, what fixing it involves.',
    },
    options: {
      type: 'array',
      maxItems: OPTIONS_MAX,
      description:
        'For a decision: the choices the person picks from, at most nine.',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string', description: 'The choice, in a few words.' },
          detail: {
            type: 'string',
            description: 'What choosing it means: cost, risk, consequence.',
          },
        },
        required: ['label'],
      },
    },
    recommendation: {
      type: 'string',
      description: 'What you would do and why, in a sentence or two.',
    },
  },
  required: ['title', 'category', 'priority', 'detail'],
}

// The fields an update takes, for one item at the top level and for each of
// several under `items`.
const UPDATE_FIELDS = {
  id: { type: 'string' },
  status: { type: 'string', enum: STATUSES },
  priority: { type: 'string', enum: PRIORITIES },
  category: { type: 'string', enum: CATEGORIES },
  title: { type: 'string', maxLength: TITLE_MAX },
  note: {
    type: 'string',
    maxLength: NOTE_MAX,
    description: "Markdown appended to the item's notes.",
  },
  resolution: {
    type: 'string',
    description: 'One line: what was decided, or how it was fixed.',
  },
}

// Closes the pane when it is shown, and opens it otherwise: not open, waiting
// unplaced, or a tab behind another pane. A press is the person asking, so the
// open places it at any width.
const toggle = async ($: EngineInterface): Promise<void> => {
  const pane = (await $.ui.panes()).find(one => one.id === PANE)

  if (pane !== undefined && pane.isShown && pane.isPlaced) {
    try {
      await $.ui.close({ id: PANE })
    } catch (error) {
      $.ui.toast(`WIP: the pane stays open: ${why(error, 'ui.close')}`)
    }

    return
  }

  // Opened from memory at once, however slow the folder is; the read behind it
  // redraws the pane when it finds a change.
  const opened = await $.ui.open({
    id: PANE,
    title: 'WIP',
    focus: true,
    rows: await rowsFor($),
  })

  if (!opened.isPlaced) {
    $.ui.toast(`WIP: the pane is not shown: ${opened.reason}`)
  }

  await inTime($, sync($)).catch(() => undefined)
}

// Opens the pane, focused, on the item a link in Claude's reply names. A
// press has no caller to refuse: what goes wrong is said in a toast, and the
// press drops what a toast that throws leaves.
const reveal = async ($: EngineInterface, href: string): Promise<void> => {
  const id = idOfHref(href)

  try {
    // Opened from memory at once, however slow the folder is.
    await show($, id)
    const opened = await $.ui.open({
      id: PANE,
      title: 'WIP',
      focus: true,
      rows: await rowsFor($),
    })

    if (!opened.isPlaced) {
      $.ui.toast(`WIP: the pane is not shown: ${opened.reason}`)
    }

    // The item may have left the folder since the last poll.
    await inTime($, sync($)).catch(() => undefined)

    if (!fold().some(one => one.id === id)) {
      // Or it was archived.
      await inTime($, refreshShelf($))
    }

    if (!everything().some(one => one.id === id)) {
      await update($, view, held =>
        held.selected === id ? { ...held, selected: null } : held,
      )
      $.ui.toast(`WIP: ${id} is no longer on the WIP list`)
    }
  } catch (error) {
    $.ui.toast(
      `WIP: ${id} could not be opened: ${fit(why(error, 'ui.open'), 80)}`,
    )
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await place($)

    // The sections folded in an earlier session stay folded.
    try {
      const collapsed = toCategories(await $.store.get(COLLAPSED))

      if (collapsed.length > 0) {
        await update($, view, one => ({ ...one, collapsed }))
      }
    } catch (error) {
      $.ui.log(`wip: could not read the folded sections: ${reason(error)}`, {
        to: 'debug',
      })
    }

    await $.command.register({
      name: 'wip',
      description:
        'Open the WIP pane: defects, issues, tasks and decisions from your sessions',
    })
    await $.tool.register({
      name: 'add',
      description: `Records items on the person's WIP pane: defects found, issues noticed, follow-up tasks, and decisions that need the person. Call it when a piece of work ends and leaves any of these, as well as mentioning them in the reply, and when you reach a choice that is the person's to make. One call takes up to ${BATCH_MAX} items. An open item with the same title in this project is refreshed, not duplicated: it takes the category, priority, detail, options and recommendation given.`,
      inputSchema: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            minItems: 1,
            maxItems: BATCH_MAX,
            items: ITEM_SCHEMA,
          },
        },
        required: ['items'],
      },
    })
    await $.tool.register({
      name: 'update',
      description: `Updates WIP items by id: mark one in_progress when you start work on it, done with a resolution once fixed or settled, open again when you stop work on it unfinished, change its priority or category, or append a note with what you learned. Give \`id\` and the fields to change for one item, or \`items\` for several: one call for all of them, up to ${BATCH_MAX}, not one call per item. Ids come from mcp__wip__add and mcp__wip__list.`,
      inputSchema: {
        type: 'object',
        properties: {
          ...UPDATE_FIELDS,
          items: {
            type: 'array',
            minItems: 1,
            maxItems: BATCH_MAX,
            description:
              'Several items in one call, each with its id and the fields to change.',
            items: {
              type: 'object',
              properties: UPDATE_FIELDS,
              required: ['id'],
            },
          },
        },
      },
    })
    await $.tool.register({
      name: 'list',
      description:
        "Lists the WIP items: each one's id, category, priority, status and title; with `id`, that one item in full. Open items of this project unless asked otherwise.",
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Return this item in full.' },
          scope: {
            type: 'string',
            enum: ['project', 'all'],
            description: 'all: every project, not this one alone.',
          },
          includeClosed: {
            type: 'boolean',
            description:
              'Also list done and dismissed items, archived ones included.',
          },
        },
      },
    })

    const moving = inTurn(async () => {
      const migration = migrate($)

      if (!(await inTime($, migration, HUNG_MS))) {
        throw new Error('it had not finished after thirty seconds')
      }

      const moved = await migration

      if (moved > 0) {
        $.ui.toast(
          `WIP: moved ${moved} ${moved === 1 ? 'record' : 'records'} from the backlog folder`,
        )
      }
    }).catch((error: unknown) => {
      $.ui.log(
        `wip: could not move the records from the backlog folder: ${reason(error)}`,
      )
    })
    const reading = sync($).catch((error: unknown) => {
      $.ui.log(`wip: could not read the WIP folder: ${reason(error)}`)
    })

    // The first prompt waits for this hook: a slow folder is read behind it.
    await inTime($, Promise.all([moving, reading]))

    // One poll at a time: a session that starts again with the module still
    // loaded does not add a second.
    polling?.cancel()
    polling = $.clock.every(POLL_MS, () => {
      if (isPolling) {
        return
      }

      isPolling = true
      void inTurn(() => poll($))
        .catch(() => undefined)
        .finally(() => {
          isPolling = false
        })
    })
    // Opened by the first band drawing that says whether its surface docks a
    // pane: `session.start` does not say.
    isOpening = true

    return next(e)
  })

  // A surface that joins or leaves changes where the counts are shown.
  on('session.attach', async ($, e, next) => {
    const attached = await next(e)
    await inPublishing(() => flag($))

    return attached
  })

  on('session.detach', async ($, e, next) => {
    const detached = await next(e)

    // One that leaves as the session ends leaves no line to set.
    if (e.reason === 'detach') {
      await inPublishing(() => flag($))
    }

    return detached
  })

  // A session that ends is working on nothing: each item it had in progress
  // goes back to open, with a note saying so. One that crashes writes nothing,
  // and its claims stand, their age shown, until someone releases them.
  on('session.end', async ($, e, next) => {
    try {
      await release($, e.sessionId)
    } catch {
      // The session ends all the same, its claims left standing.
    }

    return next(e)
  })

  // A prompt is activity: the folder is listed on every poll again, so what
  // Claude records in the turn, and what other sessions do meanwhile, show
  // within five seconds.
  on('prompt.submit', ($, e, next) => {
    idle = 0

    return next(e)
  })

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)

    if (!e.tools.includes('mcp__wip__add')) {
      return composed
    }

    return {
      sections: [
        ...composed.sections,
        { id: 'wip:tracking', text: GUIDANCE, scope: 'session' },
      ],
    }
  })

  on('command.run', { command: 'wip' }, async $ => {
    // The pane opens at once, from memory, however slow the folder is.
    const opened = await $.ui.open({
      id: PANE,
      title: 'WIP',
      focus: true,
      rows: await rowsFor($),
    })
    // What is wrong with the count, when the folder failed or is late.
    let failure = ''
    let isLate = false

    try {
      isLate = !(await inTime($, sync($)))
    } catch (error) {
      failure = reason(error)
    }

    const here = await read($, project)
    const open = fold().filter(
      one => isOpen(one) && one.project === here,
    )
    const count =
      failure === ''
        ? `${open.length} open in ${nameOf(here)}${isLate ? ' when last read, as the WIP folder is slow to answer' : ''}`
        : `could not read the WIP folder: ${failure}`

    return {
      text: opened.isPlaced
        ? `WIP pane opened: ${count}.`
        : `WIP: ${count}. The pane is not shown: ${opened.reason}.`,
    }
  })

  // One row above the prompt where the surface raises the band: `wip:`,
  // which opens and closes the pane, and this project's counts.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // The pane opens unasked only where it would sit beside the transcript: a
    // main screen would seat it above the prompt, a third of the screen tall,
    // at every start. Unknown, the next drawing is asked again.
    const isFullscreen = e.viewport?.isFullscreen

    if (isOpening && isFullscreen !== undefined) {
      isOpening = false

      if (isFullscreen) {
        void $.ui.open({ id: PANE, title: 'WIP' })
      }
    }

    const counts = await read($, counted)

    // The band is shared with the engine's surveys and other plugins.
    if (e.props.hasSurvey || counts.open === 0) {
      return next(e)
    }

    const { Box, Button, Text } = $.ui.resolve(e)
    const label = 'wip:'
    // One row, never wrapped: counts too wide for what the label leaves are
    // cut, their marks then plain.
    const room = Math.max(1, e.props.bodyColumns - label.length - 1)
    const line = spell(counts, true)

    return (
      <Box flexDirection="row" columnGap={1}>
        <Button key="toggle" label={label} plain onPress={() => toggle($)} />
        <Box key="band">
          <Text dimColor>
            {line.length > room ? fit(line, room) : drawCounts(Text, counts)}
          </Text>
        </Box>
      </Box>
    )
  })

  // An item's id in Claude's reply is a link that opens the pane on it, where
  // a plain click reaches the mod: the desktop and the fullscreen terminal. On
  // the terminal's main screen a click would open the link in a browser.
  // A block with a known id is drawn by this mod alone, so another plugin's
  // rewrite of that block does not show.
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const isPressable =
      e.surface === 'desktop' ||
      (e.surface === 'terminal' && e.viewport?.isFullscreen === true)

    if (!isPressable || e.props.isSummary === true) {
      return next(e)
    }

    let tree
    try {
      // A block naming no item is left to the engine without a trip to the
      // host, and is not drawn again when an id appears or leaves: an id is
      // named once the item is recorded. One naming an item reads the ids, so
      // it is drawn again when they change. Until the folder is first read the
      // ids are the host's alone, and every block reads them.
      let known: ReadonlySet<string> = hasLoaded
        ? knownIds
        : new Set(await read($, ids))

      if (!names(e.props.text, known)) {
        return next(e)
      }

      if (hasLoaded) {
        known = new Set(await read($, ids))
      }

      const linked = linkedPieces(e.props.text, known)
      const length = linked.reduce((sum, piece) => sum + piece.text.length, 0)

      if (
        linked.some(piece => piece.hrefs.length > 0) &&
        length <= DRAW_MAX
      ) {
        const { Box, Markdown, Text } = $.ui.resolve(e)
        // A long reply is drawn as several Markdowns, each answering the
        // links it draws.
        const pieces = linked.map((piece, index) =>
          piece.hrefs.length === 0 ? (
            <Markdown key={`reply:${e.requestId}:${index}`} text={piece.text} />
          ) : (
            <Markdown
              key={`reply:${e.requestId}:${index}`}
              text={piece.text}
              pressableLinks={piece.hrefs}
              onLinkPress={link =>
                reveal($, link.href).catch(() => undefined)
              }
            />
          ),
        )

        tree = e.props.isFirstOfReply ? (
          <Box flexDirection="row">
            <Box key="bullet">
              <Text>{BULLET}</Text>
            </Box>
            <Box flexDirection="column" flexGrow={1}>
              {pieces}
            </Box>
          </Box>
        ) : (
          <Box flexDirection="column" marginLeft={2}>
            {pieces}
          </Box>
        )
      }
    } catch {
      // The engine draws the reply as it would have.
    }

    return tree ?? next(e)
  })

  on('tool.call', { tool: 'mcp__wip__add' }, async ($, e, next) => {
    if (!Array.isArray(e.items)) {
      return { result: 'Nothing recorded: `items` must be a list of items.' }
    }

    const drafts = e.items

    if (drafts.length > BATCH_MAX) {
      return {
        deny: `mcp__wip__add takes at most ${BATCH_MAX} items in one call and got ${drafts.length}. Nothing was recorded: send them in batches.`,
      }
    }

    const { text, recorded, hasFailed } = await add($, drafts, next.signal)

    if (recorded > 0) {
      $.ui.toast(
        `WIP: ${recorded} ${recorded === 1 ? 'item' : 'items'} recorded`,
      )
    }

    return hasFailed ? { deny: text } : { result: text }
  }).catch(refuse)

  on('tool.call', { tool: 'mcp__wip__update' }, async ($, e, next) => {
    if (Array.isArray(e.items)) {
      const drafts = e.items

      if (drafts.length > BATCH_MAX) {
        return {
          deny: `mcp__wip__update takes at most ${BATCH_MAX} items in one call and got ${drafts.length}. Nothing was changed: send them in batches.`,
        }
      }

      if (oneLine(e.id, 12) !== '') {
        return {
          deny: 'Give `id` and the fields to change for one item, or `items` for several, not both. Nothing was changed.',
        }
      }

      if (drafts.length === 0) {
        return { result: 'Nothing changed: `items` was empty.' }
      }

      // One entry refused for its shape is skipped and said so; the rest are
      // changed, as `add` skips an item it cannot record.
      const asked = drafts.map(draft => toEdit(record(draft)))
      const edits = asked.filter(
        (one): one is Edit => !('skipped' in one),
      )
      const { outcomes, failure } =
        edits.length === 0
          ? { outcomes: [], failure: '' }
          : await editMany($, edits, next.signal)
      const changed = outcomes.filter(one => one.isWritten)
      const untried = outcomes.filter(one => !one.isWritten && !one.isMissing)
      // One line per entry, in the order given.
      const lines: string[] = []
      let at = 0

      for (const one of asked) {
        if ('skipped' in one) {
          lines.push(`- skipped ${one.skipped}`)
          continue
        }

        const outcome = outcomes[at]
        at += 1

        if (outcome?.item !== undefined) {
          lines.push(
            `- ${outcome.id}: ${STATUS[outcome.item.status]}, ${outcome.item.priority} priority`,
          )
        } else if (outcome?.isMissing === true) {
          lines.push(`- skipped ${outcome.id}: no WIP item has that id`)
        }
      }

      if (failure !== '') {
        return {
          deny: `The WIP list could not be written: ${failure}. Not changed: ${untried.map(one => one.id).join(', ')}. ${failure.includes(LATE_WRITE) ? `Check ${untried[0]?.id} with mcp__wip__list before sending it again; send any others again` : `Send ${untried.length === 1 ? 'it' : 'those'} again`}; what is listed here needs no resending.\nChanged before the failure:\n${lines.join('\n')}`,
        }
      }

      return {
        result:
          changed.length === 0
            ? `Nothing was changed. mcp__wip__list gives the ids.\n${lines.join('\n')}`
            : `Updated ${changed.length} ${changed.length === 1 ? 'item' : 'items'}:\n${lines.join('\n')}`,
      }
    }

    const id = oneLine(e.id, 12)

    if (typeof e.note === 'string' && e.note.length > NOTE_MAX) {
      return {
        deny: `The note is ${e.note.length} characters and the limit is ${NOTE_MAX}. Nothing was changed: shorten it, or send it as several notes.`,
      }
    }

    const title = oneLine(e.title, Infinity)

    if (title.length > TITLE_MAX) {
      return {
        deny: `The title is ${title.length} characters and the limit is ${TITLE_MAX}. Nothing was changed: shorten it.`,
      }
    }

    const asked = toEdit({
      id,
      title: e.title,
      status: e.status,
      priority: e.priority,
      category: e.category,
      resolution: e.resolution,
      note: e.note,
    })

    if ('skipped' in asked && id !== '') {
      return {
        result:
          'Nothing to change: give a status, priority, category, title, resolution or note.',
      }
    }

    // With no id there is no item to change, whatever else was given.
    const edited =
      'skipped' in asked
        ? undefined
        : await edit($, id, asked.set, asked.note, next.signal)

    return {
      result:
        edited === undefined
          ? `No WIP item has the id "${id}". mcp__wip__list gives the ids.`
          : `Updated ${edited.id}: ${STATUS[edited.status]}, ${edited.priority} priority.`,
    }
  }).catch(refuse)

  on('tool.call', { tool: 'mcp__wip__list' }, async ($, e, next) => {
    const isLate = !(await inTime($, sync($, next.signal)))

    if (isLate && !hasLoaded) {
      return {
        deny: 'The WIP folder is slow to answer and has not been read yet in this session. Call mcp__wip__list again in a moment.',
      }
    }

    const id = oneLine(e.id, 12)
    // The archive is read only for what the folder does not have.
    const isAsked =
      id === ''
        ? e.includeClosed === true
        : !fold().some(item => item.id === id)
    const opening = isAsked ? openShelf($) : undefined
    const isShort =
      opening !== undefined &&
      !(await inTime($, opening).catch(() => false))
    const kept =
      opening === undefined || isShort
        ? new Map<string, WipChange>()
        : await opening
    const lead =
      (isLate
        ? 'The WIP folder is slow to answer: this is the list as last read, and may be out of date.\n\n'
        : '') +
      (isShort
        ? 'The archive could not be read in time: items closed over a week ago may be missing here.\n\n'
        : '')
    const all = everything(kept)
    await trimShelf($)
    const here = await read($, project)
    const freshIds = new Set(await read($, fresh))
    const ages = await read($, aged)

    if (id !== '') {
      const one = all.find(item => item.id === id)

      return {
        result:
          lead +
          (one === undefined
            ? `No WIP item has the id "${id}".`
            : describe(one)),
      }
    }

    const listed = all
      .filter(
        one =>
          (e.scope === 'all' || one.project === here) &&
          (e.includeClosed === true || isOpen(one)),
      )
      .sort(byUrgency)

    return {
      result:
        lead +
        (listed.length === 0
          ? 'The WIP list has no matching items.'
          : listed
              .map(one => {
                const claimed = ages[one.id] ?? 0

                return (
                  `${one.id} [${one.category}, ${one.priority}, ${STATUS[one.status]}${claimed > 0 ? ` for ${days(claimed)}` : ''}${freshIds.has(one.id) ? ', new' : ''}] ${one.title}` +
                  (e.scope === 'all' ? ` (${nameOf(one.project)})` : '')
                )
              })
              .join('\n')),
    }
  }).catch(refuse)

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const table = $.ui.resolve(e)
    const { Box, Text, Button, Markdown } = table
    const Input = 'Input' in table ? table.Input : undefined
    // Drawn from memory, and again each time the items change.
    await read($, rev)
    const all = everything()
    const held = await read($, view)
    // Read as `collapse` reads it: a view kept across a reload of this code
    // may predate the field, and a drawing that throws leaves the pane blank.
    const collapsed = toCategories(held.collapsed)
    const here = await read($, project)
    const freshIds = new Set(await read($, fresh))
    const ages = await read($, aged)
    const columns = Math.max(24, e.props.bodyColumns)
    const selected =
      held.selected === null
        ? undefined
        : all.find(one => one.id === held.selected)

    if (selected !== undefined) {
      const isLive = isOpen(selected)
      const rank = PRIORITIES.indexOf(selected.priority)
      const raised = PRIORITIES[rank - 1]
      const lowered = PRIORITIES[rank + 1]
      const isDecision = selected.category === 'decision'
      const facts = [
        selected.category,
        `${selected.priority} priority`,
        STATUS[selected.status],
        nameOf(selected.project),
        day(selected.createdAt),
      ].filter(fact => fact !== '')
      const isWorking = selected.status === 'in_progress'
      const isHere =
        isWorking && selected.workingIn === (await $.session.id())
      const claimed = ages[selected.id] ?? 0
      const close = async (status: WipStatus) => {
        if (await change($, selected.id, { status })) {
          await show($, null)
        }
      }

      return (
        <Box flexDirection="column">
          <Box flexDirection="row" gap={1}>
            <Button key="back" label="Back" onPress={() => show($, null)} />
            <Text dimColor>{selected.id}</Text>
          </Box>
          <Box marginTop={1} flexDirection="column">
            <Text bold wrap="wrap">
              {selected.title}
            </Text>
            <Text dimColor wrap="wrap">
              {facts.join(' · ')}
            </Text>
            {isWorking && (
              <Box key="working" flexDirection="row">
                <Text color={WORKING.color}>{`${WORKING.mark} `}</Text>
                <Text wrap="wrap">
                  {`In progress since ${day(selected.workingSince)}${claimed > 0 ? ` (${days(claimed)})` : ''}, in ${isHere ? 'this' : 'another'} session`}
                </Text>
              </Box>
            )}
            {freshIds.has(selected.id) && (
              <Box key="new" flexDirection="row">
                <Text color={FRESH.color}>{`${FRESH.mark} `}</Text>
                <Text wrap="wrap">New, added in the last 10 minutes</Text>
              </Box>
            )}
            {selected.project !== here && (
              <Text color="warning" wrap="wrap">
                {`From another project: ${selected.project}`}
              </Text>
            )}
          </Box>
          {selected.detail !== '' && (
            <Box marginTop={1} flexDirection="column">
              {chunks(selected.detail).map(part => (
                <Markdown text={part} />
              ))}
            </Box>
          )}
          {selected.notes.map(note => (
            <Box marginTop={1} flexDirection="column">
              <Text bold>{`Note, ${day(note.at)}`}</Text>
              {chunks(note.text).map(part => (
                <Markdown text={part} />
              ))}
            </Box>
          ))}
          {selected.recommendation !== '' && (
            <Box marginTop={1} flexDirection="column">
              <Text bold>Claude recommends</Text>
              <Markdown text={selected.recommendation} />
            </Box>
          )}
          {selected.resolution !== '' && (
            <Box marginTop={1} flexDirection="column">
              <Text bold>Resolution</Text>
              <Text wrap="wrap">{selected.resolution}</Text>
            </Box>
          )}
          {isLive && selected.options.length > 0 && (
            <Box marginTop={1} flexDirection="column">
              <Text bold>Decide</Text>
              {selected.options.map((option, index) => (
                <Box flexDirection="column">
                  <Box flexDirection="row">
                    <Button
                      key={`option:${index}`}
                      label={fit(option.label, columns - 4)}
                      onPress={() =>
                        send(
                          $,
                          selected,
                          `I have decided this WIP item: "${option.label}". Carry the decision out.`,
                          `Decided: ${option.label}`,
                        )
                      }
                    />
                  </Box>
                  {option.detail !== '' && (
                    <Box marginLeft={2}>
                      <Text dimColor wrap="wrap">
                        {option.detail}
                      </Text>
                    </Box>
                  )}
                </Box>
              ))}
            </Box>
          )}
          {isLive && Input !== undefined && (
            <Box marginTop={1}>
              <Input
                key="direct"
                label="Direct"
                placeholder="tell Claude what to do about this"
                submitLabel="send"
                value=""
                onSubmit={text => {
                  const direction = clean(text, 4000)

                  if (direction !== '') {
                    void send(
                      $,
                      selected,
                      `My direction for this WIP item: ${direction}`,
                      isDecision
                        ? fit(`Directed: ${direction}`, RESOLUTION_MAX)
                        : undefined,
                    )
                  }
                }}
              />
            </Box>
          )}
          <Box marginTop={1} flexDirection="row" flexWrap="wrap" columnGap={1}>
            {isLive && !isDecision && (
              <Button
                key="fix"
                variant="primary"
                label="Fix now"
                onPress={() =>
                  send($, selected, 'Please work on this WIP item now.')
                }
              />
            )}
            {isLive && isDecision && selected.recommendation !== '' && (
              <Button
                key="accept"
                variant="primary"
                label="Accept recommendation"
                onPress={() =>
                  send(
                    $,
                    selected,
                    'I accept your recommendation for this WIP item. Carry it out.',
                    fit(
                      `Accepted the recommendation: ${selected.recommendation}`,
                      RESOLUTION_MAX,
                    ),
                  )
                }
              />
            )}
            {isLive && (
              <Button key="done" label="Mark done" onPress={() => close('done')} />
            )}
            {isLive && (
              <Button
                key="dismiss"
                label="Dismiss"
                onPress={() => close('dismissed')}
              />
            )}
            {isWorking && (
              <Button
                key="release"
                label="Release"
                onPress={() => change($, selected.id, { status: 'open' })}
              />
            )}
            {!isLive && (
              <Button
                key="reopen"
                label="Reopen"
                onPress={() => change($, selected.id, { status: 'open' })}
              />
            )}
            {raised !== undefined && (
              <Button
                key="raise"
                label="Priority +"
                onPress={() => change($, selected.id, { priority: raised })}
              />
            )}
            {lowered !== undefined && (
              <Button
                key="lower"
                label="Priority -"
                onPress={() => change($, selected.id, { priority: lowered })}
              />
            )}
          </Box>
        </Box>
      )
    }

    const isAll = held.scope === 'all'
    const { shown, groups, more } = groupsOf(all, held, here)
    const counts = tally(shown.filter(isOpen), [...freshIds])

    return (
      <Box flexDirection="column">
        <Text bold>{isAll ? 'All projects' : fit(nameOf(here), 30)}</Text>
        <Box key="counts">
          <Text dimColor wrap="wrap">
            {drawCounts(Text, counts)}
          </Text>
        </Box>
        <Box flexDirection="row" columnGap={1}>
          <Button
            key="scope"
            label={isAll ? 'This project' : 'All projects'}
            onPress={() =>
              update($, view, (one): WipView => ({
                ...one,
                scope: one.scope === 'all' ? 'project' : 'all',
                closedMost: CLOSED_PAGE,
              }))
            }
          />
          <Button
            key="closed"
            label={held.showClosed ? 'Hide closed' : 'Show closed'}
            onPress={async () => {
              const { showClosed } = await update($, view, one => ({
                ...one,
                showClosed: !one.showClosed,
                closedMost: CLOSED_PAGE,
              }))
              await (showClosed ? refreshShelf($) : trimShelf($))
            }}
          />
        </Box>
        {groups.length === 0 && (
          <Box marginTop={1}>
            <Text dimColor wrap="wrap">
              {hasLoaded
                ? 'Nothing open. Claude records defects, issues, tasks and decisions here as work turns them up.'
                : 'Reading the WIP folder…'}
            </Text>
          </Box>
        )}
        {groups.map(group => (
          <Box marginTop={1} flexDirection="column">
            <Box flexDirection="row" columnGap={1}>
              <Button
                plain
                key={`group:${group.category}`}
                label={`${collapsed.includes(group.category) ? '▸' : '▾'} ${HEADING[group.category]}`}
                onPress={() => collapse($, group.category)}
              />
              <Text dimColor>{String(group.total)}</Text>
            </Box>
            {!collapsed.includes(group.category) &&
              group.members.map(one => {
              const origin = isAll ? ` · ${nameOf(one.project)}` : ''
              const label = `${MARK[one.status]}${one.title}${origin}`
              const badge =
                one.status === 'in_progress'
                  ? { ...WORKING, key: `working:${one.id}` }
                  : freshIds.has(one.id)
                    ? { ...FRESH, key: `new:${one.id}` }
                    : undefined
              // A claim a day old or more says its age, `3d`: the session
              // that made it may be gone.
              const claimed = ages[one.id] ?? 0
              const age = claimed > 0 ? `${claimed}d ` : ''
              // The mark and its space, and the age, come out of the title's
              // room.
              const room =
                columns - 6 - (badge === undefined ? 0 : 2) - age.length

              return (
                <Box flexDirection="row">
                  <Text {...tone(one.priority)}>{`${TAG[one.priority]} `}</Text>
                  {badge !== undefined && (
                    <Box key={badge.key}>
                      <Text color={badge.color}>{`${badge.mark} `}</Text>
                    </Box>
                  )}
                  {age !== '' && (
                    <Box key={`age:${one.id}`}>
                      <Text dimColor>{age}</Text>
                    </Box>
                  )}
                  <Button
                    plain
                    key={`open:${one.id}`}
                    label={fit(label, room)}
                    dimColor={!isOpen(one)}
                    onPress={() => show($, one.id)}
                  />
                </Box>
              )
            })}
          </Box>
        ))}
        {more > 0 && (
          <Box marginTop={1}>
            <Button
              key="more"
              label={`Show more closed (${more} left)`}
              onPress={() =>
                update($, view, (one): WipView => ({
                  ...one,
                  closedMost: (one.closedMost ?? CLOSED_PAGE) + CLOSED_PAGE,
                }))
              }
            />
          </Box>
        )}
      </Box>
    )
  })
}
