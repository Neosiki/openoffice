import { expect, it } from 'vitest'
import { Schema } from '@tiptap/pm/model'
import { wikiFragmentPosition } from '../src/renderer/editor/wikilink'
const schema = new Schema({
  nodes: {
    doc: { content: '(paragraph|codeBlock)+' },
    paragraph: { content: 'text*' },
    codeBlock: { content: 'text*', code: true },
    text: {},
  },
})
const sample = schema.node('codeBlock', null, schema.text('example ^abc'))
const paragraph = (text: string) => schema.node('paragraph', null, schema.text(text))
it('ignores a literal marker in a code sample', () => {
  expect(wikiFragmentPosition(schema.node('doc', null, [sample]), '^abc')).toBeNull()
})
it('finds the actual target after the sample', () => {
  const doc = schema.node('doc', null, [sample, paragraph('Target ^abc')])
  expect(wikiFragmentPosition(doc, '^abc')).toBe(sample.nodeSize + 1)
})
it('can still target code via a standalone marker', () => {
  const doc = schema.node('doc', null, [sample, paragraph('^outside')])
  expect(wikiFragmentPosition(doc, '^outside')).toBe(1)
})
