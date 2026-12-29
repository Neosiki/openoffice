/**
 * Element/style actions extracted from App.tsx: fonts, paragraph
 * format, fill/stroke, background, theme, table style, and chart edits.
 * Functions read the latest App state through ActionCtx.
 */
import type {
  ParaFormat,
  RenderSlide,
  RenderTextLayout,
  ShapeRenderNode,
} from '@genoffice/pptx-render'
import { mergeSlideUpdate } from '../shared/slide-update'
import type {
  EditBackgroundOp,
  EditChartOp,
  EditStrokeOp,
  FillSpec,
  SetElementFontOp,
  SetElementParagraphFormatOp,
} from '../shared/ipc'
import type { FontSizeStep } from '@genoffice/pptx-ops/font-size'
import type { ThemeColorPick } from '@genoffice/ui'
import type { ActionCtx } from './action-context'
import type { ThemeScheme } from './theme-schemes'
import { FIT_WIDTH } from './app-constants'
import {
  applySelectionAlign,
  applySelectionCase,
  applySelectionFontFamily,
  applySelectionHighlight,
  applySelectionLetterSpacing,
  applySelectionParagraphFormat,
  formatAtCaret,
  moveSelectionLevel,
  resizeSelectionFont,
  returnToText,
  setSelectionFontSizePt,
  toggleFormat,
} from './TextEditOverlay'
import type { FormatCmd } from './components/Ribbon'
import type { SlideThemePreset } from './themes'
import { t } from './i18n/locale'
import { batched } from './history-batch'
import { rememberRepeat } from './repeat-action'
import { caseChangedParagraphs, changeCase, type CaseMode } from './text-case'
import { pickedText, runsOf } from './picked-text'
import { fontTargets } from './selection-targets'
import { pickedSmartArtNode } from './smartart-design'
import { facesOf } from './system-fonts'
import * as tableActions from './table-actions'

export function onFormat(cmd: FormatCmd): void {
  rememberRepeat(() => onFormat(cmd))
  if (cmd === 'fontSizeUp' || cmd === 'fontSizeDown')
    formatAtCaret(() => resizeSelectionFont(cmd === 'fontSizeUp' ? 1 : -1))
  else toggleFormat(cmd)
}

// While editing, each of these changes the text that is selected, the word the caret is in or what is
// typed next; otherwise all the text of what is picked: the cells picked in a table, the selected
// objects, the members of groups
export function onFontFamily(ctx: ActionCtx, family: string): void {
  rememberRepeat((c) => onFontFamily(c, family))
  if (ctx.editing || ctx.editingCell) return formatAtCaret(() => applySelectionFontFamily(family))
  const { latinFont, eaFont, csFont } = facesOf(family)
  setFontOnSelection(ctx, {
    latinFontFamily: latinFont,
    eaFontFamily: eaFont,
    csFontFamily: csFont,
  })
}

export function onFontSize(ctx: ActionCtx, pt: number): void {
  rememberRepeat((c) => onFontSize(c, pt))
  if (ctx.editing || ctx.editingCell) formatAtCaret(() => setSelectionFontSizePt(pt))
  else setFontOnSelection(ctx, { fontSizePt: pt })
}

// Grow/shrink relative to each run's own size, so a mixed-size shape keeps its contrast
export function onFontSizeStep(ctx: ActionCtx, step: FontSizeStep): void {
  rememberRepeat((c) => onFontSizeStep(c, step))
  if (ctx.editing || ctx.editingCell) formatAtCaret(() => resizeSelectionFont(step.dir, step.mode))
  else setFontOnSelection(ctx, { fontSizeStep: step })
}

/** Ribbon Grow/Shrink: the caret selection while editing, every run of the selected boxes otherwise (like ⇧⌘> / ⇧⌘<) */
export function onGrowShrinkFont(ctx: ActionCtx, cmd: 'fontSizeUp' | 'fontSizeDown'): void {
  onFontSizeStep(ctx, { dir: cmd === 'fontSizeUp' ? 1 : -1, mode: 'ladder' })
}

export function onAlign(ctx: ActionCtx, align: ParaAlign): void {
  rememberRepeat((c) => onAlign(c, align))
  if (ctx.editing || ctx.editingCell) {
    returnToText()
    applySelectionAlign(align)
  } else setParagraphsOnSelection(ctx, { align })
}

// Toggling B/I/U/strikethrough on selected table cells or elements without editing: if all runs have it on, turn off, else turn all on
export function onTextToggle(
  ctx: ActionCtx,
  kind: 'bold' | 'italic' | 'underline' | 'strike',
): void {
  rememberRepeat((c) => onTextToggle(c, kind))
  const runs = runsOf(pickedText(ctx))
  setFontOnSelection(ctx, { [kind]: !(runs.length > 0 && runs.every((r) => !!r[kind])) })
}

/** Superscript / Subscript of the picked text: at PowerPoint's offsets, and off again when all of it stands there */
export function onScript(ctx: ActionCtx, kind: 'superscript' | 'subscript'): void {
  rememberRepeat((c) => onScript(c, kind))
  const dir = kind === 'superscript' ? 1 : -1
  const runs = runsOf(pickedText(ctx))
  const allOn = runs.length > 0 && runs.every((r) => Math.sign(r.baselinePct ?? 0) === dir)
  setFontOnSelection(ctx, { baselinePct: allOn ? 0 : dir > 0 ? 30 : -25 })
}

// Change font color directly on selected table cells or elements (editing mode goes through execCommand on the selection)
export function onElementTextColor(ctx: ActionCtx, hex: string, theme?: ThemeColorPick): void {
  rememberRepeat((c) => onElementTextColor(c, hex, theme))
  setFontOnSelection(ctx, theme ? { colorScheme: theme } : { color: hex })
}

/** 'dist': Distributed, justified to the last line too */
export type ParaAlign = ParaFormat['align']

export interface ParagraphFormatPatch {
  bullet?: 'char' | 'number' | 'blip' | 'none'
  bulletChar?: string
  bulletFont?: string
  numType?: string
  startAt?: number
  bulletImage?: { base64: string; ext: string }
  bulletHangEmu?: number
  bulletSizePct?: number
  bulletColor?: string
  lineSpacingPct?: number
  lineSpacingPt?: number
  marLEmu?: number
  indentEmu?: number
  spaceBeforePt?: number
  spaceAfterPt?: number
  rtl?: boolean
  eaLnBrk?: boolean
  latinLnBrk?: boolean
  hangingPunct?: boolean
  indentDelta?: 1 | -1
}

/** Patch keys the editing-mode selection path can express; anything else stays element-level */
const SELECTION_PATCH_KEYS = new Set([
  'indentDelta',
  'marLEmu',
  'indentEmu',
  'lineSpacingPt',
  'eaLnBrk',
  'latinLnBrk',
  'hangingPunct',
  'bullet',
  'bulletChar',
  'bulletFont',
  'numType',
  'startAt',
  'bulletImage',
  'lineSpacingPct',
  'spaceBeforePt',
  'spaceAfterPt',
  'rtl',
])

/** Text highlight (#RRGGBB, null = none): the selection while editing, every run of the selected boxes otherwise */
export function onHighlight(ctx: ActionCtx, hex: string | null): void {
  rememberRepeat((c) => onHighlight(c, hex))
  if (ctx.editing || ctx.editingCell) formatAtCaret(() => applySelectionHighlight(hex))
  else setFontOnSelection(ctx, { highlight: hex })
}

/** Character spacing in points (0 = normal), selection or whole boxes like onHighlight */
export function onLetterSpacing(ctx: ActionCtx, pt: number): void {
  rememberRepeat((c) => onLetterSpacing(c, pt))
  if (ctx.editing || ctx.editingCell) formatAtCaret(() => applySelectionLetterSpacing(pt))
  else setFontOnSelection(ctx, { letterSpacingPt: pt })
}

type FontChange = Omit<
  SetElementFontOp,
  'slideIndex' | 'sourceIds' | 'members' | 'cells' | 'groupId'
>

/** One change of the font of everything picked: the cells of a table, the boxes, the members of groups. */
export function setFontOnSelection(ctx: ActionCtx, font: FontChange): void {
  if (!ctx.selectedIds.length) return
  void window.slidesApi
    .setElementFont({ slideIndex: ctx.current, ...textTargets(ctx), ...font })
    .then((r) => r && ctx.applySlide(ctx.current, r))
}

/** What a font or paragraph change of the selection is for */
function textTargets(ctx: ActionCtx) {
  const groupId = ctx.groupIdOf(ctx.selectedIds[0]!)
  const cells = tableActions.targetCellRefs(ctx)
  return { ...fontTargets(ctx), ...(groupId ? { groupId } : {}), ...(cells ? { cells } : {}) }
}

/**
 * Change Case: the selection while editing, selected table cells, or every run of the selected text boxes otherwise.
 * Each box's runs keep their formatting (the paragraphs go back with srcPara/srcRun only).
 */
export function onChangeCase(ctx: ActionCtx, mode: CaseMode): void {
  rememberRepeat((c) => onChangeCase(c, mode))
  if (ctx.editing || ctx.editingCell) {
    formatAtCaret(() => applySelectionCase((text) => changeCase(text, mode)))
    return
  }
  if (ctx.tableSelection && ctx.tableSelection.cells.length > 0) {
    void tableActions.applyPatchToTableCells(
      ctx,
      ctx.tableSelection.sourceId,
      ctx.tableSelection.cells,
      { caseMode: mode },
    )
    return
  }
  const slideIndex = ctx.current
  const targets = ctx.selectedIds.flatMap((id) => {
    const found = ctx.findNodeCtx(id)
    const node = found?.node
    if (!node || (node.type !== 'shape' && node.type !== 'text') || node.line) return []
    const paragraphs = caseChangedParagraphs(node as ShapeRenderNode, mode)
    return paragraphs ? [{ id, paragraphs, groupId: found.groupId }] : []
  })
  if (!targets.length) return
  void batched(async () => {
    let last: RenderSlide | null = null
    for (const tg of targets) {
      last =
        (await window.slidesApi.editText({
          slideIndex,
          sourceId: tg.id,
          paragraphs: tg.paragraphs,
          ...(tg.groupId ? { groupId: tg.groupId } : {}),
        })) ?? last
    }
    return last
  }).then((r) => {
    if (r) {
      ctx.applySlide(slideIndex, r)
      ctx.setDirty(true)
    }
  })
}

// While editing, bullets/numbering/line spacing/paragraph spacing apply to the paragraphs covered
// by the caret/selection (PowerPoint semantics, committed with the edit); with an element selected
// they apply element-wide. Clicking the same bullet kind again = turn off (toggle semantics);
// editing mode judges by the paragraph div's marks, element mode by the render tree's bullet glyphs
export function onParagraphFormat(ctx: ActionCtx, patch: ParagraphFormatPatch): void {
  rememberRepeat((c) => onParagraphFormat(c, patch))
  // Both shape and table-cell editing round-trip per-paragraph marks through setText / setTableCell
  const selectable =
    (ctx.editing != null || ctx.editingCell != null) &&
    Object.keys(patch).every((k) => SELECTION_PATCH_KEYS.has(k))
  if (selectable) {
    returnToText()
    if (
      patch.indentDelta
        ? moveSelectionLevel(patch.indentDelta)
        : applySelectionParagraphFormat(patch)
    )
      return
  }
  // Clicking the bullet the text already has takes it off; picking a glyph, a scheme or a picture always applies
  if (
    patch.bullet &&
    patch.bullet !== 'none' &&
    !patch.bulletChar &&
    !patch.numType &&
    !patch.bulletImage &&
    bulletKindOf(pickedText(ctx)) === patch.bullet
  )
    patch = { ...patch, bullet: 'none' }
  setParagraphsOnSelection(ctx, patch)
}

/** The kind of bullet the first list item of the text has, if it has one */
function bulletKindOf(text: RenderTextLayout[]): 'number' | 'blip' | 'char' | null {
  const bullet = text
    .flatMap((t) => t.lines)
    .flatMap((l) => l.runs)
    .find((r) => r.isBullet)
  return !bullet ? null : bullet.numType ? 'number' : bullet.image ? 'blip' : 'char'
}

type ParagraphChange = Omit<
  SetElementParagraphFormatOp,
  'slideIndex' | 'sourceIds' | 'members' | 'cells' | 'groupId'
>

/** One change of the paragraphs of everything picked: the counterpart of setFontOnSelection. */
export function setParagraphsOnSelection(ctx: ActionCtx, change: ParagraphChange): void {
  if (!ctx.selectedIds.length) return
  void window.slidesApi
    .setElementParagraphFormat({ slideIndex: ctx.current, ...textTargets(ctx), ...change })
    .then((r) => r && ctx.applySlide(ctx.current, r))
}

/** Replace Fonts…: one font of the deck swapped for another, everywhere. Whether it changed anything. */
export async function replaceFont(ctx: ActionCtx, from: string, to: string): Promise<boolean> {
  const r = await window.slidesApi.replaceFont({ from, to, fitWidthPx: FIT_WIDTH })
  if (!r || 'error' in r) {
    if (r) ctx.setStatus(r.error)
    return false
  }
  ctx.setSlides(r)
  ctx.setSelectedIds([])
  ctx.setEditing(null)
  ctx.setDirty(true)
  ctx.setStatus(t('ribbonReplaceFontDone', { from, to }))
  return true
}

export async function onFill(ctx: ActionCtx, sourceId: string, fill: FillSpec): Promise<void> {
  rememberRepeat((c) =>
    batched(async () => {
      for (const id of c.selectedIds) await onFill(c, id, fill)
    }),
  )
  const groupId = ctx.groupIdOf(sourceId)
  const updated = await window.slidesApi.editFill({
    slideIndex: ctx.current,
    sourceId,
    fill,
    ...(groupId ? { groupId } : {}),
    ...pickedSmartArtNode(ctx, [sourceId]),
  })
  if (updated) ctx.applySlide(ctx.current, updated)
}

export async function onStroke(
  ctx: ActionCtx,
  sourceId: string,
  stroke: EditStrokeOp['stroke'],
): Promise<void> {
  rememberRepeat((c) =>
    batched(async () => {
      for (const id of c.selectedIds) await onStroke(c, id, stroke)
    }),
  )
  const groupId = ctx.groupIdOf(sourceId)
  const updated = await window.slidesApi.editStroke({
    slideIndex: ctx.current,
    sourceId,
    stroke,
    ...(groupId ? { groupId } : {}),
    ...pickedSmartArtNode(ctx, [sourceId]),
  })
  if (updated) ctx.applySlide(ctx.current, updated)
}

/** Omit that distributes over union members (plain Omit collapses the EditBackgroundOp union). */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

export async function onBackground(
  ctx: ActionCtx,
  op: DistributiveOmit<EditBackgroundOp, 'fitWidthPx'>,
): Promise<void> {
  if (!ctx.slide) return
  const r = await window.slidesApi.editBackground({
    ...op,
    fitWidthPx: FIT_WIDTH,
  } as EditBackgroundOp)
  if (r) {
    ctx.setSlides((current) => mergeSlideUpdate(current, r))
    ctx.setDirty(true)
    ctx.setStatus(op.slideIndex === -1 ? t('appStatusBgAppliedAll') : '')
  }
}

/** Design > Colors: the deck in other theme colors; what was given a color of its own keeps it */
export async function applyThemeColors(ctx: ActionCtx, scheme: ThemeScheme): Promise<void> {
  const r =
    ctx.slide && (await window.slidesApi.setThemeColors({ ...scheme, fitWidthPx: FIT_WIDTH }))
  if (!r) return
  ctx.setSlides(r)
  ctx.setSelectedIds([])
  ctx.setEditing(null)
  ctx.setDirty(true)
}

// Apply theme: main process rewrites theme*.xml + per-page backgrounds then reparses, sending back the whole RenderSlide set.
// All element ids change (save→reopen); selection/edit state is cleared too.
export async function applyThemePreset(ctx: ActionCtx, preset: SlideThemePreset): Promise<void> {
  if (!ctx.slide) return
  const r = await window.slidesApi.applyTheme({
    name: preset.name,
    colors: preset.colors,
    ...(preset.majorFont ? { majorFont: preset.majorFont } : {}),
    ...(preset.minorFont ? { minorFont: preset.minorFont } : {}),
    fitWidthPx: FIT_WIDTH,
  })
  if (r && !Array.isArray(r)) {
    ctx.setStatus(t('appStatusThemeApplyFailed', { error: r.error }))
    return
  }
  if (r) {
    ctx.setSlides(r)
    ctx.setSelectedIds([])
    ctx.setEditing(null)
    ctx.setDirty(true)
    ctx.setStatus(t('appStatusThemeApplied', { name: preset.name }))
  }
}

/** Chart edit operations (delegated to IPC) */
export async function onEditChart(
  ctx: ActionCtx,
  op: Omit<EditChartOp, 'slideIndex' | 'sourceId'>,
): Promise<string | null> {
  if (!ctx.selectedNode || ctx.selectedNode.type !== 'chart') return null
  const groupId = ctx.groupIdOf(ctx.selectedNode.sourceId)
  const result = await window.slidesApi.editChart({
    ...op,
    slideIndex: ctx.current,
    sourceId: ctx.selectedNode.sourceId,
    ...(groupId ? { groupId } : {}),
  })
  if (!result) return null
  ctx.applySlide(ctx.current, result.slide)
  // Element ids change after reparse: re-select so the "Chart Design" tab doesn't jump away;
  // a chart in a group stays the selected member of it
  if (result.groupId) ctx.setEnteredGroupId(result.groupId)
  if (result.sourceId) ctx.setSelectedIds([result.sourceId])
  return result.sourceId
}

/** Open the chart data edit dialog */
export async function openChartDataDialog(ctx: ActionCtx): Promise<void> {
  if (!ctx.selectedNode || ctx.selectedNode.type !== 'chart') return
  const { sourceId } = ctx.selectedNode
  const data = await window.slidesApi.getChartData(ctx.current, sourceId, ctx.groupIdOf(sourceId))
  if (data) {
    ctx.setChartDataDialogInit(data)
    ctx.setChartDataDialogOpen(true)
  }
}
