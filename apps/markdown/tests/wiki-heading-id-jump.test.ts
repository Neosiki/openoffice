import { expect, it } from 'vitest'
import { Schema } from '@tiptap/pm/model'
import { wikiFragmentPosition } from '../src/renderer/editor/wikilink'

const schema = new Schema({
  nodes: { doc: { content: 'heading+' }, heading: { content: 'text*' }, text: {} },
})
function heading(title: string) {
  return schema.node('doc', null, [schema.node('heading', null, [schema.text(title)])])
}
it('follows the unmarked title offered by the fragment menu', () => {
  expect(wikiFragmentPosition(heading('Setup   Steps ^part-1'), 'setup steps')).toBe(1)
})
it('still accepts an existing full heading and direct block link', () => {
  const doc = heading('Setup ^part-1')
  expect(wikiFragmentPosition(doc, 'Setup ^part-1')).toBe(1)
  expect(wikiFragmentPosition(doc, '^part-1')).toBe(1)
})
it('keeps a caret attached to the title literal', () => {
  expect(wikiFragmentPosition(heading('x^2'), 'x')).toBeNull()
})
