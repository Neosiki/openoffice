import { expect, it } from 'vitest'
import { extractTags, extractWikiTargets } from '../src/main/wiki-index'
it('keeps self-link fragments out of tags', () => {
  expect(extractTags('[[#Intro]] #project/one')).toEqual(['project/one'])
})
it('skips embedded and aliased link anchors while retaining their targets', () => {
  const source = '#work ![[노트#요약]] [[양식#안내|문서]] #마감'
  expect(extractTags(source)).toEqual(['work', '마감'])
  expect(extractWikiTargets(source)).toEqual(['노트#요약', '양식#안내'])
})
