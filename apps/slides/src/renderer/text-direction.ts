/**
 * Text Direction and Align Text (Home): they act on the cell typed in, the cells picked or all of a
 * selected table, and otherwise on the text shapes typed in or selected.
 */
import type { TableRenderNode } from '@genoffice/pptx-render'
import type { ElementTarget, TextVert } from '../shared/ipc'
import type { ActionCtx } from './action-context'
import { afterActiveEdit, flushActiveEdit } from './active-edit'
import { getLang } from './i18n/locale'
import { hasTextBody, selectionNodes } from './selection-targets'
import { setTableCellsAnchor, targetCellRefs } from './table-actions'

export type TextAnchor = 'top' | 'middle' | 'bottom'

/** The Text Direction list, in the order the Format pane has it */
export const TEXT_DIRECTIONS = [
  ['horz', 'paneTextDirH'],
  ['eaVert', 'paneTextDirV'],
  ['vert', 'paneTextDirRot90'],
  ['vert270', 'paneTextDirRot270'],
  ['wordArtVert', 'paneTextDirStacked'],
] as const

/** The direction as the lists have it: the columns of stacked text may start on either side */
export const listedVert = (vert: TextVert | undefined): TextVert =>
  vert === 'wordArtVertRtl' ? 'wordArtVert' : (vert ?? 'horz')

/** What picking a direction writes: Stacked has its columns the way the language of the app is read */
export const writtenVert = (listed: TextVert): TextVert =>
  listed === 'wordArtVert' && /^(?:ko|ja|zh)/.test(getLang()) ? 'wordArtVertRtl' : listed

export const TEXT_ANCHORS = [
  ['top', 'paneVAlignTop'],
  ['middle', 'paneVAlignMiddle'],
  ['bottom', 'paneVAlignBottom'],
] as const

type Picked = Pick<
  ActionCtx,
  'selectedIds' | 'findNodeCtx' | 'tableSelection' | 'editing' | 'editingCell'
>

function cellTargets(ctx: Picked): { sourceId: string; cells: TableRenderNode['cells'] } | null {
  const open = ctx.editingCell
  const id = open?.sourceId ?? (ctx.selectedIds.length === 1 ? ctx.selectedIds[0]! : undefined)
  const node = id ? ctx.findNodeCtx(id)?.node : undefined
  if (node?.type !== 'table') return null
  const picked = open ? [open] : targetCellRefs(ctx)
  const isPicked = (c: { row: number; col: number }) =>
    !picked || picked.some((at) => at.row === c.row && at.col === c.col)
  return { sourceId: node.sourceId, cells: node.cells.filter(isPicked) }
}

/** The shape typed in, else each selected shape and, for a selected group, every member with text */
function shapeTargets(ctx: Picked): Array<ElementTarget & { vert: TextVert; anchor: TextAnchor }> {
  const picked = selectionNodes(
    ctx.editing ? { ...ctx, selectedIds: [ctx.editing.sourceId] } : ctx,
    hasTextBody,
  )
  return picked.flatMap(({ node, ...target }) =>
    (node.type === 'text' || node.type === 'shape') && node.text
      ? [{ ...target, vert: listedVert(node.text.vert), anchor: node.text.anchor }]
      : [],
  )
}

const common = <T>(values: T[]): T | null =>
  values.length && values.every((v) => v === values[0]) ? values[0]! : null

/** What the two menus tick: the value every target agrees on; `has` is whether there is anything to act on */
export interface TextBodyState {
  has: boolean
  vert: TextVert | null
  anchor: TextAnchor | null
}

export function readTextBody(ctx: Picked): TextBodyState {
  const at =
    cellTargets(ctx)?.cells.map((c) => ({
      vert: listedVert(c.text?.vert),
      anchor: c.text?.anchor ?? 'top',
    })) ?? shapeTargets(ctx)
  return {
    has: at.length > 0,
    vert: common(at.map((t) => t.vert)),
    anchor: common(at.map((t) => t.anchor)),
  }
}

const bare = ({ sourceId, groupId }: ElementTarget): ElementTarget => ({
  sourceId,
  ...(groupId ? { groupId } : {}),
})

/** Text shapes are changed after the edit open in them commits, and the edit goes on */
export function applyTextDirection(getCtx: () => ActionCtx, vert: TextVert): void {
  const ctx = getCtx()
  const table = cellTargets(ctx)
  if (table) {
    const cells = table.cells
      .filter((c) => listedVert(c.text?.vert) !== vert)
      .map(({ row, col }) => ({ row, col }))
    if (!cells.length) return
    void flushActiveEdit(ctx)
      .then(() =>
        window.slidesApi.setTableCellVert({
          slideIndex: ctx.current,
          sourceId: table.sourceId,
          cells,
          vert: writtenVert(vert),
        }),
      )
      .then((r) => r && getCtx().applySlide(ctx.current, r))
    return
  }
  const targets = shapeTargets(ctx)
    .filter((s) => s.vert !== vert)
    .map(bare)
  if (!targets.length) return
  afterActiveEdit(getCtx, async () => {
    const r = await window.slidesApi.setTextBodyProps({
      slideIndex: ctx.current,
      sourceId: targets[0]!.sourceId,
      targets,
      props: { vert: writtenVert(vert) },
    })
    if (r) getCtx().applySlide(ctx.current, r)
  })()
}

export function applyTextAnchor(getCtx: () => ActionCtx, anchor: TextAnchor): void {
  const ctx = getCtx()
  const table = cellTargets(ctx)
  if (table) {
    const cells = table.cells
      .filter((c) => (c.text?.anchor ?? 'top') !== anchor)
      .map(({ row, col }) => ({ row, col }))
    void flushActiveEdit(ctx).then(() =>
      setTableCellsAnchor(getCtx(), table.sourceId, cells, anchor),
    )
    return
  }
  const targets = shapeTargets(ctx).filter((s) => s.anchor !== anchor)
  if (!targets.length) return
  afterActiveEdit(getCtx, async () => {
    const r = await window.slidesApi.setTextAnchor({
      slideIndex: ctx.current,
      sourceId: targets[0]!.sourceId,
      sourceIds: targets.filter((s) => !s.groupId).map((s) => s.sourceId),
      members: targets.map(bare).filter((t): t is Required<ElementTarget> => !!t.groupId),
      anchor,
    })
    if (r) getCtx().applySlide(ctx.current, r)
  })()
}
