/**
 * Changes made to pen strokes, shapes and text boxes while a save was writing them (spec S13).
 *
 * The reload after a save drops the pending edits the save took along. One that changed in the
 * meantime is different: the file holds it as it was when the save started. A box moved again
 * would jump by the first move, a stroke taken back would return, and text added to a box would
 * be gone. So a later move is counted from where the file has the box now, and a later change
 * of a new drawing becomes a change of the annotation the save made of it.
 */
import type { LocalDrawing } from '../DrawLayer'
import type { Op } from '../edit-ops'
import {
  isSavedDrawnAnnot,
  rectsNear,
  savedAnnotKey,
  type LocalAnnotDelete,
  type LocalAnnotMove,
  type SavedDrawnAnnot,
} from '../edit-state'
import type { DrawingInput } from '../../shared/ipc'
import type { SavedEditableAnnot, SavedInkRead } from '../../shared/saved-annots'
import { inkRewriteOf, savedDrawnOf } from './ink-erase'
import { plainFreeText } from './ink-text'

/** The remap of a page's original index to its index in the saved file */
type PageMap = ReadonlyMap<number, number>

const NOTHING_LEFT = 1e-6

/** `annot` where a save that moved it by `w` left it (as it is when it was read after the save) */
function afterMove<T extends SavedDrawnAnnot>(annot: T, w: LocalAnnotMove | undefined): T {
  if (!w || !rectsNear(annot.rect, w.annot.rect, 0.01)) return annot
  const [x0, y0, x1, y1] = annot.rect
  return { ...annot, rect: [x0 + w.dx, y0 + w.dy, x1 + w.dx, y1 + w.dy] }
}

/** A saved annotation an open editor holds, as the file has it after the save */
export function annotAfterSave<T extends SavedDrawnAnnot>(
  annot: T,
  written: readonly LocalAnnotMove[],
  pageMap: PageMap,
): T | null {
  const pageIndex = pageMap.get(annot.pageIndex)
  if (pageIndex === undefined) return null
  const key = savedAnnotKey(annot)
  const moved = afterMove(
    annot,
    written.find((w) => savedAnnotKey(w.annot) === key),
  )
  return pageIndex === moved.pageIndex ? moved : { ...moved, pageIndex }
}

/**
 * The pending moves and deletes left after a save.
 *
 * `written` are the moves it did (without the ones it had to skip), `sentMoves` and
 * `sentDeletes` the ids it took along. A move's dx/dy are a total from the saved place, so what
 * is left of a later one is its total less what is in the file now; a move taken back during
 * the save leaves the way back.
 */
export function leftAfterSave(d: {
  moves: readonly LocalAnnotMove[]
  deletes: readonly LocalAnnotDelete[]
  written: readonly LocalAnnotMove[]
  sentMoves: ReadonlySet<string>
  sentDeletes: ReadonlySet<string>
  pageMap: PageMap
  newId: () => string
}): { moves: LocalAnnotMove[]; deletes: LocalAnnotDelete[] } {
  const { written, pageMap } = d
  const place = <T extends SavedDrawnAnnot>(annot: T) => annotAfterSave(annot, written, pageMap)
  const deletes = d.deletes.flatMap((x): LocalAnnotDelete[] => {
    if (d.sentDeletes.has(x.id)) return []
    // the object number may be stale after the rewrite; the save path's subtype and rect
    // fallback still finds the annotation
    if (isSavedDrawnAnnot(x.annot)) {
      const annot = place(x.annot)
      return annot ? [annot === x.annot ? x : { ...x, annot }] : []
    }
    const pageIndex = pageMap.get(x.annot.pageIndex)
    if (pageIndex === undefined) return []
    return [pageIndex === x.annot.pageIndex ? x : { ...x, annot: { ...x.annot, pageIndex } }]
  })
  const moves = d.moves.flatMap((m): LocalAnnotMove[] => {
    if (d.sentMoves.has(m.id)) return []
    const annot = place(m.annot)
    if (!annot) return []
    const w = written.find((x) => savedAnnotKey(x.annot) === savedAnnotKey(m.annot))
    const dx = m.dx - (w?.dx ?? 0)
    const dy = m.dy - (w?.dy ?? 0)
    if (Math.abs(dx) < NOTHING_LEFT && Math.abs(dy) < NOTHING_LEFT) return []
    return [annot === m.annot && !w ? m : { ...m, annot, dx, dy }]
  })
  const held = new Set(
    [...d.moves, ...d.deletes].map((x) =>
      isSavedDrawnAnnot(x.annot) ? savedAnnotKey(x.annot) : '',
    ),
  )
  for (const w of written) {
    if (held.has(savedAnnotKey(w.annot))) continue
    const annot = place(w.annot)
    if (annot) moves.push({ id: d.newId(), annot, dx: 0 - w.dx, dy: 0 - w.dy })
  }
  return { moves, deletes }
}

/** A drawing the save wrote and what became of it since */
interface LateDrawing {
  was: LocalDrawing
  /** Null when it was removed */
  now: LocalDrawing | null
  /** What the eraser left of it: new drawings standing for the same saved annotation */
  rest: LocalDrawing[]
}

/** The kinds a save writes as an annotation that can be found again and edited */
const FINDABLE: ReadonlySet<DrawingInput['kind']> = new Set([
  'ink',
  'rect',
  'ellipse',
  'line',
  'arrow',
  'polygon',
  'freetext',
])

const replacesOf = (d: DrawingInput): string | undefined =>
  'replaces' in d ? d.replaces : undefined

/** The drawings the save wrote that are not as they were when it started */
export function lateDrawings(
  written: readonly LocalDrawing[],
  now: readonly LocalDrawing[],
  deletedPages: ReadonlySet<number>,
): LateDrawing[] {
  const byId = new Map(now.map((d) => [d.id, d]))
  const sent = new Set(written.map((d) => d.id))
  const taken = new Set<string>()
  return written.flatMap((was): LateDrawing[] => {
    if (!FINDABLE.has(was.input.kind) || deletedPages.has(was.input.pageIndex)) return []
    const cur = byId.get(was.id) ?? null
    if (cur === was) return []
    const key = replacesOf(was.input)
    const rest =
      cur === null && key !== undefined && !taken.has(key)
        ? now.filter((d) => !sent.has(d.id) && replacesOf(d.input) === key)
        : []
    if (key !== undefined && rest.length > 0) taken.add(key)
    return [{ was, now: cur, rest }]
  })
}

/** Same numbers but for the writer's rounding */
const near = (a: readonly number[], b: readonly number[], tolerance = 0.02): boolean =>
  a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) <= tolerance)

/**
 * The box a save wrote for `d`: its text, and its rect, which the writer makes taller at one
 * side when its own font metrics need more lines.
 */
const isBoxOf = (d: Extract<DrawingInput, { kind: 'freetext' }>, a: SavedEditableAnnot): boolean =>
  a.type === 'freetext' &&
  a.ours !== null &&
  plainFreeText(a.text) === plainFreeText(d.text) &&
  d.rect.filter((v, i) => Math.abs(v - a.rect[i]!) <= 0.5).length >= 3

const shapePoints = (d: DrawingInput): { type: SavedEditableAnnot['type']; points: number[] } => {
  switch (d.kind) {
    case 'rect':
      return { type: 'square', points: d.rect }
    case 'ellipse':
      return { type: 'circle', points: d.rect }
    case 'line':
    case 'arrow':
      return { type: 'line', points: [...d.from, ...d.to] }
    case 'polygon':
      return { type: 'polygon', points: d.vertices.flat() }
    default:
      return { type: 'ink', points: [] }
  }
}

/** The annotation a save made of a drawing; the topmost of several alike */
export function writtenAnnotOf(
  d: DrawingInput,
  annots: readonly SavedEditableAnnot[],
): SavedEditableAnnot | null {
  const found = annots.filter((a) => {
    if (d.kind === 'freetext') return isBoxOf(d, a)
    if (d.kind === 'ink')
      return (
        a.type === 'ink' &&
        d.paths.length > 0 &&
        d.paths.every((p) => a.paths.some((q) => near(p, q)))
      )
    const { type, points } = shapePoints(d)
    return a.type === type && 'points' in a && near(points, a.points, 0.5)
  })
  return found.at(-1) ?? null
}

/** A pending drawing as a new one on the saved file's page: what it replaced is gone already */
function anew(d: LocalDrawing, pageIndex: number): Op {
  const { replaces: _gone, ...input } = d.input as DrawingInput & { replaces?: string }
  return { op: 'addDrawing', drawing: { ...input, pageIndex } }
}

/**
 * The edits that bring the late changes into the reloaded document, one batch per drawing
 * (`id`, the drawing before the save) or per stroke group. `annotsOn` answers the saved file's
 * annotations of a page. A drawing the save did not write is added again as it is now.
 */
export function lateInkEdits(
  late: readonly LateDrawing[],
  pageMap: PageMap,
  annotsOn: (pageIndex: number) => readonly SavedEditableAnnot[],
): { id: string; ops: Op[] }[] {
  const out: { id: string; ops: Op[] }[] = []
  const taken = new Set<string>()
  /** Strokes to leave out of a saved group: several late strokes can share one annotation */
  const groups = new Map<string, { annot: SavedInkRead; gone: Set<number> }>()
  for (const { was, now, rest } of late) {
    const pageIndex = pageMap.get(was.input.pageIndex)
    if (pageIndex === undefined) continue
    const annot = writtenAnnotOf(
      was.input,
      annotsOn(pageIndex).filter((a) => !taken.has(savedAnnotKey(a))),
    )
    const added = now ? [anew(now, pageIndex)] : annot ? rest.map((d) => anew(d, pageIndex)) : []
    if (annot?.type === 'ink' && was.input.kind === 'ink') {
      const key = savedAnnotKey(annot)
      const group = groups.get(key) ?? { annot, gone: new Set<number>() }
      groups.set(key, group)
      for (const p of was.input.paths)
        group.gone.add(annot.paths.findIndex((q, i) => !group.gone.has(i) && near(p, q)))
      if (added.length > 0) out.push({ id: was.id, ops: added })
      continue
    }
    if (!annot) {
      if (added.length > 0) out.push({ id: was.id, ops: added })
      continue
    }
    taken.add(savedAnnotKey(annot))
    if (now?.input.kind === 'freetext') {
      // a rewrite keeps the author and date the box was saved with
      const { replaces: _gone, ...input } = now.input
      out.push({
        id: was.id,
        ops: [
          {
            op: 'rewriteSavedAnnot',
            annot: savedDrawnOf(annot),
            drawings: [
              {
                ...input,
                pageIndex,
                ...(annot.authorRaw !== undefined ? { authorRaw: annot.authorRaw } : {}),
                ...(annot.creationDateRaw !== undefined
                  ? { creationDateRaw: annot.creationDateRaw }
                  : {}),
              },
            ],
          },
        ],
      })
      continue
    }
    out.push({
      id: was.id,
      ops: [{ op: 'deleteSavedAnnot', annot: savedDrawnOf(annot) }, ...added],
    })
  }
  for (const [key, { annot, gone }] of groups) {
    const keep = annot.paths.map((_, i) => i).filter((i) => !gone.has(i))
    out.push({
      id: key,
      ops: [
        keep.length > 0
          ? {
              op: 'rewriteSavedAnnot',
              annot: savedDrawnOf(annot),
              drawings: [inkRewriteOf(annot, keep)],
            }
          : { op: 'deleteSavedAnnot', annot: savedDrawnOf(annot) },
      ],
    })
  }
  return out
}
