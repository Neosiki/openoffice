/**
 * What texts from another program are in a workbook. The Excel side of the
 * expectations is what Excel makes of the same text typed or pasted into a cell
 * with the General format.
 */
import { getNumfmtParseValueFilter, ObjectMatrix } from '@univerjs/core'
import { getSystemShortDate } from '@genoffice/xlsx-gateway/shared/short-date'
import { describe, expect, it } from 'vitest'

import { setModuleLang } from '../src/renderer/i18n/locale'
import {
  cellReader,
  hexColor,
  tableOfHtml,
  tableOfText,
  tidyStyle,
  type HtmlCell,
} from '../src/renderer/outside-paste'

const read = (text: string) => cellReader()(text)
const values = (text: string) => {
  const { cells, width, height } = tableOfText(text)
  return Array.from({ length: height }, (_row, down) =>
    cells.slice(down * width, (down + 1) * width).map(({ value }) => value),
  )
}

describe('cellReader', () => {
  it('reads numbers, and the formats some of them bring along', () => {
    expect(read('12.50')).toEqual({ value: 12.5 })
    expect(read(' -3 ')).toEqual({ value: -3 })
    expect(read('007')).toEqual({ value: 7 })
    expect(read('.5')).toEqual({ value: 0.5 })
    expect(read('1,234')).toEqual({ value: 1234, pattern: '#,##0' })
    expect(read('-1,234.5')).toEqual({ value: -1234.5, pattern: '#,##0.00' })
    expect(read('50%')).toEqual({ value: 0.5, pattern: '0%' })
    // Not 0.12300000000000001, which is 12.3 * 0.01.
    expect(read('12.3%')).toEqual({ value: 0.123, pattern: '0.00%' })
    expect(read('₩1,000')).toEqual({ value: 1000, pattern: '₩#,##0' })
    expect(read('2024-03-05')).toEqual({ value: 45356, pattern: 'yyyy-mm-dd' })
    expect(read('12:30')).toEqual({ value: 0.5208333333333334, pattern: 'hh:mm' })
    // Hours that were added up.
    expect(read('25:30')).toEqual({ value: 1.0625, pattern: '[h]:mm:ss' })
  })

  it('reads a Korean date where the app is in Korean', () => {
    expect(read('2026년 10월 29일')).toEqual({ value: '2026년 10월 29일' })
    setModuleLang('ko')
    expect(read('2026년 10월 29일')).toEqual({ value: 46324, pattern: getSystemShortDate() })
    expect(read('10월 말')).toEqual({ value: '10월 말' })
    setModuleLang('en')
  })

  it('keeps every digit of a decimal, and long whole numbers as text', () => {
    // 21 characters: Univer took these for texts, and a sum left them out.
    const decimal = '0.1234567890123456789'
    expect(read(decimal)).toEqual({ value: Number(decimal) })
    expect(read('12345678901234567890')).toEqual({ value: '12345678901234567890' })
    expect(read('-12345678901234567890')).toEqual({ value: '-12345678901234567890' })
  })

  it('reads TRUE and FALSE in any case, and leaves words be', () => {
    expect(read('TRUE')).toEqual({ value: true })
    expect(read('false')).toEqual({ value: false })
    expect(read('Trueness')).toEqual({ value: 'Trueness' })
    expect(read('품목-00123')).toEqual({ value: '품목-00123' })
    expect(read('')).toEqual({ value: null })
    expect(read(' ')).toEqual({ value: ' ' })
  })

  it('takes a formula, but the ="0123" of an export for its text', () => {
    expect(read('=A1+1')).toEqual({ value: null, formula: '=A1+1' })
    expect(read('=')).toEqual({ value: '=' })
    expect(read('="0123"')).toEqual({ value: '0123' })
  })

  it('misses no text that Univer takes for a number', () => {
    const parts = [
      '1',
      '12',
      '2024',
      '-',
      '/',
      '.',
      ',',
      ' ',
      ':',
      '%',
      '$',
      '₩',
      '€',
      '(',
      ')',
      '+',
    ]
    parts.push(
      'e',
      'E',
      'AM',
      'pm',
      'a',
      'Mar',
      'march',
      'Sept',
      'Monday',
      'sun',
      'T',
      '日',
      '월',
      'x',
    )
    let seed = 7
    const next = (count: number) => (seed = (seed * 48271) % 2147483647) % count
    let numbers = 0
    for (let at = 0; at < 60_000; at += 1) {
      const text = Array.from({ length: 1 + next(7) }, () => parts[next(parts.length)]).join('')
      if (text.trim() !== text || !/\d/.test(text) || /^\d+:\d\d$/.test(text)) continue
      const parsed = getNumfmtParseValueFilter(text)
      const { value } = read(text)
      if (parsed && Math.abs(parsed.v as number) <= Number.MAX_SAFE_INTEGER) {
        numbers += 1
        expect([text, value]).toEqual([text, expect.closeTo(parsed.v as number, 9)])
      } else if (!parsed) expect([text, value]).toEqual([text, text])
    }
    expect(numbers).toBeGreaterThan(1000)
  })
})

describe('tableOfText', () => {
  it('keeps the blank cells before the first text', () => {
    expect(values('\tB1\r\nA2\tB2\r\n')).toEqual([
      [null, 'B1'],
      ['A2', 'B2'],
    ])
    expect(values('\n\tB2')).toEqual([
      [null, null],
      [null, 'B2'],
    ])
  })

  it('reads a cell in quotes with its line breaks, and < and & as they are', () => {
    expect(values('"two\nlines"\t5" pipe\na<b\t&lt;')).toEqual([
      ['two\nlines', '5" pipe'],
      ['a<b', '&lt;'],
    ])
  })

  it('fills up short rows', () => {
    expect(values('1\n2\t3\t4')).toEqual([
      [1, null, null],
      [2, 3, 4],
    ])
  })
})

describe('tableOfHtml', () => {
  const table = (cells: readonly HtmlCell[][]) => {
    const matrix = new ObjectMatrix<HtmlCell>()
    cells.forEach((line, row) => line.forEach((cell, column) => matrix.setValue(row, column, cell)))
    return tableOfHtml(matrix)
  }

  it('leaves blank cells blank and gives every colour as the file has them', () => {
    const { cells, looks } = table([
      [{ v: '\n ', s: { bg: { rgb: 'rgb(255,192,0)' } } }, { v: 'TRUE' }],
    ])
    expect(cells).toEqual([{ value: null }, { value: true }])
    expect(looks).toEqual([{ bg: { rgb: '#FFC000' } }, null])
  })

  it('takes a number with the format Excel named, however long it is', () => {
    const { cells } = table([[{ v: 0.5208333333333334, s: { n: { pattern: 'h:mm;@' } } }]])
    expect(cells).toEqual([{ value: 0.5208333333333334, pattern: 'h:mm;@' }])
  })

  it('keeps the zeros of a cell that was for text, and the format of an amount', () => {
    const { cells, texts } = table([
      [{ v: '\uFDD0@\uFDD000123' }, { v: '\uFDD0#,##0_ \uFDD01,234' }],
    ])
    expect(cells).toEqual([
      { value: '00123', pattern: '@' },
      { value: 1234, pattern: '#,##0_ ' },
    ])
    expect(texts).toEqual(['00123', '1,234'])
  })

  it('counts merges from the first cell, and cells that look alike share a format', () => {
    const look = () => ({ bl: 1, cl: { rgb: 'red' } })
    const { merges, looks } = table([
      [
        { v: 'a', rowSpan: 2, colSpan: 1 },
        { v: 'b', s: look() },
      ],
      [{}, { v: 'c', s: look() }],
    ])
    expect(merges).toEqual([{ startRow: 0, endRow: 1, startColumn: 0, endColumn: 0 }])
    expect(looks![1]).toBe(looks![3])
  })

  it('keeps lines and parts that look different, and no others', () => {
    const doc = (dataStream: string, textRuns: object[] = []) =>
      ({ id: 'p', documentStyle: {}, body: { dataStream, textRuns } }) as HtmlCell['p']
    const { rich, cells } = table([
      [
        { v: 'two\rlines', p: doc('two\rlines\r\n') },
        { v: 'bold', p: doc('bold\r\n', [{ st: 0, ed: 2, ts: { bl: 1 } }]) },
        { v: '12\r\n', p: doc('12\r\n') },
      ],
    ])
    expect([...rich.keys()]).toEqual([0, 1])
    expect(cells[2]).toEqual({ value: 12 })
  })
})

describe('tidyStyle', () => {
  it('knows the colours a page writes', () => {
    expect(hexColor('rgb(1, 2, 255)')).toBe('#0102FF')
    expect(hexColor('red')).toBe('#FF0000')
    expect(hexColor('#abc')).toBe('#AABBCC')
    expect(hexColor('rgba(255,0,0,0.5)')).toBe('#FF8080')
    expect(hexColor('rgba(0,0,0,0)')).toBeUndefined()
    expect(hexColor('windowtext')).toBeUndefined()
  })

  it('draws a border of an unknown colour in black', () => {
    const edge = (rgb: string) => ({ s: 1, cl: { rgb } })
    const style = { bl: 1, bd: { b: edge('windowtext'), l: edge('rgb(0,0,255)'), t: null } }
    expect(tidyStyle(style as never)).toEqual({
      bl: 1,
      bd: { b: edge('#000000'), l: edge('#0000FF'), t: null },
    })
  })
})
