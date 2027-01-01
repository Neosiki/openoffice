import type { StoredRun } from './copy-records'
import { areaOf, isInside } from './files/sheet-grid'
import { parseCell, type CellPosition } from './files/sheet-refs'
import { inOneLine, paragraphHash } from './paragraph'
import { rowText } from './revise/place'
import type { Reviser } from './revise/reviser'
import { isWorkbook } from './revise/sheet-view'
import type { DocumentView } from './revise/types'

const linesOf = ({ lines }: DocumentView) => new Set(lines.map(({ text }) => text))

/** By sheet and row */
type Cells = Map<string, (CellPosition & { text: string })[]>

/** The cells of each sheet, also of a workbook whose view comes in parts */
async function cellsOf(reviser: Reviser, ext: string, bytes: Uint8Array): Promise<Cells | null> {
  const out: Cells = new Map()
  for (let from: number | undefined = 1; from !== undefined;) {
    const view: Awaited<ReturnType<Reviser['view']>> = await reviser.view(ext, bytes, { from })
    if ('refused' in view) return null
    for (const { where, text } of view.lines) {
      const position = where.area === 'cell' ? parseCell(where.cell ?? '') : null
      if (!position) continue
      const key = `${where.sheet}\n${position.row}`
      const own = out.get(key) ?? []
      out.set(key, own)
      own.push({ ...position, text: inOneLine(text) })
    }
    from = view.next
  }
  return out
}

/** A number is shown in its format, so that a cell tells by its address and not by a hash */
function wasWrittenInCells(places: StoredRun['places'], had: Cells, has: Cells): boolean | null {
  let [isNew, isOld] = [false, false]
  // a place is a cell or a row
  for (const { where, now } of places) {
    const area = areaOf(where.cell)
    if (!area) continue
    const [before, after] = [had, has].map((cells) =>
      rowText(
        (cells.get(`${where.sheet}\n${area.from.row}`) ?? [])
          .filter((cell) => isInside(area, cell))
          .map(({ text }) => text),
      ),
    )
    if (before === now) continue
    isNew ||= after === now
    isOld ||= after === before
  }
  return isNew === isOld ? null : isNew
}

/**
 * Whether a document that was edited since came from what a run wrote, or from what there was
 * before it (`copy`). The new file took the place of the old one at once, so a single text that
 * only one of them had tells which. Null when there is none, or when some speaks for either.
 */
export async function wasWritten(
  reviser: Reviser,
  ext: string,
  { moved, places }: StoredRun,
  copy: Uint8Array,
  now: Uint8Array,
): Promise<boolean | null> {
  if (isWorkbook(ext)) {
    const [had, has] = [await cellsOf(reviser, ext, copy), await cellsOf(reviser, ext, now)]
    return had && has && wasWrittenInCells(places, had, has)
  }
  const [old, present] = [await reviser.view(ext, copy), await reviser.view(ext, now)]
  if ('refused' in old || 'refused' in present) return null
  const [had, has] = [linesOf(old), linesOf(present)]
  const hashes = (texts: ReadonlySet<string>) => new Set([...texts].map(paragraphHash))
  const shown = (texts: ReadonlySet<string>) => new Set([...texts].map(inOneLine))
  const [hadHashes, hasHashes] = [hashes(had), hashes(has)]
  const [hadShown, hasShown] = [shown(had), shown(has)]
  const isNew =
    moved.some(({ to }) => hasHashes.has(to) && !hadHashes.has(to)) ||
    places.some(({ was, now: added }) => was === '' && hasShown.has(added) && !hadShown.has(added))
  const isOld = moved.some(({ from, to }) => hasHashes.has(from) && !hasHashes.has(to))
  return isNew === isOld ? null : isNew
}
