/**
 * The annotation text box being typed on the PC (spec S9, S14). What is typed is part of the
 * document: it counts as unsaved, every save writes it, and scrolling its page away keeps it.
 *
 * So it lives in a store beside the editor's state, not in the page layer: the layer comes and
 * goes with its page, and a save has to read what is typed now, not what the last render saw.
 */
import type { PageGeom } from '../annotations'
import type { LocalDrawing } from '../DrawLayer'
import type { Op, PlanResult } from '../edit-ops'
import type { LocalAnnotDelete, LocalAnnotMove } from '../edit-state'
import {
  buildFreeText,
  freeTextBoxWithWidth,
  freeTextLines,
  freeTextMeasure,
  newFreeTextBox,
  plainFreeText,
} from './ink-text'
import { sameRgb } from './ink-prefs'
import { editTextBoxOps, textBoxesOnPage, type TextBoxItem, type TextBoxStyle } from './ink-textbox'

export type TextBoxContent = {
  text: string
  rect: [number, number, number, number]
  style: TextBoxStyle
}

export interface InkTextDraft {
  /** Names this opening of the editor: a commit that took a while must not end the next one */
  id: number
  /** Original page index */
  pageIndex: number
  /** Top-left in view units at 100% */
  at: [number, number]
  text: string
  style: TextBoxStyle
  /** The box being edited; null for a new one */
  target: TextBoxItem | null
  /** The edited box's width in points (it keeps it); null for a new box, sized to its text */
  widthPt: number | null
  /** What Escape goes back to once an autosave has put the open box in the document (null: no box) */
  before?: TextBoxContent | null
  /** Being finished: typing waits for the answer */
  finishing?: true
}

export interface InkDrafts {
  get(): InkTextDraft | null
  set(next: InkTextDraft | null): void
  /** Start typing in a box */
  open(d: Omit<InkTextDraft, 'id'>): void
  subscribe(changed: () => void): () => void
}

export function createInkDrafts(): InkDrafts {
  let draft: InkTextDraft | null = null
  let lastId = 0
  const listeners = new Set<() => void>()
  const set = (next: InkTextDraft | null) => {
    if (next === draft) return
    draft = next
    for (const changed of [...listeners]) changed()
  }
  return {
    get: () => draft,
    set,
    open: (d) => set({ ...d, id: ++lastId }),
    subscribe: (changed) => {
      listeners.add(changed)
      return () => void listeners.delete(changed)
    },
  }
}

const sameStyle = (a: TextBoxStyle, b: TextBoxStyle): boolean =>
  a.font === b.font && a.fontSize === b.fontSize && a.bold === b.bold && sameRgb(a.color, b.color)

/** The text as the box will keep it */
const kept = (text: string): string => plainFreeText(text).trimEnd()

/** Whether finishing the box would change the document */
export function inkDraftChanged(d: InkTextDraft | null): boolean {
  if (!d) return false
  if (!d.target) return d.text.trim() !== ''
  return kept(d.text) !== kept(d.target.text) || !sameStyle(d.style, d.target.style)
}

/** Where the box lies with what is typed so far; `wraps`: its lines break at its width */
export function inkDraftFrame(
  d: Pick<InkTextDraft, 'at' | 'text' | 'style' | 'widthPt'>,
  geom: PageGeom,
): { rect: [number, number, number, number]; wraps: boolean } {
  const { fontSize } = d.style
  const measure = freeTextMeasure(d.style.font, d.style.bold, fontSize)
  if (d.widthPt === null) return newFreeTextBox({ at: d.at, text: d.text, fontSize, measure, geom })
  const lineCount = freeTextLines(kept(d.text), d.widthPt, measure).length
  return {
    rect: freeTextBoxWithWidth({ at: d.at, width: d.widthPt, lineCount, fontSize, geom }),
    wraps: true,
  }
}

/** The pending edits a text box can be held by */
export interface TextBoxState {
  drawings: readonly LocalDrawing[]
  annotDeletes: readonly LocalAnnotDelete[]
  annotMoves?: readonly LocalAnnotMove[]
}

/**
 * A box as the document holds it now: an undo or a save may have changed what an open editor
 * or a drag started from. Null when it is not there any more.
 */
export function currentTextBox(item: TextBoxItem, s: TextBoxState): TextBoxItem | null {
  const source = item.source
  return (
    textBoxesOnPage({
      pageIndex: item.pageIndex,
      drawings: source.kind === 'pending' ? s.drawings.filter((d) => d.id === source.id) : [],
      savedAnnots: source.kind === 'saved' ? [source.annot] : [],
      annotDeletes: s.annotDeletes,
      annotMoves: s.annotMoves ?? [],
    })[0] ?? null
  )
}

export interface InkDraftEdit {
  ops: Op[]
  /** Another app's box is redrawn this app's way (the once-per-document notice) */
  redrawsOthers: boolean
  /** A saved box with replies cannot be rewritten */
  refused?: 'has-replies'
}

/** The edit that puts what is typed into the document; a box that is gone is added again */
export function inkDraftEdit(d: InkTextDraft, geom: PageGeom, s: TextBoxState): InkDraftEdit {
  const { rect } = inkDraftFrame(d, geom)
  const target = d.target && currentTextBox(d.target, s)
  if (target) return editTextBoxOps(target, { text: d.text, rect, style: d.style })
  const drawing = buildFreeText({ pageIndex: d.pageIndex, text: d.text, rect, ...d.style })
  return { ops: drawing ? [{ op: 'addDrawing', drawing }] : [], redrawsOthers: false }
}

/** The pending box a planned text box edit left, for an editor that stays open on it */
export function editedTextBox(
  plan: PlanResult,
  target: TextBoxItem | null,
  s: TextBoxState,
): TextBoxItem | null {
  let id = target?.source.kind === 'pending' ? target.source.id : null
  for (const op of plan.ops) {
    if (op.op === 'addDrawing') id = op.id as string
    // the drawings of a rewrite are named after it (edit-ops rewriteSavedAnnot)
    else if (op.op === 'rewriteSavedAnnot') id = `${op.id as string}-0`
  }
  const drawing = s.drawings.find((d) => d.id === id)
  if (!drawing) return null
  return (
    textBoxesOnPage({
      pageIndex: drawing.input.pageIndex,
      drawings: [drawing],
      savedAnnots: [],
      annotDeletes: [],
      annotMoves: [],
    })[0] ?? null
  )
}

/** The edit that takes back what an autosave put in the document of a box then left with Escape */
export function inkDraftUndo(d: InkTextDraft, s: TextBoxState): Op[] {
  if (d.before === undefined) return []
  const target = d.target && currentTextBox(d.target, s)
  if (!target) return []
  const back = d.before ?? { text: '', rect: target.rect, style: target.style }
  return editTextBoxOps(target, back).ops
}

/** Where a finished or autosaved box goes back to: what it was when the editor opened */
export const inkDraftBefore = (d: InkTextDraft): TextBoxContent | null =>
  d.before !== undefined
    ? d.before
    : d.target && { text: d.target.text, rect: d.target.rect, style: d.target.style }
