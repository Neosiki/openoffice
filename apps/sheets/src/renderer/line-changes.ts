/**
 * What follows rows or columns that are inserted, deleted or moved: the outline,
 * charts and pictures, the ranges open to edits, and which part of the sheet the
 * grid holds. The desktop's listener (App.tsx) and the phone's share it.
 *
 * What went with deleted lines is remembered, and comes back as it was when the
 * deletion is undone. Moved back line by line it would not: what lay in the
 * deleted lines has lost its place by then.
 */
import {
  recordStructuralOp,
  shiftVisualForStructuralOp,
  type StructuralJournalOp,
} from './edit-journal'
import {
  moveOutlineEntries,
  shiftOutlineEntries,
  type OutlineEntry,
  type SheetOutlineState,
} from './outline-model'
import { mapProtectedRanges } from './protected-ranges'
import { lazySheetMeta, lazySheetScreenExtent, type LazyWorkbookState } from './univer-state'

type Visual = LazyWorkbookState['file']['visuals'][number]
type Ranges = Parameters<LazyWorkbookState['sheetProtectedRanges']['set']>[1]
/** What rows or columns do: come, go or change places. */
export type LineOp = Extract<StructuralJournalOp, { index: number }>

interface GoneWithLines {
  readonly outline: [line: number, entry: OutlineEntry][]
  readonly visuals: [before: Visual, after: Visual][]
  ranges?: { readonly before: Ranges; readonly after: Ranges }
}
const gone = new WeakMap<StructuralJournalOp, GoneWithLines>()

/** `undone`: the deletion that `op` takes back, if it does (`recordStructuralOp`). */
export function linesChanged(
  state: LazyWorkbookState,
  outline: SheetOutlineState,
  { sheetId, sheetName }: { readonly sheetId: string; readonly sheetName: string | undefined },
  op: LineOp,
  undone?: StructuralJournalOp,
): void {
  const back = undone && gone.get(undone)
  const isRemoval = op.kind === 'remove-rows' || op.kind === 'remove-cols'
  const going: GoneWithLines = { outline: [], visuals: [] }
  if (isRemoval) gone.set(op, going)

  outline.version += 1
  const { index, count } = op
  if (op.kind === 'move-rows') moveOutlineEntries(outline.rows, index, count, op.before)
  else {
    const isRows = op.kind === 'insert-rows' || op.kind === 'remove-rows'
    const entries = isRows ? outline.rows : outline.cols
    for (const [line, entry] of isRemoval ? entries : []) {
      if (line >= index && line < index + count) going.outline.push([line, entry])
    }
    const level = shiftOutlineEntries(entries, index, isRemoval ? -count : count)
    if (back) {
      for (let line = index; line < index + count; line += 1) entries.delete(line)
      for (const [line, entry] of back.outline) entries.set(line, entry)
    } else if (level > 0) {
      recordStructuralOp(state.editJournal, sheetId, {
        kind: isRows ? 'set-rows-outline' : 'set-cols-outline',
        ...{ start: index, end: index + count - 1, level },
      })
    }
  }

  // The save shifts the anchors and references in the file by itself; the copy
  // in memory goes along, for the preview and the live chart data.
  state.file.visuals.forEach((visual, at) => {
    const moved =
      back?.visuals.find(([, after]) => after === visual)?.[0] ??
      shiftVisualForStructuralOp(visual, sheetId, sheetName, op)
    if (isRemoval) going.visuals.push([visual, moved])
    state.file.visuals[at] = moved
  })

  // Ranges open to edits are kept as the screen has them.
  const before = state.sheetProtectedRanges.get(sheetId)
  if (before && before.length > 0) {
    const after = back?.ranges?.after === before ? back.ranges.before : null
    const ranges = after ?? mapProtectedRanges(before, [op])
    if (isRemoval) going.ranges = { before, after: ranges }
    state.sheetProtectedRanges.set(sheetId, ranges)
  }

  // Univer has moved the cells it has, but what is known of them is out of date:
  // the window is read again by the new places. (Rows are only moved in a sheet
  // that is all there, and reading would bury the step to undo.) A sheet that is
  // all in the grid stays so: as a window it would lose cells while scrolling.
  if (state.flags.preloadComplete && lazySheetMeta(state, sheetId)) {
    const extent = lazySheetScreenExtent(state, sheetId)
    state.loadedRanges.set(sheetId, {
      ...{ startRow: 0, endRow: Math.max(0, (extent?.rows ?? 1) - 1) },
      ...{ startColumn: 0, endColumn: Math.max(0, (extent?.columns ?? 1) - 1) },
    })
  } else if (op.kind !== 'move-rows') {
    state.loadedRanges.delete(sheetId)
    state.frozenStripKeys.delete(sheetId)
  }
}
