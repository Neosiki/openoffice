import { expect, it } from 'vitest'
import { parseWikiHeads } from '../src/main/wiki-heads'

const heading = { kind: 'heading', text: 'Start', level: 1 }
it('keeps a note starting with a thematic break and no metadata end', () => {
  expect(parseWikiHeads('---\n\n# Start\nBody ^ref')).toEqual([
    heading,
    { kind: 'block', id: 'ref', text: 'Body' },
  ])
})
it('recognizes a heading directly after the byte order mark', () => {
  expect(parseWikiHeads('\uFEFF# Start')).toEqual([heading])
})
it('skips a complete BOM-prefixed metadata block', () => {
  expect(parseWikiHeads('\uFEFF---\r\n# Internal\r\n--- \r\n# Start')).toEqual([heading])
})
