/**
 * Format ▸ Font…, Paragraph… and Columns…: what each dialog opens with, the
 * patch its OK makes (only what the reader changed), and how the patch lands —
 * on the text selection while a text edit is open, on the selected text shapes
 * otherwise.
 */
import { hasTextBody, selectionNodes } from './selection-targets'
import type { ElementTarget } from '../shared/ipc'
import type { ParaFormat } from '@genoffice/pptx-render'
import { editCommitted, flushActiveEdit } from './active-edit'
import type { ActionCtx } from './action-context'
import { facesOfRuns, paraFormats, pickedText, runsOf, shared, textOf } from './picked-text'
import * as styleActions from './style-actions'
import type { ParaAlign } from './style-actions'
import {
  applySelectionRunMarks,
  formatAtCaret,
  restoreEditSelection,
  selectionRunMarks,
  selectionSourceParagraphs,
  setSelectionFontSizePt,
  type RunMarks,
} from './TextEditOverlay'

export type FontStyle = 'regular' | 'bold' | 'italic' | 'boldItalic'
export type FontScript = 'none' | 'super' | 'sub'
export type FontCap = 'none' | 'small' | 'all'
export type FontSpacing = 'normal' | 'expanded' | 'condensed'
export type FontStrike = 'none' | 'single' | 'double'

/** PowerPoint's starting offsets for a superscript and a subscript, percent of the text size */
export const SCRIPT_OFFSET = { none: 0, super: 30, sub: -25 } as const

/** '' and null stand for "mixed or unknown": the control starts blank and stays untouched unless picked */
export interface FontDialogValues {
  /** the faces of the Latin and of the East Asian text; '' when it has none, or they differ */
  family: string
  asianFamily: string
  style: FontStyle | ''
  size: string
  color: string | null
  /** 'none' or the file's underline value (a:rPr u) */
  underlineStyle: string
  /** '' = the text's own colour */
  underlineColor: string | null
  strike: FontStrike | ''
  /** percent the baseline is raised by; negative lowers it */
  offset: string
  cap: FontCap | ''
  spacing: FontSpacing | ''
  /** points the spacing is expanded or condensed by */
  spacingBy: string
  /** "Use kerning for fonts": '' when the text is mixed */
  kerning: boolean | ''
  /** the size in points from which pairs are kerned */
  kernFrom: string
}

/** PowerPoint kerns from 12 pt up when the text states nothing. */
export const DEFAULT_KERN_PT = 12

/** `kern`: undefined = the text states none, null = mixed, 0 = off, else the threshold in points */
export function kerningValues(
  kern: number | null | undefined,
): Pick<FontDialogValues, 'kerning' | 'kernFrom'> {
  if (kern === null) return { kerning: '', kernFrom: '' }
  return { kerning: kern !== 0, kernFrom: String(kern || DEFAULT_KERN_PT) }
}

export interface FontDialogPatch {
  family?: string
  asianFamily?: string
  sizePt?: number
  bold?: boolean
  italic?: boolean
  underline?: boolean
  underlineStyle?: string
  underlineColor?: string
  strike?: boolean
  strikeStyle?: 'sngStrike' | 'dblStrike'
  color?: string
  baselinePct?: number
  cap?: FontCap
  letterSpacingPt?: number
  /** a:rPr kern in points; 0 = no kerning */
  kernPt?: number
}

const numberOf = (text: string): number | null => {
  const n = Number(text.trim().replace(',', '.'))
  return text.trim() && Number.isFinite(n) ? n : null
}

export function fontStyleOf(bold: boolean | null, italic: boolean | null): FontStyle | '' {
  if (bold === null || italic === null) return ''
  return bold ? (italic ? 'boldItalic' : 'bold') : italic ? 'italic' : 'regular'
}

export function fontDialogPatch(initial: FontDialogValues, now: FontDialogValues): FontDialogPatch {
  const patch: FontDialogPatch = {}
  const family = now.family.trim()
  if (family && family !== initial.family) patch.family = family
  const size = numberOf(now.size)
  if (size !== null && size >= 1 && size <= 4000 && now.size.trim() !== initial.size.trim())
    patch.sizePt = size
  if (now.style && now.style !== initial.style) {
    patch.bold = now.style === 'bold' || now.style === 'boldItalic'
    patch.italic = now.style === 'italic' || now.style === 'boldItalic'
  }
  const asian = now.asianFamily.trim()
  if (asian && asian !== initial.asianFamily) patch.asianFamily = asian
  const styleChanged = !!now.underlineStyle && now.underlineStyle !== initial.underlineStyle
  const colorChanged =
    now.underlineColor !== null &&
    now.underlineColor.toLowerCase() !== initial.underlineColor?.toLowerCase()
  if (styleChanged && now.underlineStyle === 'none') patch.underline = false
  else if (styleChanged || colorChanged) {
    // style and colour go together: the editor redraws the whole line
    if (now.underlineStyle) {
      patch.underline = true
      patch.underlineStyle = now.underlineStyle
    }
    if (now.underlineColor !== null) patch.underlineColor = now.underlineColor
  }
  if (now.strike && now.strike !== initial.strike) {
    patch.strike = now.strike !== 'none'
    if (patch.strike) patch.strikeStyle = now.strike === 'double' ? 'dblStrike' : 'sngStrike'
  }
  if (now.color && now.color.toLowerCase() !== initial.color?.toLowerCase()) patch.color = now.color
  const offset = numberOf(now.offset.replace('%', ''))
  if (offset !== null && Math.abs(offset) <= 100 && now.offset.trim() !== initial.offset.trim())
    patch.baselinePct = Math.round(offset)
  if (now.cap && now.cap !== initial.cap) patch.cap = now.cap
  if (now.spacing) {
    const by = now.spacing === 'normal' ? 0 : numberOf(now.spacingBy)
    const changed = now.spacing !== initial.spacing || now.spacingBy.trim() !== initial.spacingBy
    if (changed && by !== null && by >= 0 && by <= 4000)
      patch.letterSpacingPt = now.spacing === 'condensed' ? -by : by
  }
  if (now.kerning !== '') {
    const from = now.kerning ? numberOf(now.kernFrom) : 0
    const changed = now.kerning !== initial.kerning || now.kernFrom.trim() !== initial.kernFrom
    // PowerPoint's field takes 1 to 1000
    if (changed && from !== null && (!now.kerning || (from >= 1 && from <= 1000)))
      patch.kernPt = from
  }
  return patch
}

export const scriptOf = (offset: string): FontScript | '' => {
  const n = numberOf(offset.replace('%', ''))
  return n === null ? '' : n > 0 ? 'super' : n < 0 ? 'sub' : 'none'
}

export function spacingValues(pt: number | null): Pick<FontDialogValues, 'spacing' | 'spacingBy'> {
  if (pt === null) return { spacing: '', spacingBy: '' }
  if (!pt) return { spacing: 'normal', spacingBy: '' }
  return { spacing: pt > 0 ? 'expanded' : 'condensed', spacingBy: String(Math.abs(pt)) }
}

const cssHex = (css: string): string | null => {
  if (/^#[0-9a-f]{6}$/i.test(css)) return css
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(css)
  return m
    ? '#' + [m[1], m[2], m[3]].map((c) => Number(c).toString(16).padStart(2, '0')).join('')
    : null
}

/** undefined = no run states a threshold; null = they differ, or nothing is known */
const sharedKern = (paras: ParaFormat[]): number | null | undefined => {
  if (!paras.length || paras.some((p) => p.kernPt === null)) return null
  const kern = shared(paras.map((p) => p.kernPt ?? -1))
  return kern === -1 ? undefined : kern
}

export function readFontValues(
  ctx: ActionCtx,
  font: { sizePt: number; sizeMixed?: boolean } | null,
): FontDialogValues {
  const size = font && !font.sizeMixed ? String(font.sizePt) : ''
  if (ctx.editing || ctx.editingCell) {
    const on = (cmd: string) => document.queryCommandState(cmd)
    const marks = selectionRunMarks()
    const strikeStyle = marks ? marks.strikeStyle : 'sngStrike'
    const offset = marks ? marks.baselinePct : 0
    return {
      family: marks?.latinFont ?? '',
      asianFamily: marks?.eaFont ?? '',
      size,
      style: fontStyleOf(on('bold'), on('italic')),
      underlineStyle: on('underline') ? (marks ? (marks.underlineStyle ?? '') : 'sng') : 'none',
      underlineColor: marks ? marks.underlineColor : '',
      strike: !on('strikeThrough')
        ? 'none'
        : strikeStyle === null
          ? ''
          : strikeStyle === 'dblStrike'
            ? 'double'
            : 'single',
      color: cssHex(document.queryCommandValue('foreColor')),
      offset: offset === null ? '' : String(offset),
      cap: marks ? (marks.cap ?? '') : 'none',
      ...spacingValues(marks ? marks.letterSpacingPt : 0),
      ...kerningValues(!marks ? undefined : marks.kernPt === -1 ? undefined : marks.kernPt),
    }
  }
  const text = pickedText(ctx)
  const runs = runsOf(text)
  const { latin, eastAsian } = facesOfRuns(runs)
  const paras = paraFormats(text)
  const cap = shared(paras.map((p) => p.cap))
  const offset = shared(runs.map((r) => r.baselinePct ?? 0))
  return {
    cap: cap === null || cap === 'mixed' ? '' : cap,
    ...spacingValues(paras.length ? shared(paras.map((p) => p.letterSpacingPt)) : null),
    ...kerningValues(sharedKern(paras)),
    family: latin ?? '',
    asianFamily: eastAsian ?? '',
    size,
    style: fontStyleOf(shared(runs.map((r) => r.bold)), shared(runs.map((r) => r.italic))),
    underlineStyle:
      shared(runs.map((r) => (r.underline ? (r.underlineStyle ?? 'sng') : 'none'))) ?? '',
    underlineColor: shared(
      runs.map((r) => (r.underline ? (cssHex(r.underlineColor ?? '') ?? '') : '')),
    ),
    strike:
      shared(
        runs.map((r): FontStrike => (!r.strike ? 'none' : r.strikeDouble ? 'double' : 'single')),
      ) ?? '',
    color: cssHex(shared(runs.map((r) => r.color)) ?? ''),
    offset: offset === null ? '' : String(offset),
  }
}

export function applyFontPatch(ctx: ActionCtx, patch: FontDialogPatch): void {
  const empty = !Object.keys(patch).length
  if (ctx.editing || ctx.editingCell) {
    // an OK that changes nothing still hands the selection back, as Cancel does
    if (!restoreEditSelection() || empty) return
    formatAtCaret(() => formatSelection(patch))
    return
  }
  if (empty) return
  const { family, sizePt, asianFamily, underlineColor, ...rest } = patch
  styleActions.setFontOnSelection(ctx, {
    ...rest,
    ...(family ? { latinFontFamily: family } : {}),
    ...(sizePt ? { fontSizePt: sizePt } : {}),
    ...(asianFamily ? { eaFontFamily: asianFamily } : {}),
    ...(underlineColor !== undefined ? { underlineColor: underlineColor || null } : {}),
  })
}

/** The dialog's changes on the text selected in the editor */
function formatSelection(patch: FontDialogPatch): void {
  const set = (cmd: string, want: boolean | undefined) => {
    if (want !== undefined && document.queryCommandState(cmd) !== want) document.execCommand(cmd)
  }
  // Off over the whole selection, a part that had it included: a line an enclosing element
  // draws cannot be restyled from inside, and the new one would be drawn on top of it
  const clear = (cmd: string) => {
    if (!document.queryCommandState(cmd)) document.execCommand(cmd)
    document.execCommand(cmd)
  }
  if (patch.sizePt) setSelectionFontSizePt(patch.sizePt)
  set('bold', patch.bold)
  set('italic', patch.italic)
  const marks: RunMarks = {}
  if (patch.underlineStyle) {
    clear('underline')
    marks.underlineStyle = patch.underlineStyle
  } else set('underline', patch.underline)
  if (patch.underlineColor !== undefined) marks.underlineColor = patch.underlineColor
  if (patch.strikeStyle) {
    clear('strikeThrough')
    marks.strikeStyle = patch.strikeStyle
  } else set('strikeThrough', patch.strike)
  if (patch.baselinePct !== undefined) {
    clear('superscript')
    marks.baselinePct = patch.baselinePct
  }
  if (patch.color) {
    document.execCommand('styleWithCSS', false, 'true')
    document.execCommand('foreColor', false, patch.color)
  }
  if (patch.cap) marks.cap = patch.cap
  if (patch.letterSpacingPt !== undefined) marks.letterSpacingPt = patch.letterSpacingPt
  if (patch.kernPt !== undefined) marks.kernPt = patch.kernPt
  if (patch.family) marks.latinFont = patch.family
  if (patch.asianFamily) marks.eaFont = patch.asianFamily
  if (Object.keys(marks).length) applySelectionRunMarks(marks)
}

export type { ParaAlign }
export type LineSpacingRule = 'single' | 'onePointFive' | 'double' | 'exactly' | 'multiple'
export type SpecialIndent = 'none' | 'firstLine' | 'hanging'

/** Blank fields stand for "mixed or unknown" and stay untouched unless filled in */
export interface ParagraphDialogValues {
  align: ParaAlign | ''
  /** the left margin (a:pPr marL) and the special indent's amount, in EMU (null = mixed) */
  beforeTextEmu: number | null
  special: SpecialIndent | ''
  byEmu: number | null
  before: string
  after: string
  line: LineSpacingRule | ''
  /** lines for Multiple (1.15 = 115%), points for Exactly */
  at: string
  /** what Exactly starts from: 1.2 times the size of the text, in points */
  exactPt: number
  /** Asian Typography; null = mixed */
  eaLnBrk: boolean | null
  latinLnBrk: boolean | null
  hangingPunct: boolean | null
}

/** The switches of the Asian Typography tab */
export const BREAK_SWITCHES = ['eaLnBrk', 'latinLnBrk', 'hangingPunct'] as const

export interface ParagraphDialogPatch {
  align?: ParaAlign
  eaLnBrk?: boolean
  latinLnBrk?: boolean
  hangingPunct?: boolean
  spaceBeforePt?: number
  spaceAfterPt?: number
  lineSpacingPct?: number
  lineSpacingPt?: number
  marLEmu?: number
  indentEmu?: number
}

const LINE_PCT: Record<'single' | 'onePointFive' | 'double', number> = {
  single: 100,
  onePointFive: 150,
  double: 200,
}

/** What picking First line or Hanging puts into By: half an inch */
export const DEFAULT_SPECIAL_EMU = 457200

/**
 * PowerPoint's three indentation fields over a:pPr marL / indent: Before text is the margin all the
 * lines have, and the first one starts By before it (hanging) or after it.
 */
export function indentToFile(
  beforeTextEmu: number,
  special: SpecialIndent,
  byEmu: number,
): { marLEmu: number; indentEmu: number } {
  const indentEmu = special === 'none' ? 0 : special === 'hanging' ? -byEmu : byEmu
  return { marLEmu: beforeTextEmu, indentEmu }
}

export function indentFromFile(
  marLEmu: number,
  indentEmu: number,
): { beforeTextEmu: number; special: SpecialIndent; byEmu: number } {
  return {
    beforeTextEmu: marLEmu,
    special: indentEmu < 0 ? 'hanging' : indentEmu > 0 ? 'firstLine' : 'none',
    byEmu: Math.abs(indentEmu),
  }
}

const trimNum = (n: number) => String(Math.round(n * 100) / 100)

/**
 * What the dialog opens with, from the paragraphs' own formats (a field they differ in is blank).
 * `align`: of text being typed, whose new alignment is not in them yet.
 */
export function paragraphValuesOf(
  paras: ParaFormat[],
  align: ParaAlign | '' = shared(paras.map((p) => p.align)) ?? '',
  sizePt = 18,
): ParagraphDialogValues {
  const blank: ParagraphDialogValues = {
    align,
    exactPt: Math.round(sizePt * 12) / 10,
    eaLnBrk: shared(paras.map((p) => p.eaLnBrk)),
    latinLnBrk: shared(paras.map((p) => p.latinLnBrk)),
    hangingPunct: shared(paras.map((p) => p.hangingPunct)),
    beforeTextEmu: null,
    special: '',
    byEmu: null,
    before: '',
    after: '',
    line: '',
    at: '',
  }
  if (!paras.length) return blank
  const indents = paras.map((p) => indentFromFile(p.marLEmu, p.indentEmu))
  const special = shared(indents.map((i) => i.special))
  const before = shared(paras.map((p) => p.spaceBeforePt))
  const after = shared(paras.map((p) => p.spaceAfterPt))
  const exact = shared(paras.map((p) => p.lineExactPt ?? null))
  const pct = shared(paras.map((p) => p.lineSpacingPct ?? null))
  const rule = Object.entries(LINE_PCT).find(([, v]) => v === pct)?.[0] as
    LineSpacingRule | undefined
  return {
    ...blank,
    beforeTextEmu: shared(indents.map((i) => i.beforeTextEmu)),
    special: special ?? '',
    byEmu: special === null ? null : shared(indents.map((i) => i.byEmu)),
    before: before === null ? '' : trimNum(before),
    after: after === null ? '' : trimNum(after),
    ...(exact !== null
      ? { line: 'exactly' as const, at: trimNum(exact) }
      : pct !== null
        ? rule
          ? { line: rule }
          : { line: 'multiple' as const, at: trimNum(pct / 100) }
        : {}),
  }
}

export function readParagraphValues(
  ctx: ActionCtx,
  align: ParaAlign | null,
  sizePt?: number,
): ParagraphDialogValues {
  const open = ctx.editing ?? ctx.editingCell
  const all = paraFormats(
    open
      ? textOf(ctx.findNodeCtx(open.sourceId)?.node, ctx.editingCell ? [ctx.editingCell] : null)
      : pickedText(ctx),
  )
  // while typing the dialog acts on the paragraphs the selection is in, so it opens with theirs
  const picked = open ? selectionSourceParagraphs() : null
  const own = picked?.map((i) => all[i])
  const paras = own?.length && own.every((p) => p) ? (own as ParaFormat[]) : all
  return paragraphValuesOf(paras, open ? (align ?? '') : undefined, sizePt)
}

/**
 * At: counts lines for Multiple and points for Exactly, so a number never
 * carries over when the kind changes: the kind the dialog opened with gets its
 * own value back, another one PowerPoint's starting value.
 */
export function lineAtFor(kind: LineSpacingRule | '', initial: ParagraphDialogValues): string {
  if (kind === initial.line) return initial.at
  return kind === 'multiple' ? '3' : kind === 'exactly' ? trimNum(initial.exactPt) : ''
}

/**
 * A typed length: EMU, null for a field left blank that opened blank (mixed),
 * NaN for an entry that cannot be read.
 */
export function lengthEntry(
  text: string,
  shown: string,
  initialEmu: number | null,
  parse: (text: string) => number | null,
): number | null {
  if (text === shown) return initialEmu
  if (!text.trim()) return initialEmu === null ? null : NaN
  return parse(text) ?? NaN
}

/** By: only counts when a special indent is picked */
export const indentEntriesValid = (
  beforeTextEmu: number | null,
  special: SpecialIndent | '',
  byEmu: number | null,
): boolean =>
  !Number.isNaN(beforeTextEmu) && (!special || special === 'none' || !Number.isNaN(byEmu))

export function paragraphDialogPatch(
  initial: ParagraphDialogValues,
  now: ParagraphDialogValues,
): ParagraphDialogPatch {
  const patch: ParagraphDialogPatch = {}
  if (now.align && now.align !== initial.align) patch.align = now.align
  for (const k of BREAK_SWITCHES) {
    const on = now[k]
    if (on !== null && on !== initial[k]) patch[k] = on
  }
  const points = (text: string) => {
    const n = numberOf(text)
    return n !== null && n >= 0 && n <= 1584 ? n : undefined
  }
  const before = points(now.before)
  if (before !== undefined && now.before !== initial.before) patch.spaceBeforePt = before
  const after = points(now.after)
  if (after !== undefined && now.after !== initial.after) patch.spaceAfterPt = after
  const lineChanged = now.line !== initial.line || now.at.trim() !== initial.at.trim()
  if (now.line === 'multiple') {
    const at = numberOf(now.at)
    if (lineChanged && at !== null && at > 0 && at <= 9.99)
      patch.lineSpacingPct = Math.round(at * 100)
  } else if (now.line === 'exactly') {
    const at = points(now.at)
    if (lineChanged && at !== undefined) patch.lineSpacingPt = at
  } else if (now.line && now.line !== initial.line) {
    patch.lineSpacingPct = LINE_PCT[now.line]
  }
  const indentChanged =
    now.beforeTextEmu !== initial.beforeTextEmu ||
    now.special !== initial.special ||
    now.byEmu !== initial.byEmu
  // all three fields are needed to place the two file values
  if (indentChanged && now.beforeTextEmu !== null && now.special) {
    const by = now.special === 'none' ? 0 : now.byEmu
    if (now.beforeTextEmu >= 0 && by !== null && by >= 0)
      Object.assign(patch, indentToFile(now.beforeTextEmu, now.special, by))
  }
  return patch
}

export function applyParagraphPatch(ctx: ActionCtx, patch: ParagraphDialogPatch): void {
  const empty = !Object.keys(patch).length
  const { align, ...rest } = patch
  if (ctx.editing || ctx.editingCell) {
    if (!restoreEditSelection() || empty) return
    if (align) styleActions.onAlign(ctx, align)
    if (Object.keys(rest).length) styleActions.onParagraphFormat(ctx, rest)
    return
  }
  if (!empty) styleActions.setParagraphsOnSelection(ctx, patch)
}

export interface ColumnsValues {
  count: number
  gapEmu: number
}

type ColumnTarget = ElementTarget & { now: ColumnsValues }

/** The text shapes Columns acts on: the one being typed in, else the selected ones and the members of a selected group. */
export function columnTargets(
  ctx: Pick<ActionCtx, 'selectedIds' | 'findNodeCtx' | 'editing'>,
): ColumnTarget[] {
  return selectionNodes(
    ctx.editing ? { ...ctx, selectedIds: [ctx.editing.sourceId] } : ctx,
    hasTextBody,
  ).map(({ node, ...target }) => {
    const columns = (node.type === 'text' || node.type === 'shape') && node.text?.columns
    return {
      ...target,
      now: columns ? { count: columns.count, gapEmu: columns.gapEmu } : { count: 1, gapEmu: 0 },
    }
  })
}

export function readColumns(ctx: ActionCtx): ColumnsValues {
  return columnTargets(ctx)[0]?.now ?? { count: 1, gapEmu: 0 }
}

async function setColumns(ctx: ActionCtx, targets: ElementTarget[], cols: Partial<ColumnsValues>) {
  if (!targets.length) return
  const r = await window.slidesApi.setTextBodyProps({
    slideIndex: ctx.current,
    sourceId: targets[0]!.sourceId,
    targets,
    props: {
      ...(cols.count !== undefined ? { numCol: cols.count } : {}),
      ...(cols.gapEmu !== undefined ? { spcCol: cols.gapEmu } : {}),
    },
  })
  if (r) ctx.applySlide(ctx.current, r)
}

/**
 * The text editor lays text out in one column, so text being typed is committed
 * and the edit closed first: the columns then show on the slide at once.
 */
export function applyColumns(getCtx: () => ActionCtx, cols: Partial<ColumnsValues>): void {
  const ctx = getCtx()
  // nothing to change: the text being typed stays open, and no undo step is made
  const targets = columnTargets(ctx)
    .filter(
      ({ now }) =>
        (cols.count !== undefined && cols.count !== now.count) ||
        (cols.gapEmu !== undefined && cols.gapEmu !== now.gapEmu && (cols.count ?? now.count) > 1),
    )
    .map(({ now: _now, ...target }) => target)
  if (!targets.length) return
  void flushActiveEdit(getCtx())
    .then(() => editCommitted(getCtx()))
    .then(() => setColumns(getCtx(), targets, cols))
}
