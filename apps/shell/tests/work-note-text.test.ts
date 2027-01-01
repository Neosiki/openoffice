/** The app's lines of a chat, as an older app shows them */
import { LANGS } from '@genoffice/i18n'
import type { WaitsForDocument, WorkNote } from '@genoffice/project-store/work-api'
import { describe, expect, it } from 'vitest'
import { workNoteText } from '../src/main/projects/work/note-text'

const change = (made: number, left: number): WorkNote => ({
  ...{ note: 'changed', id: 'a', path: 'sub/plan.docx' },
  ...{ made, left },
})
const REASONS: WaitsForDocument[] = [
  ...(['unsaved', 'held', 'detached'] as const),
  ...(['ai-busy', 'recovery', 'same-document'] as const),
]

describe('a line', () => {
  it.each([
    [{ note: 'started', count: 3 }, '문서 3개를 쓰기 시작했습니다.'],
    [{ note: 'started', count: 3, changed: 1 }, '문서 3개를 쓰기 시작했습니다.'],
    [{ note: 'started', count: 3, changed: 3 }, '문서 3개를 고치기 시작했습니다.'],
    [{ note: 'all-made', count: 3 }, '새 문서 3개를 모두 만들었습니다.'],
    [{ note: 'all-made', count: 3, changed: 0 }, '문서 3개를 모두 마쳤습니다.'],
    [{ note: 'all-made', count: 3, changed: 2 }, '문서 3개를 모두 마쳤습니다.'],
    [{ note: 'all-made', count: 3, changed: 3 }, '문서 3개를 모두 고쳤습니다.'],
    [{ note: 'stopped', count: 2, stop: { why: 'gone' } }, '문서 2개를 멈췄습니다.'],
    [
      { note: 'stopped', count: 2, stop: { why: 'cannot', cannot: 'tracked' } },
      '문서 2개는 지금 그대로는 고칠 수 없어 멈췄습니다.',
    ],
    [change(4, 0), 'plan.docx에서 4곳을 고쳤습니다.'],
    [change(0, 0), 'plan.docx에는 바꿀 곳이 없었습니다.'],
    [change(0, 1), 'plan.docx에서 직접 고치신 1곳은 그대로 두었습니다.'],
    [
      change(3, 1),
      'plan.docx에서 3곳을 고쳤습니다. plan.docx에서 직접 고치신 1곳은 그대로 두었습니다.',
    ],
  ] as [WorkNote, string][])('%j', (note, text) => {
    expect(workNoteText('ko', note)).toBe(text)
  })

  it('says in every language what a document waits for, each reason in its own words', () => {
    for (const lang of LANGS) {
      const lines = REASONS.map((reason) =>
        workNoteText(lang, { note: 'waits', id: 'a', name: 'plan.docx', for: reason }),
      )
      expect(new Set(lines).size, lang).toBe(REASONS.length)
      for (const line of lines) expect(line, lang).toMatch(/plan\.docx/)
    }
  })
})
