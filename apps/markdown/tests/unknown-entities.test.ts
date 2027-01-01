import { expect, it } from 'vitest'
import { decodeEntities } from '../src/renderer/editor/inlineTokens'
it.each(['&notebook;', '&copycat;', '&unknown;', '&ampersand;'])(
  'preserves the entire unknown name %s',
  (entity) => {
    expect(decodeEntities(entity)).toBe(entity)
  },
)
it('still decodes complete named and numeric entities', () => {
  expect(decodeEntities('&not;&copy;&amp;&#x2B;')).toBe('¬©&+')
})
