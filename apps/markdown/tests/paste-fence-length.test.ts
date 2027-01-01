import { expect, it } from 'vitest'
import { normalizePastedMath } from '../src/renderer/editor/math'

it.each(['~~~~', '````'])('keeps shorter markers inside a %s fence literal', (fence) => {
  const code = [
    fence + 'md',
    fence.slice(1),
    '\\(x^2\\)',
    fence + 'x',
    '\\(z^2\\)',
    fence + fence[0],
  ].join('\r\n')
  expect(normalizePastedMath(code + '\r\n\\(y^2\\)')).toBe(code + '\r\n$y^2$')
})
it('protects the rest of an unclosed fence without changing preceding prose', () => {
  const code = '~~~latex\n\\(x^2\\)\n'
  expect(normalizePastedMath('\\(a=b\\)\n' + code)).toBe('$a=b$\n' + code)
})
