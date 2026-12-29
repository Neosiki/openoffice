/** Find and Replace over many cells, inside formulas too. */
import { FindBy, FindDirection, type IFindQuery } from '@univerjs/find-replace'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  patchWideFind,
  replacedValue,
  textTest,
  writeOf,
  type FindModelInternals,
} from '../src/renderer/wide-find'
import { openBook, UNIT, type Book, span } from './live-workbook'

vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})

const query = (findString: string, more: Partial<IFindQuery> = {}): IFindQuery =>
  ({
    findString,
    caseSensitive: false,
    matchesTheWholeCell: false,
    findDirection: FindDirection.ROW,
    findBy: FindBy.VALUE,
    ...more,
  }) as IFindQuery

describe('matching and replacing a text', () => {
  it('goes by case and whole cell as asked', () => {
    expect(textTest(query('ab'))('xABy')).toBe(true)
    expect(textTest(query('ab', { caseSensitive: true }))('xABy')).toBe(false)
    expect(textTest(query('ab', { matchesTheWholeCell: true }))(' AB ')).toBe(true)
    expect(textTest(query('ab', { matchesTheWholeCell: true }))('abc')).toBe(false)
  })

  it('types what results, and finds a date by how it looks', () => {
    expect(replacedValue({ v: 'a1' }, 'a1', /a/g, '', false)).toBe(1)
    expect(replacedValue({ v: 'a1' }, 'a1', /a/g, '', true)).toBe('1')
    expect(replacedValue({ v: 'a' }, 'a', /a/g, '', false)).toBeNull()
    expect(replacedValue({ v: 'x' }, 'x', /x/g, '$&$1', false)).toBe('$&$1')
    // 45292 is 2024-01-01
    const next = replacedValue({ v: 45292 }, '2024-01-01', /2024/g, '2025', false)
    expect(next).toBe(45658)
    expect(replacedValue({ v: 5 }, '5', /z/g, 'y', false)).toBeUndefined()
  })

  it('makes of the replacements in a column its values and filled formulas', () => {
    const change = writeOf([
      { row: 3, column: 0, cell: { f: '=B4', v: null } },
      { row: 0, column: 0, cell: { v: 'a' } },
      { row: 4, column: 0, cell: { f: '=B5', v: null } },
      { row: 0, column: 2, cell: { v: 2 } },
    ])
    expect(change.areas).toEqual([span(0, 4, 0), span(0, 0, 2)])
    expect(change.contents).toEqual([
      expect.objectContaining({ ...span(3, 4, 0), formula: '=B4' }),
      expect.objectContaining({
        ...span(0, 4, 0),
        values: expect.objectContaining({
          cells: ['a', undefined, undefined, undefined, undefined],
        }),
      }),
      expect.objectContaining({ ...span(0, 0, 2) }),
    ])
  })
})

describe('find and replace over a large sheet', { timeout: 60_000 }, () => {
  const ROWS = 25_000
  let book: Book
  afterEach(() => book.dispose())

  async function open() {
    book = await openBook({
      styles: { pct: { n: { pattern: '0%' } } },
      sheets: [
        {
          id: 's1',
          name: 'S',
          rows: ROWS,
          cell: (row, column) => {
            if (column === 0) return { v: row % 10 === 0 ? 'Apple pie' : row, t: row % 10 ? 2 : 1 }
            if (column === 3 && row === 7) return { v: 0.5, t: 2, s: 'pct' }
            return undefined
          },
          formulas: [{ column: 1, row: 0, count: ROWS, text: '=A1&"apple"' }],
        },
      ],
    })
    const proto = {
      _findInRange: () => ({ results: [] }),
      _getReplacedCellData: () => null,
      replaceAll: async () => ({ success: -1, failure: -1 }),
      _updateFindHighlight: () => undefined,
      _updateCurrentHighlightShape: () => undefined,
      start: () => undefined,
    } as unknown as FindModelInternals
    patchWideFind(proto, {
      runtime: book.runtime,
      lazyWorkbookRef: book.lazyWorkbookRef,
      editsRef: { current: book.edits },
    })
    const model = Object.assign(Object.create(proto) as FindModelInternals, {
      _workbook: book.workbook,
    })
    return (asked: IFindQuery) => {
      const { results } = model._findInRange(book.sheet(), asked, span(0, ROWS - 1, 0, 7), UNIT)
      Object.assign(model, { _query: asked, _matches: results })
      return { results, model }
    }
  }

  it('finds by what cells show, and formulas by their text when asked', async () => {
    const find = await open()
    const values = find(query('apple')).results
    // every formula result has it, and every tenth value of column A
    expect(values).toHaveLength(ROWS + ROWS / 10)
    expect(values.filter((match) => match.replaceable)).toHaveLength(ROWS / 10)
    expect(find(query('50%')).results.map((match) => match.range.range)).toEqual([
      expect.objectContaining(span(7, 7, 3)),
    ])
    const formulas = find(query('a1&', { findBy: FindBy.FORMULA })).results
    expect(formulas).toHaveLength(1)
    expect(formulas[0]).toMatchObject({ isFormula: true, replaceable: true })
  })

  it('replaces all values as one step and leaves what formulas show', async () => {
    const find = await open()
    const before = book.picture()
    const { model } = find(query('apple'))
    expect(await model.replaceAll('Plum')).toEqual({ success: ROWS / 10, failure: 0 })
    await book.settled()
    expect(book.value(10, 0)).toBe('Plum pie')
    expect(book.value(10, 1)).toBe('Plum pieapple')
    expect(book.formula(10, 1)).toBe('=A11&"apple"')
    const after = book.picture()
    await book.undo()
    expect(book.picture()).toEqual(before)
    expect(book.journalSize()).toBe(0)
    await book.redo()
    expect(book.picture()).toEqual(after)
  })

  it('replaces inside formulas, which stay formulas and are calculated anew', async () => {
    const find = await open()
    const before = book.picture()
    const { results, model } = find(query('"apple"', { findBy: FindBy.FORMULA }))
    expect(results).toHaveLength(ROWS)
    expect(await model.replaceAll('"!"')).toEqual({ success: ROWS, failure: 0 })
    await book.settled()
    expect(book.formula(ROWS - 1, 1)).toBe(`=A${ROWS}&"!"`)
    expect(book.value(1, 1)).toBe('1!')
    await book.undo()
    expect(book.picture()).toEqual(before)
  })

  it('writes a few replacements the usual way', async () => {
    const find = await open()
    const { model } = find(query('50%'))
    // as in the window, where some cell is always selected
    await book.run('sheet.operation.set-selections', {
      ...book.at(),
      selections: [{ range: span(0, 0, 0), primary: null, style: null }],
    })
    expect(await model.replaceAll('25%')).toEqual({ success: 1, failure: 0 })
    expect(book.value(7, 3)).toBe(0.25)
    expect(book.styleOf(7, 3)).toEqual({ n: { pattern: '0%' } })
  })
})
