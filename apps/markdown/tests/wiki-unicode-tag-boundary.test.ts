import { expect, it } from 'vitest'
import { extractTags } from '../src/main/wiki-index'
it('skips inline hash suffixes across scripts', () => {
  expect(extractTags('word#skip 노트#제목 表#項目 １#test (#진행) #next')).toEqual(['진행', 'next'])
})
it('keeps combining accents inside tags', () => {
  expect(extractTags('#cafe\u0301 #ok')).toEqual(['cafe\u0301', 'ok'])
})
