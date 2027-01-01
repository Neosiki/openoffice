import { describe, expect, it } from 'vitest'
import { isBookmarkName } from '../src/renderer/editor/bookmark-name'

describe('isBookmarkName', () => {
  it('takes letters of every script, as Word does', () => {
    for (const name of ['Conclusion', '_Ref1', '결론', '제3장_요약', '結論', 'まとめ', 'Résumé'])
      expect(isBookmarkName(name), name).toBe(true)
  })

  it('refuses what Word refuses', () => {
    for (const name of ['', '3장', '결론 요약', 'a-b', '결론!', '가'.repeat(41)])
      expect(isBookmarkName(name), name).toBe(false)
    expect(isBookmarkName('가'.repeat(40))).toBe(true)
  })
})
