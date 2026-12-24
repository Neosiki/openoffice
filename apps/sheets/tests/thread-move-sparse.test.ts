import { describe, expect, it, vi } from 'vitest'

import { ThreadStore, type CellRange } from '../src/renderer/threaded-comments'

const from: CellRange = { startRow: 0, endRow: 999_999, startColumn: 0, endColumn: 3 }

// Abort the old dense walk after a bounded amount of work instead of hanging the test.
function destination(): CellRange {
  let reads = 0
  return {
    startRow: 10,
    endRow: 1_000_009,
    startColumn: 8,
    get endColumn() {
      if (++reads > 100) throw new Error('Destination scanned empty cells')
      return 11
    },
  }
}

describe('sparse threaded-comment moves', () => {
  it('does no grid-area scan when both maps are empty', () => {
    const store = new ThreadStore()
    const changed = vi.fn()
    store.onChange = changed
    expect(() => store.moveRange('s1', from, 's2', destination())).not.toThrow()
    expect(changed).not.toHaveBeenCalled()
  })

  it('moves sparse entries and overwrites only destination threads', () => {
    const store = new ThreadStore()
    const moving = store.add('s1', 2, 1, 'Moving')
    store.add('s1', 0, 5, 'Outside source')
    store.add('s2', 500_000, 9, 'Overwritten')
    store.add('s2', 50, 12, 'Outside destination')
    expect(() => store.moveRange('s1', from, 's2', destination())).not.toThrow()
    expect(store.get('s1', 2, 1)).toBeNull()
    expect(store.get('s1', 0, 5)?.text).toBe('Outside source')
    expect(store.get('s2', 12, 9)).toMatchObject({ id: moving.id, text: 'Moving' })
    expect(store.get('s2', 500_000, 9)).toBeNull()
    expect(store.get('s2', 50, 12)?.text).toBe('Outside destination')
  })

  it('also moves converted-note author metadata without scanning blank cells', () => {
    const store = new ThreadStore()
    store.setAuthor('Example author')
    store.add('s1', 4, 1, 'Converted')
    store.convertToNote('s1', 4, 1)
    expect(() => store.moveRange('s1', from, 's2', destination())).not.toThrow()
    expect(store.convertedAuthor('s1', 4, 1)).toBeNull()
    expect(store.convertedAuthor('s2', 14, 9)).toBe('Example author')
  })
})
