import { describe, expect, it } from 'vitest'
import { categoryOptionForPattern } from '../src/renderer/number-format'
describe('long-date category ignores display literals', () => {
  it.each([
    'yyyy-mm-dd "dddd"',
    'yyyy-mm-dd "mmmm"',
    'yyyy-mm-dd "aaaa"',
    'yyyy-mm-dd \\d\\d\\d\\d',
    '[DBNum1]yyyy-mm-dd "mmmm"',
    // a removed literal must not join the tokens around it into a long one
    'yyyy-mm-dd dd"x"dd',
    'yyyy-mm-dd dd[Red]dd',
    'yyyy-mm-dd dd\\xdd',
  ])('keeps %s as Short Date', (pattern) => {
    expect(categoryOptionForPattern(pattern)).toBe('Short Date')
  })
  it.each(['dddd, mmmm dd, yyyy', 'yyyy-mm-dd aaaa'])(
    'recognizes real long-date tokens %s',
    (pattern) => {
      expect(categoryOptionForPattern(pattern)).toBe('Long Date')
    },
  )
})
