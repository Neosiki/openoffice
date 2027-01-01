import { expect, it, vi } from 'vitest'
import { coerceReplaceValue } from '../src/renderer/lazy-find'

vi.mock('../src/renderer/univer-sync', () => ({}))
vi.mock('../src/renderer/i18n/locale', () => ({ t: (key: string) => key }))

it.each(['0x10', ' 0B11 ', '0o17'])('keeps replacement %s verbatim in a numeric cell', (value) => {
  expect(coerceReplaceValue(7, value)).toBe(value)
})
it('still restores finite signed decimals and scientific notation', () => {
  expect(coerceReplaceValue(7, ' -.25E+2 ')).toBe(-25)
  expect(coerceReplaceValue(7, '+3.')).toBe(3)
  expect(coerceReplaceValue(7, '1e400')).toBe('1e400')
  expect(coerceReplaceValue(7, '  ')).toBe('  ')
})
