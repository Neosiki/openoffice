import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RenderNode, RenderSlide } from '@genoffice/pptx-render'
import type { ActionCtx } from '../src/renderer/action-context'
import { nudge, nudgeOf, nudgedItems, type Nudge } from '../src/renderer/nudge'

const PX = 4 / 3
/** a node by its box in points, on a slide of 960 x 540 pt */
const node = (sourceId: string, box: number[], more: object = {}, rotationDeg = 0): RenderNode => {
  const [x, y, w, h] = box.map((v) => v * PX)
  return { sourceId, type: 'shape', box: { x, y, w, h, rotationDeg }, ...more } as never
}
const slideOf = (...nodes: RenderNode[]) =>
  ({ nodes, widthPx: 1280, heightPx: 720 }) as unknown as RenderSlide

const move = (axis: 'x' | 'y', dir: 1 | -1): Nudge => ({ axis, dir, size: false, fine: false })
const size = (axis: 'x' | 'y', dir: 1 | -1, fine = false): Nudge => ({
  axis,
  dir,
  size: true,
  fine,
})
/** the boxes in points after the press */
const after = (slide: RenderSlide, n: Nudge, gridPt: number | null, times = 1) =>
  nudgedItems(
    slide,
    slide.nodes.map((x) => x.sourceId),
    n,
    { gridStep: gridPt && gridPt * PX, pixel: 0.5, times },
  ).map((i) => [i.xPx, i.yPx, i.wPx, i.hPx].map((v) => Math.round((v / PX) * 1000) / 1000))

// Every number in points is what PowerPoint for Windows gave for the same press
describe('arrow keys on the grid', () => {
  const at = (x: number, y = 60.7) => slideOf(node('a', [x, y, 120, 80]))

  it('takes the leading edge to the next line, and from there one spacing at a time', () => {
    expect(after(at(100.3), move('x', 1), 6)[0]![0]).toBe(102)
    expect(after(at(102), move('x', 1), 6)[0]![0]).toBe(108)
    expect(after(at(114), move('x', -1), 6)[0]![0]).toBe(108)
    expect(after(at(102), move('y', 1), 6)[0]![1]).toBe(64)
    expect(after(at(102, 70), move('y', -1), 6)[0]![1]).toBe(66)
  })

  it('counts the lines from the center of the slide', () => {
    const cm = 14.1732177734375
    expect(after(at(100.3), move('x', 1), cm)[0]![0]).toBeCloseTo(104.882, 2)
    expect(after(at(133.228), move('x', -1), cm)[0]![0]).toBeCloseTo(125.669, 2)
    expect(after(at(102), move('y', 1), cm)[0]![1]).toBeCloseTo(62.441, 2)
  })

  it('goes by the outline of a turned object and by the whole of a selection', () => {
    const turned = slideOf(node('a', [88.129, 52.729, 145.2, 96.8], {}, 30))
    expect(after(turned, move('x', 1), 6)[0]![0]).toBeCloseTo(92.327, 2)
    expect(after(turned, move('y', 1), 6)[0]![1]).toBeCloseTo(53.384, 2)
    const two = slideOf(
      node('a', [100.3, 60.7, 175.692, 117.128]),
      node('b', [300.9, 200.2, 50, 40]),
    )
    expect(after(two, move('x', 1), 6).map(([x]) => x)).toEqual([103.4, 304])
  })

  it('is one pixel of the screen off the grid, and always with Ctrl', () => {
    expect(after(at(100.3), move('x', 1), null)[0]![0]).toBe(100.3 + 0.375)
    expect(after(at(100.3), { ...move('x', -1), fine: true }, 6)[0]![0]).toBe(100.3 - 0.375)
  })

  it('makes up for presses that came in the meantime', () => {
    expect(after(at(100.3), move('x', 1), 6, 3)[0]![0]).toBe(114)
    expect(after(at(100.3), move('x', 1), null, 4)[0]![0]).toBe(101.8)
  })
})

describe('arrow keys with Shift', () => {
  const box = [102.429, 66.429, 120, 80]
  const one = (more = {}, turn = 0) => slideOf(node('a', box, more, turn))

  it('grows a tenth about the center along its axis and takes it back', () => {
    expect(after(one(), size('x', 1), 6)[0]).toEqual([96.429, 66.429, 132, 80])
    expect(after(one(), size('y', -1), 6)[0]).toEqual([102.429, 62.429, 120, 88])
    const grown = slideOf(node('a', [96.429, 66.429, 132, 80]))
    expect(after(grown, size('x', -1), 6)[0]).toEqual(box)
  })

  it('is a hundredth with Ctrl, and the axis of the object when it is turned', () => {
    expect(after(one(), size('x', 1, true), 6)[0]).toEqual([101.829, 66.429, 121.2, 80])
    expect(after(one({}, 90), size('x', 1), 6)[0]).toEqual([96.429, 66.429, 132, 80])
  })

  it('grows a picture that keeps its proportions both ways', () => {
    const locked = one({ type: 'picture', aspectLocked: true })
    expect(after(locked, size('x', 1), 6)[0]).toEqual([96.429, 62.429, 132, 88])
  })
})

it('moves a member of a turned group the way of the key', () => {
  const child = node('m', [10, 10, 20, 20])
  const group = node('g', [100, 100, 200, 200], { type: 'group', children: [child] }, 90)
  const [m] = nudgedItems(slideOf(group), ['m'], move('x', 1), { gridStep: null, pixel: 4 })
  expect(m).toMatchObject({ sourceId: 'm', groupId: 'g' })
  expect(m!.xPx).toBeCloseTo(child.box.x)
  expect(m!.yPx).toBeCloseTo(child.box.y - 4)
})

it('reads the key: Shift sizes, the command key is the fine step', () => {
  const press = (key: string, shiftKey = false) => new KeyboardEvent('keydown', { key, shiftKey })
  expect(nudgeOf(press('ArrowUp', true), false)).toEqual(size('y', -1))
  expect(nudgeOf(press('ArrowLeft'), true)).toEqual({ ...move('x', -1), fine: true })
  expect(nudgeOf(press('a'), false)).toBeNull()
})

describe('pressing', () => {
  const editTransformMulti = vi.fn()
  const applySlide = vi.fn()
  beforeEach(() => {
    editTransformMulti.mockReset()
    applySlide.mockReset()
    Object.assign(window, { slidesApi: { editTransformMulti } })
  })
  const ctx = (ids = ['a']) =>
    ({
      slide: slideOf(node('a', [0, 0, 60, 60])),
      selectedIds: ids,
      current: 2,
      zoom: 2,
      view: { gridStep: null },
      applySlide,
    }) as unknown as ActionCtx

  it('loses none of the presses of a key held down while the deck is busy', async () => {
    let done = (_: unknown) => {}
    editTransformMulti.mockImplementationOnce(() => new Promise((r) => (done = r)))
    const moved = slideOf(node('a', [0.375, 0, 60, 60]))
    editTransformMulti.mockResolvedValueOnce(moved)
    const first = nudge(ctx(), move('x', 1))
    await nudge(ctx(), move('x', 1))
    await nudge(ctx(), move('x', 1))
    expect(editTransformMulti).toHaveBeenCalledTimes(1)
    done(moved)
    await first
    expect(editTransformMulti.mock.calls.map(([op]) => op.items[0].xPx)).toEqual([0.5, 1.5])
    expect(editTransformMulti.mock.calls[0]![0]).toMatchObject({ slideIndex: 2, resized: false })
    expect(applySlide).toHaveBeenCalledTimes(2)
  })

  it('goes on from where the last press left it, drawn or not', async () => {
    editTransformMulti.mockResolvedValue(slideOf(node('a', [3, 0, 60, 60])))
    const was = ctx()
    await nudge(was, move('x', 1))
    await nudge(was, move('y', 1))
    expect(editTransformMulti.mock.calls[1]![0].items[0]).toMatchObject({ xPx: 4, yPx: 0.5 })
  })

  it('leaves out what is no longer on the slide, and does nothing without the rest', async () => {
    editTransformMulti.mockResolvedValue(null)
    await nudge(ctx(['a', 'gone']), size('x', 1))
    expect(editTransformMulti.mock.calls[0]![0].items).toHaveLength(1)
    await nudge(ctx(['gone']), size('x', 1))
    expect(editTransformMulti).toHaveBeenCalledTimes(1)
  })
})
