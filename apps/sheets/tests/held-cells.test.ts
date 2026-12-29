/** Which cells show what they hold, so that the view need not be asked. */
import { CellValueType } from '@univerjs/core'
import { AddConditionalRuleMutation } from '@univerjs/sheets-conditional-formatting'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { heldCells } from '../src/renderer/held-cells'
import { openBook, span, UNIT, type Book } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

let book: Book
afterEach(() => book.dispose())

async function open() {
  book = await openBook({
    styles: { money: { n: { pattern: '#,##0.00' } }, red: { n: { pattern: '0;[Red]-0' } } },
    sheets: [{ id: 's1', name: 'S', rows: 30 }],
  })
  const held = () =>
    heldCells(book.runtime, book.state, book.workbook, book.sheet(), span(0, 29, 0, 7))
  return held
}

describe('held cells', { timeout: 60_000 }, () => {
  it('are plain ones, not errors, rich text or colours that depend on the value', async () => {
    const held = (await open())()!
    expect(held.has(0, 0, undefined)).toBe(true)
    expect(held.has(0, 0, { v: 'a' })).toBe(true)
    expect(held.has(0, 0, { v: 1234.5, s: 'money' })).toBe(true)
    expect(held.has(0, 0, { v: -1, s: 'red' })).toBe(false)
    expect(held.has(0, 0, { v: -1, s: { n: { pattern: '0;[Red]-0' } } })).toBe(false)
    expect(held.has(0, 0, { v: '#DIV/0!' })).toBe(false)
    expect(held.has(0, 0, { p: {} as never })).toBe(false)
    expect(held.textOf({ v: 1234.5, t: CellValueType.NUMBER, s: 'money' }, 0)).toBe('1,234.50')
  })

  it('are none of the cells a rule of the sheet dresses', async () => {
    const held = await open()
    const at = { unitId: UNIT, subUnitId: 's1' }
    await book.run(AddConditionalRuleMutation.id, {
      ...at,
      rule: {
        cfId: 'c',
        ranges: [span(0, 4, 0)],
        stopIfTrue: false,
        rule: {
          type: 'highlightCell',
          subType: 'number',
          operator: 'greaterThan',
          value: 1,
          style: {},
        },
      },
    })
    await book.run('data-validation.mutation.addRule', {
      ...at,
      rule: { uid: 'dv', type: 'whole', ranges: [span(2, 3, 2)], formula1: '1' },
    })
    const cells = held()!
    expect(cells.has(4, 0, { v: 1 })).toBe(false)
    expect(cells.has(5, 0, { v: 1 })).toBe(true)
    expect(cells.has(2, 2, undefined)).toBe(false)
    expect(cells.has(2, 1, undefined)).toBe(true)
  })

  it('cannot be told apart where formulas are shown, or in a workbook that is not all here', async () => {
    const held = await open()
    book.state.showFormulaSheets.add('s1')
    expect(held()).toBeNull()
    book.state.showFormulaSheets.clear()
    book.state.partial = {} as never
    expect(held()).toBeNull()
  })
})
