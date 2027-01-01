import { expect, it } from 'vitest'
import { extractTags, extractWikiTargets } from '../src/main/wiki-index'

it.each([
  '앞 `` [[예시]] #예시 `` 뒤 [[진짜]] #진짜',
  '앞 `` ` [[예시]] #예시 ``` `` 뒤 [[진짜]] #진짜',
  '앞 ``` `` [[예시]] #예시 ``` 뒤 [[진짜]] #진짜',
  '앞 ` [[예시]] #예시 ` 뒤 [[진짜]] #진짜',
  '앞 `` [[진짜]] #진짜 ` [[예시]] #예시 `',
  '앞 ``` [[진짜]] #진짜 ``',
  '앞 ```` #예시 ```` [[진짜]] `` [[예시]] `` #진짜',
  '앞 \\` [[진짜]] #진짜 `',
  '앞 ` [[예시]] #예시 \\` [[진짜]] #진짜',
])('indexes only prose in %s', (line) => {
  expect(extractWikiTargets(line)).toEqual(['진짜'])
  expect(extractTags(line)).toEqual(['진짜'])
})
