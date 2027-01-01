import { describe, expect, it } from 'vitest'
import { compareParagraphs, summarize } from '../src/renderer/editor/compare'

describe('compareParagraphs with Hangul in pieces', () => {
  it('finds only what reads differently', () => {
    const mac = ['제1장 총칙', '목적은 다음과 같다.'].map((text) => text.normalize('NFD'))
    const entries = compareParagraphs(mac, ['제1장 총칙', '목적은 아래와 같다.'])
    expect(summarize(entries)).toEqual({ added: 0, removed: 0, changed: 1 })
    // each side keeps its own text
    expect(entries[0]).toEqual({ kind: 'same', left: mac[0], right: '제1장 총칙' })
  })
})
