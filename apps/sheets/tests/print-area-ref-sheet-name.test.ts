import { describe, expect, it } from 'vitest'

import { printAreasFromFormula } from '../src/renderer/print-settings'

describe('print areas on sheets whose names contain error-like text', () => {
  it.each([
    ["'#REF!'!$A$1:$B$2", ['A1:B2']],
    ["'Notes #REF! 2026'!$D$3", ['D3:D3']],
    ["'Bob''s #REF!, notes'!$B$4:$A$1", ['A1:B4']],
    ["'#REF!'!$A$1:$B$2,'#REF!'!$D$3:$E$4", ['A1:B2', 'D3:E4']],
    ["'S'!#REF!,'#REF!'!$D$3", ['D3:D3']],
  ])('keeps valid areas in %s', (formula, expected) => {
    expect(printAreasFromFormula(formula)).toEqual(expected)
  })

  it.each(["'#REF!'!#REF!", '#REF!', "'S'!#REF!,#REF!"])(
    'still skips stale references in %s',
    (formula) => {
      expect(printAreasFromFormula(formula)).toEqual([])
    },
  )

  it('keeps the used-range fallback for an unsupported area', () => {
    expect(printAreasFromFormula("'#REF!'!$A$1:$B$2,'#REF!'!$C:$D")).toEqual([])
  })
})
