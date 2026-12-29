// What a drag of the table pen or the eraser means, and what it shows before it is let go.
import { describe, expect, it } from 'vitest'
import type { RenderSlide, TableRenderNode } from '@genoffice/pptx-render'
import { gestureLines, tableGesture, type TableTool } from '../src/renderer/table-draw'
import { makeTable } from './helpers/table'

const slideOf = (...nodes: TableRenderNode[]) =>
  ({ nodes, widthPx: 960, heightPx: 540, scale: 1 }) as unknown as RenderSlide
/** from and to in the table of 3 × 3 cells of 100 × 40 px, which stands at (50, 60) */
function drag(
  [x1, y1]: [number, number],
  [x2, y2]: [number, number],
  tool: TableTool = 'pen',
  table = makeTable(3, 3),
) {
  const at = (x: number, y: number) => ({ x: x + table.box.x, y: y + table.box.y })
  const gesture = tableGesture(slideOf(table), tool, at(x1, y1), at(x2, y2), 1)
  return {
    gesture,
    lines: gesture ? gestureLines(gesture, tool, 1).map((l) => [l.x1, l.y1, l.x2, l.y2]) : [],
  }
}

describe('the table pen', () => {
  it('goes down or across from where it began, however shaky the hand', () => {
    expect(drag([30, 3], [38, 36])).toMatchObject({
      gesture: { kind: 'line', axis: 'cols', at: 30, from: 3, to: 36 },
      lines: [[30, 0, 30, 40]],
    })
    expect(drag([10, 20], [190, 32])).toMatchObject({
      gesture: { kind: 'line', axis: 'rows', at: 20 },
      lines: [
        [0, 20, 100, 20],
        [100, 20, 200, 20],
      ],
    })
  })

  it('is on the line of the table when it is close to it', () => {
    expect(drag([106, 5], [106, 38]).lines).toEqual([[100, 0, 100, 40]])
  })

  it('aslant in one cell it is the diagonal, over several cells a line', () => {
    expect(drag([5, 5], [90, 35]).gesture).toMatchObject({
      kind: 'diagonal',
      preset: 'diagonalDown',
    })
    expect(drag([5, 35], [90, 5])).toMatchObject({
      gesture: { kind: 'diagonal', preset: 'diagonalUp', cell: { row: 0, col: 0 } },
      lines: [[0, 40, 100, 0]],
    })
    expect(drag([5, 5], [190, 75]).gesture).toMatchObject({ kind: 'line', axis: 'rows' })
  })

  it('goes all along a merged cell', () => {
    const table = makeTable(3, 3, { merged: [{ row: 0, col: 0, rowSpan: 2 }] })
    expect(drag([30, 5], [30, 30], 'pen', table).lines).toEqual([[30, 0, 30, 80]])
  })

  it('frames a new table beside the others, and draws nothing with a click', () => {
    expect(drag([400, 200], [330, 150]).gesture).toEqual({
      kind: 'table',
      x: 380,
      y: 210,
      w: 70,
      h: 50,
    })
    expect(drag([400, 200], [401, 201]).gesture).toBeNull()
    expect(drag([30, 20], [31, 21]).gesture).toBeNull()
  })

  it('leaves a locked table alone', () => {
    const table = makeTable(3, 3, { locked: true } as never)
    expect(drag([30, 3], [30, 36], 'pen', table).gesture).toBeNull()
  })
})

describe('the table eraser', () => {
  it('pressed takes the line that is closest', () => {
    expect(drag([97, 20], [97, 20], 'eraser').lines).toEqual([[100, 0, 100, 40]])
    expect(drag([50, 42], [50, 42], 'eraser').lines).toEqual([[0, 40, 100, 40]])
  })

  it('goes along a line over several rows, and leaves the outer ones and the cells', () => {
    expect(drag([100, 5], [102, 75], 'eraser').lines).toEqual([
      [100, 0, 100, 40],
      [100, 40, 100, 80],
    ])
    expect(drag([0, 20], [0, 20], 'eraser').lines).toEqual([])
    expect(drag([50, 20], [50, 20], 'eraser').lines).toEqual([])
    expect(drag([400, 200], [330, 150], 'eraser').gesture).toBeNull()
  })

  it('finds no line within a merged cell', () => {
    const table = makeTable(3, 3, { merged: [{ row: 0, col: 0, gridSpan: 2 }] })
    expect(drag([100, 20], [100, 20], 'eraser', table).lines).toEqual([])
  })
})
