import { expect, mock, test } from 'claude-code/testing'
import type { ElementQuery, Engine, FoundElement } from 'claude-code/testing'
import type { On, RenderSurface, RenderViewport, UiPane } from 'claude-code'

// The runtime's own timer, in real time, which the engine's declarations
// leave out: the mocked clock moves only when a test moves it, and a host
// slow in real time is what a hook's budget is measured against.
declare function setTimeout(callback: () => void, ms: number): unknown

const DIR = '/home/t/.claude/wip/items'
const PANE = {
  plugin: 'wip',
  component: 'Pane',
  requestId: 'wip',
  props: {
    title: 'WIP',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const
// The terminal in its fullscreen layout, which docks a pane beside the
// transcript, and on its main screen, which seats one above the prompt.
const FULLSCREEN = { columns: 100, rows: 40, isFullscreen: true }
const MAIN_SCREEN = { columns: 100, rows: 40, isFullscreen: false }
const BAND = {
  plugin: 'wip',
  component: 'AbovePrompt',
  viewport: FULLSCREEN,
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

// The host hands a hook the path as this machine spells it (`C:\home\t` on
// Windows): the folder in memory is keyed by the POSIX spelling.
const posix = (path: string) =>
  path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

// What a world is like beyond its defaults: the environment the session sees
// (HOME alone unless given), whether the folder is there before anything is
// written to it, why the host does not place the pane, when it does not, why
// a hook refuses to close it, when one does, and the surfaces the session
// draws on as it starts (the terminal alone unless given).
type Setting = {
  env?: Record<string, string>
  /** What the plugin's own store holds as the session starts. */
  store?: Record<string, unknown>
  hasFolder?: boolean
  notPlaced?: string
  closeRefused?: string
  surfaces?: RenderSurface[]
}

// The world beneath the mod: a folder in memory, a session rooted at `root`,
// the prompts the mod submits, the toasts and status lines it shows. `submit`
// says what becomes of a prompt: it enters, a hook drops it, or the call
// rejects.
const world = (
  on: On,
  root = '/work/app',
  submit: 'enter' | 'drop' | 'reject' = 'enter',
  setting: Setting = {},
) => {
  const files = new Map<string, string>()
  // Directories inside the folder, which the listing reports beside files.
  const dirs = new Set<string>()
  // When each file was last written, as the listing reports it.
  const written = new Map<string, number>()
  const overwritten: string[] = []
  const reads: string[] = []
  const prompts: string[] = []
  const toasts: string[] = []
  const statuses: (string | undefined)[] = []
  const logs: string[] = []
  const opened: { id: string; focus?: boolean }[] = []
  // The body rows each open asked for, in the order opened.
  const rows: (number | undefined)[] = []
  const closed: string[] = []
  // The pane as the host holds it, undefined while it is not open.
  let pane: UiPane | undefined
  const clock = mock.clock(on, { now: 1_700_000_000_000 })
  mock.env(on, setting.env ?? { HOME: '/home/t' })
  // The plugin's own store, as the engine keeps it across sessions.
  const store = new Map<string, unknown>(Object.entries(setting.store ?? {}))
  on('store.get', ($, e) => ({ value: store.get(e.key) }))
  on('store.set', ($, e) => {
    store.set(e.key, e.value)

    return { value: undefined }
  })
  on('store.delete', ($, e) => {
    store.delete(e.key)

    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...store.keys()] }))
  // The session's root as the host answers it now: `/cd` moves it.
  let here = root
  // How many of the next listings fail.
  let failing = 0
  // While set, every listing waits on it: the host is slow to list the folder.
  let held: Promise<void> | undefined
  let release: (() => void) | undefined
  // The same for every write, and for every removal.
  let heldWrites: Promise<void> | undefined
  let releaseWrites: (() => void) | undefined
  let heldRemovals: Promise<void> | undefined
  let releaseRemovals: (() => void) | undefined
  // How long, in real milliseconds, the host takes over each look at the
  // folder, each listing and each write: a slow mount.
  let lag = 0
  const slowly = async () => {
    if (lag > 0) {
      await new Promise<void>(resolve => setTimeout(resolve,lag))
    }
  }
  // How many of the next writes the folder takes before it refuses the ones
  // after them, and how many of those it refuses.
  let spared = 0
  // The end of the name of each file whose reads fail for now: a lock another
  // process holds, which passes.
  let locked: string | undefined
  let refusing = 0
  // The clients attached to the session, the terminal's own first.
  const roster = (setting.surfaces ?? ['terminal']).map((surface, index) => ({
    surface,
    clientId: `start-${index}`,
  }))

  on('fs.exists', async ($, e) => {
    await slowly()

    return {
      value:
        (posix(e.path) === DIR && setting.hasFolder !== false) ||
        files.has(posix(e.path)) ||
        [...files.keys()].some(path => path.startsWith(`${posix(e.path)}/`)),
    }
  })
  // When the folder was listed, each time.
  const listings: number[] = []
  on('fs.list', async ($, e) => {
    listings.push(clock.now())

    if (failing > 0) {
      failing -= 1
      throw new Error('EIO: the disk is unavailable')
    }

    if (held !== undefined) {
      await held
    }

    await slowly()

    const inside = (path: string) => path.startsWith(`${posix(e.path)}/`)

    return {
      value: [
        ...[...dirs].filter(inside).map(path => ({
          name: path.slice(posix(e.path).length + 1),
          kind: 'dir' as const,
          size: 0,
          mtimeMs: 0,
          isLink: false,
        })),
        ...[...files.keys()].filter(inside).map(path => ({
          name: path.slice(posix(e.path).length + 1),
          kind: 'file' as const,
          size: files.get(path)?.length ?? 0,
          mtimeMs: written.get(path) ?? 0,
          isLink: false,
        })),
      ],
    }
  })
  on('fs.read', ($, e) => {
    reads.push(posix(e.path))

    if (locked !== undefined && posix(e.path).endsWith(locked)) {
      throw new Error('EBUSY: resource busy or locked')
    }

    const text = files.get(posix(e.path))

    if (text === undefined) {
      throw new Error(`ENOENT: ${e.path}`)
    }

    return { value: text }
  })
  on('fs.write', async ($, e) => {
    await heldWrites
    await slowly()

    if (spared > 0) {
      spared -= 1
    } else if (refusing > 0) {
      refusing -= 1

      return { deny: 'ENOSPC: no space left on device' }
    }

    if (files.has(posix(e.path))) {
      overwritten.push(posix(e.path))
    }

    writes.push(posix(e.path))
    files.set(posix(e.path), e.text)
    written.set(posix(e.path), clock.now())

    return { value: undefined }
  })
  // How many of the next renames the host refuses, and each write's path.
  let unrenamable = 0
  const writes: string[] = []
  // While set, the next record written lands empty, as one cut off does.
  let torn = false
  on('fs.rename', ($, e) => {
    const [from, to] = [posix(e.from), posix(e.to)]

    if (unrenamable > 0) {
      unrenamable -= 1
      throw new Error('EPERM: operation not permitted')
    }

    files.set(to, torn ? '' : (files.get(from) ?? ''))
    torn = false
    written.set(to, clock.now())
    files.delete(from)
    written.delete(from)

    return { value: undefined }
  })
  // Each path the mod asked the host to remove; how many of the next removals
  // the host refuses; and each command the mod ran, which it never should.
  const removals: string[] = []
  let unremovable = 0
  const commands: string[][] = []
  on('fs.remove', async ($, e) => {
    const path = posix(e.path)
    removals.push(path)
    await heldRemovals

    if (unremovable > 0) {
      unremovable -= 1

      return { deny: 'EPERM: operation not permitted' }
    }

    if ([...files.keys()].some(file => file.startsWith(`${path}/`))) {
      return { deny: 'ENOTEMPTY: directory not empty' }
    }

    if (path.endsWith('.json') && !files.has(path)) {
      return { deny: 'ENOENT: no such file or directory' }
    }

    files.delete(path)
    written.delete(path)

    return { value: undefined }
  })
  on('process.run', ($, e) => {
    commands.push([...e.argv])

    return { deny: 'no command runs here' }
  })
  on('session.root', () => ({ value: here }))
  on('session.id', () => ({ value: 'session-1' }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.end', ($, e) => ({ sessionId: e.sessionId }))
  on('session.surfaces', () => ({
    value: [...new Set(roster.map(client => client.surface))],
  }))
  on('session.attach', ($, e) => {
    roster.push({ surface: e.surface, clientId: e.clientId })

    return { clientId: e.clientId }
  })
  on('session.detach', ($, e) => {
    roster.splice(
      roster.findIndex(client => client.clientId === e.clientId),
      1,
    )

    return { clientId: e.clientId }
  })
  on('command.register', ($, e) => ({ value: { command: e.name } }))
  on('tool.register', ($, e) => ({
    value: { tool: `mcp__wip__${e.name}` },
  }))
  on('ui.open', ($, e) => {
    opened.push({ id: e.id, focus: e.focus })
    rows.push(e.rows)
    // An open raises the pane in front of any other.
    pane = {
      id: e.id,
      title: e.title ?? e.id,
      isShown: true,
      isFocused: e.focus === true,
      isPlaced: setting.notPlaced === undefined,
    }

    return {
      value:
        setting.notPlaced === undefined
          ? { isPlaced: true as const }
          : { isPlaced: false as const, reason: setting.notPlaced },
    }
  })
  on('ui.panes', () => ({ value: pane === undefined ? [] : [pane] }))
  on('ui.close', ($, e) => {
    if (setting.closeRefused !== undefined) {
      return { deny: setting.closeRefused }
    }

    closed.push(e.id)
    pane = undefined

    return { value: undefined }
  })
  // What the band shows when the mod draws nothing of its own there.
  on('ui.render', { component: 'AbovePrompt' }, ($, e) =>
    $.ui.resolve(e).Box({ key: 'beneath' }),
  )
  // What a reply shows when the mod draws nothing of its own there.
  on('ui.render', { component: 'AssistantMessage' }, ($, e) =>
    $.ui.resolve(e).Box({ key: 'beneath' }),
  )
  on('ui.log', ($, e) => {
    logs.push(e.text)

    return { value: undefined }
  })
  on('ui.status', ($, e) => {
    statuses.push(e.text)

    return { value: undefined }
  })
  on('ui.toast', ($, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })
  on('prompt.submit', ($, e) => {
    if (submit === 'reject') {
      throw new Error('the prompt queue is closed')
    }

    if (submit === 'drop') {
      return { drop: 'blocked by a hook' }
    }

    prompts.push(e.text)

    return { text: e.text }
  })

  // The ids of the items the folder holds, in the order first written.
  const ids = () => [
    ...new Set(
      [...files.keys()].map(
        path => path.slice(DIR.length + 1).split('.')[0] ?? '',
      ),
    ),
  ]

  // A change record another session wrote, which this one has not read yet:
  // written now, and dated now unless `at` says otherwise.
  const elsewhere = (change: {
    id: string
    set?: Record<string, unknown>
    note?: string
    at?: number
  }) => {
    const at = change.at ?? clock.now()
    const path = `${DIR}/${change.id}.${at.toString(36)}.other${files.size}.json`
    files.set(
      path,
      JSON.stringify({ sessionId: 'session-2', set: {}, note: '', at, ...change }),
    )
    written.set(path, clock.now())
  }

  // A file of the folder as it stands now, written by hand or by a session.
  const put = (name: string, text: string) => {
    files.set(`${DIR}/${name}`, text)
    written.set(`${DIR}/${name}`, clock.now())
  }

  // The folder's files that name `id`, in the order first written.
  const filesOf = (id: string) =>
    [...files.keys()].filter(path => path.startsWith(`${DIR}/${id}.`))

  return {
    files,
    dirs,
    overwritten,
    reads,
    prompts,
    toasts,
    statuses,
    logs,
    opened,
    rows,
    closed,
    clock,
    ids,
    elsewhere,
    put,
    filesOf,
    // The pane as the host holds it now, and how the person then moves it:
    // behind another pane's tab, or waiting unplaced.
    pane: () => pane,
    seat: (state: Partial<UiPane>) => {
      pane = pane === undefined ? undefined : { ...pane, ...state }
    },
    cd: (path: string) => {
      here = path
    },
    removals,
    commands,
    listings,
    store,
    failRemovals: (times: number) => {
      unremovable = times
    },
    failListing: (times: number) => {
      failing = times
    },
    // Reads of files whose name ends so fail from now; undefined ends it.
    lockReads: (ending: string | undefined) => {
      locked = ending
    },
    // Every listing from now waits until `releaseListings`, as on a slow
    // mount; the listings begun meanwhile are counted as they begin.
    holdListings: () => {
      held = new Promise<void>(resolve => {
        release = resolve
      })
    },
    releaseListings: () => {
      release?.()
      held = undefined
      release = undefined
    },
    writes,
    failRenames: (times: number) => {
      unrenamable = times
    },
    tearNext: () => {
      torn = true
    },
    holdWrites: () => {
      heldWrites = new Promise<void>(resolve => {
        releaseWrites = resolve
      })
    },
    releaseWrites: () => {
      releaseWrites?.()
      heldWrites = undefined
    },
    holdRemovals: () => {
      heldRemovals = new Promise<void>(resolve => {
        releaseRemovals = resolve
      })
    },
    releaseRemovals: () => {
      releaseRemovals?.()
      heldRemovals = undefined
    },
    // Each look at the folder, listing and write from now takes `ms` of real
    // time, as on a slow mount; 0 makes the host quick again. Kept under a
    // hook's budget: a hook of this world's that outran it would be skipped.
    slowHost: (ms: number) => {
      lag = ms
    },
    // The folder takes the next `after` writes, then refuses `times` of them.
    refuseWrites: (times: number, after = 0) => {
      spared = after
      refusing = times
    },
  }
}

const start = { cwd: '/work/app', surface: 'terminal', isInteractive: true } as const

let calls = 0
const call = ($: Engine, tool: string, args: Record<string, unknown>) =>
  $.tool.call({
    tool: `mcp__wip__${tool}`,
    tool_use_id: `call-${(calls += 1)}`,
    ...args,
  })

// The pane header's counts, as drawn.
const counts = async (ui: Drawing) => (await ui.find({ key: 'counts' }))?.text

// The band's counts, as drawn; undefined when the mod draws none there.
const band = async (ui: Drawing) => (await ui.find({ key: 'band' }))?.text

// Whether the band shows what is beneath the mod, the mod drawing nothing.
const yields = async (ui: Drawing) =>
  (await ui.find({ key: 'beneath' })) !== undefined &&
  (await ui.find({ key: 'toggle' })) === undefined

type Drawing = {
  find: (query: ElementQuery) => Promise<FoundElement | undefined>
  findAll: (query: ElementQuery) => Promise<FoundElement[]>
}

// The list's rows, as drawn, in order.
const rows = async (ui: Drawing) =>
  (await ui.findAll({ type: 'Button' }))
    .filter(button => button.key?.startsWith('open:'))
    .map(button => button.text)

// The keys of the buttons a drawing offers, in order.
const actions = async (ui: Drawing) =>
  (await ui.findAll({ type: 'Button' })).map(button => button.key)

// The mark an item's row carries: in progress, new, or none.
const markOf = async (ui: Drawing, id: string) => {
  if ((await ui.find({ key: `working:${id}` })) !== undefined) {
    return 'working'
  }

  return (await ui.find({ key: `new:${id}` })) === undefined ? 'none' : 'new'
}

const MINUTE = 60 * 1000

// One item in full, as Claude reads it.
const full = async ($: Engine, id: string) =>
  String((await call($, 'list', { id })).result)

const DEFECT = {
  title: 'Retry loop never backs off',
  category: 'defect',
  priority: 'high',
  detail: 'src/retry.ts:40 retries at once, forever.',
}
const DECISION = {
  title: 'Which queue do we standardise on?',
  category: 'decision',
  priority: 'critical',
  detail: 'Two queues are in use.',
  options: [
    { label: 'Keep SQS', detail: 'No migration.' },
    { label: 'Move to Kafka' },
  ],
  recommendation: 'Keep SQS until volume demands more.',
}

test('what Claude records is listed by category and priority, on each surface', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)

  const added = await call($, 'add', { items: [DEFECT, DECISION] })
  expect(String(added.result)).toMatch('Retry loop never backs off')
  expect(ids()).toHaveLength(2)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await counts(ui)).toBe('2 open, ● 2 new, 1 to decide')

    const rows = (await ui.findAll({ type: 'Button' }))
      .filter(button => button.key?.startsWith('open:'))
      .map(button => button.text)
    expect(rows).toEqual([
      'Which queue do we standardise on?',
      'Retry loop never backs off',
    ])
    await ui.unmount()
  }
})

test('an item opens in detail, and Fix now hands it to Claude', async ($, on) => {
  const { prompts, toasts, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${id}` })
  expect(await ui.find({ type: 'Markdown' })).toBeDefined()

  await ui.press({ key: 'fix' })
  expect(prompts).toHaveLength(1)
  expect(prompts[0]).toMatch('src/retry.ts:40')
  expect(prompts[0]).toMatch(`mcp__wip__update for ${id}`)
  expect(await full($, id)).toMatch('in progress')
  expect(toasts.at(-1)).toMatch('Sent to Claude')
  await ui.unmount()
})

test('choosing an option records the decision and tells Claude', async ($, on) => {
  const { prompts, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DECISION] })
  const id = ids()[0] ?? ''

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${id}` })
  await ui.press({ key: 'option:1' })

  expect(prompts[0]).toMatch('I have decided this WIP item: "Move to Kafka"')
  expect(await full($, id)).toMatch('Resolution: Decided: Move to Kafka')
  await ui.unmount()
})

test("another session's items arrive on the poll, under All projects", async ($, on) => {
  const { clock, elsewhere } = world(on)
  await $.session.start(start)
  elsewhere({
    id: 'zz99zz99',
    set: {
      title: 'Flaky login test',
      category: 'issue',
      priority: 'low',
      status: 'open',
      project: '/work/other',
    },
  })
  await clock.advance(5000)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ key: 'open:zz99zz99' })).toBeUndefined()

  await ui.press({ key: 'scope' })
  expect((await ui.find({ key: 'open:zz99zz99' }))?.text).toMatch(
    'Flaky login test',
  )
  await ui.unmount()
})

test('a session that loses the state it wrote while it started still shows its items', async ($, on) => {
  const { clock, elsewhere } = world(on)
  // A session that is resumed: the host holds none of what the mod wrote to
  // state in session.start.
  let isStarting = true
  on('state.set', ($, e, next) =>
    isStarting ? { value: { isSet: true, version: 0 } } : next(e),
  )
  elsewhere({
    id: 'aa11aa11',
    set: {
      title: 'Recorded before the restart',
      category: 'task',
      priority: 'medium',
      status: 'open',
      project: '/work/app',
    },
  })
  await $.session.start(start)
  isStarting = false

  expect(String((await call($, 'list', {})).result)).toMatch(
    'Recorded before the restart',
  )

  await clock.advance(5000)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ key: 'open:aa11aa11' }))?.text).toMatch(
    'Recorded before the restart',
  )
  await ui.unmount()
})

test('marking an item done takes it off the list', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''

  const updated = await call($, 'update', {
    id,
    status: 'done',
    resolution: 'Added exponential backoff.',
  })
  expect(String(updated.result)).toMatch('done')

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ key: `open:${id}` })).toBeUndefined()
  expect(await counts(ui)).toBe('0 open')
  await ui.unmount()
})

test('edits two sessions make to one item both stand, and no file is rewritten', async ($, on) => {
  const { overwritten, clock, ids, elsewhere } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''

  // The other session closes the item; this one, not having polled, adds a
  // note and raises the priority.
  await clock.advance(10)
  elsewhere({ id, set: { status: 'done', resolution: 'Fixed over there.' } })
  await call($, 'update', { id, priority: 'critical', note: 'Seen again in CI.' })

  const item = await full($, id)
  expect(item).toMatch('critical priority, done')
  expect(item).toMatch('Resolution: Fixed over there.')
  expect(item).toMatch('Seen again in CI.')
  expect(overwritten).toEqual([])
})

test('each new item has an id of its own: 8 random characters', async ($, on) => {
  const { overwritten, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', {
    items: Array.from({ length: 50 }, (_, index) => ({
      ...DEFECT,
      title: `Defect ${index}`,
    })),
  })

  expect(ids()).toHaveLength(50)
  expect(ids().every(id => /^[a-z0-9]{8}$/.test(id))).toBe(true)
  expect(overwritten).toEqual([])
})

test('recording a title again does not reopen an item another session closed', async ($, on) => {
  const { clock, ids, elsewhere } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const first = ids()[0] ?? ''

  await clock.advance(10)
  elsewhere({ id: first, set: { status: 'done', resolution: 'Fixed over there.' } })
  const again = await call($, 'add', { items: [DEFECT] })

  expect(String(again.result)).not.toMatch('already on the WIP list')
  expect(ids()).toHaveLength(2)
  expect(await full($, first)).toMatch('high priority, done')
  expect(await full($, first)).toMatch('Resolution: Fixed over there.')
})

test('a project path keeps its whitespace when its items are read back', async ($, on) => {
  const { clock, ids } = world(on, '/work/my  app')
  await $.session.start({ ...start, cwd: '/work/my  app' })
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''

  // The poll reads back the record this session wrote.
  await clock.advance(5000)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ key: `open:${id}` })).toBeDefined()
  expect(await counts(ui)).toBe('1 open, ● 1 new')
  expect(await full($, id)).toMatch('Recorded in /work/my  app.')
  await ui.unmount()
})

for (const refusal of ['drop', 'reject'] as const) {
  test(`a prompt that does not enter (${refusal}) is said so, and the item is unchanged`, async ($, on) => {
    const { toasts, ids } = world(on, '/work/app', refusal)
    await $.session.start(start)
    await call($, 'add', { items: [DEFECT] })
    const id = ids()[0] ?? ''

    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await ui.press({ key: `open:${id}` })
    await ui.press({ key: 'fix' })

    expect(toasts.at(-1)).toMatch(`${id} was not sent to Claude`)
    expect(toasts.some(toast => toast.startsWith('Sent to Claude'))).toBe(false)
    expect(await full($, id)).toMatch('high priority, open')
    expect(await ui.find({ key: 'fix' })).toBeDefined()
    await ui.unmount()
  })
}

test('a batch over the limit is refused whole, not cut short', async ($, on) => {
  const { files, toasts } = world(on)
  await $.session.start(start)

  const refused = await call($, 'add', {
    items: Array.from({ length: 51 }, (_, index) => ({
      ...DEFECT,
      title: `Defect ${index}`,
    })),
  })

  expect(refused.deny).toMatch('at most 50 items in one call and got 51')
  expect(files.size).toBe(0)
  expect(toasts).toEqual([])
})

test('a note is kept whole or refused, never cut', async ($, on) => {
  const { files, clock, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''
  const written = files.size

  const refused = await call($, 'update', { id, note: 'n'.repeat(10001) })
  expect(refused.deny).toMatch('10001 characters and the limit is 10000')
  expect(files.size).toBe(written)

  const longest = `${'n'.repeat(9990)} THE-END`
  await call($, 'update', { id, note: longest })
  await call($, 'update', { id, note: 'A second note.' })
  await clock.advance(5000)

  const item = await full($, id)
  expect(item).toMatch(longest)
  expect(item).toMatch('A second note.')
})

test('an item kept as one whole file is read, and changed without rewriting it', async ($, on) => {
  const { files, overwritten } = world(on)
  const whole = JSON.stringify({
    id: 'ab12',
    title: 'Timeouts are not configurable',
    category: 'issue',
    priority: 'medium',
    status: 'open',
    detail: 'The 30 s timeout is a constant in src/client.ts:12.',
    options: [],
    recommendation: '',
    resolution: '',
    project: '/work/app',
    sessionId: 'session-0',
    createdAt: 1_699_000_000_000,
    updatedAt: 1_699_000_000_000,
  })
  files.set(`${DIR}/ab12.json`, whole)
  await $.session.start(start)

  expect(await full($, 'ab12')).toMatch('src/client.ts:12')

  await call($, 'update', { id: 'ab12', status: 'done', resolution: 'Made it an option.' })
  expect(await full($, 'ab12')).toMatch('medium priority, done')
  expect(files.get(`${DIR}/ab12.json`)).toBe(whole)
  expect(overwritten).toEqual([])
})

test('the detail view draws the whole of a long detail', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  const paragraphs = Array.from(
    { length: 190 },
    (_, index) => `para-${index} ${'x'.repeat(88)}`,
  )
  const detail = paragraphs.join('\n\n')
  expect(detail.length).toBeGreaterThan(18000)
  await call($, 'add', { items: [{ ...DEFECT, detail }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${ids()[0] ?? ''}` })

  const drawn = (await ui.findAll({ type: 'Markdown' })).map(element =>
    String(element.props.text),
  )
  expect(drawn.length).toBeGreaterThan(1)
  expect(drawn.every(text => text.length <= 10000)).toBe(true)
  expect(drawn.join('\n\n')).toBe(detail)
  await ui.unmount()
})

test('an item sent to Claude is marked in progress, not new, in the list, the header and the band', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''
  const bar = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await band(bar)).toBe('1 open, ● 1 new')

  const sender = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await markOf(sender, id)).toBe('new')
  await sender.press({ key: `open:${id}` })
  await sender.press({ key: 'fix' })
  await sender.press({ key: 'back' })
  await sender.unmount()

  expect(await band(bar)).toBe('1 open, » 1 in progress')
  await bar.unmount()

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await markOf(ui, id)).toBe('working')
    expect((await ui.find({ key: `working:${id}` }))?.text).toBe('» ')
    expect(await counts(ui)).toBe('1 open, » 1 in progress')
    await ui.unmount()
  }
})

test('an item is new for ten minutes from when it was recorded, and the poll that ends them takes the mark away', async ($, on) => {
  const { toasts, clock, elsewhere } = world(on)
  await $.session.start(start)
  const recorded = clock.now()
  elsewhere({
    id: 'nn11nn11',
    set: {
      title: 'Cache is never evicted',
      category: 'defect',
      priority: 'medium',
      status: 'open',
      project: '/work/app',
    },
  })
  await clock.advance(5000)
  expect(toasts).toHaveLength(1)

  const terminal = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const desktop = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const bars = [
    await $.ui.mount({ ...BAND, surface: 'terminal' }),
    await $.ui.mount({ ...BAND, surface: 'desktop' }),
  ]

  // The last poll before the ten minutes are up.
  await clock.advance(recorded + 10 * MINUTE - 5000 - clock.now())

  for (const ui of [terminal, desktop]) {
    expect(await markOf(ui, 'nn11nn11')).toBe('new')
    expect(await counts(ui)).toBe('1 open, ● 1 new')
  }

  for (const bar of bars) {
    expect(await band(bar)).toBe('1 open, ● 1 new')
  }

  // The poll at ten minutes to the millisecond: no longer new.
  await clock.advance(5000)
  expect(clock.now() - recorded).toBe(10 * MINUTE)

  for (const ui of [terminal, desktop]) {
    expect(await markOf(ui, 'nn11nn11')).toBe('none')
    expect(await counts(ui)).toBe('1 open')
    await ui.unmount()
  }

  for (const bar of bars) {
    expect(await band(bar)).toBe('1 open')
    await bar.unmount()
  }

  // Aging is not an arrival.
  expect(toasts).toHaveLength(1)
})

test('a poll that finds nothing changed writes nothing to state', async ($, on) => {
  const { clock } = world(on)
  const writes: string[] = []
  on('state.set', ($, e, next) => {
    writes.push(String(e.key))

    return next(e)
  })
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  // The first poll reads back the record this session wrote.
  await clock.advance(5000)
  writes.length = 0

  await clock.advance(30000)
  expect(writes).toEqual([])
})

test("another session's item arrives marked new when it was recorded a moment ago, and unmarked when long ago", async ($, on) => {
  const { toasts, clock, elsewhere } = world(on)
  await $.session.start(start)
  const set = {
    category: 'issue',
    priority: 'low',
    status: 'open',
    project: '/work/app',
  }
  elsewhere({ id: 'rr11rr11', set: { ...set, title: 'Recorded a moment ago' } })
  elsewhere({
    id: 'oo11oo11',
    at: clock.now() - 11 * MINUTE,
    set: { ...set, title: 'Recorded eleven minutes ago' },
  })
  await clock.advance(5000)

  expect(toasts.at(-1)).toBe('WIP: 2 new items from other sessions')

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await markOf(ui, 'rr11rr11')).toBe('new')
    expect(await markOf(ui, 'oo11oo11')).toBe('none')
    expect(await counts(ui)).toBe('2 open, ● 1 new')
    await ui.unmount()
  }
})

test('the detail view says whether this session or another is working on an item', async ($, on) => {
  const { clock, ids, elsewhere } = world(on)
  await $.session.start(start)
  elsewhere({
    id: 'ww11ww11',
    set: {
      title: 'Logs leak tokens',
      category: 'defect',
      priority: 'critical',
      status: 'open',
      project: '/work/app',
    },
  })
  await clock.advance(5000)
  elsewhere({ id: 'ww11ww11', set: { status: 'in_progress' } })
  await clock.advance(5000)
  await call($, 'add', { items: [DEFECT] })
  const id = ids().find(one => one !== 'ww11ww11') ?? ''

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await markOf(ui, 'ww11ww11')).toBe('working')
    expect(await counts(ui)).toBe('2 open, » 1 in progress, ● 1 new')

    await ui.press({ key: 'open:ww11ww11' })
    expect((await ui.find({ key: 'working' }))?.text).toBe(
      '» In progress since 2023-11-14, in another session',
    )
    expect(await ui.find({ key: 'new' })).toBeUndefined()
    await ui.press({ key: 'back' })
    await ui.unmount()
  }

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${id}` })
  expect((await ui.find({ key: 'new' }))?.text).toMatch('New')
  expect(await ui.find({ key: 'working' })).toBeUndefined()

  await ui.press({ key: 'fix' })
  expect((await ui.find({ key: 'working' }))?.text).toMatch('in this session')
  expect(await ui.find({ key: 'new' })).toBeUndefined()
  await ui.unmount()
})

test('when two sessions take up one item, the later is the one shown working on it', async ($, on) => {
  const { clock, ids, elsewhere } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${id}` })
  await ui.press({ key: 'fix' })
  expect((await ui.find({ key: 'working' }))?.text).toMatch('in this session')

  await clock.advance(1000)
  elsewhere({ id, set: { status: 'in_progress' } })
  await clock.advance(5000)
  expect((await ui.find({ key: 'working' }))?.text).toMatch('in another session')

  // A note leaves the claim where it was.
  await call($, 'update', { id, note: 'Still reproduces.' })
  expect((await ui.find({ key: 'working' }))?.text).toMatch('in another session')

  await call($, 'update', { id, status: 'in_progress' })
  expect((await ui.find({ key: 'working' }))?.text).toMatch('in this session')
  await ui.unmount()
})

test('a closed item is never new, and reopening one ends its claim without making an old item new', async ($, on) => {
  const { clock, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''

  await call($, 'update', { id, status: 'done', resolution: 'Backed off.' })
  expect(String((await call($, 'list', { includeClosed: true })).result)).toBe(
    `${id} [defect, high, done] Retry loop never backs off`,
  )

  const closed = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await closed.press({ key: 'closed' })
  expect(await markOf(closed, id)).toBe('none')
  expect(await counts(closed)).toBe('0 open')
  await closed.unmount()

  // Newness goes by when the item was recorded, not when it last opened.
  await call($, 'update', { id, status: 'open' })
  expect(String((await call($, 'list', {})).result)).toMatch('[defect, high, open, new]')

  await call($, 'update', { id, status: 'in_progress' })
  await clock.advance(11 * MINUTE)
  await call($, 'update', { id, status: 'open' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await markOf(ui, id)).toBe('none')
    expect(await counts(ui)).toBe('1 open')

    await ui.press({ key: `open:${id}` })
    expect(await ui.find({ key: 'working' })).toBeUndefined()
    expect(await ui.find({ key: 'new' })).toBeUndefined()
    await ui.press({ key: 'back' })
    await ui.unmount()
  }
})

test('Claude reads which items are new and which are in progress', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT, DECISION] })
  const [defect, decision] = ids()
  await call($, 'update', { id: defect, status: 'in_progress' })

  const listed = String((await call($, 'list', {})).result).split('\n')
  expect(listed).toEqual([
    `${decision} [decision, critical, open, new] Which queue do we standardise on?`,
    `${defect} [defect, high, in progress] Retry loop never backs off`,
  ])
})

test('Claude is told to mark an item in progress when it takes one up', async ($, on) => {
  world(on)
  // No engine prompt beneath: the mod's section is the whole of it.
  on('prompt.compose', () => ({ sections: [] }))
  await $.session.start(start)

  const composed = await $.prompt.compose({
    model: 'claude-test',
    promptModel: 'claude-test',
    surfaces: ['terminal'],
    tools: ['mcp__wip__add'],
    outputStyle: null,
    traits: [],
  })
  const guidance = composed.sections.find(one => one.id === 'wip:tracking')
  expect(guidance?.text).toMatch(
    'When you start work on an item that is already on the WIP list, call mcp__wip__update with status "in_progress"',
  )
})

const DAY = 24 * 60 * MINUTE

// `/wip`, as the person types it.
const slashWip = ($: Engine) =>
  $.command.run({
    command: 'wip',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 120 },
  })

// An open item another session recorded, in `project`.
const recorded = (title: string, project = '/work/app') => ({
  title,
  category: 'issue',
  priority: 'low',
  status: 'open',
  project,
})

test("/wip opens and focuses the pane and says how many of this project's items are open", async ($, on) => {
  const { opened, ids, elsewhere } = world(on)
  await $.session.start(start)
  await call($, 'add', {
    items: [DEFECT, DECISION, { ...DEFECT, title: 'Already fixed' }],
  })
  await call($, 'update', { id: ids()[2], status: 'done' })
  elsewhere({ id: 'ot11ot11', set: recorded('Elsewhere', '/work/other') })
  // Recorded since the last poll: the command reads the folder itself.
  elsewhere({ id: 'jj11jj11', set: recorded('Arrived just now') })

  const ran = await slashWip($)

  expect(ran.text).toBe('WIP pane opened: 3 open in app.')
  expect(opened.at(-1)).toEqual({ id: 'wip', focus: true })
})

test('/wip says the pane is not shown, and why, when the host does not place it', async ($, on) => {
  const reason = 'the terminal is 100 columns wide, under the 110 a pane needs'
  world(on, '/work/app', 'enter', { notPlaced: reason })
  await $.session.start(start)

  const ran = await slashWip($)

  expect(ran.text).toBe(
    `WIP: 0 open in app. The pane is not shown: ${reason}.`,
  )
})

test('the WIP list section comes after the sections beneath it, and only when Claude has the add tool', async ($, on) => {
  world(on)
  const core = {
    id: 'engine:core',
    text: 'You are Claude Code.',
    scope: 'shared',
  } as const
  on('prompt.compose', () => ({ sections: [core] }))
  await $.session.start(start)
  const compose = (tools: string[]) =>
    $.prompt.compose({
      model: 'claude-test',
      promptModel: 'claude-test',
      surfaces: ['terminal'],
      tools,
      outputStyle: null,
      traits: [],
    })

  expect((await compose(['Read', 'Edit'])).sections).toEqual([core])
  expect(
    (await compose(['Read', 'mcp__wip__add'])).sections.map(one => one.id),
  ).toEqual(['engine:core', 'wip:tracking'])
})

test('an item with no title is skipped and said so, and the rest of the batch is recorded', async ($, on) => {
  const { toasts, ids } = world(on)
  await $.session.start(start)

  const added = await call($, 'add', {
    items: [
      { ...DEFECT, title: '' },
      { category: 'task', priority: 'low', detail: 'No title at all.' },
      { ...DEFECT, title: ' \t\n\u0007 ' },
      DEFECT,
    ],
  })

  expect(ids()).toHaveLength(1)
  expect(String(added.result)).toBe(
    [
      'Recorded on the WIP list:',
      '- skipped an item with no title',
      '- skipped an item with no title',
      '- skipped an item with no title',
      `- ${ids()[0]}: Retry loop never backs off`,
    ].join('\n'),
  )
  expect(toasts).toEqual(['WIP: 1 item recorded'])
})

test('a batch of items with no title records nothing and shows no toast', async ($, on) => {
  const { files, toasts } = world(on)
  await $.session.start(start)

  const added = await call($, 'add', { items: [{ ...DEFECT, title: '   ' }] })

  expect(String(added.result)).toBe(
    'Recorded on the WIP list:\n- skipped an item with no title',
  )
  expect(files.size).toBe(0)
  expect(toasts).toEqual([])
})

test('an item whose detail is over the limit is skipped whole, and one at the limit is kept whole', async ($, on) => {
  const { files, toasts, ids } = world(on)
  await $.session.start(start)
  const atLimit = `${'e'.repeat(19995)} END.`
  expect(atLimit).toHaveLength(20000)
  const longTitle = `Detail too long for ${'x'.repeat(60)}`

  const added = await call($, 'add', {
    items: [
      { ...DEFECT, title: longTitle, detail: 'd'.repeat(20001) },
      { ...DEFECT, title: 'Detail at the limit', detail: atLimit },
    ],
  })

  const id = ids()[0] ?? ''
  expect(ids()).toHaveLength(1)
  expect(String(added.result)).toBe(
    [
      'Recorded on the WIP list:',
      `- skipped "${longTitle.slice(0, 59)}…": its detail is 20001 characters and the limit is 20000`,
      `- ${id}: Detail at the limit`,
    ].join('\n'),
  )
  expect([...files.values()].some(text => text.includes('ddd'))).toBe(false)
  expect(await full($, id)).toMatch(atLimit)
  expect(toasts).toEqual(['WIP: 1 item recorded'])
})

test('an add with no items, or items that are not a list, records nothing', async ($, on) => {
  const { files, toasts } = world(on)
  await $.session.start(start)

  for (const [args, said] of [
    [{ items: [] }, 'Nothing recorded: `items` was empty.'],
    [
      { items: 'Retry loop never backs off' },
      'Nothing recorded: `items` must be a list of items.',
    ],
    [{}, 'Nothing recorded: `items` must be a list of items.'],
  ] as const) {
    expect(String((await call($, 'add', args)).result)).toBe(said)
  }

  expect(files.size).toBe(0)
  expect(toasts).toEqual([])
})

test('recording the title of an open item again refreshes what the draft gives and keeps the rest', async ($, on) => {
  const { overwritten, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DECISION] })
  const id = ids()[0] ?? ''
  await call($, 'update', {
    id,
    status: 'in_progress',
    note: 'Looked at the volumes.',
    resolution: 'Leaning to SQS.',
  })

  // Case and whitespace aside, the same title; empty fields keep what is held.
  const again = await call($, 'add', {
    items: [
      {
        title: '  which QUEUE do   we\tstandardise on?  ',
        category: 'decision',
        priority: 'low',
        detail: 'Three queues are in use now.',
        options: [],
        recommendation: '',
      },
    ],
  })

  expect(String(again.result)).toBe(
    `Recorded on the WIP list:\n- ${id}: already on the WIP list, refreshed`,
  )
  expect(ids()).toEqual([id])
  expect(await full($, id)).toBe(
    [
      `WIP item ${id} (decision, low priority, in progress): Which queue do we standardise on?`,
      'Recorded in /work/app.',
      'Three queues are in use now.',
      'Options:\n- Keep SQS: No migration.\n- Move to Kafka',
      'Recommendation: Keep SQS until volume demands more.',
      'Resolution: Leaning to SQS.',
      'Note, 2023-11-14: Looked at the volumes.',
    ].join('\n\n'),
  )

  // Options and a recommendation given replace the held ones; a blank detail
  // and an unknown priority do not.
  await call($, 'add', {
    items: [
      {
        title: DECISION.title,
        category: 'decision',
        priority: 'urgent',
        detail: '   ',
        options: [{ label: 'Move to NATS' }],
        recommendation: 'Move to NATS.',
      },
    ],
  })

  const item = await full($, id)
  expect(item).toMatch('(decision, low priority, in progress)')
  expect(item).toMatch('Three queues are in use now.')
  expect(item).toMatch('Options:\n- Move to NATS\n\n')
  expect(item).toMatch('Recommendation: Move to NATS.')
  expect(overwritten).toEqual([])
})

test('the same title is a separate item in another project, and one item when twice in a batch', async ($, on) => {
  const { toasts, clock, ids, elsewhere } = world(on)
  await $.session.start(start)
  elsewhere({
    id: 'ot11ot11',
    set: { ...recorded(DEFECT.title, '/work/other') },
  })
  await clock.advance(5000)

  await call($, 'add', { items: [DEFECT] })
  expect(ids()).toHaveLength(2)

  const batch = await call($, 'add', {
    items: [
      { ...DEFECT, title: 'Cache grows without bound', priority: 'high' },
      { ...DEFECT, title: 'cache grows without bound', priority: 'low' },
    ],
  })

  const id = ids()[2] ?? ''
  expect(ids()).toHaveLength(3)
  expect(String(batch.result)).toBe(
    [
      'Recorded on the WIP list:',
      `- ${id}: Cache grows without bound`,
      `- ${id}: already on the WIP list, refreshed`,
    ].join('\n'),
  )
  expect(await full($, id)).toMatch('(defect, low priority, open)')
  expect(toasts.at(-1)).toBe('WIP: 2 items recorded')
})

test('two adds of one title made at once end as one item', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)

  const results = await Promise.all([
    call($, 'add', { items: [DEFECT] }),
    call($, 'add', { items: [{ ...DEFECT, priority: 'low' }] }),
  ])

  const id = ids()[0] ?? ''
  expect(ids()).toEqual([id])
  expect(results.map(one => String(one.result)).sort()).toEqual([
    `Recorded on the WIP list:\n- ${id}: Retry loop never backs off`,
    `Recorded on the WIP list:\n- ${id}: already on the WIP list, refreshed`,
  ])
})

test('what Claude sends is held to shape: one clean title line, options as labels, and known categories and priorities', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)

  const added = await call($, 'add', {
    items: [
      {
        title: '  Line one\n\tline\u0007 two\r\n   three  ',
        category: 'chore',
        priority: 'urgent',
        detail: 'Shaped.',
        options: [
          'Plain choice',
          { label: '' },
          { label: ' \t ', detail: 'A blank label.' },
          { detail: 'No label.' },
          { label: 'With detail', detail: 'Why.' },
        ],
      },
    ],
  })

  const id = ids()[0] ?? ''
  expect(String(added.result)).toBe(
    `Recorded on the WIP list:\n- ${id}: Line one line two three`,
  )
  expect(await full($, id)).toBe(
    [
      `WIP item ${id} (task, medium priority, open): Line one line two three`,
      'Recorded in /work/app.',
      'Shaped.',
      'Options:\n- Plain choice\n- With detail: Why.',
    ].join('\n\n'),
  )
})

test('an update of an id no item has is said so, and nothing is written', async ($, on) => {
  const { files } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const written = files.size

  const updated = await call($, 'update', { id: 'zz00zz00', status: 'done' })

  expect(String(updated.result)).toBe(
    'No WIP item has the id "zz00zz00". mcp__wip__list gives the ids.',
  )
  expect(files.size).toBe(written)
})

test('an update that gives nothing valid to change is said so, and nothing is written', async ($, on) => {
  const { files, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''
  const written = files.size

  for (const args of [
    { id },
    {
      id,
      status: 'finished',
      priority: 'urgent',
      category: 'bug',
      title: ' \n ',
      resolution: '\t',
      note: '  ',
    },
  ]) {
    expect(String((await call($, 'update', args)).result)).toBe(
      'Nothing to change: give a status, priority, category, title, resolution or note.',
    )
  }

  expect(files.size).toBe(written)
})

test('an update can retitle an item and move it to another category', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ key: 'group:defect' })).toBeDefined()

  const updated = await call($, 'update', {
    id,
    title: '  Retry loop\nspins the CPU ',
    category: 'issue',
  })

  expect(String(updated.result)).toBe(`Updated ${id}: open, high priority.`)
  expect(await ui.find({ key: 'group:defect' })).toBeUndefined()
  expect(await ui.find({ key: 'group:issue' })).toBeDefined()
  expect(await rows(ui)).toEqual(['Retry loop spins the CPU'])
  await ui.unmount()
})

test('an update finds an id given with whitespace around it, and records no blank resolution', async ($, on) => {
  const { files, ids, filesOf } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''

  const updated = await call($, 'update', {
    id: `  ${id}\n`,
    status: 'done',
    resolution: ' \n\t ',
  })

  expect(String(updated.result)).toBe(`Updated ${id}: done, high priority.`)
  expect(JSON.parse(files.get(filesOf(id).at(-1) ?? '') ?? '').set).toEqual({
    status: 'done',
  })
  expect(await full($, id)).not.toMatch('Resolution')
})

test("an update folds after another session's change even when that session's clock runs ahead", async ($, on) => {
  const { files, clock, ids, elsewhere, filesOf } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''
  const ahead = clock.now() + 60 * MINUTE
  elsewhere({ id, at: ahead, set: { priority: 'low' } })

  const updated = await call($, 'update', { id, priority: 'critical' })

  expect(String(updated.result)).toBe(`Updated ${id}: open, critical priority.`)
  expect(JSON.parse(files.get(filesOf(id).at(-1) ?? '') ?? '').at).toBe(
    ahead + 1,
  )
  await clock.advance(5000)
  expect(await full($, id)).toMatch('(defect, critical priority, open)')
})

test('Claude reading an id no item has, or an empty WIP list, is told so', async ($, on) => {
  world(on)
  await $.session.start(start)

  expect(String((await call($, 'list', {})).result)).toBe(
    'The WIP list has no matching items.',
  )
  expect(String((await call($, 'list', { id: 'zz00zz00' })).result)).toBe(
    'No WIP item has the id "zz00zz00".',
  )
})

test("Claude lists other projects' items, with their project, only when it asks for all", async ($, on) => {
  const { ids, elsewhere } = world(on)
  await $.session.start(start)
  elsewhere({
    id: 'zz99zz99',
    set: recorded('Flaky login test', '/work/other'),
  })
  await call($, 'add', { items: [DEFECT] })
  const id = ids().find(one => one !== 'zz99zz99') ?? ''

  expect(String((await call($, 'list', {})).result)).toBe(
    `${id} [defect, high, open, new] Retry loop never backs off`,
  )
  expect(String((await call($, 'list', { scope: 'all' })).result)).toBe(
    [
      `${id} [defect, high, open, new] Retry loop never backs off (app)`,
      'zz99zz99 [issue, low, open, new] Flaky login test (other)',
    ].join('\n'),
  )
})

test('Claude reads open items before closed ones, the most urgent first, and the latest changed first within a priority', async ($, on) => {
  const { clock, ids } = world(on)
  await $.session.start(start)
  const drafts = [
    ['Low', 'low'],
    ['Critical', 'critical'],
    ['Medium, changed last', 'medium'],
    ['Medium', 'medium'],
    ['High, done', 'high'],
    ['Critical, dismissed', 'critical'],
  ] as const

  for (const [title, priority] of drafts) {
    await call($, 'add', {
      items: [{ title, priority, category: 'task', detail: '' }],
    })
    await clock.advance(1000)
  }

  const [low, critical, touched, medium, done, dismissed] = ids()
  await call($, 'update', { id: done, status: 'done' })
  await call($, 'update', { id: dismissed, status: 'dismissed' })
  await call($, 'update', { id: touched, note: 'Seen again.' })

  const open = [
    `${critical} [task, critical, open, new] Critical`,
    `${touched} [task, medium, open, new] Medium, changed last`,
    `${medium} [task, medium, open, new] Medium`,
    `${low} [task, low, open, new] Low`,
  ]
  expect(String((await call($, 'list', {})).result)).toBe(open.join('\n'))
  expect(String((await call($, 'list', { includeClosed: true })).result)).toBe(
    [
      ...open,
      `${dismissed} [task, critical, dismissed] Critical, dismissed`,
      `${done} [task, high, done] High, done`,
    ].join('\n'),
  )
})

test('one item in full carries its options, recommendation, resolution and dated notes', async ($, on) => {
  const { clock, ids, elsewhere } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DECISION] })
  const id = ids()[0] ?? ''
  await call($, 'update', { id, status: 'done', resolution: 'Kept SQS.' })
  await call($, 'update', { id, note: 'Checked the volumes.' })
  // A note another session wrote the next day.
  elsewhere({ id, note: 'Volumes are flat.', at: clock.now() + DAY })

  expect(await full($, id)).toBe(
    [
      `WIP item ${id} (decision, critical priority, done): Which queue do we standardise on?`,
      'Recorded in /work/app.',
      'Two queues are in use.',
      'Options:\n- Keep SQS: No migration.\n- Move to Kafka',
      'Recommendation: Keep SQS until volume demands more.',
      'Resolution: Kept SQS.',
      'Note, 2023-11-14: Checked the volumes.',
      'Note, 2023-11-15: Volumes are flat.',
    ].join('\n\n'),
  )
})

test('Accept recommendation hands a decision to Claude and records that it was accepted', async ($, on) => {
  const { prompts, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DECISION] })
  const id = ids()[0] ?? ''

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${id}` })
  expect(await actions(ui)).toEqual([
    'back',
    'option:0',
    'option:1',
    'accept',
    'done',
    'dismiss',
    'lower',
  ])
  expect((await ui.find({ key: 'accept' }))?.text).toBe('Accept recommendation')

  await ui.press({ key: 'accept' })

  expect(prompts).toHaveLength(1)
  expect(prompts[0]).toMatch(
    /^I accept your recommendation for this WIP item\. Carry it out\.\n\nWIP item /,
  )
  const item = await full($, id)
  expect(item).toMatch('(decision, critical priority, in progress)')
  expect(item).toMatch(
    'Resolution: Accepted the recommendation: Keep SQS until volume demands more.',
  )
  await ui.unmount()
})

test('a decision with no recommendation offers no Accept, and only a decision offers no Fix now', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  await call($, 'add', {
    items: [
      { ...DECISION, recommendation: '' },
      { ...DEFECT, recommendation: 'Back off.' },
    ],
  })
  const [decision, defect] = ids()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${decision}` })
  expect(await actions(ui)).toEqual([
    'back',
    'option:0',
    'option:1',
    'done',
    'dismiss',
    'lower',
  ])

  await ui.press({ key: 'back' })
  await ui.press({ key: `open:${defect}` })
  expect(await actions(ui)).toEqual([
    'back',
    'fix',
    'done',
    'dismiss',
    'raise',
    'lower',
  ])
  await ui.unmount()
})

test('a direction typed on a decision is sent to Claude and recorded as how it was settled', async ($, on) => {
  const { prompts, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DECISION] })
  const id = ids()[0] ?? ''

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${id}` })
  await ui.input({ key: 'direct', text: '  Keep SQS, and revisit in Q3.  ' })

  expect(prompts).toHaveLength(1)
  expect(prompts[0]).toMatch(
    /^My direction for this WIP item: Keep SQS, and revisit in Q3\.\n\nWIP item /,
  )
  const item = await full($, id)
  expect(item).toMatch('(decision, critical priority, in progress)')
  expect(item).toMatch('Resolution: Directed: Keep SQS, and revisit in Q3.')
  await ui.unmount()
})

test('a direction typed on a defect is sent to Claude and records no resolution', async ($, on) => {
  const { prompts, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: `open:${id}` })
  await ui.input({
    key: 'direct',
    text: 'Use the jittered backoff from lib/retry.',
  })

  expect(prompts[0]).toMatch(
    /^My direction for this WIP item: Use the jittered backoff from lib\/retry\.\n\n/,
  )
  const item = await full($, id)
  expect(item).toMatch('(defect, high priority, in progress)')
  expect(item).not.toMatch('Resolution')
  await ui.unmount()
})

test('a blank direction sends nothing and changes nothing', async ($, on) => {
  const { files, prompts, toasts, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DECISION] })
  const id = ids()[0] ?? ''
  const written = files.size

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${id}` })
  await ui.input({ key: 'direct', text: ' \n\t ' })

  expect(prompts).toEqual([])
  expect(files.size).toBe(written)
  expect(toasts).toEqual(['WIP: 1 item recorded'])
  expect(await full($, id)).toMatch('(decision, critical priority, open)')
  await ui.unmount()
})

test('Show closed draws the 50 latest closed, and 50 more each press of Show more', async ($, on) => {
  const { clock, elsewhere } = world(on)
  // Item 0 closed longest ago, and the odd ones tasks.
  for (let n = 0; n < 120; n += 1) {
    elsewhere({
      id: `shut${String(n).padStart(4, '0')}`,
      at: clock.now() - 60_000 + n,
      set: {
        ...DEFECT,
        title: `Closed ${n}`,
        category: n % 2 === 0 ? 'defect' : 'task',
        status: 'done',
        project: '/work/app',
      },
    })
  }
  await $.session.start(start)
  await call($, 'add', { items: [{ ...DEFECT, title: 'Still open' }] })

  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const more = async () => (await ui.find({ key: 'more' }))?.text
    expect(await more()).toBeUndefined()

    await ui.press({ key: 'closed' })
    const first = await rows(ui)
    expect(first).toHaveLength(51)
    expect(first[0]).toBe('Still open')
    expect(first).toContain('✓ Closed 119')
    expect(first).toContain('✓ Closed 70')
    expect(first).not.toContain('✓ Closed 69')
    expect(await more()).toBe('Show more closed (70 left)')
    // The headings count every item, drawn or not.
    expect(await ui.find({ type: 'Text', text: '61' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '60' })).toBeDefined()

    await ui.press({ key: 'more' })
    expect(await rows(ui)).toHaveLength(101)
    expect(await more()).toBe('Show more closed (20 left)')
    await ui.press({ key: 'more' })
    expect(await rows(ui)).toHaveLength(121)
    expect(await more()).toBeUndefined()

    // Hidden and shown again, it starts over.
    await ui.press({ key: 'closed' })
    await ui.press({ key: 'closed' })
    expect(await rows(ui)).toHaveLength(51)

    // A folded section takes no share of the 50.
    await ui.press({ key: 'group:task' })
    expect(await rows(ui)).toHaveLength(51)
    expect(await more()).toBe('Show more closed (10 left)')
    await ui.press({ key: 'group:task' })
    await ui.press({ key: 'closed' })
    await ui.unmount()
  }
})

test('Mark done and Dismiss close an item and go back to the list, and Show closed lists closed items after the open ones', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  await call($, 'add', {
    items: [
      { ...DEFECT, title: 'A, high', priority: 'high' },
      { ...DEFECT, title: 'B, medium', priority: 'medium' },
      { ...DEFECT, title: 'C, low', priority: 'low' },
    ],
  })
  const [a, b] = ids()
  const bar = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await band(bar)).toBe('3 open, ● 3 new')

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${a}` })
  await ui.press({ key: 'done' })
  expect(await ui.find({ key: 'back' })).toBeUndefined()
  expect(await rows(ui)).toEqual(['B, medium', 'C, low'])
  expect(await band(bar)).toBe('2 open, ● 2 new')

  await ui.press({ key: `open:${b}` })
  await ui.press({ key: 'dismiss' })
  expect(await rows(ui)).toEqual(['C, low'])
  expect(await band(bar)).toBe('1 open, ● 1 new')
  await bar.unmount()
  expect(await full($, a ?? '')).toMatch('(defect, high priority, done)')
  expect(await full($, b ?? '')).toMatch('(defect, medium priority, dismissed)')
  await ui.unmount()

  for (const surface of ['terminal', 'desktop'] as const) {
    const shown = await $.ui.mount({ ...PANE, surface })
    expect((await shown.find({ key: 'closed' }))?.text).toBe('Show closed')

    await shown.press({ key: 'closed' })
    expect((await shown.find({ key: 'closed' }))?.text).toBe('Hide closed')
    expect(await rows(shown)).toEqual(['C, low', '✓ A, high', 'x B, medium'])
    expect(await counts(shown)).toBe('1 open, ● 1 new')

    await shown.press({ key: 'closed' })
    expect((await shown.find({ key: 'closed' }))?.text).toBe('Show closed')
    expect(await rows(shown)).toEqual(['C, low'])
    await shown.unmount()
  }
})

test('a closed item offers only Reopen and priority, and reopening brings its actions back', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DECISION] })
  const id = ids()[0] ?? ''
  await call($, 'update', { id, status: 'done', resolution: 'Kept SQS.' })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'closed' })
  await ui.press({ key: `open:${id}` })
  expect(await actions(ui)).toEqual(['back', 'reopen', 'lower'])
  expect(await ui.find({ key: 'direct' })).toBeUndefined()

  await ui.press({ key: 'reopen' })

  expect(await full($, id)).toMatch('(decision, critical priority, open)')
  expect(await actions(ui)).toEqual([
    'back',
    'option:0',
    'option:1',
    'accept',
    'done',
    'dismiss',
    'lower',
  ])
  expect(await ui.find({ key: 'direct' })).toBeDefined()
  await ui.unmount()
})

test('Priority + and - move an item one step, stop at critical and low, and re-sort the list', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  await call($, 'add', {
    items: [
      { ...DEFECT, title: 'Rising', priority: 'medium' },
      { ...DEFECT, title: 'Steady', priority: 'high' },
    ],
  })
  const [rising] = ids()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await rows(ui)).toEqual(['Steady', 'Rising'])
  await ui.press({ key: `open:${rising}` })
  expect((await ui.find({ key: 'raise' }))?.text).toBe('Priority +')
  expect((await ui.find({ key: 'lower' }))?.text).toBe('Priority -')

  await ui.press({ key: 'raise' })
  expect(await full($, rising ?? '')).toMatch('(defect, high priority, open)')
  await ui.press({ key: 'raise' })
  expect(await full($, rising ?? '')).toMatch(
    '(defect, critical priority, open)',
  )
  expect(await ui.find({ key: 'raise' })).toBeUndefined()

  await ui.press({ key: 'back' })
  expect(await rows(ui)).toEqual(['Rising', 'Steady'])

  await ui.press({ key: `open:${rising}` })
  for (let step = 0; step < 3; step += 1) {
    await ui.press({ key: 'lower' })
  }

  expect(await full($, rising ?? '')).toMatch('(defect, low priority, open)')
  expect(await ui.find({ key: 'lower' })).toBeUndefined()
  expect(await ui.find({ key: 'raise' })).toBeDefined()
  await ui.unmount()
})

test("under All projects each row names its project, and another project's item warns where it is from", async ($, on) => {
  const { ids, elsewhere } = world(on)
  await $.session.start(start)
  elsewhere({
    id: 'zz99zz99',
    set: recorded('Flaky login test', '/work/other'),
  })
  await call($, 'add', { items: [DEFECT] })
  const id = ids().find(one => one !== 'zz99zz99') ?? ''
  const warning = { type: 'Text', text: /^From another project/ }

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ key: 'scope' }))?.text).toBe('All projects')
    await ui.press({ key: 'scope' })
    expect((await ui.find({ key: 'scope' }))?.text).toBe('This project')
    expect(await ui.find({ type: 'Text', text: 'All projects' })).toBeDefined()
    expect(await rows(ui)).toEqual([
      'Retry loop never backs off · app',
      'Flaky login test · other',
    ])

    await ui.press({ key: 'open:zz99zz99' })
    expect((await ui.find(warning))?.text).toBe(
      'From another project: /work/other',
    )
    await ui.press({ key: 'back' })
    await ui.press({ key: `open:${id}` })
    expect(await ui.find(warning)).toBeUndefined()
    await ui.press({ key: 'back' })

    await ui.press({ key: 'scope' })
    expect(await ui.find({ type: 'Text', text: 'app' })).toBeDefined()
    expect(await rows(ui)).toEqual(['Retry loop never backs off'])
    await ui.unmount()
  }
})

test('Back returns to the list, and an item open in detail that leaves the folder falls back to the list', async ($, on) => {
  const { files, toasts, clock, ids, filesOf } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT, DECISION] })
  const [defect] = ids()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${defect}` })
  await ui.press({ key: 'back' })
  expect(await ui.find({ key: 'back' })).toBeUndefined()
  expect(await rows(ui)).toHaveLength(2)

  await ui.press({ key: `open:${defect}` })
  for (const path of filesOf(defect ?? '')) {
    files.delete(path)
  }
  await clock.advance(5000)

  expect(await ui.find({ key: 'back' })).toBeUndefined()
  expect(await rows(ui)).toEqual(['Which queue do we standardise on?'])
  expect(toasts).toEqual(['WIP: 2 items recorded'])
  await ui.unmount()
})

test('on a phone the detail view offers its buttons and Direct', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''

  const ui = await $.ui.mount({ ...PANE, surface: 'mobile' })
  await ui.press({ key: `open:${id}` })

  expect(await actions(ui)).toEqual([
    'back',
    'fix',
    'done',
    'dismiss',
    'raise',
    'lower',
  ])
  expect(await ui.find({ key: 'direct' })).toBeDefined()
  expect(await ui.find({ type: 'Markdown' })).toBeDefined()
  await ui.unmount()
})

test('the detail view shows each note under the day it was written, in order', async ($, on) => {
  const { clock, ids, elsewhere } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DECISION] })
  const id = ids()[0] ?? ''
  await call($, 'update', { id, note: 'Checked the volumes.' })
  elsewhere({ id, note: 'Volumes are flat.', at: clock.now() + DAY })
  await clock.advance(5000)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${id}` })

  expect(
    (await ui.findAll({ type: 'Text', text: /^Note, / })).map(one => one.text),
  ).toEqual(['Note, 2023-11-14', 'Note, 2023-11-15'])
  expect(
    (await ui.findAll({ type: 'Markdown' })).map(one => String(one.props.text)),
  ).toEqual([
    'Two queues are in use.',
    'Checked the volumes.',
    'Volumes are flat.',
    'Keep SQS until volume demands more.',
  ])
  await ui.unmount()
})

test('with CLAUDE_CONFIG_DIR set the WIP list is kept under it, and nothing under HOME', async ($, on) => {
  const { files } = world(on, '/work/app', 'enter', {
    env: { HOME: '/home/t', CLAUDE_CONFIG_DIR: '/etc/claude/' },
  })
  files.set(
    '/etc/claude/wip/items/cf11cf11.json',
    JSON.stringify({
      id: 'cf11cf11',
      at: 1_699_000_000_000,
      sessionId: 'session-0',
      set: recorded('Kept under the config folder'),
      note: '',
    }),
  )
  await $.session.start(start)

  expect(await full($, 'cf11cf11')).toMatch('Kept under the config folder')

  await call($, 'add', { items: [DEFECT] })
  const paths = [...files.keys()]
  expect(paths).toHaveLength(2)
  expect(
    paths.every(path => path.startsWith('/etc/claude/wip/items/')),
  ).toBe(true)
})

test('with no HOME the WIP list is kept under USERPROFILE, spelt with forward slashes', async ($, on) => {
  const { files } = world(on, '/work/app', 'enter', {
    env: { USERPROFILE: '\\Users\\t\\' },
  })
  await $.session.start(start)

  await call($, 'add', { items: [DEFECT] })

  const paths = [...files.keys()]
  expect(paths).toHaveLength(1)
  expect(paths[0]).toMatch(
    /^\/Users\/t\/\.claude\/wip\/items\/[a-z0-9]{8}\.[a-z0-9]+\.[a-z0-9]{8}\.json$/,
  )
})

for (const env of [
  { USERPROFILE: '', HOME: '/home/t' },
  { CLAUDE_CONFIG_DIR: '', HOME: '/home/t' },
  { CLAUDE_CONFIG_DIR: '', USERPROFILE: '', HOME: '/home/t' },
] as Record<string, string>[]) {
  test(`an empty variable counts as unset, and HOME holds the WIP list (${Object.keys(env).join(', ')})`, async ($, on) => {
    const { files } = world(on, '/work/app', 'enter', { env })
    await $.session.start(start)

    await call($, 'add', { items: [DEFECT] })

    expect(files.size).toBe(1)
    expect([...files.keys()].every(path => path.startsWith(`${DIR}/`))).toBe(
      true,
    )
  })
}

test('with no home directory the session starts and says why once, and Claude is told nothing is kept', async ($, on) => {
  const { files, logs, toasts, opened, clock } = world(
    on,
    '/work/app',
    'enter',
    { env: { CLAUDE_CONFIG_DIR: '', USERPROFILE: '', HOME: '' } },
  )
  const why =
    'no home directory was found: CLAUDE_CONFIG_DIR, USERPROFILE and HOME are all unset or empty'
  await $.session.start(start)

  expect(logs).toEqual([`wip: could not read the WIP folder: ${why}`])
  await (await $.ui.mount({ ...BAND, surface: 'terminal' })).unmount()
  expect(opened).toEqual([{ id: 'wip', focus: undefined }])

  const refused = `The WIP list could not be read or written: ${why}. Nothing was recorded or changed.`
  expect(await call($, 'add', { items: [DEFECT] })).toEqual({ deny: refused })
  expect(
    await call($, 'update', { id: 'ab12ab12', status: 'done' }),
  ).toEqual({ deny: refused })
  expect(await call($, 'list', {})).toEqual({ deny: refused })
  expect((await slashWip($)).text).toBe(
    `WIP pane opened: could not read the WIP folder: ${why}.`,
  )

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await counts(ui)).toBe('0 open')
  await ui.unmount()

  // The polls fail as the start did, and say nothing more.
  await clock.advance(15000)
  expect(logs).toHaveLength(1)
  // Nowhere, `/.claude` included.
  expect([...files.keys()]).toEqual([])
  expect(toasts).toEqual([])
})

test('a session starts with no WIP folder yet, and the first add makes it', async ($, on) => {
  const { files } = world(on, '/work/app', 'enter', {
    hasFolder: false,
  })
  await $.session.start(start)

  const bar = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await yields(bar)).toBe(true)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await counts(ui)).toBe('0 open')
  expect(await ui.find({ type: 'Text', text: /^Nothing open\./ })).toBeDefined()

  await call($, 'add', { items: [DEFECT] })

  expect([...files.keys()].every(path => path.startsWith(`${DIR}/`))).toBe(true)
  expect(files.size).toBe(1)
  expect(await rows(ui)).toEqual(['Retry loop never backs off'])
  expect(await band(bar)).toBe('1 open, ● 1 new')
  await ui.unmount()
  await bar.unmount()
})

test('entries of the folder that are not change records are passed over, and read once only', async ($, on) => {
  const { dirs, reads, toasts, logs, clock, put } = world(on)
  const change = (id: string, at: unknown = clock.now()) =>
    JSON.stringify({
      id,
      at,
      sessionId: 'session-2',
      set: recorded(`Item ${id}`),
      note: '',
    })
  put('notes.txt', change('tx11tx11'))
  put('broken.json', '{"id": "br11br11", "at": ')
  put('list.json', '[]')
  put('null.json', 'null')
  put('text.json', '"x"')
  put('short.json', change('ab1'))
  put('upper.json', change('AB12CD34'))
  put('path.json', change('../x1234'))
  put('when.json', change('wh11wh11', 'yesterday'))
  // Number() would read each of these as a time, and 0 or 1 sorts first.
  put('nulltime.json', change('nt11nt11', null))
  put('emptytime.json', change('et11et11', ''))
  put('texttime.json', change('tt11tt11', String(clock.now())))
  put('listtime.json', change('lt11lt11', []))
  put('truetime.json', change('bt11bt11', true))
  put('zerotime.json', change('zt11zt11', 0))
  put('pasttime.json', change('pt11pt11', -5))
  // JSON reads a number too large for a double as Infinity.
  put('hugetime.json', change('ht11ht11', 0).replace('"at":0', '"at":1e400'))
  put('ok11ok11.0.json', change('ok11ok11'))
  dirs.add(`${DIR}/sub.json`)
  await $.session.start(start)

  expect(
    String(
      (await call($, 'list', { scope: 'all', includeClosed: true })).result,
    ),
  ).toBe('ok11ok11 [issue, low, open, new] Item ok11ok11 (app)')
  await clock.advance(10000)

  const unreadable = [
    'broken',
    'list',
    'null',
    'text',
    'short',
    'upper',
    'path',
    'when',
    'nulltime',
    'emptytime',
    'texttime',
    'listtime',
    'truetime',
    'zerotime',
    'pasttime',
    'hugetime',
  ]
  expect(
    reads.filter(path => !path.endsWith('ok11ok11.0.json')).sort(),
  ).toEqual(unreadable.map(name => `${DIR}/${name}.json`).sort())
  expect(toasts).toEqual([])
  // Said once, so a record that was lost is seen.
  expect(logs).toHaveLength(1)
  expect(logs[0]).toMatch('16 files')
})

test('a half-written record is passed over until it is complete, then read', async ($, on) => {
  const { reads, toasts, clock, put } = world(on)
  const name = 'hw11hw11.0.json'
  const whole = JSON.stringify({
    id: 'hw11hw11',
    at: clock.now(),
    sessionId: 'session-2',
    set: recorded('Written in two goes'),
    note: '',
  })
  put(name, whole.slice(0, 40))
  await $.session.start(start)
  await clock.advance(10000)

  expect(String((await call($, 'list', {})).result)).toBe(
    'The WIP list has no matching items.',
  )
  expect(reads.filter(path => path.endsWith(name))).toHaveLength(1)

  put(name, whole)
  await clock.advance(5000)

  expect(reads.filter(path => path.endsWith(name))).toHaveLength(2)
  expect(toasts).toEqual(['WIP: Written in two goes (app)'])
  expect(await full($, 'hw11hw11')).toMatch('(issue, low priority, open)')
})

test('a record deleted from the folder by hand is gone on the next poll, without a toast', async ($, on) => {
  const { files, toasts, clock, ids, filesOf } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''
  await call($, 'update', { id, priority: 'low' })
  await clock.advance(5000)
  const bar = await $.ui.mount({ ...BAND, surface: 'terminal' })

  files.delete(filesOf(id)[1] ?? '')
  await clock.advance(5000)
  expect(await full($, id)).toMatch('(defect, high priority, open)')
  expect(await band(bar)).toBe('1 open, ● 1 new')

  files.delete(filesOf(id)[0] ?? '')
  await clock.advance(5000)
  expect(await yields(bar)).toBe(true)
  await bar.unmount()
  expect(String((await call($, 'list', { includeClosed: true })).result)).toBe(
    'The WIP list has no matching items.',
  )
  expect(toasts).toEqual(['WIP: 1 item recorded'])
})

test('records for an id that was never given a title make no item', async ($, on) => {
  const { toasts, clock, elsewhere } = world(on)
  await $.session.start(start)
  elsewhere({ id: 'gh11gh11', note: 'A note for an item never recorded.' })
  elsewhere({ id: 'gh11gh11', set: { priority: 'high', project: '/work/app' } })
  await clock.advance(5000)

  expect(
    String(
      (await call($, 'list', { scope: 'all', includeClosed: true })).result,
    ),
  ).toBe('The WIP list has no matching items.')
  expect(String((await call($, 'list', { id: 'gh11gh11' })).result)).toBe(
    'No WIP item has the id "gh11gh11".',
  )
  expect(
    String(
      (await call($, 'update', { id: 'gh11gh11', status: 'done' })).result,
    ),
  ).toMatch('No WIP item has the id "gh11gh11"')
  expect(toasts).toEqual([])
})

for (const [first, second] of [
  ['high', 'low'],
  ['low', 'high'],
] as const) {
  test(`two records of one item written in the same millisecond fold in file-name order (${first}, then ${second})`, async ($, on) => {
    const { clock, put } = world(on)
    const at = clock.now()
    const change = (set: Record<string, unknown>, when = at) =>
      JSON.stringify({
        id: 'tt11tt11',
        at: when,
        sessionId: 'session-2',
        set,
        note: '',
      })
    put('tt11tt11.0.json', change(recorded('Same moment'), at - 1))
    put('tt11tt11.1.aaaaaaaa.json', change({ priority: first }))
    put('tt11tt11.1.bbbbbbbb.json', change({ priority: second }))
    await $.session.start(start)

    expect(await full($, 'tt11tt11')).toMatch(
      `(issue, ${second} priority, open)`,
    )
  })
}

test('an item kept as one whole file is read by when it was created, and newer change records fold over it', async ($, on) => {
  const { put } = world(on)
  const whole = (id: string, title: string, times: Record<string, number>) =>
    JSON.stringify({
      id,
      title,
      category: 'issue',
      priority: 'low',
      status: 'open',
      detail: '',
      options: [],
      recommendation: '',
      resolution: '',
      project: '/work/app',
      sessionId: 'session-0',
      ...times,
    })
  const then = 1_699_000_000_000
  put('cr12.json', whole('cr12', 'Created, never updated', { createdAt: then }))
  put('nt12.json', whole('nt12', 'Never dated', {}))
  put(
    'wc12.json',
    whole('wc12', 'Changed since', { createdAt: then, updatedAt: then }),
  )
  put(
    'wc12.lmn.aaaaaaaa.json',
    JSON.stringify({
      id: 'wc12',
      at: then + 1,
      sessionId: 'session-1',
      set: { status: 'done', resolution: 'Fixed.' },
      note: 'Fixed in the client.',
    }),
  )
  await $.session.start(start)

  expect(String((await call($, 'list', { includeClosed: true })).result)).toBe(
    [
      'cr12 [issue, low, open] Created, never updated',
      'wc12 [issue, low, done] Changed since',
    ].join('\n'),
  )
  expect(await full($, 'wc12')).toBe(
    [
      'WIP item wc12 (issue, low priority, done): Changed since',
      'Recorded in /work/app.',
      'Resolution: Fixed.',
      'Note, 2023-11-03: Fixed in the client.',
    ].join('\n\n'),
  )
})

test('an item kept as one whole file with no good time of its last change is read by when it was created, and with neither is passed over', async ($, on) => {
  const { reads, clock, put } = world(on)
  const whole = (id: string, times: Record<string, unknown>) =>
    JSON.stringify({
      id,
      title: `Item ${id}`,
      category: 'issue',
      priority: 'low',
      status: 'open',
      project: '/work/app',
      sessionId: 'session-0',
      ...times,
    })
  const then = 1_699_000_000_000
  put('un12.json', whole('un12', { updatedAt: null, createdAt: then }))
  put('ue12.json', whole('ue12', { updatedAt: '', createdAt: then + 1 }))
  put('uz12.json', whole('uz12', { updatedAt: 0, createdAt: then + 2 }))
  put('cz12.json', whole('cz12', { updatedAt: then + 3, createdAt: 0 }))
  put('bt12.json', whole('bt12', { updatedAt: true, createdAt: String(then) }))
  put('np12.json', whole('np12', { updatedAt: 0, createdAt: -5 }))
  put('cl12.json', whole('cl12', { createdAt: [] }))
  await $.session.start(start)

  expect(String((await call($, 'list', {})).result)).toBe(
    [
      'cz12 [issue, low, open] Item cz12',
      'uz12 [issue, low, open] Item uz12',
      'ue12 [issue, low, open] Item ue12',
      'un12 [issue, low, open] Item un12',
    ].join('\n'),
  )

  await clock.advance(10000)
  expect(reads.filter(path => /\/(bt12|np12|cl12)\.json$/.test(path))).toHaveLength(3)
})

test("another session's new items are announced in a toast, and nothing else is", async ($, on) => {
  const { toasts, clock, elsewhere } = world(on)
  elsewhere({
    id: 'pr11pr11',
    set: recorded('There before the session started'),
  })
  await $.session.start(start)
  await clock.advance(5000)
  expect(toasts).toEqual([])

  const long = `Login fails when the password holds a quote ${'q'.repeat(40)}`
  elsewhere({ id: 'lo11lo11', set: recorded(long, '/work/other') })
  await clock.advance(5000)
  expect(toasts).toEqual([`WIP: ${long.slice(0, 59)}… (other)`])

  elsewhere({ id: 'pr11pr11', set: { priority: 'critical' } })
  await clock.advance(5000)
  await call($, 'add', { items: [DEFECT] })
  await clock.advance(5000)
  expect(toasts).toEqual([
    `WIP: ${long.slice(0, 59)}… (other)`,
    'WIP: 1 item recorded',
  ])

  for (const id of ['aa22aa22', 'bb22bb22', 'cc22cc22']) {
    elsewhere({ id, set: recorded(`Item ${id}`) })
  }
  await clock.advance(5000)
  expect(toasts.at(-1)).toBe('WIP: 3 new items from other sessions')
  expect(toasts).toHaveLength(3)
})

test('when the session moves to another project root, the pane, the band and new items follow it', async ($, on) => {
  const { clock, ids, elsewhere, cd } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  elsewhere({
    id: 'ap11ap11',
    set: {
      ...recorded('Rate limit is undocumented', '/work/api'),
      status: 'in_progress',
      priority: 'high',
    },
  })
  await clock.advance(5000)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: 'app' })).toBeDefined()
  expect(await rows(ui)).toEqual(['Retry loop never backs off'])
  // The item in progress in api is not counted in app.
  const bar = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await band(bar)).toBe('1 open, ● 1 new')

  cd('/work/api')
  await clock.advance(5000)

  expect(await ui.find({ type: 'Text', text: 'api' })).toBeDefined()
  expect(await rows(ui)).toEqual(['Rate limit is undocumented'])
  expect(await band(bar)).toBe('1 open, » 1 in progress')
  await bar.unmount()

  await call($, 'add', {
    items: [{ ...DEFECT, title: 'Document the rate limit' }],
  })
  const id = ids().at(-1) ?? ''
  expect(await full($, id)).toMatch('Recorded in /work/api.')
  expect(await rows(ui)).toEqual([
    'Document the rate limit',
    'Rate limit is undocumented',
  ])
  await ui.unmount()
})

test('a project root given with backslashes and a trailing slash is the same project', async ($, on) => {
  const { ids, elsewhere } = world(on, '\\work\\app\\')
  elsewhere({ id: 'fs11fs11', set: recorded('Recorded with forward slashes') })
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids().at(-1) ?? ''

  expect(await full($, id)).toMatch('Recorded in /work/app.')
  expect((await slashWip($)).text).toBe(
    'WIP pane opened: 2 open in app.',
  )
})

for (const [root, project] of [
  ['/', '/'],
  ['C:\\', 'C:/'],
  ['C:/', 'C:/'],
] as const) {
  test(`a session rooted at the filesystem root ${JSON.stringify(root)} keeps the root as its project`, async ($, on) => {
    const { ids } = world(on, root)
    await $.session.start(start)
    await call($, 'add', { items: [DEFECT] })
    const id = ids().at(-1) ?? ''

    expect(await full($, id)).toMatch(`Recorded in ${project}.`)
    expect((await slashWip($)).text).toBe(
      `WIP pane opened: 1 open in ${project}.`,
    )
  })
}

test('the folder is found under a home that is a filesystem root', async ($, on) => {
  const { files } = world(on, '/work/app', 'enter', { env: { HOME: '/' } })
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })

  expect([...files.keys()][0]).toMatch(/^\/\.claude\/wip\/items\/[a-z0-9]{8}\./)
})

test('a folder that cannot be listed is logged at start, and the polls after a failure catch up', async ($, on) => {
  const { toasts, logs, clock, elsewhere, failListing } = world(on)
  elsewhere({ id: 'bf11bf11', set: recorded('Recorded before the failure') })
  failListing(1)
  await $.session.start(start)

  expect(logs).toHaveLength(1)
  // The engine answers a listing its hook failed as one with no answer.
  expect(logs[0]).toMatch(
    /^wip: could not read the WIP folder: .*fs\.list/,
  )
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await counts(ui)).toBe('0 open')

  await clock.advance(5000)
  expect(await rows(ui)).toEqual(['Recorded before the failure'])
  // Read for the first time, not arrived.
  expect(toasts).toEqual([])

  failListing(1)
  elsewhere({ id: 'af11af11', set: recorded('Recorded during the failure') })
  await clock.advance(5000)
  expect(await rows(ui)).toEqual(['Recorded before the failure'])

  await clock.advance(5000)
  expect(await rows(ui)).toEqual([
    'Recorded during the failure',
    'Recorded before the failure',
  ])
  expect(toasts).toEqual(['WIP: Recorded during the failure (app)'])
  expect(logs).toHaveLength(1)
  await ui.unmount()
})

test('changes made in the same millisecond each stand, in the order made', async ($, on) => {
  const { files, clock, ids, filesOf } = world(on)
  await $.session.start(start)
  const now = clock.now()
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''
  await call($, 'update', { id, note: 'First.' })
  await call($, 'update', { id, note: 'Second.' })

  expect(filesOf(id).map(path => JSON.parse(files.get(path) ?? '').at)).toEqual(
    [now, now + 1, now + 2],
  )
  expect(await full($, id)).toMatch(
    /Note, 2023-11-14: First\.\n\nNote, 2023-11-14: Second\.$/,
  )
})

test('a detail is cut at a blank line outside a code fence, never one inside it', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  const before = 'a'.repeat(3000)
  const code = (count: number) =>
    Array.from({ length: count }, () => 'x'.repeat(99))
  const fence = ['```ts', ...code(30), '', ...code(40), '```'].join('\n')
  const detail = [before, fence, 'After the fence.'].join('\n\n')
  await call($, 'add', { items: [{ ...DEFECT, detail }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${ids()[0] ?? ''}` })

  const drawn = (await ui.findAll({ type: 'Markdown' })).map(one =>
    String(one.props.text),
  )
  expect(drawn).toEqual([before, `${fence}\n\nAfter the fence.`])
  await ui.unmount()
})

test('what is left too long after the cut at a blank line is cut again between lines', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  const first = 'a'.repeat(8000)
  const second = 'b'.repeat(8000)
  const detail = `Intro.\n\n${first}\n${second}`
  await call($, 'add', { items: [{ ...DEFECT, detail }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${ids()[0] ?? ''}` })

  // The two lines after the blank line are too long for one piece together.
  expect(
    (await ui.findAll({ type: 'Markdown' })).map(one => String(one.props.text)),
  ).toEqual(['Intro.', first, second])
  await ui.unmount()
})

test('a line longer than one piece is drawn whole across pieces', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  const detail = Array.from({ length: 19 }, (_, index) =>
    String(index % 10).repeat(1000),
  ).join('')
  await call($, 'add', { items: [{ ...DEFECT, detail }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${ids()[0] ?? ''}` })

  const drawn = (await ui.findAll({ type: 'Markdown' })).map(one =>
    String(one.props.text),
  )
  expect(drawn.map(text => text.length)).toEqual([9000, 9000, 1000])
  expect(drawn.join('')).toBe(detail)
  await ui.unmount()
})

test('a long note is drawn whole, in pieces cut at its paragraph break', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''
  const first = 'p'.repeat(5000)
  const second = 'q'.repeat(4980)
  await call($, 'update', { id, note: `${first}\n\n${second}` })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${id}` })

  expect(
    (await ui.findAll({ type: 'Markdown' })).map(one => String(one.props.text)),
  ).toEqual([DEFECT.detail, first, second])
  await ui.unmount()
})

// Whether each code block `piece` opens it also closes, by CommonMark's rule,
// written apart from the mod's own: a run of three or more ` or ~ opens a
// block (a ` run only with no ` after it), and only a run of the same
// character, as long or longer, with nothing after it but whitespace, closes
// it.
const isBalanced = (piece: string) => {
  let open = ''

  for (const line of piece.split('\n')) {
    const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    const run = match?.[1] ?? ''
    const rest = match?.[2] ?? ''

    if (run === '') {
      continue
    }

    if (open === '') {
      open = run.startsWith('`') && rest.includes('`') ? '' : run
    } else if (
      run[0] === open[0] &&
      run.length >= open.length &&
      rest.trim() === ''
    ) {
      open = ''
    }
  }

  return open === ''
}

// The detail view's Markdown, as drawn, in order.
const drawnText = async (ui: Drawing) =>
  (await ui.findAll({ type: 'Markdown' })).map(one => String(one.props.text))

// Pieces cut from one code block: each well-formed and short enough to draw,
// each but the first opened again with `opener` and each but the last closed
// with `closer`, and with those lines taken out, `whole` again.
const expectCut = (
  pieces: string[],
  opener: string,
  closer: string,
  whole: string,
) => {
  expect(pieces.length).toBeGreaterThan(1)

  for (const [index, piece] of pieces.entries()) {
    expect(piece.length).toBeLessThanOrEqual(10000)
    expect(isBalanced(piece)).toBe(true)

    if (index > 0) {
      expect(piece.startsWith(`${opener}\n`)).toBe(true)
    }

    if (index < pieces.length - 1) {
      expect(piece.endsWith(`\n${closer}`)).toBe(true)
    }
  }

  expect(
    pieces
      .map((piece, index) =>
        piece.slice(
          index === 0 ? 0 : opener.length + 1,
          index === pieces.length - 1
            ? piece.length
            : piece.length - closer.length - 1,
        ),
      )
      .join('\n'),
  ).toBe(whole)
}

// Lines of code a block holds, each its own.
const codeLines = (count: number, line = 'const') =>
  Array.from(
    { length: count },
    (_, index) => `${line} n${index} = '${'x'.repeat(80)}'`,
  )

test('a code block longer than one piece is closed at each cut and opened again in the next piece', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  const code = codeLines(180)
  const detail = ['```ts', ...code, '```'].join('\n')
  await call($, 'add', { items: [{ ...DEFECT, detail }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${ids()[0] ?? ''}` })

  const drawn = await drawnText(ui)
  expectCut(drawn, '```ts', '```', detail)
  expect(drawn.every(piece => piece.startsWith('```ts\n'))).toBe(true)
  expect(drawn.every(piece => piece.endsWith('\n```'))).toBe(true)
  // Every line of code once, in order.
  expect(
    drawn
      .flatMap(piece => piece.split('\n'))
      .filter(line => line.startsWith('const ')),
  ).toEqual(code)
  await ui.unmount()
})

test('a ~~~ block keeps its info string when opened again, and ``` lines inside it stay code', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  const opener = '~~~ python title="retry.py"'
  const code = codeLines(170, 'retry').flatMap((line, index) =>
    index % 20 === 0 ? ['```', line] : [line],
  )
  const detail = [opener, ...code, '~~~'].join('\n')
  await call($, 'add', { items: [{ ...DEFECT, detail }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${ids()[0] ?? ''}` })

  const drawn = await drawnText(ui)
  expectCut(drawn, opener, '~~~', detail)
  expect(
    drawn
      .flatMap(piece => piece.split('\n'))
      .filter(line => line !== opener && line !== '~~~'),
  ).toEqual(code)
  await ui.unmount()
})

test('a ```` block that holds ``` lines is one block, closed and opened again with four', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  const code = codeLines(150).flatMap((line, index) =>
    index % 10 === 0 ? ['```ts', line, '```'] : [line],
  )
  const detail = ['````md', ...code, '````'].join('\n')
  await call($, 'add', { items: [{ ...DEFECT, detail }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${ids()[0] ?? ''}` })

  const drawn = await drawnText(ui)
  expectCut(drawn, '````md', '````', detail)
  expect(drawn.every(piece => piece.startsWith('````md\n'))).toBe(true)
  expect(drawn.every(piece => piece.endsWith('\n````'))).toBe(true)
  await ui.unmount()
})

test('prose around a long code block stays outside it', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  const block = ['```ts', ...codeLines(150), '```'].join('\n')
  const detail = ['Before the block.', block, 'After the block.'].join('\n\n')
  await call($, 'add', { items: [{ ...DEFECT, detail }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${ids()[0] ?? ''}` })

  const drawn = await drawnText(ui)
  expect(drawn[0]).toBe('Before the block.')
  expect(drawn.at(-1)?.endsWith('\n```\n\nAfter the block.')).toBe(true)
  expectCut(drawn.slice(1), '```ts', '```', `${block}\n\nAfter the block.`)
  await ui.unmount()
})

test('a code block in a long note is cut as one in a detail is', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''
  const note = ['```sh', ...codeLines(100, 'export'), '```'].join('\n')
  expect(note.length).toBeLessThanOrEqual(10000)
  await call($, 'update', { id, note })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${id}` })

  const drawn = await drawnText(ui)
  expect(drawn[0]).toBe(DEFECT.detail)
  expectCut(drawn.slice(1), '```sh', '```', note)
  await ui.unmount()
})

test('a cut that would leave a code block opened and empty at the end of a piece is made before the block', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  const prose = 'p'.repeat(8990)
  const block = ['```ts', ...codeLines(20), '```'].join('\n')
  // No blank line between them to cut at.
  await call($, 'add', { items: [{ ...DEFECT, detail: `${prose}\n${block}` }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${ids()[0] ?? ''}` })

  expect(await drawnText(ui)).toEqual([prose, block])
  await ui.unmount()
})

test('a line of code longer than one piece is drawn whole across pieces, each a code block', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  const detail = ['```', 'y'.repeat(12000), '```'].join('\n')
  await call($, 'add', { items: [{ ...DEFECT, detail }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${ids()[0] ?? ''}` })

  expect(await drawnText(ui)).toEqual([
    `\`\`\`\n${'y'.repeat(9000)}\n\`\`\``,
    `\`\`\`\n${'y'.repeat(3000)}\n\`\`\``,
  ])
  await ui.unmount()
})

test('a block opened again repeats at most 200 characters of its opening line, and one whose fence alone is longer is cut unmarked', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  const opener = `\`\`\`ts ${'i'.repeat(5000)}`
  const long = [opener, ...codeLines(140), '```'].join('\n')
  const run = '`'.repeat(300)
  const wide = [run, ...codeLines(150), run].join('\n')
  await call($, 'add', {
    items: [
      { ...DEFECT, detail: long },
      { ...DEFECT, title: 'Wide fence', detail: wide },
    ],
  })
  const [longId = '', wideId = ''] = ids()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${longId}` })
  const drawn = await drawnText(ui)
  const reopen = opener.slice(0, 200)
  expect(drawn[0]?.startsWith(`${opener}\n`)).toBe(true)
  expect(drawn.slice(1).every(piece => piece.startsWith(`${reopen}\n`))).toBe(
    true,
  )
  expect(drawn.every(isBalanced)).toBe(true)
  expect(drawn.every(piece => piece.length <= 10000)).toBe(true)

  await ui.press({ key: 'back' })
  await ui.press({ key: `open:${wideId}` })
  const plain = await drawnText(ui)
  expect(plain.length).toBeGreaterThan(1)
  expect(plain.every(piece => piece.length <= 10000)).toBe(true)
  expect(plain.join('\n')).toBe(wide)
  await ui.unmount()
})

test('a title too long for its row is cut to fit with an ellipsis, and shown whole in the detail view', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  const title = `Long ${'t'.repeat(95)}`
  await call($, 'add', { items: [{ ...DEFECT, title }] })
  const id = ids()[0] ?? ''
  const cut = (text: string, room: number) => `${text.slice(0, room - 1)}…`

  for (const surface of ['terminal', 'desktop'] as const) {
    // Room is the columns less the priority tag, and less the new mark when
    // drawn; 24 columns at the least.
    for (const [bodyColumns, room] of [
      [60, 52],
      [24, 16],
      [10, 16],
    ] as const) {
      const ui = await $.ui.mount({
        ...PANE,
        surface,
        props: { ...PANE.props, bodyColumns },
      })
      expect(await markOf(ui, id)).toBe('new')
      expect(await rows(ui)).toEqual([cut(title, room)])
      await ui.unmount()
    }

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: `open:${id}` })
    expect(await ui.find({ type: 'Text', text: title })).toBeDefined()
    await ui.press({ key: 'back' })
    await ui.unmount()
  }

  await call($, 'update', { id, status: 'done' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'closed' })
    expect(await markOf(ui, id)).toBe('none')
    expect(await rows(ui)).toEqual([cut(`✓ ${title}`, 54)])
    await ui.press({ key: 'closed' })
    await ui.unmount()
  }
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`the band on the ${surface} shows wip: and this project's counts, and follows them`, async ($, on) => {
    const { clock, ids } = world(on, '/work/app', 'enter', {
      surfaces: [surface],
    })
    await $.session.start({ ...start, surface })
    await call($, 'add', { items: [DEFECT, DECISION] })
    const [defect, decision] = ids()
    const bar = await $.ui.mount({ ...BAND, surface })
    expect((await bar.find({ key: 'toggle' }))?.text).toBe('wip:')
    expect(await band(bar)).toBe('2 open, ● 2 new, 1 to decide')

    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: `open:${defect}` })
    await ui.press({ key: 'fix' })
    await ui.unmount()
    expect(await band(bar)).toBe('2 open, » 1 in progress, ● 1 new, 1 to decide')

    // The first poll past ten minutes ends the new mark.
    await clock.advance(10 * MINUTE + 5000)
    expect(await band(bar)).toBe('2 open, » 1 in progress, 1 to decide')

    await call($, 'update', { id: defect, status: 'done', resolution: 'Fixed.' })
    await call($, 'update', { id: decision, status: 'dismissed' })
    expect(await yields(bar)).toBe(true)
    await bar.unmount()
  })
}

for (const surface of ['terminal', 'desktop'] as const) {
  test(`on the ${surface}, where the band is drawn, the status line is never set to the counts`, async ($, on) => {
    const { statuses, ids } = world(on, '/work/app', 'enter', {
      surfaces: [surface],
    })
    await $.session.start({ ...start, surface })
    await call($, 'add', { items: [DEFECT] })
    await call($, 'update', { id: ids()[0], status: 'in_progress' })

    // Cleared on each change, and never set.
    expect(statuses.length).toBeGreaterThan(2)
    expect(statuses.filter(text => text !== undefined)).toEqual([])
  })
}

test('with no band the status line shows the counts, unprefixed, and clears when nothing is open', async ($, on) => {
  const { statuses, ids } = world(on, '/work/app', 'enter', {
    surfaces: ['vscode'],
  })
  await $.session.start({ ...start, surface: 'vscode' })
  expect(statuses).toEqual([undefined])

  await call($, 'add', { items: [DEFECT, DECISION] })
  expect(statuses.at(-1)).toBe('2 open, 2 new, 1 to decide')

  const [defect, decision] = ids()
  await call($, 'update', { id: defect, status: 'in_progress' })
  expect(statuses.at(-1)).toBe('2 open, 1 in progress, 1 new, 1 to decide')

  await call($, 'update', { id: defect, status: 'done', resolution: 'Fixed.' })
  await call($, 'update', { id: decision, status: 'dismissed' })
  expect(statuses.at(-1)).toBeUndefined()
})

test('the band draws nothing of its own with nothing open in this project', async ($, on) => {
  const { clock, elsewhere } = world(on)
  await $.session.start(start)
  const bar = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await yields(bar)).toBe(true)

  elsewhere({ id: 'ap11ap11', set: recorded('Rate limit is undocumented', '/work/api') })
  await clock.advance(5000)
  expect(await yields(bar)).toBe(true)
  await bar.unmount()
})

test('the band draws nothing of its own while a survey holds it', async ($, on) => {
  world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })

  const bar = await $.ui.mount({
    ...BAND,
    surface: 'terminal',
    props: { ...BAND.props, hasSurvey: true },
  })
  expect(await yields(bar)).toBe(true)
  await bar.unmount()
})

test('counts too wide for the band are cut to one row', async ($, on) => {
  world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT, DECISION] })

  const bar = await $.ui.mount({
    ...BAND,
    surface: 'terminal',
    props: { ...BAND.props, bodyColumns: 30 },
  })
  expect(await band(bar)).toBe('2 open, ● 2 new, 1 to de…')
  await bar.unmount()
})

test('the pane opens by itself on the fullscreen terminal, once, and not on the main screen', async ($, on) => {
  const { opened } = world(on)
  await $.session.start(start)
  // Nothing opens before a drawing says whether its surface docks a pane.
  expect(opened).toEqual([])

  const { viewport: _, ...unknown } = BAND
  await (await $.ui.mount({ ...unknown, surface: 'terminal' })).unmount()
  expect(opened).toEqual([])

  await (await $.ui.mount({ ...BAND, surface: 'terminal' })).unmount()
  await (await $.ui.mount({ ...BAND, surface: 'terminal' })).unmount()
  expect(opened).toEqual([{ id: 'wip', focus: undefined }])
})

test('on the main screen the pane waits for the person, and /wip then opens it', async ($, on) => {
  const { opened } = world(on)
  await $.session.start(start)
  const main = { ...BAND, surface: 'terminal', viewport: MAIN_SCREEN } as const
  await (await $.ui.mount(main)).unmount()
  await (await $.ui.mount({ ...BAND, surface: 'terminal' })).unmount()
  expect(opened).toEqual([])

  await slashWip($)
  expect(opened).toEqual([{ id: 'wip', focus: true }])
})

test('an open the person asks for asks for the rows the list takes, or for an item as many as there are', async ($, on) => {
  const { rows, ids } = world(on)
  await $.session.start(start)

  // The header's three rows and the two that say nothing is open.
  await slashWip($)
  expect(rows.at(-1)).toBe(6)

  // The header, then for each group a blank row, its heading and its item.
  await call($, 'add', { items: [DEFECT, DECISION] })
  await slashWip($)
  expect(rows.at(-1)).toBe(9)

  // A folded group is its blank row and heading alone.
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'group:decision' })
  await slashWip($)
  expect(rows.at(-1)).toBe(8)

  const [id] = ids()
  await ui.press({ key: `open:${id}` })
  await slashWip($)
  expect(rows.at(-1)).toBe(60)
  await ui.unmount()
})

test('pressing wip: closes the pane when it is shown, and opens it with focus when it is not', async ($, on) => {
  const { opened, closed, pane } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const bar = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(pane()?.isShown).toBe(true)

  await bar.press({ key: 'toggle' })
  expect(closed).toEqual(['wip'])
  expect(pane()).toBeUndefined()

  await bar.press({ key: 'toggle' })
  expect(opened.at(-1)).toEqual({ id: 'wip', focus: true })
  expect(pane()?.isShown).toBe(true)

  await bar.press({ key: 'toggle' })
  expect(closed).toEqual(['wip', 'wip'])
  await bar.unmount()
})

test('pressing wip: raises the pane when it is a tab behind another, or waits unplaced', async ($, on) => {
  const { opened, closed, seat } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const bar = await $.ui.mount({ ...BAND, surface: 'terminal' })

  for (const state of [{ isShown: false }, { isPlaced: false }]) {
    seat(state)
    const before = opened.length
    await bar.press({ key: 'toggle' })
    expect(opened.slice(before)).toEqual([{ id: 'wip', focus: true }])
  }

  expect(closed).toEqual([])
  await bar.unmount()
})

test('pressing wip: says why when the host does not place the pane', async ($, on) => {
  const { toasts, opened } = world(on, '/work/app', 'enter', {
    notPlaced: 'the terminal is too narrow',
  })
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const bar = await $.ui.mount({ ...BAND, surface: 'terminal' })

  await bar.press({ key: 'toggle' })
  expect(opened.at(-1)).toEqual({ id: 'wip', focus: true })
  expect(toasts.at(-1)).toBe(
    'WIP: the pane is not shown: the terminal is too narrow',
  )
  await bar.unmount()
})

test('pressing wip: when a hook keeps the pane open says so, and the press settles', async ($, on) => {
  const { toasts, closed, pane } = world(on, '/work/app', 'enter', {
    closeRefused: 'a review is open in it',
  })
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const bar = await $.ui.mount({ ...BAND, surface: 'terminal' })

  await bar.press({ key: 'toggle' })
  expect(closed).toEqual([])
  expect(pane()?.isShown).toBe(true)
  expect(toasts.at(-1)).toBe('WIP: the pane stays open: a review is open in it')
  await bar.unmount()
})

test('pressing wip: opens the pane while the folder cannot be read', async ($, on) => {
  const { opened, toasts, ids, failListing } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  await call($, 'update', { id: ids()[0], status: 'in_progress' })
  const bar = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await bar.press({ key: 'toggle' })
  const toastsBefore = toasts.length

  failListing(1)
  await bar.press({ key: 'toggle' })
  expect(opened.at(-1)).toEqual({ id: 'wip', focus: true })
  expect(toasts).toHaveLength(toastsBefore)
  await bar.unmount()
})

// A phone, as it joins and leaves the session.
const phone = (clientId: string) => ({ surface: 'mobile', clientId }) as const

test('a surface with no band that joins a terminal session is given the counts on the status line, until the last one leaves', async ($, on) => {
  const { statuses, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT, DECISION] })
  expect(statuses.filter(text => text !== undefined)).toEqual([])

  await $.session.attach(phone('phone-1'))
  expect(statuses.at(-1)).toBe('2 open, 2 new, 1 to decide')

  // The line follows the counts, and the terminal keeps its band.
  const bar = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await call($, 'update', { id: ids()[0], status: 'in_progress' })
  expect(statuses.at(-1)).toBe('2 open, 1 in progress, 1 new, 1 to decide')
  expect(await band(bar)).toBe('2 open, » 1 in progress, ● 1 new, 1 to decide')
  await bar.unmount()

  // Two phones are one surface: the line stays until both have left.
  await $.session.attach(phone('phone-2'))
  await $.session.detach({ ...phone('phone-1'), reason: 'detach' })
  expect(statuses.at(-1)).toBe('2 open, 1 in progress, 1 new, 1 to decide')

  await $.session.detach({ ...phone('phone-2'), reason: 'detach' })
  expect(statuses.at(-1)).toBeUndefined()
})

test('a desktop that joins a terminal session leaves the status line clear, and VS Code beside them sets it', async ($, on) => {
  const { statuses } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })

  await $.session.attach({ surface: 'desktop', clientId: 'desk-1' })
  expect(statuses.filter(text => text !== undefined)).toEqual([])

  await $.session.attach({ surface: 'vscode', clientId: 'code-1' })
  expect(statuses.at(-1)).toBe('1 open, 1 new')
})

test('a client that leaves as the session ends sets no status line', async ($, on) => {
  const { statuses } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  await $.session.attach(phone('phone-1'))
  const set = statuses.length

  await $.session.detach({ ...phone('phone-1'), reason: 'end' })
  expect(statuses).toHaveLength(set)
})

test('a session that draws nowhere is given the counts on the status line', async ($, on) => {
  const { statuses } = world(on, '/work/app', 'enter', { surfaces: [] })
  await $.session.start({ ...start, surface: null, isInteractive: false })
  await call($, 'add', { items: [DEFECT] })

  expect(statuses.at(-1)).toBe('1 open, 1 new')
})

// Five drafts, titled One to Five.
const FIVE = ['One', 'Two', 'Three', 'Four', 'Five'].map(title => ({
  ...DEFECT,
  title,
}))

test('a batch the folder refuses part way through says what was recorded and what was not, and sending it again completes it', async ($, on) => {
  const { toasts, ids, refuseWrites } = world(on)
  await $.session.start(start)

  refuseWrites(1, 2)
  const partial = await call($, 'add', { items: FIVE })

  const [one, two] = ids()
  expect(ids()).toHaveLength(2)
  expect(partial.result).toBeUndefined()

  const [said, ...listed] = String(partial.deny).split('\n')
  expect(said).toMatch(
    /^The WIP list could not be written: .*ENOSPC: no space left on device\. Not recorded: "Three" and the 2 items after it\. Send those again; what is listed here needs no resending\.$/,
  )
  expect(listed).toEqual([
    'Recorded before the failure:',
    `- ${one}: One`,
    `- ${two}: Two`,
  ])
  expect(toasts).toEqual(['WIP: 2 items recorded'])

  // What was recorded is on the WIP list at once, not on the next poll.
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await rows(ui)).toEqual(['Two', 'One'])
  await ui.unmount()

  const again = await call($, 'add', { items: FIVE })
  const [, , three, four, five] = ids()
  expect(String(again.result)).toBe(
    [
      'Recorded on the WIP list:',
      `- ${one}: already on the WIP list, refreshed`,
      `- ${two}: already on the WIP list, refreshed`,
      `- ${three}: Three`,
      `- ${four}: Four`,
      `- ${five}: Five`,
    ].join('\n'),
  )
  expect(ids()).toHaveLength(5)
})

test('a batch whose last write the folder refuses names the one item to send again', async ($, on) => {
  const { ids, refuseWrites } = world(on)
  await $.session.start(start)

  refuseWrites(1, 1)
  const partial = await call($, 'add', {
    items: [{ ...DEFECT, title: '' }, ...FIVE.slice(0, 2)],
  })

  expect(String(partial.deny).split('\n')).toEqual([
    expect.stringMatching(
      /^The WIP list could not be written: .*ENOSPC.*\. Not recorded: "Two"\. Send it again; what is listed here needs no resending\.$/,
    ),
    'Recorded before the failure:',
    '- skipped an item with no title',
    `- ${ids()[0]}: One`,
  ])
})

test('a batch whose first write the folder refuses is refused whole, and truly records nothing', async ($, on) => {
  const { files, toasts, refuseWrites } = world(on)
  await $.session.start(start)

  for (const items of [FIVE, [{ ...DEFECT, title: '' }, ...FIVE]]) {
    refuseWrites(1)
    const refused = await call($, 'add', { items })

    expect(refused.deny).toMatch(
      /^The WIP list could not be read or written: .*ENOSPC: no space left on device\. Nothing was recorded or changed\.$/,
    )
    refuseWrites(0)
  }

  expect(files.size).toBe(0)
  expect(toasts).toEqual([])
})

test('a pane action the folder refuses is said in a toast, the item and the view left as they were, and pressed again it is taken', async ($, on) => {
  const { toasts, ids, refuseWrites, failListing } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''
  const notChanged = new RegExp(
    `^WIP: ${id} was not changed \\(.+\\)\\. Press the action again\\.$`,
  )

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${id}` })

  // Refused where it is written, and where it is read first.
  for (const [key, fail] of [
    ['done', () => refuseWrites(1)],
    ['dismiss', () => failListing(1)],
    ['raise', () => refuseWrites(1)],
    ['lower', () => failListing(1)],
  ] as const) {
    fail()
    const before = toasts.length
    await ui.press({ key })

    expect(toasts.slice(before)).toHaveLength(1)
    expect(toasts.at(-1)).toMatch(notChanged)
    expect(await full($, id)).toMatch('(defect, high priority, open)')
    expect(await ui.find({ key: 'back' })).toBeDefined()
  }

  const said = toasts.length
  await ui.press({ key: 'raise' })
  expect(await full($, id)).toMatch('(defect, critical priority, open)')
  await ui.press({ key: 'done' })
  expect(await full($, id)).toMatch('(defect, critical priority, done)')
  expect(await ui.find({ key: 'back' })).toBeUndefined()
  expect(toasts).toHaveLength(said)

  // Reopen and Release say it the same way.
  await ui.press({ key: 'closed' })
  await ui.press({ key: `open:${id}` })
  refuseWrites(1)
  await ui.press({ key: 'reopen' })
  expect(toasts.at(-1)).toMatch(notChanged)
  expect(await full($, id)).toMatch('(defect, critical priority, done)')

  await call($, 'update', { id, status: 'in_progress' })
  refuseWrites(1)
  await ui.press({ key: 'release' })
  expect(toasts.at(-1)).toMatch(notChanged)
  expect(toasts).toHaveLength(said + 2)
  expect(await full($, id)).toMatch('(defect, critical priority, in progress)')
  await ui.unmount()
})

test('an item sent to Claude that the folder then refuses to mark is said to be sent and not marked', async ($, on) => {
  const { prompts, toasts, ids, refuseWrites } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${id}` })
  refuseWrites(1)
  await ui.press({ key: 'fix' })

  expect(prompts).toHaveLength(1)
  expect(toasts.at(-1)).toMatch(
    new RegExp(
      `^WIP: ${id} was sent to Claude, but is not marked in progress \\(.+\\)\\.$`,
    ),
  )
  expect(toasts.some(toast => toast.startsWith('Sent to Claude'))).toBe(false)
  expect(await full($, id)).toMatch('(defect, high priority, open)')
  await ui.unmount()
})

// The session ending, as the person leaving it.
const ended = {
  reason: 'prompt_input_exit',
  sessionId: 'session-1',
  resume: { id: 'session-1' },
} as const

test('a session that ends gives back the items it had in progress, with a note, and leaves the rest alone', async ($, on) => {
  const { clock, ids, elsewhere, filesOf } = world(on)
  await $.session.start(start)
  await call($, 'add', {
    items: [DEFECT, DECISION, { ...DEFECT, title: 'Taken over elsewhere' }],
  })
  const [defect, decision, taken] = ids()
  await call($, 'update', { id: defect, status: 'in_progress' })
  await call($, 'update', { id: taken, status: 'in_progress' })

  // Another session takes one of them over, and has an item of its own, the
  // second claimed since this session last polled.
  await clock.advance(1000)
  elsewhere({ id: taken ?? '', set: { status: 'in_progress' } })
  elsewhere({
    id: 'ww11ww11',
    set: { ...recorded('Logs leak tokens'), status: 'in_progress' },
  })

  const bar = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await $.session.end(ended)).toEqual({ sessionId: 'session-1' })

  expect(await full($, defect ?? '')).toBe(
    [
      `WIP item ${defect} (defect, high priority, open): Retry loop never backs off`,
      'Recorded in /work/app.',
      'src/retry.ts:40 retries at once, forever.',
      'Note, 2023-11-14: Released: the session working on it ended.',
    ].join('\n\n'),
  )
  expect(await band(bar)).toBe('4 open, » 2 in progress, ● 2 new, 1 to decide')
  await bar.unmount()

  for (const other of [taken ?? '', 'ww11ww11']) {
    expect(await full($, other)).toMatch('priority, in progress)')
    expect(await full($, other)).not.toMatch('Released')
  }

  // An item it never took up has no record more.
  expect(filesOf(decision ?? '')).toHaveLength(1)
})

test('a session that ends while the folder cannot be written ends all the same, its claims standing', async ($, on) => {
  const { ids, refuseWrites } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''
  await call($, 'update', { id, status: 'in_progress' })

  refuseWrites(1)
  expect(await $.session.end(ended)).toEqual({ sessionId: 'session-1' })
  expect(await full($, id)).toMatch('(defect, high priority, in progress)')
  expect(await full($, id)).not.toMatch('Released')
})

test("a claim a day old or more says its age in the list, the detail view and Claude's listing, and Release gives the item back", async ($, on) => {
  const { clock, elsewhere } = world(on)
  await $.session.start(start)
  const long = `Stale and ${'long '.repeat(12)}title`
  const now = clock.now()

  // One claimed three days and a second ago, one seven seconds short of a day.
  elsewhere({ id: 'st11st11', at: now - 4 * DAY, set: recorded(long) })
  elsewhere({
    id: 'st11st11',
    at: now - 3 * DAY - 1000,
    set: { status: 'in_progress' },
  })
  elsewhere({
    id: 'yo11yo11',
    at: now - 2 * DAY,
    set: { ...recorded('Claimed nearly a day ago'), priority: 'high' },
  })
  elsewhere({
    id: 'yo11yo11',
    at: now - DAY + 7000,
    set: { status: 'in_progress' },
  })
  await clock.advance(5000)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ key: 'age:st11st11' }))?.text).toBe('3d ')
  expect(await ui.find({ key: 'age:yo11yo11' })).toBeUndefined()
  expect(String((await call($, 'list', {})).result)).toBe(
    [
      'yo11yo11 [issue, high, in progress] Claimed nearly a day ago',
      `st11st11 [issue, low, in progress for 3 days] ${long}`,
    ].join('\n'),
  )

  // The age comes out of the title's room: tag, mark, age, title.
  const row = (await ui.find({ key: 'open:st11st11' }))?.text ?? ''
  expect(row).toHaveLength(PANE.props.bodyColumns - 6 - 2 - 3)
  expect(row.endsWith('…')).toBe(true)

  // The first poll past the whole day gives the second its age.
  await clock.advance(5000)
  expect((await ui.find({ key: 'age:yo11yo11' }))?.text).toBe('1d ')
  expect(String((await call($, 'list', {})).result)).toMatch(
    'yo11yo11 [issue, high, in progress for 1 day] Claimed nearly a day ago',
  )

  await ui.press({ key: 'open:yo11yo11' })
  expect((await ui.find({ key: 'working' }))?.text).toBe(
    '» In progress since 2023-11-13 (1 day), in another session',
  )
  await ui.press({ key: 'back' })

  await ui.press({ key: 'open:st11st11' })
  expect((await ui.find({ key: 'working' }))?.text).toBe(
    '» In progress since 2023-11-11 (3 days), in another session',
  )
  expect(await actions(ui)).toEqual([
    'back',
    'fix',
    'done',
    'dismiss',
    'release',
    'raise',
  ])
  expect((await ui.find({ key: 'release' }))?.text).toBe('Release')

  await ui.press({ key: 'release' })
  expect(await ui.find({ key: 'working' })).toBeUndefined()
  expect(await ui.find({ key: 'release' })).toBeUndefined()
  expect(await ui.find({ key: 'fix' })).toBeDefined()
  expect(await full($, 'st11st11')).toMatch('(issue, low priority, open)')

  await ui.press({ key: 'back' })
  expect(await markOf(ui, 'st11st11')).toBe('none')
  expect(await ui.find({ key: 'age:st11st11' })).toBeUndefined()
  expect(await counts(ui)).toBe('2 open, » 1 in progress')
  await ui.unmount()
})

test('an item that is open, or in progress for under a day, offers no age, and only one in progress offers Release', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${id}` })
  expect(await ui.find({ key: 'release' })).toBeUndefined()

  await ui.press({ key: 'fix' })
  expect((await ui.find({ key: 'working' }))?.text).toBe(
    '» In progress since 2023-11-14, in this session',
  )
  expect(await ui.find({ key: 'release' })).toBeDefined()
  await ui.press({ key: 'back' })
  expect(await ui.find({ key: `age:${id}` })).toBeUndefined()
  await ui.unmount()
})

test('Claude is told to give an item back when it stops work on it unfinished', async ($, on) => {
  const { prompts, ids } = world(on)
  on('prompt.compose', () => ({ sections: [] }))
  await $.session.start(start)

  const composed = await $.prompt.compose({
    model: 'claude-test',
    promptModel: 'claude-test',
    surfaces: ['terminal'],
    tools: ['mcp__wip__add'],
    outputStyle: null,
    traits: [],
  })
  expect(
    composed.sections.find(one => one.id === 'wip:tracking')?.text,
  ).toMatch(
    'When you stop work on an item without finishing it, set its status back to "open" with a note saying what is left.',
  )

  await call($, 'add', { items: [DEFECT] })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${ids()[0] ?? ''}` })
  await ui.press({ key: 'fix' })
  expect(prompts[0]).toMatch(
    'If it cannot be finished, set its status back to "open" with a note saying what is in the way.',
  )
  await ui.unmount()
})

test('an item whose title is over the limit is skipped whole, never cut, and one at the limit is kept whole', async ($, on) => {
  const { files, toasts, ids } = world(on)
  await $.session.start(start)
  const atLimit = `${'t'.repeat(196)} END`
  expect(atLimit).toHaveLength(200)
  // Alike in their first 200 characters: cut, they would be one item.
  const shared = 's'.repeat(200)
  // Over the limit as sent, under it once its whitespace is one space.
  const spaced = `Spaced${' '.repeat(250)}out`

  const added = await call($, 'add', {
    items: [
      { ...DEFECT, title: `${shared}A` },
      { ...DEFECT, title: `${shared}B` },
      { ...DEFECT, title: atLimit },
      { ...DEFECT, title: spaced },
    ],
  })

  const [kept, short] = ids()
  expect(ids()).toHaveLength(2)
  expect(String(added.result)).toBe(
    [
      'Recorded on the WIP list:',
      `- skipped "${'s'.repeat(59)}…": its title is 201 characters and the limit is 200`,
      `- skipped "${'s'.repeat(59)}…": its title is 201 characters and the limit is 200`,
      `- ${kept}: ${atLimit}`,
      `- ${short}: Spaced out`,
    ].join('\n'),
  )
  expect([...files.values()].some(text => text.includes('s'.repeat(50)))).toBe(false)
  expect(await full($, kept ?? '')).toMatch(`: ${atLimit}\n`)
  expect(toasts).toEqual(['WIP: 2 items recorded'])
})

test('an item with more options than the limit is skipped whole, and one with nine is kept whole', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  const options = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ label: `Choice ${index + 1}` }))

  const added = await call($, 'add', {
    items: [
      { ...DECISION, title: 'Ten ways', options: options(10) },
      // Nine with a label: the blank ones are no options.
      {
        ...DECISION,
        title: 'Nine ways',
        options: [{ label: ' ' }, ...options(9), { detail: 'No label.' }],
      },
    ],
  })

  const id = ids()[0] ?? ''
  expect(ids()).toHaveLength(1)
  expect(String(added.result)).toBe(
    [
      'Recorded on the WIP list:',
      '- skipped "Ten ways": it has 10 options and the limit is 9',
      `- ${id}: Nine ways`,
    ].join('\n'),
  )
  expect(await full($, id)).toMatch(
    `Options:\n${options(9)
      .map(option => `- ${option.label}`)
      .join('\n')}\n\n`,
  )
})

test('an update with a title over the limit is refused whole, and one at the limit is taken whole', async ($, on) => {
  const { files, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''
  const written = files.size

  const refused = await call($, 'update', {
    id,
    title: 'u'.repeat(201),
    priority: 'low',
  })
  expect(refused).toEqual({
    deny: 'The title is 201 characters and the limit is 200. Nothing was changed: shorten it.',
  })
  expect(files.size).toBe(written)
  expect(await full($, id)).toMatch(
    '(defect, high priority, open): Retry loop never backs off',
  )

  const atLimit = `${'u'.repeat(196)} END`
  const updated = await call($, 'update', { id, title: atLimit })
  expect(String(updated.result)).toBe(`Updated ${id}: open, high priority.`)
  expect(await full($, id)).toMatch(`: ${atLimit}\n`)
})

test('a long recommendation accepted, and a long direction given, are recorded whole as how the item was settled', async ($, on) => {
  const { clock, ids } = world(on)
  await $.session.start(start)
  const recommendation = `${'r'.repeat(1490)} THE-END`
  const direction = `${'d'.repeat(1190)} THE-END`
  await call($, 'add', {
    items: [
      { ...DECISION, title: 'To accept', recommendation },
      { ...DECISION, title: 'To direct' },
    ],
  })
  const [accepted, directed] = ids()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${accepted}` })
  await ui.press({ key: 'accept' })
  await ui.press({ key: 'back' })
  await ui.press({ key: `open:${directed}` })
  await ui.input({ key: 'direct', text: direction })
  await ui.unmount()

  // As written, and as the poll reads them back from the folder.
  for (const wait of [0, 5000]) {
    await clock.advance(wait)
    expect(await full($, accepted ?? '')).toMatch(
      `Resolution: Accepted the recommendation: ${recommendation}`,
    )
    expect(await full($, directed ?? '')).toMatch(
      `Resolution: Directed: ${direction}`,
    )
  }
})

test('a direction longer than a resolution holds is sent to Claude whole, and recorded up to the limit with an ellipsis', async ($, on) => {
  const { prompts, clock, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DECISION] })
  const id = ids()[0] ?? ''
  const direction = `${'d'.repeat(2490)} THE-END`

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${id}` })
  await ui.input({ key: 'direct', text: direction })
  await ui.unmount()
  await clock.advance(5000)

  expect(prompts[0]).toMatch(direction)
  const resolution =
    (await full($, id))
      .split('\n\n')
      .find(part => part.startsWith('Resolution: '))
      ?.slice('Resolution: '.length) ?? ''
  expect(resolution).toHaveLength(2000)
  expect(resolution).toBe(`Directed: ${'d'.repeat(1989)}…`)
})

test('recording an open item again under another category moves it there, with the options that go with it, and says so', async ($, on) => {
  const { ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ key: 'group:defect' })).toBeDefined()

  const again = await call($, 'add', {
    items: [
      {
        ...DEFECT,
        category: 'decision',
        options: [{ label: 'Back off' }, { label: 'Give up after three' }],
        recommendation: 'Back off.',
      },
    ],
  })

  expect(String(again.result)).toBe(
    `Recorded on the WIP list:\n- ${id}: already on the WIP list, refreshed, and moved from defect to decision`,
  )
  expect(ids()).toEqual([id])
  expect(await full($, id)).toMatch(
    `WIP item ${id} (decision, high priority, open): Retry loop never backs off`,
  )
  expect(await ui.find({ key: 'group:defect' })).toBeUndefined()
  expect(await ui.find({ key: 'group:decision' })).toBeDefined()

  // A decision's actions, and no Fix now beside its options.
  await ui.press({ key: `open:${id}` })
  expect(await actions(ui)).toEqual([
    'back',
    'option:0',
    'option:1',
    'accept',
    'done',
    'dismiss',
    'raise',
    'lower',
  ])
  await ui.unmount()

  // The same category again, or one that is no category, moves nothing.
  for (const category of ['decision', 'chore']) {
    const same = await call($, 'add', { items: [{ ...DEFECT, category }] })
    expect(String(same.result)).toBe(
      `Recorded on the WIP list:\n- ${id}: already on the WIP list, refreshed`,
    )
    expect(await full($, id)).toMatch('(decision, high priority, open)')
  }
})

const LINK =
  'https://github.com/endjin/endjin-marketplace/blob/main/plugins/wip/README.md'
// Where a link the mod draws for an item points, and the link as written.
const hrefTo = (id: string) => `${LINK}#${id}`
const linkTo = (id: string) => `[${id}](${hrefTo(id)})`

// A block of Claude's reply drawn on `surface`, the first of its reply and in
// the fullscreen terminal's viewport unless said otherwise.
const reply = (
  $: Engine,
  surface: RenderSurface,
  text: string,
  shape: {
    viewport?: RenderViewport | null
    isFirstOfReply?: boolean
    isSummary?: true
  } = {},
) =>
  $.ui.mount({
    plugin: 'wip',
    component: 'AssistantMessage',
    surface,
    requestId: 'message-1',
    props: {
      text,
      isFirstOfReply: shape.isFirstOfReply ?? true,
      ...(shape.isSummary === true ? { isSummary: true as const } : {}),
    },
    ...(shape.viewport === null
      ? {}
      : { viewport: shape.viewport ?? FULLSCREEN }),
  })

// The mod's Markdown in a reply, undefined when it draws none.
const markdown = (ui: Drawing) => ui.find({ type: 'Markdown' })

// The key a press on the reply's `index`th Markdown is addressed to; a reply
// with no such Markdown fails here.
const keyOf = async (ui: Drawing, index = 0) => {
  const key = (await ui.findAll({ type: 'Markdown' }))[index]?.key
  expect(key).toBeDefined()

  return String(key)
}

// Whether a reply shows what is beneath the mod, the mod drawing nothing.
const leaves = async (ui: Drawing) =>
  (await ui.find({ key: 'beneath' })) !== undefined &&
  (await markdown(ui)) === undefined

// A WIP list of three: one open here, one done here, one open in another
// project, all read by the session.
const three = async ($: Engine, on: On, setting: Setting = {}) => {
  const held = world(on, '/work/app', 'enter', setting)
  await $.session.start(start)
  await call($, 'add', {
    items: [DEFECT, { ...DEFECT, title: 'Already fixed' }],
  })
  const [open = '', done = ''] = held.ids()
  await call($, 'update', { id: done, status: 'done', resolution: 'Fixed.' })
  held.elsewhere({
    id: 'ot44ot44',
    set: recorded('Rate limit is undocumented', '/work/api'),
  })
  await held.clock.advance(5000)

  return { ...held, open, done, other: 'ot44ot44' }
}

for (const surface of ['terminal', 'desktop'] as const) {
  test(`on the ${surface}, the ids of items in Claude's reply are links, and other words are left as written`, async ($, on) => {
    const { open, done, other } = await three($, on)
    const text = `Done:\n- ${open} retry fixed\n- ${done} closed, and ${other} elsewhere\n- zz00zz00 is no item, nor ${open}x nor x-${open}`
    // The desktop says nothing of fullscreen.
    const ui = await reply($, surface, text, {
      viewport: surface === 'desktop' ? null : FULLSCREEN,
    })
    const drawn = await markdown(ui)

    expect(drawn?.props.text).toBe(
      `Done:\n- ${linkTo(open)} retry fixed\n- ${linkTo(done)} closed, and ${linkTo(other)} elsewhere\n- zz00zz00 is no item, nor ${open}x nor x-${open}`,
    )
    expect(drawn?.props.pressableLinks).toEqual([
      hrefTo(open),
      hrefTo(done),
      hrefTo(other),
    ])
    await ui.unmount()
  })
}

for (const surface of ['terminal', 'desktop'] as const) {
  test(`on the ${surface}, pressing an id in Claude's reply opens the pane, focused, on that item`, async ($, on) => {
    const { opened, open, other } = await three($, on)
    const ui = await reply($, surface, `See ${open} and ${other}.`)
    const key = await keyOf(ui)

    await ui.press({ key, link: { href: hrefTo(open) } })
    expect(opened.at(-1)).toEqual({ id: 'wip', focus: true })

    const pane = await $.ui.mount({ ...PANE, surface })
    expect(await pane.find({ key: 'back' })).toBeDefined()
    expect(
      await pane.find({ type: 'Text', text: 'Retry loop never backs off' }),
    ).toBeDefined()

    await ui.press({ key, link: { href: hrefTo(other) } })
    expect(opened.at(-1)).toEqual({ id: 'wip', focus: true })
    expect(
      await pane.find({ type: 'Text', text: 'Rate limit is undocumented' }),
    ).toBeDefined()
    expect(
      await pane.find({ type: 'Text', text: 'Retry loop never backs off' }),
    ).toBeUndefined()
    await pane.unmount()
    await ui.unmount()
  })
}

test("on the terminal's main screen, and in an editor or on a phone, ids in Claude's reply stay plain text", async ($, on) => {
  const { open } = await three($, on)

  for (const [surface, viewport] of [
    ['terminal', MAIN_SCREEN],
    ['terminal', null],
    ['vscode', FULLSCREEN],
    ['mobile', FULLSCREEN],
  ] as const) {
    const ui = await reply($, surface, `See ${open}.`, { viewport })
    expect(await leaves(ui)).toBe(true)
    await ui.unmount()
  }
})

test("a summary of Claude's text, and a reply naming no item, are left to the engine", async ($, on) => {
  const { open } = await three($, on)

  const summary = await reply($, 'terminal', `Fixed ${open}.`, {
    isSummary: true,
  })
  expect(await leaves(summary)).toBe(true)
  await summary.unmount()

  for (const text of ['All checks pass on this branch.', 'Ok.', '']) {
    const ui = await reply($, 'terminal', text)
    expect(await leaves(ui)).toBe(true)
    await ui.unmount()
  }
})

test('ids in code, and in links already written, are left as they are', async ($, on) => {
  const { open, done, other } = await three($, on)
  const kept = [
    `Run \`${open}\` and \`\`x ${done}\`\`:`,
    '```sh',
    `echo ${open}`,
    '```',
    '  ~~~',
    `  ${other}`,
    '  ~~~',
    `See ${linkTo(open)}, [the ${done} item](https://example.test/a), <https://example.test/${other}> and https://example.test/${done}.`,
  ].join('\n')
  const ui = await reply($, 'terminal', `${kept}\nThen ${other}.`)
  const drawn = await markdown(ui)

  expect(drawn?.props.text).toBe(`${kept}\nThen ${linkTo(other)}.`)
  expect(drawn?.props.pressableLinks).toEqual([hrefTo(other)])
  await ui.unmount()

  // With nothing left to link, the reply is the engine's.
  const plain = await reply($, 'terminal', kept)
  expect(await leaves(plain)).toBe(true)
  await plain.unmount()
})

test('the first block of a reply draws its bullet, and a later block lines up beneath it', async ($, on) => {
  const { open } = await three($, on)

  const first = await reply($, 'terminal', `See ${open}.`)
  expect((await first.find({ key: 'bullet' }))?.text).toBe('⏺ ')
  await first.unmount()

  const later = await reply($, 'terminal', `See ${open}.`, {
    isFirstOfReply: false,
  })
  expect(await later.find({ key: 'bullet' })).toBeUndefined()
  expect(await markdown(later)).toBeDefined()
  await later.unmount()
})

test('pressing the id of an item that has left the WIP list says so, and shows the list', async ($, on) => {
  const { files, filesOf, opened, toasts, done } = await three($, on)
  const ui = await reply($, 'terminal', `See ${done}.`)
  const key = await keyOf(ui)
  const before = opened.length

  // Gone from the folder since the last poll.
  for (const path of filesOf(done)) {
    files.delete(path)
  }

  await ui.press({ key, link: { href: hrefTo(done) } })
  expect(toasts.at(-1)).toBe(`WIP: ${done} is no longer on the WIP list`)
  // The pane opened from memory, before the folder was read.
  expect(opened).toHaveLength(before + 1)
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await pane.find({ key: 'back' })).toBeUndefined()
  await pane.unmount()

  // The read the press made has taken its link away.
  expect(await leaves(ui)).toBe(true)
  await ui.unmount()
})

test('pressing an id where the pane cannot be placed says why', async ($, on) => {
  const { toasts, open } = await three($, on, { notPlaced: 'too narrow' })
  const ui = await reply($, 'terminal', `See ${open}.`)
  const key = await keyOf(ui)

  await ui.press({ key, link: { href: hrefTo(open) } })
  expect(toasts.at(-1)).toBe('WIP: the pane is not shown: too narrow')
  await ui.unmount()
})

test('an id next to punctuation, at either end of a line or named twice is linked each time, and one in a path, a file name, an address or a code span is not', async ($, on) => {
  const { open, done, other } = await three($, on)
  const linked = [
    `(${open}) and ${open}, then ${open}: done`,
    `${done} starts this line and ends it ${done}`,
    `${other} twice: ${other} ${other}.`,
  ]
  const kept = [
    `src/${open}/x.ts`,
    `${open}.ts`,
    `example.com/${open}`,
    `${open}@example.com`,
    '``a` b ' + open + ' `',
  ]
  const ui = await reply($, 'terminal', [...linked, ...kept].join('\n'))
  const drawn = await markdown(ui)

  expect(drawn?.props.text).toBe(
    [
      `(${linkTo(open)}) and ${linkTo(open)}, then ${linkTo(open)}: done`,
      `${linkTo(done)} starts this line and ends it ${linkTo(done)}`,
      `${linkTo(other)} twice: ${linkTo(other)} ${linkTo(other)}.`,
      ...kept,
    ].join('\n'),
  )
  expect(drawn?.props.pressableLinks).toEqual([
    hrefTo(open),
    hrefTo(done),
    hrefTo(other),
  ])
  await ui.unmount()

  // With nothing left to link, the reply is the engine's.
  const plain = await reply($, 'terminal', kept.join('\n'))
  expect(await leaves(plain)).toBe(true)
  await plain.unmount()
})

test('a long reply is drawn in pieces, and an id in a later piece is a link that piece answers', async ($, on) => {
  const { opened, open } = await three($, on)
  const paragraph = 'All checks pass on this branch. '.repeat(20).trimEnd()
  const text = `${Array(20).fill(paragraph).join('\n\n')}\n\nSee ${open}.`
  expect(text.length).toBeGreaterThan(9000)

  const ui = await reply($, 'terminal', text)
  const pieces = await ui.findAll({ type: 'Markdown' })
  const last = pieces.at(-1)

  expect(pieces.length).toBeGreaterThanOrEqual(2)
  expect(pieces[0]?.props.pressableLinks).toBeUndefined()
  expect(last?.props.text).toMatch(`See ${linkTo(open)}.`)
  expect(last?.props.pressableLinks).toEqual([hrefTo(open)])

  const key = await keyOf(ui, pieces.length - 1)
  await ui.press({ key, link: { href: hrefTo(open) } })
  expect(opened.at(-1)).toEqual({ id: 'wip', focus: true })

  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await pane.find({ key: 'back' })).toBeDefined()
  expect(
    await pane.find({ type: 'Text', text: 'Retry loop never backs off' }),
  ).toBeDefined()
  await pane.unmount()
  await ui.unmount()
})

test('pressing the id of a done item opens its detail view', async ($, on) => {
  const { opened, done } = await three($, on)
  const ui = await reply($, 'desktop', `Closed ${done}.`)
  const key = await keyOf(ui)

  await ui.press({ key, link: { href: hrefTo(done) } })
  expect(opened.at(-1)).toEqual({ id: 'wip', focus: true })

  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await pane.find({ key: 'back' })).toBeDefined()
  expect(
    await pane.find({ type: 'Text', text: 'Already fixed' }),
  ).toBeDefined()
  await pane.unmount()
  await ui.unmount()
})

test('a reply the mod fails to draw is left to the engine', async ($, on) => {
  // Armed once the WIP list is read, for the reply's own read.
  let isFailing = false
  on('state.get', ($, e, next) => {
    if (isFailing && e.key === 'ids') {
      isFailing = false

      return { deny: 'the state is unavailable' }
    }

    return next(e)
  })
  const { open } = await three($, on)
  isFailing = true

  const ui = await reply($, 'terminal', `See ${open}.`)
  expect(isFailing).toBe(false)
  expect(await leaves(ui)).toBe(true)
  await ui.unmount()
})

test('a reply naming no item reads no state once the WIP list is read, and one naming an item reads the ids once', async ($, on) => {
  const reads: string[] = []
  on('state.get', ($, e, next) => {
    reads.push(String(e.key))

    return next(e)
  })
  const { open } = await three($, on)
  reads.length = 0

  const plain = await reply($, 'terminal', 'All checks pass on this branch.')
  expect(await leaves(plain)).toBe(true)
  expect(reads).toEqual([])
  await plain.unmount()

  const linked = await reply($, 'terminal', `See ${open}.`)
  expect(await markdown(linked)).toBeDefined()
  expect(reads).toEqual(['ids'])
  await linked.unmount()
})

test('a change to an item leaves the ids in state alone, and an item added writes them', async ($, on) => {
  const { clock, ids } = world(on)
  const writes: string[] = []
  on('state.set', ($, e, next) => {
    writes.push(String(e.key))

    return next(e)
  })
  await $.session.start(start)
  await clock.advance(5000)
  writes.length = 0

  await call($, 'add', { items: [DEFECT] })
  const [id = ''] = ids()
  expect(writes).toContain('ids')

  await clock.advance(5000)
  writes.length = 0
  await call($, 'update', { id, priority: 'low' })
  await clock.advance(5000)
  expect(writes).toContain('rev')
  expect(writes).not.toContain('ids')
})

const HOUR = 60 * MINUTE

// A closed item of three records another session wrote at `at`: recorded,
// noted, then done.
const closedAt = (
  held: ReturnType<typeof world>,
  id: string,
  title: string,
  at: number,
) => {
  held.elsewhere({ id, set: recorded(title), at })
  held.elsewhere({ id, note: 'Looked into it.', at: at + 1 })
  held.elsewhere({
    id,
    set: { status: 'done', resolution: 'Fixed.' },
    at: at + 2,
  })
}

// The one record file of `id`, parsed; the test fails here with any other count.
const soleRecord = (held: ReturnType<typeof world>, id: string) => {
  const paths = held.filesOf(id)
  expect(paths).toHaveLength(1)

  return JSON.parse(held.files.get(paths[0] ?? '') ?? '{}') as Record<
    string,
    unknown
  >
}

test('a closed item at rest for an hour is compacted into one file that reads the same, and an open or recent one is left alone', async ($, on) => {
  const held = world(on)
  const { clock, filesOf, removals, put } = held
  const then = clock.now() - 2 * HOUR
  closedAt(held, 'cl01cl01', 'Closed long ago', then)
  closedAt(held, 'cl02cl02', 'Closed just now', clock.now() - 5 * MINUTE)
  held.elsewhere({ id: 'op03op03', set: recorded('Still open'), at: then })
  held.elsewhere({ id: 'op03op03', note: 'A note.', at: then + 1 })
  // The first version's whole file, closed by a record beside it.
  put(
    'lg04.json',
    JSON.stringify({
      id: 'lg04',
      ...recorded('Kept whole once'),
      detail: 'Old form.',
      options: [],
      recommendation: '',
      resolution: '',
      sessionId: 'session-0',
      createdAt: then - HOUR,
      updatedAt: then - HOUR,
    }),
  )
  held.elsewhere({ id: 'lg04', set: { status: 'dismissed' }, at: then })
  await $.session.start(start)
  const before = await full($, 'cl01cl01')
  const beforeOld = await full($, 'lg04')
  expect(filesOf('cl01cl01')).toHaveLength(3)

  // The first poll writes the compacted files. The next reads them back from
  // the folder, and only then are the ones they replace removed.
  await clock.advance(5000)
  expect(filesOf('cl01cl01')).toHaveLength(4)
  expect(removals).toHaveLength(0)
  await clock.advance(5000)

  expect(filesOf('cl02cl02')).toHaveLength(3)
  expect(filesOf('op03op03')).toHaveLength(2)
  expect(await full($, 'cl01cl01')).toBe(before)
  expect(await full($, 'lg04')).toBe(beforeOld)
  const whole = soleRecord(held, 'cl01cl01')
  expect(whole.at).toBe(then + 2)
  expect(whole.createdAt).toBe(then)
  expect(whole.notes).toEqual([{ at: then + 1, text: 'Looked into it.' }])
  expect(whole.folds).toHaveLength(3)
  const set = whole.set as Record<string, unknown>
  expect(set.title).toBe('Closed long ago')
  expect(set.status).toBe('done')
  expect(set.resolution).toBe('Fixed.')
  const old = soleRecord(held, 'lg04')
  expect(old.createdAt).toBe(then - HOUR)
  expect(old.folds).toContain('lg04.json')
  expect(filesOf('lg04')[0]).not.toBe(`${DIR}/lg04.json`)
  // The files of both went, each once, and no command ran.
  expect(removals).toHaveLength(3 + 2)
  expect(new Set(removals).size).toBe(3 + 2)
  expect(held.commands).toEqual([])

  // Nothing is left to compact: the next poll removes nothing.
  await clock.advance(5000)
  expect(removals).toHaveLength(3 + 2)
})

test('a session that sees a compacted record beside the files it replaces folds the item once, and a change made at that moment folds after it', async ($, on) => {
  const { put, clock } = world(on)
  const id = 'rc01rc01'
  const then = clock.now() - 2 * HOUR
  const day = new Date(then).toISOString().slice(0, 10)
  const plain = (name: string, at: number, set: object, note = '') =>
    put(
      `${id}.${name}.json`,
      JSON.stringify({ id, at, sessionId: 'session-2', set, note }),
    )
  plain('a.one', then, recorded('Raced'))
  plain('b.two', then + 1, {}, 'Looked into it.')
  plain('c.three', then + 2, { status: 'done', resolution: 'Fixed.' })
  put(
    `${id}.c.whole.json`,
    JSON.stringify({
      id,
      at: then + 2,
      sessionId: 'session-2',
      set: { ...recorded('Raced'), status: 'done', resolution: 'Fixed.' },
      note: '',
      notes: [{ at: then + 1, text: 'Looked into it.' }],
      createdAt: then,
      folds: [`${id}.a.one.json`, `${id}.b.two.json`, `${id}.c.three.json`],
    }),
  )
  // Reopened by a third session at the moment of the last folded record,
  // which the compaction did not see.
  put(
    `${id}.c.later.json`,
    JSON.stringify({
      id,
      at: then + 2,
      sessionId: 'session-3',
      set: { status: 'open' },
      note: 'Not fixed after all.',
    }),
  )
  await $.session.start(start)

  expect(await full($, id)).toBe(
    [
      `WIP item ${id} (issue, low priority, open): Raced`,
      'Recorded in /work/app.',
      'Resolution: Fixed.',
      `Note, ${day}: Looked into it.`,
      `Note, ${day}: Not fixed after all.`,
    ].join('\n\n'),
  )
})

test('a compaction whose removal the host refuses is not written again, and the files go once the wait is over', async ($, on) => {
  const held = world(on)
  const { clock, filesOf, removals, failRemovals } = held
  closedAt(held, 'cl01cl01', 'Closed long ago', clock.now() - 2 * HOUR)
  await $.session.start(start)
  const before = await full($, 'cl01cl01')
  failRemovals(3)

  await clock.advance(10000)
  // The compacted file stands beside the three it replaces.
  expect(filesOf('cl01cl01')).toHaveLength(4)
  expect(await full($, 'cl01cl01')).toBe(before)
  expect(removals).toHaveLength(3)

  await clock.advance(5 * MINUTE)
  expect(filesOf('cl01cl01')).toHaveLength(4)
  expect(removals).toHaveLength(3)

  // The wait over, the next poll that lists the folder (one in thirty
  // seconds, the session being idle) removes them.
  await clock.advance(5 * MINUTE + 30_000)
  expect(filesOf('cl01cl01')).toHaveLength(1)
  expect(await full($, 'cl01cl01')).toBe(before)
  expect(removals).toHaveLength(6)
})

test('files another session removed first count as removed, so compaction goes on without a wait', async ($, on) => {
  const held = world(on)
  const { files, clock, filesOf, removals, holdRemovals, releaseRemovals } = held
  const then = clock.now() - 2 * HOUR
  closedAt(held, 'cl01cl01', 'Closed long ago', then)
  await $.session.start(start)
  holdRemovals()
  await clock.advance(10000)
  expect(removals).toHaveLength(3)
  // The other session gets to them while these removals wait.
  for (const path of removals) {
    files.delete(path)
  }
  releaseRemovals()
  await clock.settle()

  // A failed removal would hold off the next compaction for ten minutes.
  closedAt(held, 'cl02cl02', 'Closed as well', then)
  await clock.advance(MINUTE)
  expect(filesOf('cl01cl01')).toHaveLength(1)
  expect(filesOf('cl02cl02')).toHaveLength(1)
})

// The folder the records were kept in while the plugin was called `backlog`,
// and a record of one open item written there.
const LEGACY = '/home/t/.claude/backlog/items'
const legacy = (id: string, title: string) => [
  `${LEGACY}/${id}.${(1_699_999_000_000).toString(36)}.old${id}.json`,
  JSON.stringify({
    id,
    at: 1_699_999_000_000,
    sessionId: 'session-0',
    set: { title, category: 'task', priority: 'medium', status: 'open', project: '/work/app' },
    note: '',
  }),
] as const

test('a session start moves the records of the backlog folder into the WIP folder, and removes the old folder', async ($, on) => {
  const { files, toasts, removals, commands } = world(on)
  for (const [path, text] of [legacy('mv01mv01', 'Moved one'), legacy('mv02mv02', 'Moved two')]) {
    files.set(path, text)
  }
  await $.session.start(start)

  expect([...files.keys()].filter(path => path.startsWith(`${LEGACY}/`))).toEqual([])
  expect([...files.keys()].filter(path => path.startsWith(`${DIR}/`))).toHaveLength(2)
  expect(toasts).toEqual(['WIP: moved 2 records from the backlog folder'])
  expect(removals.slice(2)).toEqual([LEGACY, '/home/t/.claude/backlog'])
  expect(commands).toEqual([])
  const listed = String((await call($, 'list', {})).result)
  expect(listed).toMatch('Moved one')
  expect(listed).toMatch('Moved two')
})

test('a record the WIP folder already has is not written again, and its old copy is removed', async ($, on) => {
  const { files, overwritten, toasts } = world(on)
  const [path, text] = legacy('mv03mv03', 'Already here')
  files.set(path, text)
  files.set(path.replace(LEGACY, DIR), text)
  await $.session.start(start)

  expect(overwritten).toEqual([])
  expect(files.has(path)).toBe(false)
  expect(toasts).toEqual(['WIP: moved 1 record from the backlog folder'])
})

test('with no backlog folder a session start moves nothing and removes nothing', async ($, on) => {
  const { removals, toasts } = world(on)
  await $.session.start(start)

  expect(removals).toEqual([])
  expect(toasts).toEqual([])
})

test('old records the host will not remove stay, are logged, and are moved again by the next session', async ($, on) => {
  const { files, logs, failRemovals, overwritten } = world(on)
  const [path, text] = legacy('mv04mv04', 'Stuck')
  files.set(path, text)
  failRemovals(1)
  await $.session.start(start)

  expect(files.has(path)).toBe(true)
  expect(files.has(path.replace(LEGACY, DIR))).toBe(true)
  expect(logs.at(-1)).toMatch(
    /^wip: could not move the records from the backlog folder: 1 of 1 files are still there/,
  )
  expect(String((await call($, 'list', {})).result)).toMatch('Stuck')

  await $.session.start(start)
  expect(files.has(path)).toBe(false)
  expect(overwritten).toEqual([])
})

test('after a minute with nothing new the folder is listed every thirty seconds, and a prompt or a change brings every poll back', async ($, on) => {
  const { clock, elsewhere, listings, toasts } = world(on)
  await $.session.start(start)
  const started = clock.now()
  // The start's own listing, then one a poll for a minute.
  expect(listings).toHaveLength(1)
  await clock.advance(MINUTE)
  expect(listings).toHaveLength(13)

  // Then one every thirty seconds.
  await clock.advance(MINUTE)
  expect(listings).toHaveLength(15)
  expect(listings.slice(13)).toEqual([started + 90_000, started + 120_000])

  // An item another session writes waits for the next slow listing, and its
  // arrival brings the five-second poll back.
  elsewhere({ id: 'id01id01', set: recorded('Idle arrival') })
  await clock.advance(25_000)
  expect(toasts).toHaveLength(0)
  await clock.advance(5000)
  expect(toasts).toHaveLength(1)
  await clock.advance(10_000)
  expect(listings).toHaveLength(18)

  // Idle again after a minute; a prompt brings every poll back at once.
  await clock.advance(MINUTE + 30_000)
  const before = listings.length
  await clock.advance(10_000)
  expect(listings.length).toBe(before)
  await $.prompt.submit({
    text: 'Carry on.',
    wait: false,
    origin: { kind: 'composer' },
  })
  await clock.advance(10_000)
  expect(listings.length).toBe(before + 2)
})

test('pressing a heading folds its section to the heading and count, pressing it again unfolds it, and the choice is kept for the next session', async ($, on) => {
  const { store } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT, DECISION] })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await rows(ui)).toEqual([
    'Which queue do we standardise on?',
    'Retry loop never backs off',
  ])
  expect((await ui.find({ key: 'group:defect' }))?.text).toBe('▾ Defects')

  await ui.press({ key: 'group:defect' })
  expect(await rows(ui)).toEqual(['Which queue do we standardise on?'])
  expect((await ui.find({ key: 'group:defect' }))?.text).toBe('▸ Defects')
  // The count stays beside the folded heading.
  expect(
    await ui.find({ type: 'Text', text: '1' }),
  ).toBeDefined()
  expect(store.get('collapsed')).toEqual(['defect'])

  await ui.press({ key: 'group:decision' })
  expect(await rows(ui)).toEqual([])
  expect(store.get('collapsed')).toEqual(['decision', 'defect'])

  await ui.press({ key: 'group:defect' })
  expect(await rows(ui)).toEqual(['Retry loop never backs off'])
  expect(store.get('collapsed')).toEqual(['decision'])
  await ui.unmount()
})

test('a session starts with the sections an earlier one folded, and ignores what is no category', async ($, on) => {
  world(on, '/work/app', 'enter', {
    store: { collapsed: ['issue', 'nonsense', 'defect'] },
  })
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT, DECISION] })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect(await rows(ui)).toEqual(['Which queue do we standardise on?'])
  expect((await ui.find({ key: 'group:defect' }))?.text).toBe('▸ Defects')
  await ui.unmount()
})

test('a view an earlier version of the code wrote, with no folded sections, still draws the list and folds', async ($, on) => {
  // A reload of the code keeps the view the earlier version wrote, which has
  // no `collapsed`: here the host is made to hold such a view by cutting
  // the field from the write the start makes.
  let isStarting = true
  const { store } = world(on, '/work/app', 'enter', {
    store: { collapsed: ['decision'] },
  })
  on('state.set', ($, e, next) => {
    if (isStarting && e.plugin === 'wip' && e.key === 'view') {
      const { collapsed, ...older } = e.value as Record<string, unknown>

      return next({ ...e, value: older as typeof e.value })
    }

    return next(e)
  })
  await $.session.start(start)
  isStarting = false
  await call($, 'add', { items: [DEFECT, DECISION] })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  // Nothing folded, as the view the host holds says.
  expect(await rows(ui)).toEqual([
    'Which queue do we standardise on?',
    'Retry loop never backs off',
  ])
  expect((await ui.find({ key: 'group:defect' }))?.text).toBe('▾ Defects')

  await ui.press({ key: 'group:defect' })
  expect(await rows(ui)).toEqual(['Which queue do we standardise on?'])
  expect((await ui.find({ key: 'group:defect' }))?.text).toBe('▸ Defects')
  expect(store.get('collapsed')).toEqual(['defect'])
  await ui.unmount()
})

// Waits, in real time, until `check` holds: for a call to reach the host.
const until = async (check: () => boolean) => {
  while (!check()) {
    await new Promise<void>(resolve => setTimeout(resolve,5))
  }
}

test('an update of several items lists the folder once, writes one record each, and answers for each in order', async ($, on) => {
  const { files, ids, listings, filesOf } = world(on)
  await $.session.start(start)
  await call($, 'add', {
    items: [DEFECT, DECISION, { ...DEFECT, title: 'Third' }],
  })
  const [a = '', b = '', c = ''] = ids()
  const written = files.size
  const before = listings.length

  const updated = await call($, 'update', {
    items: [
      { id: a, status: 'in_progress' },
      { id: b, status: 'done', resolution: 'Keep SQS.' },
      { id: c, priority: 'low', note: 'Seen twice today.' },
    ],
  })

  expect(String(updated.result)).toBe(
    [
      'Updated 3 items:',
      `- ${a}: in progress, high priority`,
      `- ${b}: done, critical priority`,
      `- ${c}: open, low priority`,
    ].join('\n'),
  )
  expect(listings.length).toBe(before + 1)
  expect(files.size).toBe(written + 3)
  expect(JSON.parse(files.get(filesOf(c).at(-1) ?? '') ?? '')).toMatchObject({
    set: { priority: 'low' },
    note: 'Seen twice today.',
  })
  expect(await full($, b)).toMatch('Resolution: Keep SQS.')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await markOf(ui, a)).toBe('working')
  expect(await rows(ui)).toEqual(['Retry loop never backs off', 'Third'])
  await ui.unmount()
})

test('an update of several items skips an entry it cannot take, says why in its place, and changes the rest', async ($, on) => {
  const { files, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', {
    items: [DEFECT, DECISION, { ...DEFECT, title: 'Third' }],
  })
  const [a = '', b = '', c = ''] = ids()
  const written = files.size

  const updated = await call($, 'update', {
    items: [
      { id: 'zz00zz00', status: 'done' },
      { id: a, note: 'n'.repeat(10001) },
      { id: b, status: 'finished' },
      { status: 'done' },
      { id: c, title: 't'.repeat(201) },
      { id: c, status: 'in_progress' },
    ],
  })

  expect(String(updated.result)).toBe(
    [
      'Updated 1 item:',
      '- skipped zz00zz00: no WIP item has that id',
      `- skipped ${a}: its note is 10001 characters and the limit is 10000`,
      `- skipped ${b}: nothing to change; give a status, priority, category, title, resolution or note`,
      '- skipped an entry with no id',
      `- skipped ${c}: its title is 201 characters and the limit is 200`,
      `- ${c}: in progress, high priority`,
    ].join('\n'),
  )
  expect(files.size).toBe(written + 1)
})

test('an update of several items with none to change says so, and one over the batch limit or given with an id is refused whole', async ($, on) => {
  const { files, ids } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''
  const written = files.size

  expect(String((await call($, 'update', { items: [] })).result)).toBe(
    'Nothing changed: `items` was empty.',
  )
  expect(
    String(
      (await call($, 'update', { items: [{ id: 'zz00zz00', status: 'done' }] }))
        .result,
    ),
  ).toBe(
    'Nothing was changed. mcp__wip__list gives the ids.\n- skipped zz00zz00: no WIP item has that id',
  )
  expect(
    await call($, 'update', {
      items: Array.from({ length: 51 }, () => ({ id, status: 'done' })),
    }),
  ).toEqual({
    deny: 'mcp__wip__update takes at most 50 items in one call and got 51. Nothing was changed: send them in batches.',
  })
  expect(
    await call($, 'update', { id, items: [{ id, status: 'done' }] }),
  ).toEqual({
    deny: 'Give `id` and the fields to change for one item, or `items` for several, not both. Nothing was changed.',
  })
  expect(files.size).toBe(written)
  expect(await full($, id)).toMatch('(defect, high priority, open)')
})

test('an update of several items whose write fails part way says what changed and what to send again', async ($, on) => {
  const { files, ids, refuseWrites } = world(on)
  await $.session.start(start)
  await call($, 'add', {
    items: [DEFECT, DECISION, { ...DEFECT, title: 'Third' }],
  })
  const [a = '', b = '', c = ''] = ids()
  const written = files.size
  const changes = [
    { id: a, status: 'in_progress' },
    { id: b, status: 'in_progress' },
    { id: c, status: 'in_progress' },
  ]

  refuseWrites(1, 1)
  expect(String((await call($, 'update', { items: changes })).deny)).toMatch(
    new RegExp(
      `^The WIP list could not be written: .*ENOSPC: no space left on device\\. Not changed: ${b}, ${c}\\. Send those again; what is listed here needs no resending\\.\\nChanged before the failure:\\n- ${a}: in progress, high priority$`,
    ),
  )
  expect(files.size).toBe(written + 1)
  expect(await full($, a)).toMatch('in progress')
  expect(await full($, b)).toMatch('(decision, critical priority, open)')

  refuseWrites(1)
  expect(String((await call($, 'update', { items: changes })).deny)).toMatch(
    /^The WIP list could not be read or written: .*ENOSPC: no space left on device\. Nothing was recorded or changed\.$/,
  )
  expect(files.size).toBe(written + 1)
})

test('calls that queue behind a listing take it as their own, and list no more', async ($, on) => {
  const { files, ids, listings, holdListings, releaseListings } = world(on)
  await $.session.start(start)
  await call($, 'add', {
    items: [DEFECT, DECISION, { ...DEFECT, title: 'Third' }],
  })
  const [a = '', b = '', c = ''] = ids()
  const written = files.size
  const before = listings.length

  holdListings()
  const first = call($, 'update', { id: a, status: 'in_progress' })
  await until(() => listings.length > before)
  const queued = [
    call($, 'update', { id: b, status: 'in_progress' }),
    call($, 'list', {}),
    call($, 'update', { id: c, status: 'in_progress' }),
  ]
  releaseListings()
  const [one, two, listed, three] = await Promise.all([first, ...queued])

  expect(String(one?.result)).toBe(`Updated ${a}: in progress, high priority.`)
  expect(String(two?.result)).toBe(
    `Updated ${b}: in progress, critical priority.`,
  )
  expect(String(three?.result)).toBe(
    `Updated ${c}: in progress, high priority.`,
  )
  expect(String(listed?.result)).toMatch(`${b} [decision, critical, in progress`)
  expect(listings.length).toBe(before + 1)
  expect(files.size).toBe(written + 3)
})

test('an update that waits its turn behind a slow one is taken, not refused, however long it waits', { timeoutMs: 40000 }, async ($, on) => {
  const { files, ids, slowHost } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT, DECISION] })
  const [a = '', b = ''] = ids()
  const written = files.size

  // The first call's look at the folder, listing and write take twelve
  // seconds between them, longer than a hook's budget. The engine meters no
  // hook on a tool its own plugin registered, so the second waits it out.
  slowHost(4000)
  const first = call($, 'update', { id: a, status: 'in_progress' })
  const second = call($, 'update', { id: b, status: 'in_progress' })
  expect(String((await first).result)).toBe(
    `Updated ${a}: in progress, high priority.`,
  )
  slowHost(0)
  expect(String((await second).result)).toBe(
    `Updated ${b}: in progress, critical priority.`,
  )
  expect(files.size).toBe(written + 2)
})

test('polls that come due while one is still listing the folder are skipped, not queued', async ($, on) => {
  const { listings, clock, holdListings, releaseListings } = world(on)
  await $.session.start(start)
  const before = listings.length

  holdListings()
  await clock.advance(25000)
  releaseListings()
  await clock.settle()
  expect(listings.length).toBe(before + 1)

  // The next poll due runs as ever.
  await clock.advance(5000)
  expect(listings.length).toBe(before + 2)
})

test('a poll that fails does not stop the ones after it', async ($, on) => {
  const { listings, clock, failListing } = world(on)
  await $.session.start(start)
  const before = listings.length

  failListing(1)
  await clock.advance(10000)
  expect(listings.length).toBe(before + 2)
})

test('a record whose read fails is read again on the next poll, and shows once it can be', async ($, on) => {
  const { elsewhere, lockReads, clock } = world(on)
  elsewhere({ id: 'lk11lk11', set: recorded('Locked for a moment') })
  lockReads('.json')
  await $.session.start(start)
  expect(String((await call($, 'list', {})).result)).toBe(
    'The WIP list has no matching items.',
  )

  lockReads(undefined)
  await clock.advance(5000)
  expect(String((await call($, 'list', {})).result)).toMatch(
    'Locked for a moment',
  )
})

test('a closed item is not compacted while one of its records cannot be read', async ($, on) => {
  const { files, filesOf, elsewhere, lockReads, clock } = world(on)
  const at = clock.now() - 3 * 60 * MINUTE
  elsewhere({ id: 'lk22lk22', at, set: recorded('Closed with a note') })
  elsewhere({ id: 'lk22lk22', at: at + 1000, set: { status: 'done' } })
  elsewhere({ id: 'lk22lk22', at: at + 500, set: {}, note: 'Do not lose me' })
  const noted = [...files].find(([, text]) => text.includes('Do not lose me'))
  lockReads(noted?.[0] ?? 'none')
  await $.session.start(start)
  await clock.advance(10000)
  expect(filesOf('lk22lk22')).toHaveLength(3)

  lockReads(undefined)
  await clock.advance(15000)
  expect(filesOf('lk22lk22')).toHaveLength(1)
  expect(await full($, 'lk22lk22')).toMatch('Do not lose me')
})

test('Claude is given the items as last read, and told so, when the folder is slow to list', async ($, on) => {
  const { ids, clock, holdListings, releaseListings } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const id = ids()[0] ?? ''

  holdListings()
  const listed = call($, 'list', {})
  const one = call($, 'list', { id })
  await clock.advance(3000)
  for (const answer of [await listed, await one]) {
    expect(String(answer.result)).toMatch('may be out of date')
    expect(String(answer.result)).toMatch(DEFECT.title)
  }
  releaseListings()
  await clock.settle()

  expect(String((await call($, 'list', {})).result)).not.toMatch('out of date')
})

test('/wip, pressing wip: and pressing an id open the pane at once while the folder is slow to list', async ($, on) => {
  const { opened, open, clock, holdListings, releaseListings } = await three($, on)
  const bar = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const ui = await reply($, 'terminal', `See ${open}.`)
  const key = await keyOf(ui)
  holdListings()

  let before = opened.length
  const pressed = ui.press({ key, link: { href: hrefTo(open) } })
  await clock.settle()
  expect(opened).toHaveLength(before + 1)
  await clock.advance(3000)
  await pressed

  // Closes the pane, then opens it.
  await bar.press({ key: 'toggle' })
  before = opened.length
  const toggled = bar.press({ key: 'toggle' })
  await clock.settle()
  expect(opened).toHaveLength(before + 1)
  await clock.advance(3000)
  await toggled

  before = opened.length
  const ran = slashWip($)
  await clock.settle()
  expect(opened).toHaveLength(before + 1)
  await clock.advance(3000)
  expect((await ran).text).toMatch('slow to answer')

  releaseListings()
  await clock.settle()
  await ui.unmount()
  await bar.unmount()
})

test('an add, an update and a press are taken while the folder is slow to list, and stand once it answers', async ($, on) => {
  const { files, ids, filesOf, toasts, clock, holdListings, releaseListings } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT, DECISION] })
  const [a = '', b = ''] = ids()
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${b}` })
  const written = files.size

  holdListings()
  const updated = call($, 'update', { id: a, status: 'in_progress' })
  const added = call($, 'add', { items: [{ ...DEFECT, title: 'While slow' }] })
  const pressed = ui.press({ key: 'done' })
  await clock.advance(3000)
  expect(String((await updated).result)).toBe(
    `Updated ${a}: in progress, high priority.`,
  )
  expect(String((await added).result)).toMatch('While slow')
  await pressed
  expect(files.size).toBe(written + 3)
  expect(filesOf(b)).toHaveLength(2)

  // The listing begun before the writes does not name their files.
  releaseListings()
  await clock.settle()
  const listed = String((await call($, 'list', {})).result)
  expect(listed).toMatch('While slow')
  expect(listed).toMatch(`${a} [defect, high, in progress`)
  expect(listed).not.toMatch(b)
  expect(toasts.filter(text => text.includes('While slow'))).toEqual([])
  await ui.unmount()
})

test('an update of an item not read yet, while the folder is slow, is refused as such and changes nothing', async ($, on) => {
  const { files, clock, holdListings, releaseListings } = world(on)
  await $.session.start(start)
  holdListings()
  const updated = call($, 'update', { id: 'zz99zz99', status: 'done' })
  await clock.advance(3000)
  expect(String((await updated).deny)).toMatch('zz99zz99 has not been read yet')
  expect(files.size).toBe(0)
  releaseListings()
})

test('a write the folder does not finish is answered as one that may yet land, blocks no other call, and shows once it lands', async ($, on) => {
  const { files, ids, clock, holdWrites, releaseWrites } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT, DECISION] })
  const [a = '', b = ''] = ids()
  const written = files.size

  holdWrites()
  const late = call($, 'update', { id: a, status: 'in_progress' })
  await clock.advance(6000)
  const answer = String((await late).deny)
  expect(answer).toMatch('may yet be recorded')
  expect(answer).not.toMatch('Nothing was')
  expect(String((await call($, 'list', {})).result)).toMatch(b)

  releaseWrites()
  await clock.settle()
  expect(files.size).toBe(written + 1)
  await clock.advance(5000)
  expect(String((await call($, 'list', {})).result)).toMatch(
    `${a} [defect, high, in progress`,
  )
  expect(String((await call($, 'update', { id: b, status: 'done' })).result)).toMatch('done')
})

test('a session starts while the folder is slow to list, and its items show once it answers', async ($, on) => {
  const { elsewhere, clock, holdListings, releaseListings } = world(on)
  elsewhere({ id: 'sl11sl11', set: recorded('Read late') })
  holdListings()
  const started = $.session.start(start)
  await clock.advance(3000)
  await started

  const early = call($, 'list', {})
  await clock.advance(3000)
  expect(String((await early).deny)).toMatch('has not been read yet')

  releaseListings()
  await clock.settle()
  expect(String((await call($, 'list', {})).result)).toMatch('Read late')
})

test('a listing that never answers is given up after thirty seconds, and the next poll lists again', async ($, on) => {
  const { listings, elsewhere, clock, holdListings, releaseListings } = world(on)
  await $.session.start(start)
  const before = listings.length
  holdListings()
  await clock.advance(5000)
  expect(listings.length).toBe(before + 1)
  await clock.advance(35000)
  expect(listings.length).toBeGreaterThan(before + 1)
  elsewhere({ id: 'hu11hu11', set: recorded('After the hang') })
  releaseListings()
  await clock.advance(5000)
  expect(String((await call($, 'list', {})).result)).toMatch('After the hang')
})

test('a compaction whose removal hangs holds up no call and no poll', async ($, on) => {
  const { elsewhere, removals, listings, clock, holdRemovals, releaseRemovals } = world(on)
  const at = clock.now() - 3 * 60 * MINUTE
  elsewhere({ id: 'cp11cp11', at, set: recorded('Closed long ago') })
  elsewhere({ id: 'cp11cp11', at: at + 1000, set: { status: 'done' } })
  await $.session.start(start)
  holdRemovals()
  await clock.advance(10000)
  expect(removals).toHaveLength(2)

  const before = listings.length
  expect(
    String((await call($, 'add', { items: [DEFECT] })).result),
  ).toMatch(DEFECT.title)
  await clock.advance(5000)
  expect(listings.length).toBe(before + 2)
  expect(removals).toHaveLength(2)
  releaseRemovals()
  await clock.settle()
})

test('a surface that joins while the folder is slow to list is not held up', async ($, on) => {
  const { statuses, clock, holdListings, releaseListings } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  holdListings()
  await clock.advance(5000)
  await $.session.attach(phone('p1'))
  expect(statuses.at(-1)).toMatch('1 open')
  releaseListings()
})

test('an update or an add whose record is written is reported so, though the pane cannot be brought level, and the next poll does', async ($, on) => {
  const { files, ids, clock } = world(on)
  let isFailing = false
  // What is brought level only once a record is written.
  const isAfter = (key: string) => ['items', 'rev', 'counts'].includes(key)
  on('state.set', ($, e, next) => {
    if (isFailing && isAfter(String(e.key))) {
      return { deny: 'the state is unavailable' }
    }

    return next(e)
  })
  on('state.get', ($, e, next) => {
    if (isFailing && isAfter(String(e.key))) {
      return { deny: 'the state is unavailable' }
    }

    return next(e)
  })
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const [id = ''] = ids()
  await clock.advance(5000)
  const bar = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const written = files.size

  isFailing = true
  const updated = await call($, 'update', { id, note: 'Once only.' })
  const added = await call($, 'add', { items: [DECISION] })
  isFailing = false
  expect(String(updated.result)).toBe(`Updated ${id}: open, high priority.`)
  expect(String(added.result)).toMatch(DECISION.title)
  expect(files.size).toBe(written + 2)

  await clock.advance(5000)
  expect(await band(bar)).toMatch('2 open')
  await bar.unmount()
})

test('a session that ends gives back its items at once, reading nothing, while the folder is slow to list', async ($, on) => {
  const { ids, listings, clock, holdListings, releaseListings, slowHost } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT, DECISION] })
  const [a = '', b = ''] = ids()
  await call($, 'update', { items: [{ id: a, status: 'in_progress' }, { id: b, status: 'in_progress' }] })
  holdListings()
  await clock.advance(5000)
  const before = listings.length

  // The engine gives every session.end hook a second and a half between them.
  slowHost(800)
  const from = performance.now()
  await $.session.end(ended)
  expect(performance.now() - from).toBeLessThan(1500)
  slowHost(0)
  expect(listings.length).toBe(before)
  releaseListings()
  await clock.settle()
  expect(await full($, a)).toMatch('Released')
  expect(await full($, b)).toMatch('Released')
})

test('a release of an item another session has since taken up changes nothing', async ($, on) => {
  const { ids, elsewhere, clock } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  const [id = ''] = ids()
  await call($, 'update', { id, status: 'in_progress' })
  await clock.advance(1000)
  elsewhere({ id, set: { status: 'in_progress' } })
  await clock.advance(1000)
  await $.session.end(ended)
  await clock.advance(5000)
  expect(await full($, id)).toMatch('in progress)')
  expect(await full($, id)).not.toMatch('Released')
})

test('a record is written under another name and then renamed, and a rename the host refuses is tried again', async ($, on) => {
  const { files, ids, writes, clock, failRenames } = world(on)
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  expect(writes).toHaveLength(1)
  expect(writes[0]).toMatch(/\.json\.tmp$/)
  expect([...files.keys()].filter(path => path.endsWith('.tmp'))).toEqual([])

  failRenames(1)
  const updated = call($, 'update', { id: ids()[0], status: 'done' })
  await clock.settle()
  await clock.advance(1000)
  expect(String((await updated).result)).toMatch('done')
  expect(files.size).toBe(2)

  // Refused for good, the call says so, and what is left behind is no record.
  failRenames(100)
  const refused = call($, 'update', { id: ids()[0], note: 'Never lands' })
  await clock.settle()
  await clock.advance(3000)
  expect(String((await refused).deny)).toMatch('Nothing was recorded')
  failRenames(0)
  expect(await full($, ids()[0] ?? '')).not.toMatch('Never lands')
  expect([...files.keys()].filter(path => path.endsWith('.tmp'))).toHaveLength(1)

  // Swept once no write can still be using it.
  await clock.advance(61 * MINUTE)
  expect([...files.keys()].filter(path => path.endsWith('.tmp'))).toEqual([])
})

test('a compacted file that lands empty removes nothing, and the item reads as it was', async ($, on) => {
  const held = world(on)
  const { clock, filesOf, removals, logs, tearNext } = held
  closedAt(held, 'cl01cl01', 'Closed long ago', clock.now() - 2 * HOUR)
  await $.session.start(start)
  const before = await full($, 'cl01cl01')
  tearNext()
  await clock.advance(60000)
  expect(filesOf('cl01cl01')).toHaveLength(4)
  expect(removals).toHaveLength(0)
  expect(await full($, 'cl01cl01')).toBe(before)
  expect(logs).toHaveLength(1)
})

test('what a session writes is read back without being published again, and no item is copied to state', async ($, on) => {
  const { reads, clock } = world(on)
  const sets: { key: string; text: string }[] = []
  on('state.set', ($, e, next) => {
    sets.push({ key: String(e.key), text: JSON.stringify(e.value) })

    return next(e)
  })
  await $.session.start(start)
  await call($, 'add', { items: [DEFECT] })
  expect(sets.filter(one => one.text.includes(DEFECT.detail))).toEqual([])
  sets.length = 0
  await clock.advance(5000)
  expect(reads).toHaveLength(1)
  expect(sets).toEqual([])
})

const ARCHIVE = '/home/t/.claude/wip/archive'

// `count` items closed `age` ago, each already compacted to one record, their
// ids `ar00ar00` and on; and the id of an open one beside them.
const closedLong = (
  held: ReturnType<typeof world>,
  count = 20,
  age = 8 * DAY,
) => {
  const at = held.clock.now() - age
  const closedIds = Array.from({ length: count }, (_, index) => {
    const nth = String(index).padStart(2, '0')

    return `ar${nth}ar${nth}`
  })

  for (const [index, id] of closedIds.entries()) {
    held.put(
      `${id}.${(at + index).toString(36)}.whole.json`,
      JSON.stringify({
        id,
        at: at + index,
        sessionId: 'session-2',
        set: { ...recorded(`Old ${id}`), status: 'done', resolution: 'Fixed.' },
        note: '',
        notes: [{ at: at - 1000, text: 'Looked into it.' }],
        createdAt: at - 2000,
        folds: [],
      }),
    )
  }

  held.elsewhere({ id: 'op01op01', set: recorded('Still open') })

  return closedIds
}

// The archive's files, and the folder's records.
const archived = (held: ReturnType<typeof world>) =>
  [...held.files.keys()].filter(path => path.startsWith(`${ARCHIVE}/`))
const live = (held: ReturnType<typeof world>) =>
  [...held.files.keys()].filter(path => path.startsWith(`${DIR}/`))

test('items closed over a week ago move to one archive file, which is read only when asked for', async ($, on) => {
  const held = world(on)
  const closedIds = closedLong(held)
  await $.session.start(start)
  const [first = ''] = closedIds
  const before = await full($, first)
  expect(before).toMatch('Looked into it.')
  expect(live(held)).toHaveLength(21)

  await held.clock.advance(5000)
  expect(archived(held)).toHaveLength(1)
  expect(live(held)).toHaveLength(1)

  // Nothing reads it for the open items, however long the session goes on.
  held.reads.length = 0
  await held.clock.advance(MINUTE)
  expect(String((await call($, 'list', {})).result)).toMatch('Still open')
  expect(held.reads.filter(path => path.startsWith(ARCHIVE))).toEqual([])
  expect(archived(held)).toHaveLength(1)

  // Asked for, each item is there, whole.
  const listed = String((await call($, 'list', { includeClosed: true })).result)
  for (const id of closedIds) {
    expect(listed).toMatch(id)
  }
  expect(await full($, first)).toBe(before)
  expect(await full($, 'no00no00')).toMatch('No WIP item has the id')
})

test('fewer than twenty items due, or items closed under a week, stay in the folder', async ($, on) => {
  const held = world(on)
  closedLong(held, 19)
  held.elsewhere({
    id: 'rc09rc09',
    at: held.clock.now() - 6 * DAY,
    set: { ...recorded('Closed lately'), status: 'done' },
  })
  await $.session.start(start)
  await held.clock.advance(MINUTE)

  expect(archived(held)).toEqual([])
  expect(live(held)).toHaveLength(21)
})

test('Show closed draws archived items, and Reopen brings one back to the folder', async ($, on) => {
  const held = world(on)
  const [first = ''] = closedLong(held)
  await $.session.start(start)
  await held.clock.advance(5000)
  const [file = ''] = archived(held)
  const text = held.files.get(file)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await rows(ui)).toHaveLength(1)
  await ui.press({ key: 'closed' })
  expect(await rows(ui)).toHaveLength(21)
  await ui.press({ key: `open:${first}` })
  await ui.press({ key: 'reopen' })
  await ui.press({ key: 'back' })
  await ui.press({ key: 'closed' })
  expect(await rows(ui)).toHaveLength(2)
  await ui.unmount()

  // The archive is never rewritten; the folder's copy is the one that counts.
  expect(held.files.get(file)).toBe(text)
  expect(await full($, first)).toMatch('open)')
  expect(await full($, first)).toMatch('Looked into it.')
  await held.clock.advance(MINUTE)
  expect(await full($, first)).toMatch('open)')
})

test('items archived while closed items are shown stay shown', async ($, on) => {
  const held = world(on)
  closedLong(held)
  await $.session.start(start)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'closed' })
  expect(await rows(ui)).toHaveLength(21)

  // Archived while they are shown, they stay shown.
  await held.clock.advance(10000)
  expect(archived(held)).toHaveLength(1)
  expect(await rows(ui)).toHaveLength(21)
  await ui.unmount()
})

test('an update of archived items by id is taken, one that is on no list is skipped', async ($, on) => {
  const held = world(on)
  const [first = '', second = ''] = closedLong(held)
  await $.session.start(start)
  await held.clock.advance(5000)

  const updated = await call($, 'update', {
    items: [
      { id: first, status: 'open', note: 'It came back.' },
      { id: 'no00no00', status: 'done' },
      { id: second, note: 'For the record.' },
    ],
  })
  expect(String(updated.result)).toMatch('Updated 2 items')
  expect(String(updated.result)).toMatch('skipped no00no00')
  expect(await full($, first)).toMatch('It came back.')
  expect(await full($, first)).toMatch('Looked into it.')
  expect(await full($, second)).toMatch('done)')
})

test('a change another session makes to an item as it is archived brings the item back', async ($, on) => {
  const held = world(on)
  const [first = ''] = closedLong(held)
  await $.session.start(start)
  await held.clock.advance(5000)
  expect(held.filesOf(first)).toHaveLength(0)

  // Written by a session that still held the item in memory.
  held.elsewhere({ id: first, set: { status: 'open' }, note: 'Not fixed.' })
  await held.clock.advance(10000)

  const listed = String((await call($, 'list', {})).result)
  expect(listed).toMatch(`Old ${first}`)
  expect(await full($, first)).toMatch('Not fixed.')
  expect(await full($, first)).toMatch('Looked into it.')
})

test('an archive file that lands empty removes nothing, and the next poll writes it again', async ($, on) => {
  const held = world(on)
  const [first = ''] = closedLong(held)
  await $.session.start(start)
  const before = await full($, first)
  held.tearNext()

  await held.clock.advance(5000)
  expect(held.removals).toEqual([])
  expect(live(held)).toHaveLength(21)

  await held.clock.advance(5000)
  expect(live(held)).toHaveLength(1)
  expect(await full($, first)).toBe(before)
})

test('archived records the host will not remove are shown once, and go once the wait is over', async ($, on) => {
  const held = world(on)
  const [first = ''] = closedLong(held)
  held.failRemovals(20)
  await $.session.start(start)
  await held.clock.advance(5000)
  expect(live(held)).toHaveLength(21)

  const listed = String((await call($, 'list', { includeClosed: true })).result)
  expect(listed.split(first)).toHaveLength(3)
  await held.clock.advance(11 * MINUTE)
  expect(live(held)).toHaveLength(1)
  // The same items, so the same file.
  expect(archived(held)).toHaveLength(1)
})

test('an archive that cannot be read is said so, and no item in it is called missing', async ($, on) => {
  const held = world(on)
  const [first = ''] = closedLong(held)
  await $.session.start(start)
  await held.clock.advance(5000)
  const [file = ''] = archived(held)
  held.lockReads(file.slice(ARCHIVE.length))

  expect(await full($, first)).toMatch('may be missing here')
  const updated = await call($, 'update', { id: first, status: 'open' })
  expect(String(updated.deny)).toMatch('Nothing was recorded or changed')
  expect(String((await call($, 'list', {})).result)).toMatch('Still open')

  held.lockReads(undefined)
  expect(await full($, first)).toMatch('Looked into it.')
})

test('a link to an archived item opens the pane on it', async ($, on) => {
  const held = world(on)
  const [first = ''] = closedLong(held)
  await $.session.start(start)
  const ui = await reply($, 'terminal', `See ${first}.`)
  const key = await keyOf(ui)
  await held.clock.advance(5000)
  expect(held.filesOf(first)).toHaveLength(0)

  await ui.press({ key, link: { href: hrefTo(first) } })
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await actions(pane)).toContain('reopen')
  expect(held.toasts.some(text => text.includes('no longer'))).toBe(false)
  await pane.unmount()
  await ui.unmount()
})
