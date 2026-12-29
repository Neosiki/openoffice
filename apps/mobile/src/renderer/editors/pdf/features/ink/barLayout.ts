// Where each entry of the handwriting bar sits (the approved layout, docs/plans/mobile-pdf-ink.md,
// changed 2026-12-22): a medium window (600px and wider, a tablet held upright too) has one row
// under the app bar, packed in the middle in groups (pens and the pen menu / highlighters, eraser
// and lasso / text box, picture and tape / sign, shapes and zoom writing / recording) with [⋯] at
// its end, where the last tools go when the row has too little room (`inkTabletRow`); a phone has one
// bottom bar whose base row holds the most used entries that fit beside [More tools], and whose
// fold-out rows (inside the same bar) hold the rest. No phone row scrolls sideways
// (`inkPhoneRows`).
import type { PdfToolId } from '../../edit/types'

/**
 * One place in the bar: a pen slot, the pen menu, a tool, [Shapes] (the pen drawing a shape),
 * [Zoom writing], [Record], the bar's [⋯], or the space between two groups.
 */
export type InkBarEntry =
  | { readonly kind: 'preset'; readonly index: number }
  | { readonly kind: 'penMenu' }
  | { readonly kind: 'shapes' }
  | { readonly kind: 'zoom' }
  | { readonly kind: 'record' }
  | { readonly kind: 'tool'; readonly tool: Exclude<PdfToolId, 'pen'> }
  | { readonly kind: 'more' }
  | { readonly kind: 'separator' }

const preset = (index: number): InkBarEntry => ({ kind: 'preset', index })
const tool = (id: Exclude<PdfToolId, 'pen'>): InkBarEntry => ({ kind: 'tool', tool: id })

/** The tablet row: the groups (the separators set them apart), then [⋯] kept at its end. */
export const INK_BAR_TABLET: {
  readonly items: readonly InkBarEntry[]
  readonly trailing: readonly InkBarEntry[]
} = {
  items: [
    preset(0),
    preset(1),
    preset(2),
    preset(3),
    { kind: 'penMenu' },
    { kind: 'separator' },
    tool('handHighlighter'),
    tool('highlighter'),
    tool('eraser'),
    tool('lasso'),
    { kind: 'separator' },
    tool('textbox'),
    tool('picture'),
    tool('tape'),
    { kind: 'separator' },
    tool('sign'),
    { kind: 'shapes' },
    { kind: 'zoom' },
    { kind: 'separator' },
    { kind: 'record' },
  ],
  trailing: [{ kind: 'more' }],
}

/** Sizes of the tablet row beside its [⋯] (ds/EditBar and ink.css with the tokens), CSS px. */
const TABLET_ROW = {
  /** `--m-hit`. */
  button: 48,
  /** [Record] with the time beside it, an hour and more ("1:02:33"). */
  recordRunning: 120,
  /** `--m-space-1`; the space of a separator gives way to nothing. */
  gap: 4,
  /** Edge padding (2 × 12), and [⋯] with the space before it (48 + 12), without safe areas. */
  aside: 84,
} as const

/** The room the tablet row has for its tools in `width` CSS px, where it cannot be measured. */
export const inkTabletRoom = (width: number): number => width - TABLET_ROW.aside

/**
 * The tablet row in `room` CSS px (a panel beside the document can take its share): what does not
 * fit goes into the row's [⋯], from the end. A tool that is on stays in sight.
 */
export function inkTabletRow(
  room: number,
  isOn: (entry: InkBarEntry) => boolean,
  hasRecord = false,
): { readonly items: readonly InkBarEntry[]; readonly folded: readonly InkBarEntry[] } {
  const items = INK_BAR_TABLET.items.filter((entry) => hasRecord || entry.kind !== 'record')
  const folded: InkBarEntry[] = []
  /** A group that is gone leaves no space behind. */
  const tidy = () => {
    for (let i = items.length - 1; i >= 0; i--) {
      const next = items[i + 1]
      if (items[i]!.kind === 'separator' && (!next || next.kind === 'separator')) items.splice(i, 1)
    }
  }
  const widthOf = (entry: InkBarEntry) =>
    entry.kind === 'separator'
      ? 0
      : entry.kind === 'record' && isOn(entry)
        ? TABLET_ROW.recordRunning
        : TABLET_ROW.button
  const needed = () =>
    items.reduce((sum, entry) => sum + widthOf(entry), 0) + (items.length - 1) * TABLET_ROW.gap
  tidy()
  while (needed() > room) {
    const at = items.map((entry) => FOLDS.has(entry.kind) && !isOn(entry)).lastIndexOf(true)
    if (at < 0) break
    folded.unshift(...items.splice(at, 1))
    tidy()
  }
  return { items, folded }
}

/** What can stand in [⋯]: the pens and their menu always show. */
const FOLDS: ReadonlySet<InkBarEntry['kind']> = new Set(['tool', 'shapes', 'zoom', 'record'])

/** The phone bar's base row (then [More tools] at its end). */
export const INK_BAR_PHONE_BASE: readonly InkBarEntry[] = [
  preset(0),
  preset(1),
  tool('handHighlighter'),
  tool('eraser'),
  tool('lasso'),
  tool('textbox'),
]

/**
 * The phone bar's fold-out rows, shown above the base row inside the same bar: what goes onto the
 * page (after what the base row had no room for), then the other pens and the rest.
 */
export const INK_BAR_PHONE_EXTRA: readonly (readonly InkBarEntry[])[] = [
  [tool('picture'), tool('tape'), { kind: 'record' }, tool('highlighter'), tool('sign')],
  [
    preset(2),
    preset(3),
    { kind: 'penMenu' },
    { kind: 'shapes' },
    { kind: 'zoom' },
    { kind: 'more' },
  ],
]

/**
 * From this window width a tablet row may show names beside the tool pictures (narrower: pictures
 * only). Where they do not all fit the bar leaves them out: a row never scrolls sideways.
 */
export const INK_BAR_NAMES_MIN_PX = 1280

/** Sizes of a phone bar row (ds/EditBar with the tokens): button, gap, edge padding, CSS px. */
export const INK_BAR_GEOMETRY = {
  /** `--m-hit`: one button. */
  button: 48,
  /** `--m-space-2`: between buttons, and between the scrolling part and [More tools]. */
  gap: 8,
  /** `--m-space-2` on each side of a row (safe-area insets come on top on notched phones). */
  edge: 8,
  /** `--m-space-1`: the scrolling part's end margin before [More tools]. */
  trailingMargin: 4,
} as const

/** How many buttons fit in one row of `width` CSS px, with `trailing` kept at its end. */
export function inkRowCapacity(width: number, trailing = 0): number {
  const { button, gap, edge, trailingMargin } = INK_BAR_GEOMETRY
  let room = width - 2 * edge
  if (trailing > 0) room -= trailing * button + trailing * gap + trailingMargin
  // n buttons take n * button + (n - 1) * gap
  return Math.max(0, Math.floor((room + gap) / (button + gap)))
}

export interface InkPhoneRows {
  /** The base row, before [More tools]. */
  readonly base: readonly InkBarEntry[]
  /** The fold-out rows, top to bottom; none scrolls sideways. */
  readonly extraRows: readonly (readonly InkBarEntry[])[]
}

/**
 * The phone bar for a window `width` CSS px wide: no row scrolls sideways. The base row keeps
 * as many of its entries as fit beside [More tools]; the ones that do not fit move into the
 * fold-out part from the end of the row (text box first, then lasso, ...), placed before the
 * fold-out entries in their base order. Each fold-out group has its own row; a window too narrow
 * for that wraps them all into as few rows as they need. [Record] stands with the fold-out tools,
 * and at the end of the base row while it runs: that sound is recorded must always be seen. So must
 * the tool that is on (`isOn`): one from the fold-out part changes places with the last tool of the
 * base row, which leaves every row as long as it was.
 */
export function inkPhoneRows(
  width: number,
  record: 'off' | 'runs' | null = null,
  isOn: (entry: InkBarEntry) => boolean = () => false,
): InkPhoneRows {
  const baseFits = Math.max(1, Math.min(INK_BAR_PHONE_BASE.length, inkRowCapacity(width, 1)))
  const tools = record === 'runs' ? baseFits - 1 : baseFits
  const base = INK_BAR_PHONE_BASE.slice(0, tools)
  if (record === 'runs') base.push({ kind: 'record' })
  const [first, ...others] = INK_BAR_PHONE_EXTRA
  const groups = [[...INK_BAR_PHONE_BASE.slice(tools), ...first!], ...others].map((group) =>
    group.filter((entry) => record === 'off' || entry.kind !== 'record'),
  )
  for (const group of groups) {
    const at = group.findIndex(isOn)
    if (at >= 0) [base[tools - 1], group[at]] = [group[at]!, base[tools - 1]!]
  }
  const capacity = Math.max(1, inkRowCapacity(width))
  if (groups.every((group) => group.length <= capacity)) return { base, extraRows: groups }
  const extra = groups.flat()
  // as few rows as fit, filled evenly (7 entries in two rows: 4 and 3, not 6 and 1)
  const rowCount = Math.ceil(extra.length / capacity)
  const perRow = Math.ceil(extra.length / rowCount)
  const rows: InkBarEntry[][] = []
  for (let i = 0; i < extra.length; i += perRow) rows.push(extra.slice(i, i + perRow))
  return { base, extraRows: rows }
}
