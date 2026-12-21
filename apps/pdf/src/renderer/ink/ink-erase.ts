/**
 * What one stretch of the PC eraser removes (spec S7, S12, S14): pending and saved
 * pen strokes, shapes, hand highlighter strokes and text highlights the trail
 * touches, whole stroke by whole stroke.
 *
 * - A saved Ink annotation holding several strokes loses only the touched ones: the
 *   rest are written again as a rewrite (one delete + one drawing under the same
 *   key), keeping this app's pen, pressure, author and date. Rewriting another app's
 *   strokes changes their look a little, so the plan says so (`redrawsOthers`) and
 *   the editor tells it once per document. An annotation with replies is deleted
 *   whole (it cannot be rewritten, spec S13).
 * - Never touched: signatures (marked or bound to a signature field), text boxes,
 *   notes, links, form fields, images and page content. A text highlight with a
 *   memo, pending or saved, is skipped and reported (`skippedMemo`), so the editor
 *   can say how to remove it. A memo is what the mobile eraser counts as one
 *   (note-links.ts `markupsWithMemo`): a markup + note pair, or a saved markup
 *   rooting a comment thread.
 * - Saved annotations a pending delete, rewrite or move already holds are left out:
 *   they are hidden already, and what replaced them is a pending drawing.
 *
 * Everything is in PDF user space; the trail is [x, y, radius, …].
 */
import { hitTargets, type InkTarget, type XY } from '@genoffice/ink-engine'
import { quadToRect } from '../annotations'
import type { LocalMarkup } from '../annotations'
import type { LocalDrawing } from '../DrawLayer'
import type { Op } from '../edit-ops'
import { savedAnnotKey, type SavedDrawnAnnot, type SavedMarkupAnnot } from '../edit-state'
import type { DrawingInput } from '../../shared/ipc'
import type { SavedEditableAnnot, SavedInkRead } from '../../shared/saved-annots'
import { inkOutlineFromWidths, type InkDrawing } from './ink-stroke'

export interface EraseContext {
  pageIndex: number
  /** Pending drawings (any page; the page's are used) */
  drawings: readonly LocalDrawing[]
  /** Pending text markups (any page) */
  markups: readonly LocalMarkup[]
  /** The page's saved pen, shape and text-box annotations */
  savedAnnots: readonly SavedEditableAnnot[]
  /** The page's saved text markups */
  savedMarkups: readonly SavedMarkupAnnot[]
  /** savedAnnotKey of saved annotations a pending change already holds */
  inUse: { has(key: string): boolean }
  /** Object numbers of saved markups and notes pending deletion */
  deletedObjNums: { has(objNum: number): boolean }
  /**
   * The page's text markups that carry a memo, by note-links.ts `markupKey`
   * (`p:<id>` pending, `s:<objNum>` saved)
   */
  memo: { has(key: string): boolean }
}

export interface ErasePlan {
  ops: Op[]
  /** A touched text highlight was skipped because it has a memo */
  skippedMemo: boolean
  /** A rewrite redraws another app's strokes (the once-per-document notice) */
  redrawsOthers: boolean
}

/** Segments approximating an ellipse outline for hit testing */
const ELLIPSE_STEPS = 32

const pairs = (flat: readonly number[]): XY[] => {
  const out: XY[] = []
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i]!, flat[i + 1]!])
  return out
}

const boxPath = (r: readonly number[]): XY[] => {
  const [x0, y0, x1, y1] = [
    Math.min(r[0]!, r[2]!),
    Math.min(r[1]!, r[3]!),
    Math.max(r[0]!, r[2]!),
    Math.max(r[1]!, r[3]!),
  ]
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ]
}

const ellipsePath = (r: readonly number[]): XY[] => {
  const cx = (r[0]! + r[2]!) / 2
  const cy = (r[1]! + r[3]!) / 2
  const rx = Math.abs(r[2]! - r[0]!) / 2
  const ry = Math.abs(r[3]! - r[1]!) / 2
  const out: XY[] = []
  for (let i = 0; i <= ELLIPSE_STEPS; i++) {
    const a = (i / ELLIPSE_STEPS) * Math.PI * 2
    out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)])
  }
  return out
}

const closed = (pts: XY[]): XY[] => (pts.length > 2 ? [...pts, pts[0]!] : pts)

const isSignatureInk = (d: DrawingInput): boolean =>
  d.kind === 'ink' && (d.signature === true || d.formFieldName !== undefined)

/** The stroke paths of a pending drawing the eraser may take; null when it is protected */
function pendingPaths(d: DrawingInput): { points: XY[]; width: number }[] | null {
  if (isSignatureInk(d)) return null
  switch (d.kind) {
    case 'ink':
      return d.paths.map((p) => ({ points: pairs(p), width: d.width }))
    case 'rect':
      return [{ points: boxPath(d.rect), width: d.width }]
    case 'ellipse':
      return [{ points: ellipsePath(d.rect), width: d.width }]
    case 'line':
    case 'arrow':
      return [{ points: [d.from, d.to], width: d.width }]
    case 'polygon':
      return [{ points: closed(d.vertices), width: d.width }]
    default:
      // measure, caret, note, link, image and text box are not the eraser's
      return null
  }
}

/** One path per stroke of a saved annotation, or null for one the eraser leaves alone */
function savedPaths(a: SavedEditableAnnot): { points: XY[]; width: number }[] | null {
  if (a.signature) return null
  switch (a.type) {
    case 'ink':
      return a.paths.map((p) => ({ points: pairs(p), width: a.width }))
    case 'square':
      return [{ points: boxPath(a.points), width: a.width }]
    case 'circle':
      return [{ points: ellipsePath(a.points), width: a.width }]
    case 'line':
    case 'polyline':
      return [{ points: pairs(a.points), width: a.width }]
    case 'polygon':
      return [{ points: closed(pairs(a.points)), width: a.width }]
    default:
      return null
  }
}

/** The request identity of a saved drawn annotation (contents only for text boxes) */
export const savedDrawnOf = (a: SavedEditableAnnot): SavedDrawnAnnot => ({
  pageIndex: a.pageIndex,
  objNum: a.objNum,
  type: a.type,
  rect: a.rect,
  ...(a.type === 'freetext' ? { contents: a.text } : {}),
})

/** The drawing that replaces a saved Ink group with only `keep` of its strokes */
function rewriteOf(a: SavedInkRead, keep: number[]): InkDrawing {
  const tool = a.ours ? a.tool : a.inkHighlight ? 'highlighter' : 'ballpoint'
  const d: InkDrawing = {
    kind: 'ink',
    pageIndex: a.pageIndex,
    color: a.color,
    width: a.width,
    paths: keep.map((i) => a.paths[i]!),
    tool,
    ...(a.authorRaw !== undefined ? { authorRaw: a.authorRaw } : {}),
    ...(a.creationDateRaw !== undefined ? { creationDateRaw: a.creationDateRaw } : {}),
  }
  if (tool === 'fountain' && a.widths && a.widths.length === a.paths.length) {
    d.widths = keep.map((i) => a.widths![i]!)
    d.outlines = keep.map((i) => inkOutlineFromWidths(a.paths[i]!, a.widths![i]!, a.width))
  }
  return d
}

export function planErase(ctx: EraseContext, trail: readonly number[]): ErasePlan {
  const targets: InkTarget[] = []
  const owners: (() => void)[] = []
  const plan: ErasePlan = { ops: [], skippedMemo: false, redrawsOthers: false }

  const hitDrawings = new Set<string>()
  for (const d of ctx.drawings) {
    if (d.input.pageIndex !== ctx.pageIndex) continue
    const paths = pendingPaths(d.input)
    if (!paths) continue
    for (const p of paths) {
      targets.push({ kind: 'path', points: p.points, width: p.width })
      owners.push(() => hitDrawings.add(d.id))
    }
  }

  const hitMarkups = new Set<string>()
  for (const m of ctx.markups) {
    if (m.pageIndex !== ctx.pageIndex) continue
    for (const q of m.quads) {
      targets.push({ kind: 'rect', rect: quadToRect(q) })
      owners.push(() => hitMarkups.add(m.id))
    }
  }

  const hitSaved = new Map<number, Set<number>>()
  const savedAnnots = ctx.savedAnnots.filter((a) => !ctx.inUse.has(savedAnnotKey(a)))
  savedAnnots.forEach((a, ai) => {
    const paths = savedPaths(a)
    if (!paths) return
    paths.forEach((p, pi) => {
      targets.push({ kind: 'path', points: p.points, width: p.width })
      owners.push(() => {
        let set = hitSaved.get(ai)
        if (!set) hitSaved.set(ai, (set = new Set()))
        set.add(pi)
      })
    })
  })

  const hitSavedMarkups = new Set<number>()
  ctx.savedMarkups.forEach((m, mi) => {
    if (ctx.deletedObjNums.has(m.objNum)) return
    for (const q of m.quads) {
      targets.push({ kind: 'rect', rect: quadToRect(q) })
      owners.push(() => hitSavedMarkups.add(mi))
    }
  })

  if (targets.length === 0 || trail.length < 3) return plan
  for (const i of hitTargets(targets, trail)) owners[i]?.()

  for (const id of hitDrawings) plan.ops.push({ op: 'removeDrawing', id })
  for (const id of hitMarkups) {
    if (ctx.memo.has(`p:${id}`)) {
      plan.skippedMemo = true
      continue
    }
    plan.ops.push({ op: 'removeMarkup', id })
  }
  for (const [ai, touched] of hitSaved) {
    const a = savedAnnots[ai]!
    const keep = a.type === 'ink' ? a.paths.map((_, i) => i).filter((i) => !touched.has(i)) : []
    if (a.type !== 'ink' || keep.length === 0 || a.hasReplies) {
      plan.ops.push({ op: 'deleteSavedAnnot', annot: savedDrawnOf(a) })
      continue
    }
    plan.ops.push({
      op: 'rewriteSavedAnnot',
      annot: savedDrawnOf(a),
      drawings: [rewriteOf(a, keep)],
    })
    if (!a.ours) plan.redrawsOthers = true
  }
  for (const mi of hitSavedMarkups) {
    const m = ctx.savedMarkups[mi]!
    if (ctx.memo.has(`s:${m.objNum}`)) {
      plan.skippedMemo = true
      continue
    }
    plan.ops.push({ op: 'deleteSavedAnnot', annot: m })
  }
  return plan
}
