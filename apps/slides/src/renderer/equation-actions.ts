/** Insert ▸ Equation: a real equation (Office Math) from LaTeX, in a box of its own or in the text being typed. */
import type { ActionCtx } from './action-context'
import { caretOffset, editCommitted, flushActiveEdit, restoreCaret } from './active-edit'
import { FIT_WIDTH } from './app-constants'
import { t } from './i18n/locale'
import { equationInsertFrame } from './insert-defaults'
import { placeEquationAtCaret, retypeEquation } from './TextEditOverlay'

/** Where an equation goes when it is not a box of its own: the text that was open, at its caret or over one of its equations. */
export interface EquationTarget {
  sourceId: string
  /** characters before the caret when the text was last open */
  caret?: number
  /** the equation being changed, by paragraph and run */
  replace?: { para: number; run: number }
  /** the text is this cell of the table `sourceId` */
  cell?: { row: number; col: number }
}

/** The text that is open for typing, as the place a new equation would go; undefined when none is. */
export function equationTargetNow(ctx: ActionCtx): EquationTarget | undefined {
  const { editing, editingCell } = ctx
  if (editingCell) {
    const { sourceId, row, col } = editingCell
    return { sourceId, cell: { row, col }, caret: caretOffset() }
  }
  return editing ? { sourceId: editing.sourceId, caret: caretOffset() } : undefined
}

/** The equation double-clicked in the open text, with its LaTeX: null for one this app can only show. */
export async function equationAt(
  ctx: ActionCtx,
  para: number,
  run: number,
): Promise<{ target: EquationTarget; latex: string | null } | null> {
  const { editing, editingCell } = ctx
  const sourceId = editingCell?.sourceId ?? editing?.sourceId
  if (!sourceId) return null
  const cell = editingCell && { row: editingCell.row, col: editingCell.col }
  const groupId = cell ? undefined : ctx.groupIdOf(sourceId)
  const latex = await window.slidesApi.equationLatex({
    slideIndex: ctx.current,
    sourceId,
    para,
    run,
    ...(cell ? { cell } : {}),
    ...(groupId ? { groupId } : {}),
  })
  return { target: { sourceId, replace: { para, run }, ...(cell ? { cell } : {}) }, latex }
}

/** The text editor once it has mounted, filled and taken focus; null if it never does. */
async function openedEditor(): Promise<HTMLElement | null> {
  for (let i = 0; i < 40; i++) {
    const root = document.querySelector<HTMLElement>('.slide-text-editor')
    if (root?.childElementCount && document.activeElement === root) return root
    await new Promise((r) => setTimeout(r, 25))
  }
  return null
}

/**
 * With text open the equation goes into that text (PowerPoint puts it at the caret); otherwise into a
 * text box of its own, centred on the slide and sized to the equation. `getCtx`: committing the text
 * redraws the slide, and what follows needs the new one.
 */
export async function insertEquation(
  getCtx: () => ActionCtx,
  latex: string,
  target?: EquationTarget,
): Promise<void> {
  const ctx = getCtx()
  const { slide, current } = ctx
  if (!slide) return
  if (target && ctx.findNodeCtx(target.sourceId)) {
    await flushActiveEdit(ctx)
    await editCommitted(getCtx())
    if (target.cell) getCtx().setEditingCell({ sourceId: target.sourceId, ...target.cell })
    else getCtx().startEdit(target.sourceId)
    const root = await openedEditor()
    if (root && target.caret !== undefined) await restoreCaret(target.caret)
    const placed =
      !!root &&
      (target.replace
        ? retypeEquation(root, target.replace.para, target.replace.run, latex)
        : placeEquationAtCaret(root, latex))
    await flushActiveEdit(getCtx())
    await editCommitted(getCtx())
    if (placed) getCtx().setStatus(t('appStatusEquationInserted'))
    if (placed || target.replace) return
  }
  const frame = equationInsertFrame(slide)
  const r = await window.slidesApi.insertEquation({
    slideIndex: current,
    latex,
    xPx: frame.x,
    yPx: frame.y,
    wPx: frame.w,
    hPx: frame.h,
    fitWidthPx: FIT_WIDTH,
  })
  if (!r) return
  getCtx().applySlide(current, r.slide)
  getCtx().setSelectedIds([r.sourceId])
  getCtx().setDirty(true)
  getCtx().setStatus(t('appStatusEquationInserted'))
}
