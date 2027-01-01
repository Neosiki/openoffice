import { expect, it } from 'vitest'
import { wikilinkStart } from '../src/renderer/editor/wikilink'
import { wikiEmbedStart } from '../src/renderer/editor/wikiEmbed'
it.each([1, 2, 3, 4])('handles %i preceding slashes', (count) => {
  const prefix = '\\'.repeat(count)
  const expected = count % 2 ? -1 : count
  expect(wikilinkStart(prefix + '[[Note]]')).toBe(expected)
  expect(wikiEmbedStart(prefix + '![[Photo.png]]')).toBe(expected)
})
