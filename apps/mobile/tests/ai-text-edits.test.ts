import { describe, expect, it } from 'vitest'
import { createAiTextEdits, withoutEdit } from '../src/renderer/editors/shared/aiTextEdits'

// Taking an AI run back must not take what the person typed after it.

describe('taking one edit out of a text', () => {
  const before = '# 할 일\n\n- 회의록\n- 안내문\n'
  const after = '# 할 일\n\n- 회의록 정리\n- 안내문\n'

  it('goes back exactly when nothing was typed since', () => {
    expect(withoutEdit(before, after, after)).toBe(before)
  })

  it('keeps what was typed before and after the edited part', () => {
    expect(withoutEdit(before, after, `Qwe${after}`)).toBe(`Qwe${before}`)
    expect(withoutEdit(before, after, `${after}끝`)).toBe(`${before}끝`)
  })

  it('keeps what was typed on both sides of the edited part', () => {
    expect(withoutEdit(before, after, `Qwe${after}끝`)).toBe(`Qwe${before}끝`)
  })

  it('does not guess between two places with the same words', () => {
    expect(withoutEdit('가', '나', 'x나y나z')).toBeNull()
  })

  it('says so when the edited part itself was changed', () => {
    expect(withoutEdit(before, after, after.replace('정리', '정돈'))).toBeNull()
  })

  it('leaves a text the edit is already gone from', () => {
    expect(withoutEdit(before, after, before)).toBe(before)
  })

  it('puts back what the AI deleted', () => {
    const deleted = before.replace('- 안내문\n', '')
    expect(withoutEdit(before, deleted, `새 줄\n${deleted}`)).toBe(`새 줄\n${before}`)
  })
})

describe('taking a whole run back', () => {
  it('takes out every edit of the run, the last one first', () => {
    const edits = createAiTextEdits()
    edits.add('가 나 다', '라 나 다')
    edits.add('라 나 다', '라 나 마')
    expect(edits.without('라 나 마')).toBe('가 나 다')
    expect(edits.without('!라 나 마?')).toBe('!가 나 다?')
    // typed between the two edited parts
    expect(edits.without('라 나나 마')).toBe('가 나나 다')
    expect(edits.without('라 나 바마')).toBe('가 나 바다')
  })
})

describe('the edits as lines of the change card', () => {
  const edits = createAiTextEdits()
  edits.add('# 안내\n\n장소: 소강당\n', '# 안내\n\n장소: 대강당\n')
  edits.add('# 안내\n\n장소: 대강당\n', '# 안내\n\n장소: 대강당\n\n붙임 1부\n')

  it('says what went and what came, in whole words', () => {
    expect(edits.lines()).toEqual([
      { kind: 'replace', from: '소강당', to: '대강당', showable: true },
      { kind: 'insert', to: '붙임 1부', showable: true },
    ])
  })

  it('reads a table row as its cells', () => {
    const row = createAiTextEdits()
    row.add('| 가 | 1 |\n', '| 가 | 1 |\n| 쉬는 시간 | 14:40 | |\n')
    expect(row.lines()[0]!.to).toBe('쉬는 시간 · 14:40')
  })

  it('finds each place in the text as it is now', () => {
    const now = '새 줄\n# 안내\n\n장소: 대강당\n\n붙임 1부\n'
    const at = (index: number) => {
      const place = edits.placeOf(index, now)!
      return now.slice(place.start, place.end).trim()
    }
    // the whole word, not the one letter that differs
    expect(at(0)).toBe('대강당')
    expect(at(1)).toBe('붙임 1부')
    expect(edits.placeOf(1, '# 안내\n')).toBeNull()
  })
})
