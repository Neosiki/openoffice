// The cells of a color are one path, so no gap shows between them.
import { describe, expect, it } from 'vitest'
import { cellFace, solidCells } from '../src/renderer/table-fills'
import { makeTable } from './helpers/table'

describe('solidCells', () => {
  it('has one path for each color, with every cell of it', () => {
    const table = makeTable(2, 2)
    const colors = ['#111111', '#111111', '#22222280', '#111111']
    table.cells.forEach((cell, i) => (cell.fill = { kind: 'solid', color: colors[i]! }))
    const paths = solidCells(table)
    expect([...paths.keys()]).toEqual(['#111111', '#22222280'])
    expect(paths.get('#22222280')).toBe('M0 40h100v40h-100z')
    expect(paths.get('#111111')!.match(/M[^M]+/g)).toEqual([
      'M0 0h100v40h-100z',
      'M100 0h100v40h-100z',
      'M100 40h100v40h-100z',
    ])
  })

  it('leaves out other fills, and the ring of a bevel where one can see through', () => {
    const table = makeTable(1, 2)
    table.cells[0]!.fill = { kind: 'solid', color: '#111111' }
    table.cells[0]!.bevel = { widthPx: 5 } as never
    expect([...solidCells(table).values()]).toEqual(['M0 0h100v40h-100z'])
    table.cells[0]!.fill = { kind: 'solid', color: '#11111180' }
    expect([...solidCells(table).values()]).toEqual(['M5 5h90v30h-90z'])
    expect(cellFace(table.cells[1]!)).toEqual({ x: 100, y: 0, width: 100, height: 40 })
  })
})
