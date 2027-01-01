import { expect, it } from 'vitest'
import { parseConsolidateReference } from '../src/renderer/consolidate'
it('accepts a bare Korean qualifier with an anchored range', () => {
  expect(parseConsolidateReference('매출!$B$2:$D$9')).toEqual({
    sheetName: '매출',
    range: { startRow: 1, startColumn: 1, endRow: 8, endColumn: 3 },
  })
})
it('accepts mixed-script names while retaining the quoting rule for spaces', () => {
  expect(parseConsolidateReference('지점2_東京!A1')?.sheetName).toBe('지점2_東京')
  expect(parseConsolidateReference('서울 지점!A1')).toBeNull()
  expect(parseConsolidateReference("'서울 지점'!A1")?.sheetName).toBe('서울 지점')
})
