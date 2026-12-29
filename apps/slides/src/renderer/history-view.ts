/**
 * Undo and redo show what they changed, as PowerPoint for Windows does (measured): the slide the edit
 * was made on, with what was picked there when it was made. The main process keeps that with each step.
 */
import type { RenderSlide } from '@genoffice/pptx-render'
import type { DeckView } from '../shared/ipc'
import { currentAfterHistory } from '../shared/slide-selection'
import type { ActionCtx } from './action-context'
import type { TableCellSelection } from './table-selection'

type Shown = Pick<
  ActionCtx,
  | 'slide'
  | 'slides'
  | 'current'
  | 'selectedIds'
  | 'enteredGroupId'
  | 'editing'
  | 'editingCell'
  | 'tableSelection'
>

const durable = (node: { durableId?: string; sourceId: string }) => node.durableId ?? node.sourceId

/**
 * The id an object of `before` has in `after`, the same slide after an edit. Most edits leave it; one
 * that reads the slide anew (a level of a list, which other defaults come with) gives all new ones.
 */
export function idAfter(before: RenderSlide, after: RenderSlide, id: string): string {
  if (after.nodes.some((n) => n.sourceId === id)) return id
  const at = before.nodes.findIndex((n) => n.sourceId === id)
  if (at < 0) return id
  const same = after.nodes.find((n) => n.durableId && n.durableId === before.nodes[at]!.durableId)
  const there = before.nodes.length === after.nodes.length ? after.nodes[at] : undefined
  return (same ?? there)?.sourceId ?? id
}

/** What an edit made now is made on */
export function viewOf(ctx: Omit<Shown, 'slides' | 'current'>): DeckView | null {
  const { slide, enteredGroupId, editing, editingCell, tableSelection } = ctx
  if (!slide?.partPath) return null
  const ids = enteredGroupId ? [enteredGroupId] : [...ctx.selectedIds]
  const typedIn = editing?.groupId ?? editing?.sourceId ?? editingCell?.sourceId
  if (typedIn && !ids.includes(typedIn)) ids.push(typedIn)
  const cells = editingCell ? [editingCell] : tableSelection?.cells
  return {
    slide: slide.partPath,
    ids: slide.nodes.filter((n) => ids.includes(n.sourceId)).map(durable),
    ...(cells ? { cells: cells.map(({ row, col }) => ({ row, col })) } : {}),
  }
}

/** Where to go in the slides that came of an undo or redo of an edit made on `view`, from what is shown */
export function viewAfter(
  slides: readonly RenderSlide[],
  was: Pick<Shown, 'slide' | 'slides' | 'current'>,
  view: DeckView | null,
): { current: number; ids: string[]; cells: TableCellSelection | null } {
  const has = (path?: string) => slides.some((s) => s.partPath === path)
  const to = has(view?.slide) ? view?.slide : was.slide?.partPath
  const current = currentAfterHistory(slides, was.current, to)
  const shown = slides[current]
  const nodes = shown?.nodes.filter((n) => !n.decoration) ?? []
  // objects that are there again, or once more, are what changed; else it is what was picked
  const before = was.slides.find((s) => s.partPath === shown?.partPath)?.nodes.map(durable)
  const back = before ? nodes.filter((n) => !before.includes(durable(n))) : []
  const picked = back.length
    ? back
    : view && shown?.partPath === view.slide
      ? nodes.filter((n) => view.ids.includes(durable(n)))
      : []
  const table = picked.length === 1 && picked[0]!.type === 'table' ? picked[0]! : null
  const cells = view?.cells?.filter((at) =>
    table?.cells.some((c) => c.row === at.row && c.col === at.col),
  )
  return {
    current,
    ids: picked.map((n) => n.sourceId),
    cells:
      table && cells?.length
        ? { sourceId: table.sourceId, anchor: cells[0]!, focus: cells[cells.length - 1]!, cells }
        : null,
  }
}
