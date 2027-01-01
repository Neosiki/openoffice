import { expect, it } from 'vitest'
import { primaryCellOf } from '../src/renderer/mcp-sheet-refs'

const focus = (range: string) => primaryCellOf([{ op: 'clear_range', sheetId: 'sheet-1', range }])

it.each(['Sales2026', 'XFE1', 'A0', 'A1048577', 'XFE:XFF'])(
  'avoids an impossible focus target for %s',
  (range) => {
    expect(focus(range)).toBeUndefined()
  },
)

it('retains absolute and whole-column focus targets at the grid edges', () => {
  expect(focus("'Team A'!$XFD$1048576")).toBe('$XFD$1048576')
  expect(focus('$XFD:$XFD')).toBe('XFD1')
})
