import { expect, it } from 'vitest'
import { parseWikiHeads } from '../src/main/wiki-heads'
import { extractTags, extractWikiTargets } from '../src/main/wiki-index'
it.each(['\r', '\r\n', '\n'])('keeps the same heading and block list with %j breaks', (sep) => {
  const note = ['# Setup', 'Body ^step', '## Details'].join(sep)
  expect(parseWikiHeads(note).map((entry) => entry.text)).toEqual(['Setup', 'Body', 'Details'])
})
it('skips fenced examples in CR-only sources', () => {
  const note = ['~~~', '[[Hidden]] #hidden', '~~~', '[[Real]] #real'].join('\r')
  expect(extractWikiTargets(note)).toEqual(['Real'])
  expect(extractTags(note)).toEqual(['real'])
})
