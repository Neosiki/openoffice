/**
 * What the arrow keys do to the objects selected, as measured on PowerPoint for Windows. They move by
 * one pixel of the screen or, while objects snap to the grid, until the edge that leads is on the next
 * grid line; Ctrl is always the one pixel. With Shift they make the objects a tenth larger about their
 * centers along the axis of the key, right and up, and undo that left and down; with Ctrl as well, a
 * hundredth. An object that keeps its proportions grows both ways.
 */
import type { RenderNode, RenderSlide } from '@genoffice/pptx-render'
import type { EditTransformMultiOp } from '../shared/ipc'
import type { ActionCtx } from './action-context'
import { FIT_WIDTH } from './app-constants'
import { moveBack } from './crop-frame'
import { findOnSlide, groupsMatrix, memberCorners, type Member } from './group-members'
import { toNextLine } from './snap-grid'

export interface Nudge {
  axis: 'x' | 'y'
  dir: 1 | -1
  size: boolean
  fine: boolean
}

const ARROWS: Record<string, Pick<Nudge, 'axis' | 'dir'> | undefined> = {
  ArrowLeft: { axis: 'x', dir: -1 },
  ArrowRight: { axis: 'x', dir: 1 },
  ArrowUp: { axis: 'y', dir: -1 },
  ArrowDown: { axis: 'y', dir: 1 },
}

export function nudgeOf(e: KeyboardEvent, command: boolean): Nudge | null {
  const arrow = ARROWS[e.key]
  return arrow ? { ...arrow, size: e.shiftKey, fine: command } : null
}

type Item = EditTransformMultiOp['items'][number]

function resized({ node }: Member, n: Nudge, times: number): Omit<Item, 'sourceId' | 'groupId'> {
  const { box } = node
  // up makes taller, though it is where y falls
  const grow = n.axis === 'x' ? n.dir > 0 : n.dir < 0
  const k = (n.fine ? 1.01 : 1.1) ** (grow ? times : -times)
  const both = !!node.aspectLocked
  const w = n.axis === 'x' || both ? box.w * k : box.w
  const h = n.axis === 'y' || both ? box.h * k : box.h
  return {
    xPx: box.x + (box.w - w) / 2,
    yPx: box.y + (box.h - h) / 2,
    wPx: w,
    hPx: h,
    rotationDeg: box.rotationDeg,
  }
}

/** The boxes after `times` presses; empty when nothing selected can go anywhere */
export function nudgedItems(
  slide: Pick<RenderSlide, 'nodes' | 'widthPx' | 'heightPx'>,
  ids: readonly string[],
  n: Nudge,
  { gridStep, pixel, times = 1 }: { gridStep: number | null; pixel: number; times?: number },
): Item[] {
  // what is locked stays, and does not hold the others
  const picked = ids
    .map((id) => findOnSlide(slide.nodes, id))
    .filter((m): m is Member => !!m && !m.node.locked)
  if (!picked.length) return []
  const item = (m: Member, box: Omit<Item, 'sourceId' | 'groupId'>): Item => ({
    sourceId: m.node.sourceId,
    ...(m.groups.length ? { groupId: m.groups[0]!.sourceId } : {}),
    ...box,
  })
  if (n.size) return picked.map((m) => item(m, resized(m, n, times)))

  let by = n.dir * pixel * times
  if (gridStep && !n.fine) {
    // what is selected moves as one, by the edge of the whole of it
    const along = picked.flatMap(memberCorners).map(([x, y]) => (n.axis === 'x' ? x : y))
    const len = n.axis === 'x' ? slide.widthPx : slide.heightPx
    by = toNextLine(Math.min(...along), Math.max(...along), n.dir, gridStep, len)
    by += n.dir * gridStep * (times - 1)
  }
  return picked.map((m) => {
    const [dx, dy] = moveBack(
      groupsMatrix(m.groups),
      n.axis === 'x' ? by : 0,
      n.axis === 'y' ? by : 0,
    )
    const { box } = m.node as RenderNode
    return item(m, {
      xPx: box.x + dx,
      yPx: box.y + dy,
      wPx: box.w,
      hPx: box.h,
      rotationDeg: box.rotationDeg,
    })
  })
}

/** Presses that came while the one before was still on its way: they go together, none is lost */
let waiting: { key: string; times: number } | null = null
/** What a slide became, for a press that comes before the window has drawn it */
const movedOn = new WeakMap<RenderSlide, RenderSlide>()

export async function nudge(ctx: ActionCtx, n: Nudge): Promise<void> {
  const key = [n.axis, n.dir, n.size, n.fine, ctx.current, ...ctx.selectedIds].join(' ')
  if (waiting?.key === key) {
    waiting.times++
    return
  }
  const run = (waiting = { key, times: 1 })
  try {
    let { slide } = ctx
    for (let next = slide; next; next = movedOn.get(next)) slide = next
    while (slide && run.times) {
      const { times } = run
      run.times = 0
      const items = nudgedItems(slide, ctx.selectedIds, n, {
        gridStep: ctx.view.gridStep,
        pixel: 1 / ((ctx.zoom || 1) * (window.devicePixelRatio || 1)),
        times,
      })
      if (!items.length) return
      const updated = await window.slidesApi.editTransformMulti({
        slideIndex: ctx.current,
        fitWidthPx: FIT_WIDTH,
        items,
        nudge: `${n.axis}${n.dir}${n.size}${n.fine}`,
        resized: n.size,
      })
      if (!updated) return
      ctx.applySlide(ctx.current, updated)
      movedOn.set(slide, updated)
      slide = updated
    }
  } finally {
    if (waiting === run) waiting = null
  }
}
