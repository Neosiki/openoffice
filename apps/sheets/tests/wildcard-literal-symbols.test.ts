import { expect, it } from 'vitest'
import { wildcardPattern } from '../src/renderer/formula-scalars'
it.each([
  ['X-*', 'x-test'],
  ['~~', '~'],
  ['a~~b*', 'a~bc'],
])('matches %s', (pattern, value) => {
  expect(wildcardPattern(pattern).test(value)).toBe(true)
})
it('retains literal wildcard operators and regex punctuation', () => {
  const re = wildcardPattern('~*~?.')
  expect(re.test('*?.')).toBe(true)
  expect(re.test('*?z')).toBe(false)
})
