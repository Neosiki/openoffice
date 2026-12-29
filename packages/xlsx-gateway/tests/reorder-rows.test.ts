import { describe, expect, it } from 'vitest'

import { applyStructuralOps, type StructuralOp } from '../src/gateway/xlsx-structure'

/// Deterministic pseudo-random source so a failure reproduces.
function random(seed: number): (below: number) => number {
  let state = seed
  return (below) => {
    state = (state * 1103515245 + 12345) % 2147483648
    return Math.floor((state / 2147483648) * below)
  }
}

const LETTERS = 'ABCDEF'

const worksheet = (rows: string, tail = ''): string =>
  `<worksheet><dimension ref="A1:F9"/><sheetData>${rows}</sheetData>${tail}</worksheet>`

const reorder = (
  startRow: number,
  from: readonly number[],
  columns: readonly [number, number],
): StructuralOp => ({
  kind: 'reorder-rows',
  area: {
    startRow,
    endRow: startRow + from.length - 1,
    startColumn: columns[0],
    endColumn: columns[1],
  },
  from,
})

const apply = (xml: string, ...ops: StructuralOp[]): string => applyStructuralOps(xml, ops, 'Data')

/// Every cell by address, without the address in its tag.
function cellsOf(xml: string): Map<string, string> {
  const cells = new Map<string, string>()
  for (const [full, address] of xml.matchAll(/<c r="([A-Z]+[0-9]+)"[^>]*?(?:\/>|>.*?<\/c>)/g)) {
    expect(cells.has(address!), `${address} twice`).toBe(false)
    cells.set(address!, full.replace(` r="${address}"`, ''))
  }
  return cells
}

describe('reorder-rows', () => {
  it('puts the cells of each row where the order says', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const next = random(seed)
      let rows = ''
      for (let row = 1; row <= 14; row += 1) {
        if (next(10) < 3) continue
        const cells = [...LETTERS]
          .filter(() => next(10) > 2)
          .map((letter) =>
            next(4)
              ? `<c r="${letter}${row}" s="${next(5)}" t="s"><v>${next(999)}</v></c>`
              : `<c r="${letter}${row}" s="${next(5)}"/>`,
          )
          .join('')
        rows += cells === '' ? `<row r="${row}" ht="9"/>` : `<row r="${row}" ht="9">${cells}</row>`
      }
      const startRow = next(6)
      const from = Array.from({ length: 2 + next(8) }, (_unused, at) => startRow + at)
      for (let at = from.length - 1; at > 0; at -= 1) {
        const other = next(at + 1)
        ;[from[at], from[other]] = [from[other]!, from[at]!]
      }
      const startColumn = next(4)
      const endColumn = startColumn + next(LETTERS.length - startColumn)
      const source = worksheet(rows)
      const before = cellsOf(source)
      const expected = new Map(before)
      for (let column = startColumn; column <= endColumn; column += 1) {
        const letter = LETTERS[column]!
        from.forEach((_row, at) => expected.delete(`${letter}${startRow + at + 1}`))
        from.forEach((row, at) => {
          const cell = before.get(`${letter}${row + 1}`)
          if (cell !== undefined) expected.set(`${letter}${startRow + at + 1}`, cell)
        })
      }
      const result = apply(source, reorder(startRow, from, [startColumn, endColumn]))
      expect(Object.fromEntries(cellsOf(result)), `seed ${seed}`).toEqual(
        Object.fromEntries(expected),
      )
      let above = 0
      for (const [, row, cells] of result.matchAll(
        /<row r="([0-9]+)"[^>]*?(?:\/>|>(.*?)<\/row>)/g,
      )) {
        expect(Number(row)).toBeGreaterThan(above)
        above = Number(row)
        const letters = [...(cells ?? '').matchAll(/<c r="([A-Z]+)/g)].map((cell) => cell[1]!)
        expect(letters).toEqual([...letters].sort())
      }
      // The rows themselves stay: only a row that was missing has no height.
      for (const [tag] of source.matchAll(/<row r="[0-9]+" ht="9"/g)) expect(result).toContain(tag)
      // Putting them back gives every cell back.
      const back = from.map((_row, at) => startRow + from.indexOf(startRow + at))
      const undone = apply(result, reorder(startRow, back, [startColumn, endColumn]))
      expect(Object.fromEntries(cellsOf(undone))).toEqual(Object.fromEntries(before))
    }
  })

  it('takes formulas along as a copy does', () => {
    const source = worksheet(
      '<row r="1"><c r="A1"><v>3</v></c><c r="B1"><f>A1*$C$1&amp;"A1"</f><v>9</v></c></row>' +
        '<row r="2"><c r="A2"><v>1</v></c><c r="B2" s="4"><f ca="1">SUM(A$1:A2)</f><v>4</v></c></row>' +
        '<row r="3"><c r="A3"><v>2</v></c><c r="B3"><f t="array" ref="B3">MAX(A3:A4)</f><v>2</v></c></row>',
    )
    const result = apply(source, reorder(0, [1, 2, 0], [0, 1]))
    expect(result).toContain(
      '<row r="1"><c r="A1"><v>1</v></c><c r="B1" s="4"><f ca="1">SUM(A$1:A1)</f><v>4</v></c></row>' +
        '<row r="2"><c r="A2"><v>2</v></c><c r="B2"><f t="array" ref="B2">MAX(A2:A3)</f><v>2</v></c></row>' +
        '<row r="3"><c r="A3"><v>3</v></c><c r="B3"><f>A3*$C$1&amp;"A1"</f><v>9</v></c></row>',
    )
    // A reference that would leave the sheet has nothing to name.
    expect(apply(source, reorder(0, [1, 0], [1, 1]))).toContain('<f ca="1">SUM(A$1:A1)</f>')
    const upwards = worksheet('<row r="2"><c r="B2"><f>A1</f></c></row>')
    expect(apply(upwards, reorder(0, [1, 0], [1, 1]))).toContain(
      '<row r="1"><c r="B1"><f>#REF!</f>',
    )
  })

  it('writes shared formulas out before they move', () => {
    const source = worksheet(
      '<row r="1"><c r="A1"><f t="shared" ref="A1:A3" si="0">B1+1</f><v>1</v></c></row>' +
        '<row r="2"><c r="A2"><f t="shared" si="0"/><v>2</v></c></row>' +
        '<row r="3"><c r="A3"><f t="shared" si="0"/><v>3</v></c></row>',
    )
    const result = apply(source, reorder(0, [1, 0], [0, 0]))
    expect(result).toContain(
      '<row r="1"><c r="A1"><f>B1+1</f><v>2</v></c></row>' +
        '<row r="2"><c r="A2"><f>B2+1</f><v>1</v></c></row>' +
        '<row r="3"><c r="A3"><f>B3+1</f><v>3</v></c></row>',
    )
  })

  it('refuses what it cannot take apart', () => {
    const array = worksheet(
      '<row r="1"><c r="A1"><f t="array" ref="A1:A2">B1:B2</f></c></row><row r="2"><c r="A2"/></row>',
    )
    expect(() => apply(array, reorder(0, [1, 0], [0, 0]))).toThrow(/array formula/)
    const rows = worksheet('<row r="1"/><row r="2"/>')
    for (const from of [
      [0, 0],
      [0, 2],
      [1.5, 0],
    ]) {
      expect(() => apply(rows, reorder(0, from, [0, 0]))).toThrow(/do not fit/)
    }
  })

  it('drops column hints that no longer hold and moves links with their cells', () => {
    const source = worksheet(
      '<row r="1" spans="1:1" ht="9"><c r="A1"/></row>' +
        '<row r="2" spans="1:3"><c r="A2"/><c r="C2"/></row>',
      '<hyperlinks><hyperlink ref="A1" r:id="rId1"/><hyperlink ref="B2" r:id="rId2"/>' +
        '<hyperlink ref="D1" r:id="rId3"/></hyperlinks>',
    )
    const result = apply(source, reorder(0, [1, 0], [0, 2]))
    expect(result).toContain(
      '<row r="1" ht="9"><c r="A1"/><c r="C1"/></row><row r="2"><c r="A2"/></row>',
    )
    expect(result).toContain('<hyperlink ref="A2" r:id="rId1"/><hyperlink ref="B1" r:id="rId2"/>')
    expect(result).toContain('<hyperlink ref="D1" r:id="rId3"/>')
  })

  it('sorts half a million rows in seconds', () => {
    const count = 500_000
    const parts: string[] = []
    for (let row = 1; row <= count; row += 1) {
      parts.push(
        `<row r="${row}"><c r="A${row}"><v>${row}</v></c><c r="B${row}" t="s"><v>7</v></c></row>`,
      )
    }
    const from = Array.from({ length: count }, (_unused, at) => count - 1 - at)
    const source = worksheet(parts.join(''))
    const started = performance.now()
    const result = apply(source, reorder(0, from, [0, 1]))
    expect(performance.now() - started).toBeLessThan(15_000)
    expect(result).toContain(`<row r="1"><c r="A1"><v>${count}</v></c><c r="B1" t="s">`)
  })
})
