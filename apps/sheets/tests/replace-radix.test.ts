import { expect, it, vi } from 'vitest'
import { replacedValue } from '../src/renderer/wide-find'
vi.hoisted(() => {
  Object.assign(globalThis, { Path2D: class {} })
})
it.each(['0x10', '0b10', ' 0O17 '])(
  'keeps pasted identifier %s intact when replacing a number',
  (replacement) => {
    expect(replacedValue({ v: 7 }, '7', /7/g, replacement, false)).toBe(replacement)
  },
)
it('still restores decimal numbers, percentages and scientific notation', () => {
  for (const [value, expected] of [
    ['16', 16],
    ['25%', 0.25],
    ['1e3', 1000],
  ] as const)
    expect(replacedValue({ v: 7 }, '7', /7/g, value, false)).toBe(expected)
})
