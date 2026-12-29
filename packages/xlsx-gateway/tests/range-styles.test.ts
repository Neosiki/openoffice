import { describe, expect, it } from 'vitest'

import { applyRangeStyles, type RangeStyle } from '../src/gateway/xlsx-range-styles'
import type { WorkbookStyleEdit } from '../src/shared/edit-schemas'

/// Deterministic pseudo-random source so a failure reproduces.
function random(seed: number): (below: number) => number {
  let state = seed
  return (below) => {
    state = (state * 1103515245 + 12345) % 2147483648
    return Math.floor((state / 2147483648) * below)
  }
}

const LETTERS = 'ABCDEFGHIJ'

function worksheet(rows: string, cols = ''): string {
  return `<worksheet><dimension ref="A1:D9"/>${cols}<sheetData>${rows}</sheetData><pageMargins left="1"/></worksheet>`
}

/// Every cell by address: its style and what is inside it.
function cellsOf(xml: string): Map<string, { style: number; content: string }> {
  const cells = new Map<string, { style: number; content: string }>()
  for (const match of xml.matchAll(/<c r="([A-Z]+[0-9]+)"([^>]*?)(?:\/>|>(.*?)<\/c>)/g)) {
    expect(cells.has(match[1]!), `${match[1]} twice`).toBe(false)
    cells.set(match[1]!, {
      style: Number(/ s="([0-9]+)"/.exec(match[2]!)?.[1] ?? 0),
      content: match[2]!.replace(/ s="[0-9]+"/, '') + (match[3] ?? ''),
    })
  }
  return cells
}

/// Rows, and the cells in each, must stay in order.
function expectInOrder(xml: string): void {
  let above = 0
  for (const [, row, cells] of xml.matchAll(/<row r="([0-9]+)"[^>]*?(?:\/>|>(.*?)<\/row>)/g)) {
    expect(Number(row)).toBeGreaterThan(above)
    above = Number(row)
    const columns = [...(cells ?? '').matchAll(/<c r="([A-Z]+)([0-9]+)"/g)]
    expect(columns.every((cell) => cell[2] === row)).toBe(true)
    const letters = columns.map((cell) => cell[1]!)
    expect(letters).toEqual([...new Set(letters)].sort())
  }
}

/// Index of a style by what it was made of.
function styles(): (base: number, delta: WorkbookStyleEdit) => number {
  const known = new Map<string, number>()
  return (base, delta) => {
    const key = `${base} ${JSON.stringify(delta)}`
    if (!known.has(key)) known.set(key, 100 + known.size)
    return known.get(key)!
  }
}

describe('applyRangeStyles', () => {
  it('does what the edit of every single cell does', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const next = random(seed)
      let rows = ''
      for (let row = 1; row <= 12; row += 1) {
        if (next(10) < 3) continue
        let cells = ''
        for (const letter of LETTERS.slice(0, 6)) {
          if (next(10) < 4) continue
          const style = next(2) ? ` s="${1 + next(3)}"` : ''
          cells += next(3)
            ? `<c r="${letter}${row}"${style}><v>${next(99)}</v></c>`
            : `<c r="${letter}${row}"${style}/>`
        }
        rows += cells === '' ? `<row r="${row}"/>` : `<row r="${row}" ht="20">${cells}</row>`
      }
      const ranges: RangeStyle[] = Array.from({ length: 1 + next(4) }, () => {
        const startRow = next(14)
        const startColumn = next(8)
        const reset = next(5) === 0
        return {
          startRow,
          endRow: startRow + next(8),
          startColumn,
          endColumn: startColumn + next(3),
          ...(reset ? { styleReset: true } : {}),
          ...(reset && next(2) ? {} : { style: { bold: next(2) === 1, fontSize: 8 + next(3) } }),
        }
      })
      const source = worksheet(rows)
      const resolve = styles()
      const expected = cellsOf(source)
      for (const range of ranges) {
        for (let row = range.startRow; row <= range.endRow; row += 1) {
          for (let column = range.startColumn; column <= range.endColumn; column += 1) {
            const address = `${LETTERS[column]}${row + 1}`
            const cell = expected.get(address) ?? { style: 0, content: '' }
            const base = range.styleReset ? 0 : cell.style
            const style = range.style ? resolve(base, range.style) : base
            expected.set(address, { ...cell, style })
          }
        }
      }
      const { xml, lastRow, lastColumn } = applyRangeStyles(source, ranges, resolve)
      const result = cellsOf(xml)
      // A blank cell that ends up with the default format is not written.
      for (const [address, cell] of expected) {
        if (cell.style === 0 && !result.has(address)) expected.delete(address)
      }
      expect(Object.fromEntries(result), `seed ${seed}`).toEqual(Object.fromEntries(expected))
      expectInOrder(xml)
      const before = cellsOf(source)
      const addedRows = [...result.keys()].filter((address) => !before.has(address))
      expect(lastRow).toBe(Math.max(-1, ...addedRows.map((at) => Number(at.slice(1)) - 1)))
      expect(lastColumn).toBe(Math.max(-1, ...addedRows.map((at) => LETTERS.indexOf(at[0]!))))
      expect(xml.startsWith('<worksheet><dimension ref="A1:D9"/><sheetData>')).toBe(true)
      expect(xml.endsWith('</sheetData><pageMargins left="1"/></worksheet>')).toBe(true)
    }
  })

  it('leaves the blank cells of whole columns to the format of the column', () => {
    const source = worksheet(
      '<row r="1" s="7" customFormat="1"><c r="A1" s="7"><v>1</v></c></row>' +
        '<row r="3"><c r="B3"><v>2</v></c><c r="C3"/></row>',
    )
    const whole = { startRow: 0, endRow: 1_048_575, wholeColumns: true, style: { bold: true } }
    const { xml } = applyRangeStyles(
      source,
      [{ ...whole, startColumn: 1, endColumn: 2 }],
      (base) => base + 10,
    )
    // Row 1 has a format of its own, which a blank cell in it shows.
    expect(xml).toContain(
      '<row r="1" s="7" customFormat="1"><c r="A1" s="7"><v>1</v></c>' +
        '<c r="B1" s="17"/><c r="C1" s="17"/></row>' +
        '<row r="3"><c r="B3" s="10"><v>2</v></c><c r="C3" s="10"/></row></sheetData>',
    )
  })

  it('starts from the format the blank cell showed', () => {
    const source = worksheet(
      '<row r="2" customFormat="1" s="4"/>',
      '<cols><col min="2" max="3" width="9" style="5"/></cols>',
    )
    const range = { startRow: 0, endRow: 1, startColumn: 0, endColumn: 1, style: { bold: true } }
    const { xml } = applyRangeStyles(source, [range], (base) => base + 10)
    expect(xml).toContain(
      '<sheetData><row r="1"><c r="A1" s="10"/><c r="B1" s="15"/></row>' +
        '<row r="2" customFormat="1" s="4"><c r="A2" s="14"/><c r="B2" s="14"/></row></sheetData>',
    )
    // One that has the format already stays blank.
    expect(applyRangeStyles(source, [range], (base) => base).xml).toBe(source)
  })

  it('fills an empty sheet', () => {
    const source = '<worksheet><sheetData/></worksheet>'
    const range = { startRow: 1, endRow: 1, startColumn: 26, endColumn: 26, style: { bold: true } }
    expect(applyRangeStyles(source, [range], () => 3).xml).toBe(
      '<worksheet><sheetData><row r="2"><c r="AA2" s="3"/></row></sheetData></worksheet>',
    )
  })

  it('reads tags with the attributes in any order, over several lines', () => {
    const source = worksheet(
      '<row r="1"><c\n  s="2"\n  r="A1"><v>1</v></c><c t="s" r="B1"><v>0</v></c></row>',
    )
    const range = { startRow: 0, endRow: 0, startColumn: 0, endColumn: 1, style: { bold: true } }
    expect(applyRangeStyles(source, [range], (base) => base + 10).xml).toContain(
      '<c\n  s="12"\n  r="A1"><v>1</v></c><c t="s" r="B1" s="10"><v>0</v></c>',
    )
  })
})
