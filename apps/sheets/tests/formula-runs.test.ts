import { offsetFormulaRefs } from '@genoffice/xlsx-gateway/domain/formula-shift'
import { describe, expect, it } from 'vitest'

import { FormulaRuns, movedSpan, partOfRun, renamedSheet } from '../src/renderer/formula-runs'
import type { CellMove } from '../src/renderer/moved-cells'

/** The same numbers every time. */
function randomly(seed: number): (below: number) => number {
  let last = seed
  return (below) => ((last = (last * 1103515245 + 12345) & 0x7fffffff) >> 8) % below
}

const textsOf = (runs: FormulaRuns): Record<string, string> =>
  Object.fromEntries(
    [...runs.runs()].flatMap((run) =>
      Array.from({ length: run.count }, (_unused, at) => [
        `${run.row + at}:${run.column}`,
        runs.textAt(run.row + at, run.column)!,
      ]),
    ),
  )
const filled = (column: number, row: number, count: number, text: string) => ({
  ...{ column, row, count, text },
})

describe('FormulaRuns', () => {
  it('holds a filled column as one stretch', () => {
    const runs = new FormulaRuns()
    runs.append(filled(2, 1, 500_000, '=A2*$B$1'))
    runs.append(filled(2, 500_001, 41_908, '=A500002*$B$1'))
    expect([...runs.runs()]).toEqual([filled(2, 1, 541_908, '=A2*$B$1')])
    expect(runs.size).toBe(541_908)
    expect(runs.textAt(541_908, 2)).toBe('=A541909*$B$1')
    expect(runs.textAt(0, 2)).toBeUndefined()
    expect(runs.textAt(541_909, 2)).toBeUndefined()
  })

  it('puts, cuts and joins stretches like cells one by one', () => {
    const random = randomly(3)
    const texts = ['=A1+1', '=B$2*C5', '=SUM(A$1:A3)']
    for (let turn = 0; turn < 60; turn += 1) {
      const runs = new FormulaRuns()
      const cells = new Map<number, string>()
      for (let step = 0; step < 14; step += 1) {
        const row = random(30)
        const count = 1 + random(9)
        if (random(3) === 0) {
          const had = Array.from({ length: count }, (_unused, at) => cells.delete(row + at))
          expect(runs.cut(4, row, row + count - 1)).toBe(had.includes(true))
          continue
        }
        const text = offsetFormulaRefs(texts[random(3)]!, row, 0)
        runs.put(4, [filled(4, row, count, text)])
        for (let at = 0; at < count; at += 1) cells.set(row + at, offsetFormulaRefs(text, at, 0))
      }
      const wanted = Object.fromEntries(
        [...cells].sort(([a], [b]) => a - b).map(([row, text]) => [`${row}:4`, text]),
      )
      expect(textsOf(runs)).toEqual(wanted)
      // Nothing that goes on as one is left in two.
      const all = [...runs.runs()]
      for (const [at, run] of all.entries()) {
        const next = all[at + 1]
        if (next?.row !== run.row + run.count) continue
        expect(offsetFormulaRefs(run.text, run.count, 0)).not.toBe(next.text)
      }
    }
  })

  it('follows a sort like cells one by one', () => {
    const random = randomly(7)
    const texts = ['=A1+1', '=B$2*C5', '=SUM(A$1:A3)', '=D9']
    for (let turn = 0; turn < 300; turn += 1) {
      const runs = new FormulaRuns()
      const cells = new Map<number, string>()
      for (let row = random(4); row < 24;) {
        const count = Math.min(24 - row, 1 + random(6))
        const text = texts[random(4)]!
        if (random(4) > 0) {
          runs.put(3, [filled(3, row, count, text)])
          for (let at = 0; at < count; at += 1) cells.set(row + at, offsetFormulaRefs(text, at, 0))
        }
        row += count
      }
      const startRow = random(5)
      const endRow = startRow + 1 + random(23 - startRow)
      const from = Array.from({ length: endRow - startRow + 1 }, (_unused, at) => startRow + at)
      for (let at = from.length - 1; at > 0; at -= 1) {
        const other = random(at + 1)
        ;[from[at], from[other]] = [from[other]!, from[at]!]
      }
      const wanted = new Map(cells)
      from.forEach((source, at) => {
        const text = cells.get(source)
        if (text === undefined) wanted.delete(startRow + at)
        else wanted.set(startRow + at, offsetFormulaRefs(text, startRow + at - source, 0))
      })
      runs.reorder({ startRow, endRow, startColumn: 0, endColumn: 5 }, from)
      expect([turn, textsOf(runs)]).toEqual([
        turn,
        Object.fromEntries(
          [...wanted].sort(([a], [b]) => a - b).map(([row, text]) => [`${row}:3`, text]),
        ),
      ])
    }
  })

  it('goes on as one stretch after its rows were sorted', () => {
    const runs = new FormulaRuns()
    runs.put(1, [filled(1, 1, 1000, '=A2*2')])
    const from = Array.from({ length: 1000 }, (_unused, at) => 1000 - at)
    runs.reorder({ startRow: 1, endRow: 1000, startColumn: 0, endColumn: 1 }, from)
    expect([...runs.runs()]).toEqual([filled(1, 1, 1000, '=A2*2')])
  })

  it('takes a formula that reads a named sheet along with its row, and back', () => {
    const runs = new FormulaRuns()
    const [plain, named] = [filled(1, 0, 6, '=A1*2'), filled(2, 0, 6, '=Rates!B1*A1')]
    runs.put(1, [plain])
    runs.put(2, [named])
    const range = { startRow: 1, endRow: 3, startColumn: 0, endColumn: 2 }
    runs.reorder(range, [3, 1, 2])
    expect([0, 1, 2, 3, 4].map((row) => runs.textAt(row, 2))).toEqual([
      ...['=Rates!B1*A1', '=Rates!B4*A2', '=Rates!B2*A3', '=Rates!B3*A4', '=Rates!B5*A5'],
    ])
    expect([...runs.runs()][0]).toEqual(plain)
    runs.reorder(range, [2, 3, 1])
    expect([...runs.runs()]).toEqual([plain, named])
  })

  describe('shift', () => {
    const made = (): FormulaRuns => {
      const runs = new FormulaRuns()
      runs.put(2, [filled(2, 1, 10, '=A2+SUM($B$2:B2)')])
      return runs
    }

    it('follows inserted rows, in the formulas and in what they read', () => {
      const runs = made()
      const resized = runs.shift({ kind: 'insert-rows', index: 5, count: 2 }, 'S', true)
      expect(runs.textAt(4, 2)).toBe('=A5+SUM($B$2:B5)')
      expect(runs.textAt(5, 2)).toBeUndefined()
      expect(runs.textAt(7, 2)).toBe('=A8+SUM($B$2:B8)')
      expect(runs.size).toBe(10)
      // The rows below read two more cells than before.
      expect(resized.reduce((count, run) => count + run.count, 0)).toBe(6)
    })

    it('follows deleted rows and columns', () => {
      const rows = made()
      rows.shift({ kind: 'remove-rows', index: 3, count: 2 }, 'S', true)
      expect(rows.size).toBe(8)
      expect(rows.textAt(3, 2)).toBe('=A4+SUM($B$2:B4)')
      const columns = made()
      columns.shift({ kind: 'remove-cols', index: 0, count: 1 }, 'S', true)
      expect(columns.textAt(1, 1)).toBe('=#REF!+SUM($A$2:A2)')
    })

    it('leaves the formulas of other sheets where they are', () => {
      const runs = new FormulaRuns()
      runs.put(0, [filled(0, 0, 4, '=S!A1+A1')])
      runs.shift({ kind: 'insert-rows', index: 2, count: 1 }, 'S', false)
      expect(textsOf(runs)).toEqual({
        ...{ '0:0': '=S!A1+A1', '1:0': '=S!A2+A2', '2:0': '=S!A4+A3', '3:0': '=S!A5+A4' },
      })
    })

    it('is undone by what there was before', () => {
      const runs = made()
      const before = runs.snapshot()
      runs.shift({ kind: 'remove-rows', index: 0, count: 5 }, 'S', true)
      expect(runs.size).toBe(6)
      runs.restore(before)
      expect(runs.size).toBe(10)
      expect(runs.textAt(1, 2)).toBe('=A2+SUM($B$2:B2)')
    })

    it('says which formula would lose a cell it names', () => {
      const runs = new FormulaRuns()
      runs.put(2, [filled(2, 10, 5, '=A1')])
      expect(runs.losing({ kind: 'remove-rows', index: 2, count: 1 }, 'S', true)).toBe('=A3')
      expect(runs.losing({ kind: 'remove-rows', index: 6, count: 1 }, 'S', true)).toBeUndefined()
      // It goes away itself.
      expect(runs.losing({ kind: 'remove-rows', index: 0, count: 15 }, 'S', true)).toBeUndefined()
    })
  })

  describe('moveCells', () => {
    const range = { startRow: 2, endRow: 4, startColumn: 0, endColumn: 0 }
    const move: CellMove = {
      ...{ kind: 'cut', range, down: 100, right: 1 },
      ...{ fromSheet: 'S', toSheet: 'S' },
    }

    it('gives the rows that read moved cells formulas of their own', () => {
      const runs = new FormulaRuns()
      runs.put(3, [filled(3, 0, 8, '=A1*2')])
      const { rewritten } = runs.moveCells(move, 'S')
      expect(textsOf(runs)).toEqual({
        ...{ '0:3': '=A1*2', '1:3': '=A2*2' },
        ...{ '2:3': '=B103*2', '3:3': '=B104*2', '4:3': '=B105*2' },
        ...{ '5:3': '=A6*2', '6:3': '=A7*2', '7:3': '=A8*2' },
      })
      expect(rewritten.map(({ row, text }) => [row, text])).toEqual([
        [2, '=B103*2'],
        [3, '=B104*2'],
        [4, '=B105*2'],
      ])
      expect([...runs.runs()]).toHaveLength(3)
    })

    it('takes formulas along, and out where they go to another sheet', () => {
      const runs = new FormulaRuns()
      runs.put(0, [filled(0, 2, 3, '=C3')])
      const { left } = runs.moveCells({ ...move, toSheet: 'T' }, 'S')
      expect(left.map(({ row, column, text }) => [row, column, text])).toEqual([
        [102, 1, '=S!C3'],
        [103, 1, '=S!C4'],
        [104, 1, '=S!C5'],
      ])
      expect(runs.size).toBe(0)
    })
  })
})

describe('movedSpan', () => {
  const span = { startRow: 4, endRow: 9, startColumn: 1, endColumn: 2 }

  it('splits cells that inserted lines came between', () => {
    expect(movedSpan({ kind: 'insert-rows', index: 6, count: 3 }, span)).toEqual([
      { ...span, endRow: 5 },
      { ...span, startRow: 9, endRow: 12 },
    ])
  })

  it('leaves out deleted ones', () => {
    expect(movedSpan({ kind: 'remove-rows', index: 0, count: 6 }, span)).toEqual([
      { ...span, startRow: 0, endRow: 3 },
    ])
    expect(movedSpan({ kind: 'remove-cols', index: 0, count: 9 }, span)).toEqual([])
  })
})

describe('partOfRun', () => {
  it('has the text of its own first row', () => {
    const run = filled(0, 10, 5, '=B11+$C$1')
    expect(partOfRun(run, 12, 13)).toEqual(filled(0, 12, 2, '=B13+$C$1'))
    expect(partOfRun(run, 10, 14)).toBe(run)
  })
})

describe('renamedSheet', () => {
  it('names the sheet as it is called now', () => {
    expect(renamedSheet('=Data!A1&"Data!A1"+\'data\'!B:B', 'Data', '3월')).toBe(
      "='3월'!A1&\"Data!A1\"+'3월'!B:B",
    )
    expect(renamedSheet('=Data!A1+Other!A1', 'Data', null)).toBe('=#REF!+Other!A1')
    expect(renamedSheet('=A1', 'Data', null)).toBe('=A1')
  })
})
