import { describe, expect, it } from 'vitest'
import { estimateTextBoxSize } from '../src/renderer/canvas/paper-style'

const width = (text: string) => estimateTextBoxSize(text, 20).width

describe('the width of a new text box', () => {
  it('gives an emoji the room of a Korean letter', () => {
    expect(width('🎉🎉🎉🎉🎉🎉🎉🎉')).toBe(width('가나다라마바사아'))
    // a family is one sign of several code points
    expect(width('👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧')).toBe(width('가나다라마바사아'))
  })

  it('is the same for Korean letters in pieces', () => {
    const text = '회의 안건 정리와 다음 일정'
    expect(width(text.normalize('NFD'))).toBe(width(text))
  })
})
