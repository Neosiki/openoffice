// Page margins and note pages of the handwriting tools (spec S11, S13 "margins", "note
// pages") as PC edit ops. No React here: the sheets and the tests call these.
//
// "Add margin" grows a page on the side it is shown on (right or bottom) by a share of its
// shown size; "remove margin" puts the original size back and first deletes, in the same
// batch (one undo step), everything that would be left outside the page: saved annotations
// the file lists in the margin (picture signatures, links and other apps' annotations too)
// and pending drawings there. Form fields are not deleted: a margin with one stays.
import type { PageGeom } from '../../../../../../../../pdf/src/shared/page-geom'
import { geomDispSize } from '../../../../../../../../pdf/src/shared/page-geom'
import {
  savedOtherSubtypeOf,
  type DrawingInput,
  type NotePaper,
  type SavedDrawnSubtype,
} from '../../../../../../../../pdf/src/shared/ipc'
import type {
  PdfRect,
  SavedEditableAnnot,
  SavedPageAnnots,
} from '../../../../../../../../pdf/src/shared/saved-annots'
import {
  savedAnnotKey,
  type SavedDrawnAnnot,
  type SavedMarkupAnnot,
} from '../../../../../../../../pdf/src/renderer/edit-state'
import type { SavedNoteAnnot } from '../../../../../../../../pdf/src/renderer/note-threads'
import type { EditSnapshot, Op } from '../../../edit/types'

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
export function pageBoxOf(geom: PageGeom): PdfRect {
  const unit = geom.userUnit ?? 1
  const x0 = geom.x0 ?? 0
  const y0 = geom.y0 ?? 0
  return [x0, y0, x0 + geom.pw / unit, y0 + geom.ph / unit]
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
 * (its pending rotation included): the save grows the side shown after that rotation.
 */
export function growMarginOps(
  pages: readonly number[],
  side: MarginSide,
  step: MarginStep,
  geomOf: (pageIndex: number) => PageGeom,
): Op[] {
  return pages.map((pageIndex): Op => ({
    op: 'setPageMargin',
    margin: {
      pageIndex,
      side,
      amount: marginAmountForStep(step, side, shownPageSize(geomOf(pageIndex))),
    },
  }))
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
 * `facts(p)` is the file's read of page p; `pageBox(p)` its current visible box (used for a
 * page whose only margin is still pending). Pages with nothing to remove are left out.
 */
export function planMarginRemoval(
  pages: readonly number[],
  edits: EditSnapshot,
  facts: (pageIndex: number) => PageMarginFacts | null,
  pageBox: (pageIndex: number) => PdfRect,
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
    const box: PdfRect = original ? (original.cropBox ?? original.mediaBox) : pageBox(page)

    if (original && saved) {
      const editable = new Map(saved.annots.map((a) => [a.objNum, a]))
      const markups = new Map((fact?.markups ?? []).map((a) => [a.objNum, a]))
      const notes = new Map((fact?.notes ?? []).map((a) => [a.objNum, a]))
      for (const m of saved.marginAnnots) {
        if (m.objNum !== null && deleting.has(m.objNum)) continue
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

    for (const d of edits.drawings) {
      if (d.input.pageIndex !== page) continue
      const bounds = drawingBounds(d.input)
      if (!bounds || !rectOutside(bounds, box)) continue
      deletes.push({ op: 'removeDrawing', id: d.id })
      bump(counts, drawingKind(d.input))
    }

    marginOps.push(
      kind === 'saved'
        ? { op: 'setPageMargin', margin: { pageIndex: page, remove: true } }
        : { op: 'clearPageMargin', pageIndex: page },
    )
  }
  return { pages: done, ops: [...deletes, ...marginOps], counts, blocked }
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
