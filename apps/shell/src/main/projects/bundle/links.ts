import type {
  SharedLinkView,
  StoredBundle,
  StoredSharedItem,
} from '@genoffice/project-store/bundle-api'
import type { BundleDocument, BundleReader, CellReading } from './types'

/**
 * Shared values that came from a cell of a workbook. The cell is read whenever the workbook
 * changed, and never changes the shared value by itself: a row put in between would make
 * another number the total. The person takes the new value over.
 */

/** What the cell of one item says now. `value` only for a value of the item's kind */
export interface LinkReading {
  status: SharedLinkView['status']
  value?: string | number
  /** Where the cell is now, when its row moved */
  cell?: string
}

type Cell = NonNullable<StoredSharedItem['from']>
type Linked = StoredSharedItem & { from: Cell }

const isLinked = (item: StoredSharedItem): item is Linked => item.from !== undefined

function readingOf({ kind, from }: Linked, reading: CellReading): LinkReading {
  if (reading.status !== 'ok') return { status: reading.status }
  const moved = reading.cell === from.cell ? {} : { cell: reading.cell }
  // a cell with a date and a time in it stands for either
  const value = kind === 'time' && reading.time !== undefined ? reading.time : reading.value
  const isOfKind = kind === reading.kind || (kind === 'time' && reading.time !== undefined)
  return isOfKind ? { status: 'ok', value, ...moved } : { status: 'not-a-number', ...moved }
}

/**
 * The cells of all linked items, by item id. `workbookAt` finds a workbook of the folder:
 * `away` for one that is not on this PC and stays unread, null for one that is gone.
 */
export async function readLinks(
  reader: Pick<BundleReader, 'readCells'>,
  { shared }: StoredBundle,
  workbookAt: (relPath: string) => BundleDocument | 'away' | null,
): Promise<Map<string, LinkReading>> {
  const byWorkbook = new Map<string, Linked[]>()
  for (const item of shared.filter(isLinked)) {
    byWorkbook.set(item.from.path, [...(byWorkbook.get(item.from.path) ?? []), item])
  }
  const readings = new Map<string, LinkReading>()
  for (const [path, items] of byWorkbook) {
    const workbook = workbookAt(path)
    const cells =
      workbook && workbook !== 'away'
        ? await reader.readCells(
            workbook,
            items.map(({ from: { sheet, cell, label } }) => ({ sheet, cell, label })),
          )
        : null
    items.forEach((item, n) => {
      if (cells) readings.set(item.id, readingOf(item, cells[n]!))
      // nothing is known of a cell that was not read, so nothing is said about it
      else if (workbook === 'away') readings.set(item.id, { status: 'ok' })
      else readings.set(item.id, { status: workbook ? 'lost' : 'missing' })
    })
  }
  return readings
}

/** The bundle with the cells where they are now; null when none moved */
export function withMovedCells(
  bundle: StoredBundle,
  readings: ReadonlyMap<string, LinkReading>,
  asRead: StoredBundle,
): StoredBundle | null {
  let hasMoved = false
  const shared = bundle.shared.map((item) => {
    const cell = readings.get(item.id)?.cell
    const was = asRead.shared.find(({ id }) => id === item.id)?.from
    const isSame =
      item.from?.path === was?.path &&
      item.from?.sheet === was?.sheet &&
      item.from?.cell === was?.cell
    if (!cell || !item.from || !isSame || item.from.cell === cell) return item
    hasMoved = true
    return { ...item, from: { ...item.from, cell } }
  })
  return hasMoved ? { ...bundle, shared } : null
}

/**
 * `settled`: the cell's value when the shared one was last taken from it, agreed with it or
 * was changed by hand beside it; unknown on another PC.
 */
export function linkView(
  { value, from }: StoredSharedItem,
  reading: LinkReading | undefined,
  settled: string | number | undefined,
): SharedLinkView | null {
  if (!from) return null
  const { path, label } = from
  const cell = reading?.value
  const view = { path, label, status: reading?.status ?? 'ok', differs: false }
  if (cell === undefined || cell === value) return view
  if (cell === settled) return { ...view, differs: true }
  return { ...view, changed: { from: String(settled ?? value), to: String(cell) } }
}
