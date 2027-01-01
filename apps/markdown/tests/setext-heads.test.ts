import { expect, it } from 'vitest'
import { parseWikiHeads } from '../src/main/wiki-heads'
it('offers underlined headings in document order', () => {
  expect(parseWikiHeads('Setup\n=====\n\n# Next\n\nMore\r\n---\r\n')).toEqual([
    { kind: 'heading', level: 1, text: 'Setup' },
    { kind: 'heading', level: 1, text: 'Next' },
    { kind: 'heading', level: 2, text: 'More' },
  ])
})
it('keeps a block id on an underlined heading', () => {
  expect(parseWikiHeads('Title ^id\n---')).toEqual([
    { kind: 'heading', text: 'Title', level: 2 },
    { kind: 'block', id: 'id', text: 'Title' },
  ])
})
it('skips horizontal rules, code, frontmatter and list items', () => {
  expect(
    parseWikiHeads(
      '---\nx: y\n---\n\nText\n\n---\n\n    code\n===\n\n- item\n---\n\n~~~\nHidden\n===\n~~~',
    ),
  ).toEqual([])
})
