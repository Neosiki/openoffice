import { expect, it } from 'vitest'
import { extractTags, extractWikiTargets } from '../src/main/wiki-index'

it.each([
  ['~~~~', '~~~'],
  ['````', '```'],
  ['```', '```js'],
])('ignores %s examples containing %s', (start, inner) => {
  const text = [
    start + 'md',
    inner,
    '[[Example]] #hidden',
    '  ' + start + '  ',
    '[[Real]] #shown',
  ].join('\r\n')
  expect(extractWikiTargets(text)).toEqual(['Real'])
  expect(extractTags(text)).toEqual(['shown'])
})
it('accepts a longer closing run and keeps inline code out of the index', () => {
  const text = '~~~\n[[No]]\n~~~~\n`#code` #yes'
  expect(extractTags(text)).toEqual(['yes'])
  expect(extractWikiTargets(text)).toEqual([])
})
