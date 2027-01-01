/**
 * Charts follow the cells when rows or columns move, whatever prefix the
 * program that wrote them bound the chart namespace to. openpyxl binds none.
 */
import { describe, expect, it } from 'vitest'

import { shiftChartReferences, type StructuralOp } from '../src/gateway/xlsx-structure'

const COLUMN: StructuralOp[] = [{ kind: 'insert-cols', index: 1, count: 1 }]
const ROWS: StructuralOp[] = [{ kind: 'insert-rows', index: 2, count: 2 }]

describe('the references of a chart', () => {
  it.each([
    ['c:', '<c:f>'],
    ['no prefix', '<f>'],
    ['another prefix', '<chart:f>'],
    ['an attribute', '<cx:f dir="row">'],
  ])('move with the cells: %s', (_name, open) => {
    const close = `</${/^<([\w:]+)/.exec(open)![1]}>`
    const chart = (range: string): string => `<ser><val>${open}${range}${close}</val></ser>`
    expect(shiftChartReferences(chart("'예산'!$D$2:$D$3"), '예산', COLUMN)).toBe(
      chart("'예산'!$E$2:$E$3"),
    )
    expect(shiftChartReferences(chart('예산!$D$2:$D$3'), '예산', ROWS)).toBe(
      chart('예산!$D$2:$D$5'),
    )
    // those of another sheet stay
    expect(shiftChartReferences(chart('요약!$D$2:$D$3'), '예산', COLUMN)).toBe(
      chart('요약!$D$2:$D$3'),
    )
  })

  it('are told from other elements that begin with f', () => {
    const xml = '<formatCode>예산!D2</formatCode><c:fmtId val="0"/><firstSliceAng val="0"/>'
    expect(shiftChartReferences(xml, '예산', COLUMN)).toBe(xml)
  })
})
