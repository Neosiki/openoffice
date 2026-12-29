import { afterEach, describe, expect, it, vi } from 'vitest'

import { parseNotes, parseTranscript } from '../src/model/parse'

afterEach(() => {
  vi.restoreAllMocks()
})

/** First minted id is known, so a later file id can collide with it; later mints stay unique. */
function mintKnownIds(): void {
  let n = 0
  vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((array) => {
    n += 1
    ;(array as Uint8Array).fill(n === 1 ? 0xaa : 0xb0 + n)
    return array
  })
}

describe('ids that had to be made again', () => {
  it('stay unique when a later turn already uses the minted id', () => {
    mintKnownIds()
    const { transcript } = parseTranscript({
      speakers: [{ id: 'a', name: 'A' }],
      turns: [
        { id: 'same', speaker: 'a', startMs: 0, endMs: 1000, text: 'one', words: [] },
        { id: 'same', speaker: 'a', startMs: 1000, endMs: 2000, text: 'two', words: [] },
        {
          // parseTranscript mints a lost-speaker id first, then the replacement for `same`.
          id: 'b2b2b2b2b2b2b2b2',
          speaker: 'a',
          startMs: 2000,
          endMs: 3000,
          text: 'three',
          words: [],
        },
      ],
    })
    const ids = transcript.turns.map((turn) => turn.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('stay unique when a later mark already uses the minted id', () => {
    mintKnownIds()
    const { notes } = parseNotes({
      items: [
        { id: 'same', kind: 'mark', atMs: 0, text: '' },
        { id: 'same', kind: 'mark', atMs: 100, text: '' },
        { id: 'aaaaaaaaaaaaaaaa', kind: 'memo', atMs: 200, text: 'kept' },
      ],
    })
    const ids = notes.items.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
