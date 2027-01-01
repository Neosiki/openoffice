import { expect, it } from 'vitest'
import { tokenizeFootnoteDefinition } from '../src/renderer/editor/footnote'
it('keeps a long blank run before an indented footnote continuation', () => {
  const gap = '\n'.repeat(200000)
  const raw = '[^note]: first\n' + gap + '    last'
  let body = ''
  const token = tokenizeFootnoteDefinition(raw + '\n\nAfter', (text) => {
    body = text
    return []
  })
  expect(token?.raw).toBe(raw)
  expect(body).toBe('first\n' + gap + 'last\n')
})
