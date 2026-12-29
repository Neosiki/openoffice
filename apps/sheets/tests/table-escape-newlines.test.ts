import { expect, it } from 'vitest'
import { guardLiteralNewlines } from '../src/renderer/formula-lexer-fix'
it.each(["Sales['#Total]", "Sales[Cost']USD]", "Sales[Rate'[]"])(
  'protects a multiline string after %s',
  (header) => {
    const prefix = '=' + header + '&'
    expect(guardLiteralNewlines(prefix + '"a\nb"')).toBe(prefix + '"a\uFDD1b"')
  },
)
it('keeps line breaks in structured names and between tokens', () => {
  expect(guardLiteralNewlines("=Sales['#\nTotal]&\nA1")).toBe("=Sales['#\nTotal]&\nA1")
})
