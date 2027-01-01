import { expect, it } from 'vitest'
import { readSourceText, writeSourceText } from '../src/shared/source-text'

it('does not add a blank line when pasted text ends in CR in a CRLF file', () => {
  const { format } = readSourceText('\uFEFFold\r\n')
  const saved = writeSourceText('one\rtwo\r', format)
  expect(saved).toBe('\uFEFFone\r\ntwo\r\n')
  expect(readSourceText(saved).text).toBe('one\ntwo\n')
})
it('normalizes mixed pasted endings without losing intentional blank lines', () => {
  const { format } = readSourceText('old\n')
  expect(writeSourceText('one\r\ntwo\r\rthree\n', format)).toBe('one\ntwo\n\nthree\n')
})
it('keeps the last line unterminated when required', () => {
  const { format } = readSourceText('old\r\ntext')
  expect(writeSourceText('one\rtwo', format)).toBe('one\r\ntwo')
})
