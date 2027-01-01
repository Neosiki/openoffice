import { expect, it } from 'vitest'
import { extractWikiTargets } from '../src/main/wiki-index'

it('distinguishes escaped openers from escaped backslashes', () => {
  expect(extractWikiTargets('\\[[Example]] \\\\[[Real]]![[Photo.png]]')).toEqual([
    'Real',
    'Photo.png',
  ])
})
it('accepts pipes inside display text', () => {
  expect(extractWikiTargets('[[Note#Part|A | B]][[Next]]')).toEqual(['Note#Part', 'Next'])
})
it('does not index stray closing brackets or empty labels', () => {
  expect(extractWikiTargets('[[A]B]] [[Title|]] [[Other|bad]alias]] [[Ok]]')).toEqual(['Ok'])
})
