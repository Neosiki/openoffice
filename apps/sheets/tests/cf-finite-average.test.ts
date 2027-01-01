import { describe, expect, it } from 'vitest'
import { evaluateThresholdFormula, type ThresholdReader } from '../src/renderer/cf-thresholds'
function reader(values: number[]): ThresholdReader {
  return {
    readValues: async () => values,
    definedName: () => null,
    tableColumn: () => ({
      sheetName: 'Data',
      range: { startRow: 0, endRow: 1, startColumn: 0, endColumn: 0 },
    }),
  }
}
describe('finite averages in conditional-format thresholds', () => {
  it.each([9e307, -9e307])('returns the representable mean %s', async (value) => {
    expect(await evaluateThresholdFormula('AVERAGE($A$1:$A$2)', reader([value, value]))).toBe(value)
  })
  it('handles structured column averages through the same aggregate', async () => {
    expect(await evaluateThresholdFormula('AVERAGE(Sales[Amount])', reader([9e307, 9e307]))).toBe(
      9e307,
    )
  })
  it('keeps ordinary and empty averages unchanged', async () => {
    expect(await evaluateThresholdFormula('AVERAGE($A$1:$A$2)', reader([1, 3]))).toBe(2)
    expect(await evaluateThresholdFormula('AVERAGE($A$1:$A$2)', reader([]))).toBeNull()
  })
})
