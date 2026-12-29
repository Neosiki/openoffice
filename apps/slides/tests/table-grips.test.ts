// The mouse at the edges of a table: moving a line, fitting a column, picking rows and columns.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { makeTable } from './helpers/table'

interface Shape {
  x: number
  y: number
  width: number
  height: number
  draggable?: boolean
  points?: number[]
  onDragMove?: (e: unknown) => void
  onDragEnd?: (e: unknown) => void
  onDblClick?: () => void
  onMouseDown?: (e: unknown) => void
  onMouseEnter?: (e: unknown) => void
}
const drawn = vi.hoisted(() => ({ rects: [] as unknown[], lines: [] as unknown[] }))
vi.mock('react-konva', () => ({
  Group: ({ children }: { children: unknown }) => children,
  Rect: (props: unknown) => (drawn.rects.push(props), null),
  Line: (props: unknown) => (drawn.lines.push(props), null),
}))

import { TableGrips, TableStrips, type TableGripsProps } from '../src/renderer/TableGrips'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
const show = (el: ReactElement) => {
  drawn.rects = []
  drawn.lines = []
  act(() => root.render(el))
  return drawn.rects as Shape[]
}
beforeEach(() => {
  root = createRoot(document.createElement('div'))
})
afterEach(() => act(() => root.unmount()))

const grips = (table = makeTable(3, 3), over: Partial<TableGripsProps> = {}) => {
  const said = { onColumn: vi.fn(), onRow: vi.fn(), onFit: vi.fn() }
  const rects = show(
    createElement(TableGrips, {
      table,
      zoom: 1,
      stroke: '#00f',
      bleed: 0,
      givenUp: () => false,
      ...said,
      ...over,
    }),
  )
  const cols = rects.filter((r) => r.height === 120)
  const rows = rects.filter((r) => r.width === 300)
  return { ...said, cols, rows, all: rects }
}
/** The end of a drag that left the shape at x, y; says where it was put back to */
const dropped = (x: number, y: number) => {
  const position = vi.fn()
  return { e: { target: { x: () => x, y: () => y, position } }, position }
}

describe('the lines of the selected table', () => {
  it('gives the room of a column to the one before it, down to its least', () => {
    const { cols, onColumn } = grips()
    expect(cols.map((r) => r.x)).toEqual([97.5, 197.5, 297.5])
    cols[0]!.onDragEnd!(dropped(127.5, 0).e)
    expect(onColumn).toHaveBeenLastCalledWith(0, 130)
    cols[0]!.onDragEnd!(dropped(-500, 0).e)
    expect(onColumn).toHaveBeenLastCalledWith(0, 12)
    cols[0]!.onDragEnd!(dropped(900, 0).e)
    expect(onColumn).toHaveBeenLastCalledWith(0, 188)
    // after the last one the table grows
    cols[2]!.onDragEnd!(dropped(897.5, 0).e)
    expect(onColumn).toHaveBeenLastCalledWith(2, 700)
  })

  it('sizes a row by the line under it and fits a column to its text by a double click', () => {
    const { rows, cols, onRow, onFit } = grips()
    rows[1]!.onDragEnd!(dropped(0, 97.5).e)
    expect(onRow).toHaveBeenCalledWith(1, 60)
    expect(rows[1]!.onDblClick).toBeUndefined()
    cols[1]!.onDblClick!()
    expect(onFit).toHaveBeenCalledWith(1)
  })

  it('counts the columns of a table from right to left from the right', () => {
    const { cols, onColumn } = grips(makeTable(3, 3, { rtl: true }))
    expect(cols.map((r) => r.x)).toEqual([197.5, 97.5, -2.5])
    cols[0]!.onDragEnd!(dropped(167.5, 0).e)
    expect(onColumn).toHaveBeenCalledWith(0, 130)
  })

  it('shows the line that goes along, and puts the grip back when the drag is given up', () => {
    const { cols, onColumn } = grips(undefined, { givenUp: () => true })
    act(() => cols[1]!.onDragMove!(dropped(220, 0).e))
    expect((drawn.lines.at(-1) as Shape).points).toEqual([222.5, 0, 222.5, 120])
    const end = dropped(220, 0)
    act(() => cols[1]!.onDragEnd!(end.e))
    expect(end.position).toHaveBeenCalledWith({ x: 197.5, y: 0 })
    expect(onColumn).not.toHaveBeenCalled()
  })

  it('has a grip where a line is seen, not across a merged cell', () => {
    const title = makeTable(3, 3, { merged: [{ row: 0, col: 0, gridSpan: 3 }] })
    const rects = grips(title).all.map(({ x, y, width, height }) => [x, y, width, height])
    expect(rects).toEqual([
      [97.5, 40, 5, 80],
      [197.5, 40, 5, 80],
      [297.5, 0, 5, 120],
      [0, 37.5, 300, 5],
      [0, 77.5, 300, 5],
      [0, 117.5, 300, 5],
    ])
    const middle = makeTable(3, 3, { merged: [{ row: 1, col: 0, gridSpan: 2 }] })
    const { all, onColumn } = grips(middle)
    const first = all.filter((r) => r.x === 97.5)
    expect(first.map((r) => [r.y, r.height])).toEqual([
      [0, 40],
      [80, 40],
    ])
    const end = dropped(107.5, 80)
    first[1]!.onDragEnd!(end.e)
    expect(onColumn).toHaveBeenCalledWith(0, 110)
    expect(end.position).toHaveBeenCalledWith({ x: 97.5, y: 80 })
  })
})

describe('the strips around a table', () => {
  const strips = (table = makeTable(3, 3)) => {
    const onPick = vi.fn()
    const rects = show(createElement(TableStrips, { table, zoom: 2, bleed: 10, onPick }))
    const pos = { x: 0, y: 0 }
    const stage = {
      getPointerPosition: () => pos,
      setPointersPositions: (ev: MouseEvent) =>
        Object.assign(pos, { x: ev.clientX, y: ev.clientY }),
      container: () => document.body,
    }
    /** Presses at a point of the table (px from its corner), as the stage counts them */
    const press = (strip: number, x: number, y: number, button = 0) => {
      Object.assign(pos, { x: 60 + x, y: 70 + y })
      const e = { evt: { button }, target: { getStage: () => stage }, cancelBubble: false }
      rects[strip]!.onMouseDown!(e)
      return e
    }
    const move = (x: number, y: number, buttons = 1) =>
      window.dispatchEvent(
        new MouseEvent('mousemove', { clientX: 60 + x, clientY: 70 + y, buttons }),
      )
    return { onPick, rects, press, move }
  }

  it('lies on all four sides, outside the edge the table is moved by', () => {
    const { rects } = strips()
    const [left, right, top, bottom] = rects.map(({ x, y, width, height }) => [x, y, width, height])
    expect(left).toEqual([-7, 0, 4, 120])
    expect(right).toEqual([303, 0, 4, 120])
    expect(top).toEqual([0, -7, 300, 4])
    expect(bottom).toEqual([0, 123, 300, 4])
  })

  it('picks the row or the column beside the pointer', () => {
    const { onPick, press } = strips()
    expect(press(0, -5, 50).cancelBubble).toBe(true)
    expect(onPick).toHaveBeenLastCalledWith('rows', [1, 1])
    press(1, 305, 119)
    expect(onPick).toHaveBeenLastCalledWith('rows', [2, 2])
    press(3, 10, 125)
    expect(onPick).toHaveBeenLastCalledWith('cols', [0, 0])
    onPick.mockClear()
    press(0, -5, 50, 2)
    expect(onPick).not.toHaveBeenCalled()
  })

  it('takes more of them as the mouse goes on, until the button is let go', () => {
    const { onPick, press, move } = strips()
    press(2, 150, -5)
    move(290, -40)
    expect(onPick).toHaveBeenLastCalledWith('cols', [1, 2])
    move(5, 300)
    expect(onPick).toHaveBeenLastCalledWith('cols', [0, 1])
    window.dispatchEvent(new MouseEvent('mouseup'))
    onPick.mockClear()
    move(290, 0)
    expect(onPick).not.toHaveBeenCalled()
  })

  it('counts from the right in a table from right to left', () => {
    const { onPick, press } = strips(makeTable(3, 3, { rtl: true }))
    press(2, 290, -5)
    expect(onPick).toHaveBeenLastCalledWith('cols', [0, 0])
  })
})
