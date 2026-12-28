export type WipCategory = 'decision' | 'defect' | 'issue' | 'task'

export type WipPriority = 'critical' | 'high' | 'medium' | 'low'

export type WipStatus = 'open' | 'in_progress' | 'done' | 'dismissed'

/** One choice of a decision item; `detail` is '' when the label says it all. */
export type WipOption = { label: string; detail: string }

/** Markdown appended to an item after it was recorded, and when. */
export type WipNote = { at: number; text: string }

/** One item, as its change records under `<config>/wip/items/` fold. */
export type WipItem = {
  id: string
  title: string
  category: WipCategory
  priority: WipPriority
  status: WipStatus
  /** Markdown, written to stand alone: what, where, why it matters. */
  detail: string
  options: WipOption[]
  /** What Claude would do; '' when it recorded none. */
  recommendation: string
  /** What was decided or how it ended; '' until then. */
  resolution: string
  notes: WipNote[]
  /** The project root of the session that recorded it, forward slashes. */
  project: string
  /** The session that recorded it. */
  sessionId: string
  /** When its first and its latest change record were written. */
  createdAt: number
  updatedAt: number
  /**
   * When the record that put it in progress was written, and by which session;
   * 0 and '' when it is not in progress. Folded from the records, never stored.
   */
  workingSince: number
  workingIn: string
}

/** The fields of an item a change record may set. */
export type WipFields = Pick<
  WipItem,
  | 'title'
  | 'category'
  | 'priority'
  | 'status'
  | 'detail'
  | 'options'
  | 'recommendation'
  | 'resolution'
  | 'project'
>

/**
 * One change to one item: a file `<id>.<time>.<token>.json`, written once and
 * never rewritten, so two sessions changing an item never overwrite each other.
 * An item is its records in `at` order, each setting the fields it names.
 */
export type WipChange = {
  id: string
  at: number
  sessionId: string
  set: Partial<WipFields>
  /** Appended to the item's notes; '' for none. */
  note: string
  /**
   * On a record that compacts a closed item: the files it replaces, which
   * apply no more while it stands; the item's notes whole, in place of those
   * the replaced records appended; and when the item was first recorded. Its
   * `at` is the last replaced record's, so a change made since folds after
   * it. Absent on a plain change.
   */
  folds?: string[]
  notes?: WipNote[]
  createdAt?: number
  /**
   * On a record a session leaves on an item as it ends: it applies only while
   * that session holds the item, so it never ends a claim made since.
   */
  isRelease?: boolean
}

/** How many of a project's items are open, and of them in progress, new and to decide. */
export type WipCounts = {
  open: number
  working: number
  recent: number
  decisions: number
}

export type WipView = {
  /** The item open in the detail view, or null for the list. */
  selected: string | null
  scope: 'project' | 'all'
  showClosed: boolean
  /**
   * The most closed items the list draws, raised by **Show more**. Absent until
   * then, and in a view an earlier version of the plugin wrote.
   */
  closedMost?: number
  /** The categories whose section the list shows folded to its heading. */
  collapsed: WipCategory[]
}

declare module 'claude-code' {
  interface PluginState {
    wip: {
      /**
       * Goes up each time the items change. The items themselves stay in the
       * module, which draws them: a drawing reads this to be drawn again.
       */
      rev: number
      /** This project's open items, counted for the band and the status line. */
      counts: WipCounts
      view: WipView
      project: string
      /**
       * The ids of the items marked new: open, and recorded in the last ten
       * minutes. Held here so the pane redraws when one ages out.
       */
      fresh: string[]
      /**
       * How many whole days each item in progress has been so, by id; an item
       * under one day has no entry. Held here so the pane redraws as a claim
       * ages.
       */
      aged: Record<string, number>
      /**
       * The ids of every item, sorted. Held apart from `items` so the replies
       * that link ids redraw only when an id appears or leaves.
       */
      ids: string[]
    }
  }
}
