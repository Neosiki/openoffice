// Changing the table of contents, on its rows from top to bottom: an entry has the ones below it
// that are deeper. A change gives new rows, or null when it would change nothing.
import type { OutlineEntryInput } from '../../../../../../../pdf/src/shared/ipc'
import type { ContentsRow } from './contents'

/** What a new entry says; it always leads to a page. */
type NewEntry = Readonly<{ title: string; pageIndex: number }>

export interface ContentsEntry {
  readonly title: string
  readonly depth: number
  /** null for one that leads nowhere, as after its page was deleted. */
  readonly pageIndex: number | null
  readonly top: number | null
}

/**
 * The rows as entries that can be written; null when one of them could not be written as it was
 * (it opens an address or does something else), so nothing may be written.
 */
export function editableContents(rows: readonly ContentsRow[]): ContentsEntry[] | null {
  const entries: ContentsEntry[] = []
  for (const { title, depth, pageIndex, top, external } of rows) {
    if (external) return null
    entries.push({ title, depth, pageIndex, top })
  }
  return entries
}

/** What the edit op takes. */
export function contentsTree(entries: readonly ContentsEntry[]): OutlineEntryInput[] {
  const tree: OutlineEntryInput[] = []
  const open: { depth: number; children: OutlineEntryInput[] }[] = [{ depth: -1, children: tree }]
  for (const { title, depth, pageIndex, top } of entries) {
    while (open.at(-1)!.depth >= depth) open.pop()
    const children: OutlineEntryInput[] = []
    open
      .at(-1)!
      .children.push(
        pageIndex === null
          ? { title, pageIndex: 0, nowhere: true, children }
          : { title, pageIndex, ...(top !== null ? { top } : {}), children },
      )
    open.push({ depth, children })
  }
  return tree
}

/** The first row after an entry and everything under it. */
export function endOf(entries: readonly Pick<ContentsEntry, 'depth'>[], at: number): number {
  let end = at + 1
  while (end < entries.length && entries[end]!.depth > entries[at]!.depth) end++
  return end
}

const change = (
  entries: readonly ContentsEntry[],
  at: number,
  next: Partial<ContentsEntry>,
): ContentsEntry[] => entries.map((entry, i) => (i === at ? { ...entry, ...next } : entry))

export function renameEntry(entries: readonly ContentsEntry[], at: number, title: string) {
  const trimmed = title.trim()
  return trimmed === '' || trimmed === entries[at]!.title
    ? null
    : change(entries, at, { title: trimmed })
}

export const pointEntry = (entries: readonly ContentsEntry[], at: number, pageIndex: number) =>
  change(entries, at, { pageIndex, top: null })

/** With everything under it. */
export const removeEntry = (entries: readonly ContentsEntry[], at: number): ContentsEntry[] => [
  ...entries.slice(0, at),
  ...entries.slice(endOf(entries, at)),
]

const shift = (entries: readonly ContentsEntry[], at: number, by: number): ContentsEntry[] => {
  const end = endOf(entries, at)
  return entries.map((entry, i) =>
    i >= at && i < end ? { ...entry, depth: entry.depth + by } : entry,
  )
}

/** Under the entry before it, unless it is the first there. */
export const deeperEntry = (entries: readonly ContentsEntry[], at: number) =>
  at > 0 && entries[at]!.depth <= entries[at - 1]!.depth ? shift(entries, at, 1) : null

export const higherEntry = (entries: readonly ContentsEntry[], at: number) =>
  entries[at]!.depth > 0 ? shift(entries, at, -1) : null

/** After the entry and everything under it, beside it. */
export function insertBelow(
  entries: readonly ContentsEntry[],
  at: number,
  entry: NewEntry,
): ContentsEntry[] {
  const end = endOf(entries, at)
  const added = { ...entry, top: null, depth: entries[at]!.depth }
  return [...entries.slice(0, end), added, ...entries.slice(end)]
}

/** Where its page comes, beside the entry before it; `position` orders the pages as they show. */
export function insertByPage(
  entries: readonly ContentsEntry[],
  entry: NewEntry,
  position: (pageIndex: number) => number,
): ContentsEntry[] {
  const page = position(entry.pageIndex)
  let before = entries.findIndex((e) => e.pageIndex !== null && position(e.pageIndex) > page)
  if (before < 0) before = entries.length
  const depth = entries[before - 1]?.depth ?? 0
  return [...entries.slice(0, before), { ...entry, top: null, depth }, ...entries.slice(before)]
}

/**
 * Takes an entry and everything under it to the gap before row `gap` (the count of rows: the end).
 * It goes beside the entry it lands before, at the end beside the last one.
 */
export function moveEntry(
  entries: readonly ContentsEntry[],
  at: number,
  gap: number,
): ContentsEntry[] | null {
  const end = endOf(entries, at)
  if (gap >= at && gap <= end) return null
  const moved = entries.slice(at, end)
  const above = gap > 0 ? entries[gap - 1]! : null
  const depth = entries[gap]?.depth ?? above?.depth ?? 0
  const by = depth - moved[0]!.depth
  const rest = [...entries.slice(0, at), ...entries.slice(end)]
  const to = gap > at ? gap - moved.length : gap
  const placed = moved.map((entry) => ({ ...entry, depth: entry.depth + by }))
  return levelled([...rest.slice(0, to), ...placed, ...rest.slice(to)])
}

/** No entry deeper than one step under the one before it: what a moved entry left behind. */
function levelled(entries: readonly ContentsEntry[]): ContentsEntry[] {
  let above = -1
  return entries.map((entry) => {
    above = Math.min(entry.depth, above + 1)
    return above === entry.depth ? entry : { ...entry, depth: above }
  })
}
