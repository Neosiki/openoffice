// Page margins and note pages of the handwriting tools (spec S11, S13 "margins", "note
// pages") as PC edit ops. No React here: the sheets and the tests call these.
//
// "Add margin" grows a page on the side it is shown on (right or bottom) by a share of its
// shown size; "remove margin" puts the original size back and first deletes, in the same
// batch (one undo step), everything that would be left outside the page: saved annotations
// the file lists in the margin (picture signatures, links and other apps' annotations too)
// and what this session put there (drawings, highlights, moved saved marks, texts, check
// marks). Form fields are not deleted: a margin with one stays. Replacing an unsaved margin
// by another one deletes the same way what the new page would not hold.
import type { PageGeom } from '../../../../../../../../pdf/src/shared/page-geom'
import { geomDispSize, geomUserBox } from '../../../../../../../../pdf/src/shared/page-geom'
import {
  savedOtherSubtypeOf,
  type DrawingInput,
  type NotePaper,
  type PageMarginInput,
  type SavedDrawnSubtype,
} from '../../../../../../../../pdf/src/shared/ipc'
import type {
  PdfRect,
  SavedEditableAnnot,
  SavedOriginalBox,
  SavedPageAnnots,
} from '../../../../../../../../pdf/src/shared/saved-annots'
import {
  savedAnnotKey,
  type SavedDrawnAnnot,
  type SavedMarkupAnnot,
} from '../../../../../../../../pdf/src/renderer/edit-state'
import type { SavedNoteAnnot } from '../../../../../../../../pdf/src/renderer/note-threads'
import type { EditSnapshot, Op } from '../../../edit/types'
import { grownPageGeom, growthOf, shownEdge } from '../../../view/pageGrowth'

export type MarginSide = 'right' | 'bottom'
export type MarginScope = 'current' | 'all'

/**
 * Margin widths offered, as a share of the shown page width (right) or height (bottom). Same
 * values and rounding as apps/pdf/src/main/page-margin.ts `MARGIN_STEPS`/`marginAmountForStep`
 * (that module loads pdf-lib, so the screen keeps its own copy; a test checks they agree).
 */
export const MARGIN_STEPS = [0.25, 0.5, 1] as const
export type MarginStep = (typeof MARGIN_STEPS)[number]

/** Largest margin the save contract accepts (setPageMargin) */
const MAX_MARGIN = 14400

/** Rect-in-box slack, so float noise on an edge does not count as "in the margin" */
const RECT_EPSILON = 0.01

const round2 = (v: number): number => Math.round(v * 100) / 100

/** The margin in PDF points for one step; `shown` is the page size as displayed (points). */
export function marginAmountForStep(
  step: MarginStep,
  side: MarginSide,
  shown: { width: number; height: number },
): number {
  const base = side === 'right' ? shown.width : shown.height
  return Math.min(MAX_MARGIN, Math.max(0.01, round2(base * step)))
}

/** The shown size of a page in PDF points (after rotation, before /UserUnit scaling). */
export function shownPageSize(geom: PageGeom): { width: number; height: number } {
  const unit = geom.userUnit ?? 1
  const { width, height } = geomDispSize(geom)
  return { width: width / unit, height: height / unit }
}

/** The visible box of a page in PDF user space (its current CropBox, as `geom` says). */
export const pageBoxOf = (geom: PageGeom): PdfRect => geomUserBox(geom)

/**
 * The visible box the page goes back to when its saved margin is removed: the CropBox inside
 * the MediaBox, as PDF.js shows it.
 */
export function originalVisibleBox(original: SavedOriginalBox): PdfRect {
  const media = normalized(original.mediaBox)
  if (!original.cropBox) return media
  const crop = normalized(original.cropBox)
  const box: PdfRect = [
    Math.max(media[0], crop[0]),
    Math.max(media[1], crop[1]),
    Math.min(media[2], crop[2]),
    Math.min(media[3], crop[3]),
  ]
  return box[2] > box[0] && box[3] > box[1] ? box : media
}

/**
 * A page without its unsaved margin: the file's page, or the page its pending removal goes
 * back to. `file` is the page as the file has it (its pending rotation included). A new
 * margin is measured from this.
 */
export function marginBaseGeom(file: PageGeom, pending: PageMarginInput | undefined): PageGeom {
  const box = growthOf(pending)?.box
  return grownPageGeom(file, box ? { side: 'right', amount: 0, box } : undefined)
}

/**
 * The pages a margin change applies to: the anchor page or every visible page, only pages of
 * the document itself (a pending blank page has no box in the file yet).
 */
export function marginTargetPages(
  scope: MarginScope,
  anchor: number | null,
  visible: readonly number[],
  documentPages: number,
): number[] {
  const own = visible.filter((p) => p < documentPages)
  if (scope === 'all') return own
  return anchor !== null && own.includes(anchor) ? [anchor] : []
}

/**
 * One `setPageMargin` per page. `geomOf` gives the page as shown without any pending margin
 * (its pending rotation included, `marginBaseGeom`): the page-box edge shown on `side` then
 * is the one that grows, whatever turn comes later. Where the saved margin is pending removal
 * in `margins` it still goes, and the page gets only the new one.
 */
export function growMarginOps(
  pages: readonly number[],
  side: MarginSide,
  step: MarginStep,
  geomOf: (pageIndex: number) => PageGeom,
  margins?: ReadonlyMap<number, PageMarginInput>,
): Op[] {
  return pages.map((pageIndex): Op => ({
    op: 'setPageMargin',
    margin: newMargin(pageIndex, side, step, geomOf(pageIndex), margins?.get(pageIndex)),
  }))
}

function newMargin(
  pageIndex: number,
  side: MarginSide,
  step: MarginStep,
  base: PageGeom,
  pending: PageMarginInput | undefined,
): PageMarginInput {
  const removing = pending && ('remove' in pending || pending.removeSaved) ? pending : null
  return {
    pageIndex,
    side,
    amount: marginAmountForStep(step, side, shownPageSize(base)),
    edge: shownEdge(base.rot, side),
    ...(removing
      ? {
          removeSaved: true as const,
          ...(removing.originalBox ? { originalBox: removing.originalBox } : {}),
        }
      : {}),
  }
}

// ── removing a margin ──────────────────────────────────────────────────────

/** What the remove question counts, in the order it lists them. */
export const MARGIN_ITEM_KINDS = [
  'pen',
  'highlighter',
  'note',
  'textBox',
  'shape',
  'signature',
  'link',
  'other',
  'formField',
] as const
export type MarginItemKind = (typeof MARGIN_ITEM_KINDS)[number]

/** What the file says about one page, as far as removing its margin needs it. */
export interface PageMarginFacts {
  /** The saved-annotation read of the page (T9); null when the page could not be read */
  readonly saved: SavedPageAnnots | null
  /** Saved text markups and note comments of the page (pdf.js), to address their deletes */
  readonly markups: readonly SavedMarkupAnnot[]
  readonly notes: readonly SavedNoteAnnot[]
}

/**
 * How a page's margin can be removed: `saved` (the file has a margin record whose box no other
 * app changed: `setPageMargin` remove), `pending` (only an unsaved grow: `clearPageMargin`), or
 * null (no margin, a removal already pending, or another app changed the box: not offered).
 */
export function marginRemovalKind(
  page: number,
  edits: Pick<EditSnapshot, 'margins'>,
  saved: SavedPageAnnots | null | undefined,
): 'saved' | 'pending' | null {
  const pending = edits.margins?.get(page)
  if (pending && 'remove' in pending) return null
  if (saved?.originalBox && !saved.marginBoxChanged) return 'saved'
  return pending ? 'pending' : null
}

/**
 * True when `next` cuts off a part of `rect` that the page box `now` shows. What already
 * sticks out over another edge (a stroke at the paper's rim) loses nothing.
 */
export function cutOff(rect: readonly number[], now: PdfRect, next: PdfRect): boolean {
  const [x1, y1, x2, y2] = normalized(rect)
  return (
    (next[0] > now[0] + RECT_EPSILON && x1 < next[0] - RECT_EPSILON) ||
    (next[1] > now[1] + RECT_EPSILON && y1 < next[1] - RECT_EPSILON) ||
    (next[2] < now[2] - RECT_EPSILON && x2 > next[2] + RECT_EPSILON) ||
    (next[3] < now[3] - RECT_EPSILON && y2 > next[3] + RECT_EPSILON)
  )
}

/** True when `rect` reaches outside `box` (either corner order). */
export function rectOutside(rect: readonly number[], box: PdfRect): boolean {
  const [rx1, ry1, rx2, ry2] = normalized(rect)
  const [bx1, by1, bx2, by2] = normalized(box)
  return (
    rx1 < bx1 - RECT_EPSILON ||
    ry1 < by1 - RECT_EPSILON ||
    rx2 > bx2 + RECT_EPSILON ||
    ry2 > by2 + RECT_EPSILON
  )
}

function normalized(r: readonly number[]): PdfRect {
  return [
    Math.min(r[0]!, r[2]!),
    Math.min(r[1]!, r[3]!),
    Math.max(r[0]!, r[2]!),
    Math.max(r[1]!, r[3]!),
  ]
}

function boundsOfPoints(xs: number[], ys: number[], pad = 0): PdfRect | null {
  if (xs.length === 0) return null
  return [
    Math.min(...xs) - pad,
    Math.min(...ys) - pad,
    Math.max(...xs) + pad,
    Math.max(...ys) + pad,
  ]
}

/** The area a pending drawing covers in PDF user space; null when it has no geometry. */
export function drawingBounds(input: DrawingInput): PdfRect | null {
  switch (input.kind) {
    case 'ink': {
      const xs: number[] = []
      const ys: number[] = []
      for (const path of input.paths) {
        for (let i = 0; i + 1 < path.length; i += 2) {
          xs.push(path[i]!)
          ys.push(path[i + 1]!)
        }
      }
      return boundsOfPoints(xs, ys, input.width / 2)
    }
    case 'rect':
    case 'ellipse':
    case 'link':
    case 'image':
    case 'freetext':
      return normalized(input.rect)
    case 'line':
    case 'arrow':
    case 'measure':
      return boundsOfPoints([input.from[0], input.to[0]], [input.from[1], input.to[1]])
    case 'polygon':
      return boundsOfPoints(
        input.vertices.map((v) => v[0]),
        input.vertices.map((v) => v[1]),
      )
    case 'caret':
      return [input.point[0], input.point[1], input.point[0], input.point[1]]
    case 'note':
      return [input.at[0], input.at[1], input.at[0], input.at[1]]
    default:
      return null
  }
}

function drawingKind(input: DrawingInput): MarginItemKind {
  switch (input.kind) {
    case 'ink':
      if (input.signature || input.formFieldName) return 'signature'
      return input.tool === 'highlighter' ? 'highlighter' : 'pen'
    case 'rect':
    case 'ellipse':
    case 'line':
    case 'arrow':
    case 'measure':
    case 'polygon':
      return 'shape'
    case 'freetext':
      return 'textBox'
    case 'note':
      return 'note'
    case 'image':
      return 'signature'
    case 'link':
      return 'link'
    default:
      return 'other'
  }
}

function savedKind(a: SavedEditableAnnot): MarginItemKind {
  if (a.signature) return 'signature'
  if (a.type === 'ink') return a.inkHighlight ? 'highlighter' : 'pen'
  return a.type === 'freetext' ? 'textBox' : 'shape'
}

/** Kind of a margin annotation by its PDF subtype (for ones the edit read does not list). */
function subtypeKind(subtype: string): MarginItemKind {
  switch (subtype) {
    case 'Ink':
      return 'pen'
    case 'Highlight':
    case 'Underline':
    case 'StrikeOut':
    case 'Squiggly':
      return 'highlighter'
    case 'Text':
      return 'note'
    case 'FreeText':
      return 'textBox'
    case 'Square':
    case 'Circle':
    case 'Line':
    case 'Polygon':
    case 'PolyLine':
      return 'shape'
    case 'Stamp':
      return 'signature'
    case 'Link':
      return 'link'
    case 'Widget':
      return 'formField'
    default:
      return 'other'
  }
}

/** Pen, shape and text-box subtypes by PDF name: one the edit read did not list is still
    deleted by its object number, subtype and /Rect. */
const DRAWN_BY_NAME: ReadonlyMap<string, SavedDrawnSubtype> = new Map([
  ['Ink', 'ink'],
  ['Square', 'square'],
  ['Circle', 'circle'],
  ['Line', 'line'],
  ['Polygon', 'polygon'],
  ['PolyLine', 'polyline'],
  ['FreeText', 'freetext'],
])

/** The request identity of a saved drawn annotation (contents only for text boxes). */
const savedDrawnOf = (a: SavedEditableAnnot): SavedDrawnAnnot => ({
  pageIndex: a.pageIndex,
  objNum: a.objNum,
  type: a.type,
  rect: a.rect,
  ...(a.type === 'freetext' ? { contents: a.text } : {}),
})

/** Kind of a saved pen, shape or text box the page read did not give (its type only). */
const drawnTypeKind = (type: SavedDrawnSubtype): MarginItemKind =>
  type === 'ink' ? 'pen' : type === 'freetext' ? 'textBox' : 'shape'

/**
 * What this session put on `page` that is outside the page box it gets next (`outside`), as
 * deletes: pending drawings, highlights, texts and pictures (form check marks), and saved
 * annotations moved there. `handled` names saved ones the caller already took care of.
 */
function sessionItemsOutside(
  page: number,
  edits: EditSnapshot,
  outside: (rect: readonly number[]) => boolean,
  saved: SavedPageAnnots | null | undefined,
  handled: ReadonlySet<number> = new Set(),
): { ops: Op[]; kinds: MarginItemKind[] } {
  const ops: Op[] = []
  const kinds: MarginItemKind[] = []
  for (const move of edits.annotMoves ?? []) {
    const { annot, dx, dy } = move
    if (annot.pageIndex !== page || handled.has(annot.objNum)) continue
    const [x1, y1, x2, y2] = annot.rect
    if (!outside([x1 + dx, y1 + dy, x2 + dx, y2 + dy])) continue
    ops.push({ op: 'clearSavedAnnotMove', annot }, { op: 'deleteSavedAnnot', annot })
    const own = saved?.annots.find((a) => a.objNum === annot.objNum && a.type === annot.type)
    kinds.push(own ? savedKind(own) : drawnTypeKind(annot.type))
  }
  for (const m of edits.markups) {
    if (m.pageIndex !== page) continue
    const xs = m.quads.flatMap((q) => q.filter((_, i) => i % 2 === 0))
    const ys = m.quads.flatMap((q) => q.filter((_, i) => i % 2 === 1))
    const bounds = boundsOfPoints(xs, ys)
    if (!bounds || !outside(bounds)) continue
    ops.push({ op: 'removeMarkup', id: m.id })
    kinds.push('highlighter')
  }
  for (const d of edits.drawings) {
    if (d.input.pageIndex !== page) continue
    const bounds = drawingBounds(d.input)
    if (!bounds || !outside(bounds)) continue
    ops.push({ op: 'removeDrawing', id: d.id })
    kinds.push(drawingKind(d.input))
  }
  for (const { id, input } of edits.textInserts) {
    // a text goes by where it starts: how far it runs is known only to the save
    const [x, y] = input.origin
    if (input.pageIndex !== page || !outside([x, y, x, y])) continue
    ops.push({ op: 'removeTextInsert', id })
    kinds.push('textBox')
  }
  for (const { id, input } of edits.imageEdits) {
    if (input.kind !== 'insertImage' || input.pageIndex !== page || !outside(input.rect)) continue
    ops.push({ op: 'removeImageEdit', id })
    kinds.push('other')
  }
  return { ops, kinds }
}

export interface MarginRemovalPlan {
  /** The pages whose margin goes */
  readonly pages: readonly number[]
  /** Deletes first, then the margin ops: one batch, one undo step */
  readonly ops: readonly Op[]
  /** What the deletes remove, by kind */
  readonly counts: ReadonlyMap<MarginItemKind, number>
  /**
   * Saved annotations in the margin this app cannot delete (form fields, annotations without
   * an object number, markups and notes the pdf.js read did not list, kinds the save does not
   * know): the margin must stay while they are there.
   */
  readonly blocked: ReadonlyMap<MarginItemKind, number>
}

const bump = (m: Map<MarginItemKind, number>, k: MarginItemKind) => m.set(k, (m.get(k) ?? 0) + 1)

/**
 * The batch that removes the margin of `pages` and deletes what would be left outside them.
 * `facts(p)` is the file's read of page p; `pageBox(p)` its visible box in the file (used for a
 * page whose only margin is still pending); `shownBox(p)` the box shown now, to tell what the
 * removal cuts off from what sticks out over another edge anyway (left out: all of it counts).
 * Pages with nothing to remove are left out.
 */
export function planMarginRemoval(
  pages: readonly number[],
  edits: EditSnapshot,
  facts: (pageIndex: number) => PageMarginFacts | null,
  pageBox: (pageIndex: number) => PdfRect,
  shownBox?: (pageIndex: number) => PdfRect,
): MarginRemovalPlan {
  const deletes: Op[] = []
  const marginOps: Op[] = []
  const counts = new Map<MarginItemKind, number>()
  const blocked = new Map<MarginItemKind, number>()
  const done: number[] = []
  const deleting = new Set(edits.annotDeletes.map((d) => d.annot.objNum))
  const moves = new Map((edits.annotMoves ?? []).map((m) => [savedAnnotKey(m.annot), m]))

  for (const page of pages) {
    const fact = facts(page)
    const saved = fact?.saved ?? null
    const kind = marginRemovalKind(page, edits, saved)
    if (kind === null) continue
    done.push(page)
    const original = kind === 'saved' ? saved!.originalBox! : null
    const pending = edits.margins?.get(page)
    // an unsaved margin in place of the saved one: that one stays removed
    const removing = pending && 'removeSaved' in pending && pending.removeSaved === true
    const box: PdfRect = original
      ? originalVisibleBox(original)
      : removing && pending.originalBox
        ? pending.originalBox
        : pageBox(page)
    const handled = new Set<number>()

    if (original && saved) {
      const editable = new Map(saved.annots.map((a) => [a.objNum, a]))
      const markups = new Map((fact?.markups ?? []).map((a) => [a.objNum, a]))
      const notes = new Map((fact?.notes ?? []).map((a) => [a.objNum, a]))
      for (const m of saved.marginAnnots) {
        if (m.objNum !== null && deleting.has(m.objNum)) continue
        if (m.objNum !== null) handled.add(m.objNum)
        const own = m.objNum !== null ? editable.get(m.objNum) : undefined
        if (own) {
          const drawn = savedDrawnOf(own)
          const move = moves.get(savedAnnotKey(drawn))
          if (move) {
            // moved back onto the page: it stays
            const r = drawn.rect
            const moved = [r[0] + move.dx, r[1] + move.dy, r[2] + move.dx, r[3] + move.dy]
            if (!rectOutside(moved, box)) continue
            deletes.push({ op: 'clearSavedAnnotMove', annot: drawn })
          }
          deletes.push({ op: 'deleteSavedAnnot', annot: drawn })
          bump(counts, savedKind(own))
          continue
        }
        const markup = m.objNum !== null ? markups.get(m.objNum) : undefined
        const note = m.objNum !== null ? notes.get(m.objNum) : undefined
        if (markup || note) {
          deletes.push({ op: 'deleteSavedAnnot', annot: markup ?? note })
          bump(counts, markup ? 'highlighter' : 'note')
          continue
        }
        // a picture signature, a link, another app's annotation (spec S11), or a pen, shape
        // or text box the edit read did not list: addressed by number, subtype and /Rect
        const type = savedOtherSubtypeOf(m.subtype) ?? DRAWN_BY_NAME.get(m.subtype)
        if (m.objNum !== null && type) {
          deletes.push({
            op: 'deleteSavedAnnot',
            annot: { pageIndex: page, objNum: m.objNum, type, rect: [...m.rect] },
          })
          bump(counts, subtypeKind(m.subtype))
          continue
        }
        bump(blocked, subtypeKind(m.subtype))
      }
    }

    const now = shownBox?.(page)
    const items = sessionItemsOutside(
      page,
      edits,
      (rect) => (now ? cutOff(rect, now, box) : rectOutside(rect, box)),
      saved,
      handled,
    )
    deletes.push(...items.ops)
    for (const k of items.kinds) bump(counts, k)

    marginOps.push(
      kind === 'saved' || removing
        ? { op: 'setPageMargin', margin: { pageIndex: page, remove: true, originalBox: box } }
        : { op: 'clearPageMargin', pageIndex: page },
    )
  }
  return { pages: done, ops: [...deletes, ...marginOps], counts, blocked }
}

/**
 * The batch that adds a margin to `pages`. A page keeps one unsaved margin, so a new one takes
 * the place of the old: what was written in the old one and is off the page then is deleted
 * with it, and counted for the question. `fileGeom(p)` is the page as the file has it (its
 * pending rotation included), `saved(p)` the file's read when there is one (for the counts).
 */
export function planMarginGrow(
  pages: readonly number[],
  side: MarginSide,
  step: MarginStep,
  edits: EditSnapshot,
  fileGeom: (pageIndex: number) => PageGeom,
  saved: (pageIndex: number) => SavedPageAnnots | null | undefined = () => null,
): Pick<MarginRemovalPlan, 'ops' | 'counts'> {
  const counts = new Map<MarginItemKind, number>()
  const deletes: Op[] = []
  const marginOps: Op[] = []
  for (const pageIndex of pages) {
    const file = fileGeom(pageIndex)
    const pending = edits.margins?.get(pageIndex)
    const margin = newMargin(pageIndex, side, step, marginBaseGeom(file, pending), pending)
    const now = pageBoxOf(grownPageGeom(file, growthOf(pending)))
    const next = pageBoxOf(grownPageGeom(file, growthOf(margin)))
    const items = sessionItemsOutside(
      pageIndex,
      edits,
      (rect) => cutOff(rect, now, next),
      saved(pageIndex),
    )
    deletes.push(...items.ops)
    for (const k of items.kinds) bump(counts, k)
    marginOps.push({ op: 'setPageMargin', margin })
  }
  return { ops: [...deletes, ...marginOps], counts }
}

/** The counted kinds in list order, for the question text. */
export function countedKinds(
  counts: ReadonlyMap<MarginItemKind, number>,
): { kind: MarginItemKind; n: number }[] {
  return MARGIN_ITEM_KINDS.filter((k) => (counts.get(k) ?? 0) > 0).map((kind) => ({
    kind,
    n: counts.get(kind)!,
  }))
}

// ── note pages ─────────────────────────────────────────────────────────────

export const NOTE_PAPERS: readonly NotePaper[] = ['blank', 'lined', 'grid']

/** localStorage key: the paper last picked for a note page (device only, spec S16 7). */
export const NOTE_PAPER_KEY = 'ieum.mobile.pdf.notePaper'

/** The remembered paper; lined the first time. */
export function loadNotePaper(): NotePaper {
  try {
    const v = typeof window !== 'undefined' ? window.localStorage.getItem(NOTE_PAPER_KEY) : null
    return NOTE_PAPERS.includes(v as NotePaper) ? (v as NotePaper) : 'lined'
  } catch {
    return 'lined'
  }
}

export function saveNotePaper(paper: NotePaper): void {
  try {
    window.localStorage.setItem(NOTE_PAPER_KEY, paper)
  } catch {
    // storage off (private mode): the choice is just not remembered
  }
}
