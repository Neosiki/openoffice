/** What becomes of the undo steps of wide edits (wide-edits.ts) when the workbook is saved. */
import {
  MOVE_RANGE_MUTATION,
  REORDER_RANGE_MUTATION,
  UNDO_WIDE_EDIT_MUTATION,
  WIDE_EDIT_MUTATION,
} from './app-constants'
import type { WideEdit, WideEditParams } from './wide-edits'

interface MutationLike {
  readonly id: string
  readonly params?: unknown
}

const editOf = (step: MutationLike): WideEditParams | null =>
  step.id === WIDE_EDIT_MUTATION || step.id === UNDO_WIDE_EDIT_MUTATION
    ? (step.params as WideEditParams)
    : null

/** Whether the step can only be undone while the file is the one it was made in. */
export const boundToSession = (step: MutationLike): boolean => {
  const edit = editOf(step)?.edit
  return edit !== undefined && !edit.complete && edit.change.kind !== 'sort'
}

/**
 * Whether the step puts cells elsewhere, a sort or a move. Univer's engine and
 * the app have formulas follow that each in its own way, so a step made with
 * the one cannot be taken back or done again with the other.
 */
export const placesCells = (step: MutationLike): boolean => {
  const kind = editOf(step)?.edit.change.kind
  return (
    kind === 'sort' ||
    kind === 'move' ||
    step.id === REORDER_RANGE_MUTATION ||
    step.id === MOVE_RANGE_MUTATION
  )
}

/**
 * Steps as they are on the other side of a save, where the change is in the
 * file and styles have other names; null: not one of these steps. `known` keeps
 * the undo and the redo of a change together.
 */
export function wideStepAfterSave<T extends MutationLike>(
  step: T,
  unitId: string,
  styles: Readonly<Record<string, unknown>>,
  known: Map<object, unknown>,
): T | null {
  const params = editOf(step)
  if (!params) return null
  const { edit } = params
  let next = known.get(edit) as WideEdit | undefined
  if (!next) {
    const styleOf = <S>(what: S): S =>
      typeof what === 'string' ? ((styles[what] as S | undefined) ?? what) : what
    const { before } = edit
    next = {
      ...edit,
      saved: true,
      ...(before?.kind === 'write' || before?.kind === 'move'
        ? { before: { styles, ...before } }
        : {}),
      ...(before?.kind === 'style'
        ? {
            before: {
              ...before,
              styles: before.styles.map((one) => ({ ...one, what: styleOf(one.what) })),
              rich: before.rich.map(([row, column, cell]) => {
                const { s, ...rest } = cell
                return [row, column, s ? { ...rest, s: styleOf(s) } : rest] as const
              }),
              columns: before.columns.map(([column, style]) => [column, styleOf(style)] as const),
            },
          }
        : {}),
    }
    known.set(edit, next)
  }
  return { ...step, params: { ...params, unitId, edit: next } }
}
