import { expect, it } from 'vitest'
import { callsDollar, callsNumberString } from '../src/renderer/number-string'

it('does not treat calls written inside quoted sheet names as functions', () => {
  expect(callsDollar("='DOLLAR(USD)'!A1")).toBe(false)
})
it('does not read a structured header as a call', () => {
  expect(callsNumberString('=SUM(Sales[NUMBERSTRING(1)])')).toBe(false)
})
it('finds a real call after a double quote inside a sheet name', () => {
  expect(callsNumberString(`='A"B'!A1&NUMBERSTRING(B1,1)`)).toBe(true)
})
it('keeps ordinary calls distinct from text', () => {
  expect(callsDollar('="DOLLAR("&dollar (B1)')).toBe(true)
  expect(callsNumberString('="NUMBERSTRING(2)"')).toBe(false)
})
