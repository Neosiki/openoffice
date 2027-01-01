import { expect, it } from 'vitest'
import { splitSheetRange } from '../src/renderer/control'
it('decodes quotes inside a quoted worksheet prefix', () => {
  expect(splitSheetRange("'O''Brien! Q1'!b2")).toEqual({ sheet: "O'Brien! Q1", range: 'B2' })
  expect(splitSheetRange("O''Brien!C3")?.sheet).toBe("O''Brien")
})
