import { expect, it } from 'vitest'
import { extractTags } from '../src/main/wiki-index'
it('leaves escaped hashes in prose', () => {
  expect(extractTags('use \\#literal and \\#제목 then #real')).toEqual(['real'])
})
it('counts escape pairs before a tag', () => {
  expect(extractTags('\\\\#one \\\\\\#two \\\\\\\\#three')).toEqual(['one', 'three'])
})
it('keeps an unescaped occurrence after a literal one', () => {
  expect(extractTags('\\#item #other #item')).toEqual(['other', 'item'])
})
