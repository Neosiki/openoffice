import { expect, it } from 'vitest'
import { footnoteDefStart, tokenizeFootnoteDefinition } from '../src/renderer/editor/footnote'
it('finds the opening offset on Windows lines', () => {
  expect(footnoteDefStart('a\r\n[^n]: note\r\nend')).toBe(3)
})
it('parses a CRLF body without consuming the next definition', () => {
  let content = ''
  const token = tokenizeFootnoteDefinition('[^n]: text\r\n    more\r\n[^b]: rest\r\n', (body) => {
    content = body
    return []
  })
  expect(token?.raw).toBe('[^n]: text\r\n    more')
  expect(content).toBe('text\nmore\n')
})
