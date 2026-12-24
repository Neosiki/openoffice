import { describe, expect, it, vi } from 'vitest'

import { evaluateThresholdFormula, type ThresholdReader } from '../src/renderer/cf-thresholds'

function reader(sheetName: string): ThresholdReader {
  return {
    readValues: vi.fn(async (name, range) => {
      if (name !== sheetName) return null
      return range.startRow === range.endRow ? [7] : [7, 11]
    }),
    definedName: () => null,
    tableColumn: () => null,
  }
}

describe('conditional-format threshold sheet qualifiers', () => {
  it.each(["O'Brien", "Sales'", "'Budget", "Team''s", "팀's"])(
    'unescapes %s before looking up cells and aggregates',
    async (name) => {
      const source = reader(name)
      const quoted = `'${name.replaceAll("'", "''")}'`
      expect(await evaluateThresholdFormula(`${quoted}!$A$1+2`, source)).toBe(9)
      expect(await evaluateThresholdFormula(`SUM(${quoted}!$A$1:$A$2)`, source)).toBe(18)
      expect(source.readValues).toHaveBeenCalledWith(name, expect.any(Object))
    },
  )

  it('still handles ordinary quoted names and leaves unknown sheets unresolved', async () => {
    expect(await evaluateThresholdFormula("'Sales data'!$A$1", reader('Sales data'))).toBe(7)
    expect(await evaluateThresholdFormula("'Missing''s'!$A$1", reader('Sales data'))).toBeNull()
  })

  it('keeps relative-reference fallback semantics on escaped sheet names', async () => {
    const source = reader("O'Brien")
    expect(await evaluateThresholdFormula("'O''Brien'!A1+2", source)).toBe(2)
    expect(source.readValues).not.toHaveBeenCalled()
  })
})
