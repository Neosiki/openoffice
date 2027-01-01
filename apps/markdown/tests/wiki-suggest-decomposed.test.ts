import { describe, expect, it } from 'vitest'
import { filterWikiHeads, filterWikiNotes } from '../src/renderer/editor/wikiSuggest'

const mac = (text: string) => text.normalize('NFD')

describe('suggestions with Hangul in pieces', () => {
  it('finds a note by its name and by its folder', () => {
    const file = mac('주간 회의록.md')
    const note = {
      path: `/v/${file}`,
      file,
      name: mac('주간 회의록'),
      relPath: mac(`회의/${file}`),
    }
    expect(filterWikiNotes([note], '회의록')).toEqual([note])
    expect(filterWikiNotes([note], '회의/주간')).toEqual([note])
    expect(filterWikiNotes([note], '월간')).toEqual([])
  })

  it('finds a heading and a block', () => {
    const heads = [
      { kind: 'heading' as const, text: mac('예산 검토'), level: 2 },
      { kind: 'block' as const, id: 'a1', text: mac('다음 일정') },
    ]
    expect(filterWikiHeads(heads, '예산')).toHaveLength(1)
    expect(filterWikiHeads(heads, '^일정')).toHaveLength(1)
  })
})
