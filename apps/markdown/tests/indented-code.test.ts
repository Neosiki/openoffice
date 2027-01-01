import { expect, it } from 'vitest'
import { parseWikiHeads } from '../src/main/wiki-heads'
import { extractTags, extractWikiTargets } from '../src/main/wiki-index'
it.each(['    ', '\t', '  \t'])('excludes indented examples with prefix %j', (indent) => {
  const source = indent + '[[Fake]] #fake ^demo\n\n[[Real]] #real ^real'
  expect(extractWikiTargets(source)).toEqual(['Real'])
  expect(extractTags(source)).toEqual(['real'])
  expect(parseWikiHeads(source).map((entry) => entry.text)).toEqual(['[[Real]] #real'])
})
it('keeps continuations in paragraphs and list items', () => {
  const source = 'Paragraph\n    [[Inside]] #inside\n\n- item\n    [[Nested]] #nested'
  expect(extractWikiTargets(source)).toEqual(['Inside', 'Nested'])
  expect(extractTags(source)).toEqual(['inside', 'nested'])
})

it('does not open a fence on a tab-indented sample', () => {
  const source = '\t~~~\n\n[[Real]] #real'
  expect(extractWikiTargets(source)).toEqual(['Real'])
  expect(extractTags(source)).toEqual(['real'])
})

it.each([
  ['a nested item', '- item\n\n    - nested [[Real]] #real ^id'],
  ['a tabbed item', '- item\n\n\t- nested [[Real]] #real ^id'],
  ['a second paragraph', '1. item\n\n    more [[Real]] #real ^id'],
  ['a paragraph after two blank lines', '* item\n\n\n    more [[Real]] #real ^id'],
  ['a block under a paragraph of the item', '- item\n\n  text\n\n    - deep [[Real]] #real ^id'],
  ['a footnote', '[^1]: note\n\n    more [[Real]] #real ^id'],
])('indexes %s after a blank line', (_, source) => {
  expect(extractWikiTargets(source)).toEqual(['Real'])
  expect(extractTags(source)).toEqual(['real'])
  expect(parseWikiHeads(source)).toMatchObject([{ kind: 'block', id: 'id' }])
})

it.each(['Text', '# Title', '---'])('takes an indent after a list and %j for code again', (end) => {
  const source = `- item\n\n${end}\n\n    [[Fake]] #fake ^fake`
  expect(extractWikiTargets(source)).toEqual([])
  expect(extractTags(source)).toEqual([])
  expect(parseWikiHeads(source).filter((entry) => entry.kind === 'block')).toEqual([])
})
