import { expect, it } from 'vitest'
import { isA1Reference, resolveGoToRef } from '../src/renderer/goto'
it.each(['One!A1,Two!B2', 'One:Three!A1', "'One'!A1,'Two'!B2", "'open!A1"])(
  'rejects %s as a single address',
  (ref) => {
    expect(resolveGoToRef('Area', [{ name: 'Area', ref }])).toBeNull()
  },
)
it('accepts quoted punctuation', () => {
  expect(isA1Reference("'O''Brien, Q1!'!A1:B3")).toBe(true)
})
