/**
 * Which text of a document at the start of a conversation still backs a
 * value now: the pieces that stayed in the same order, split wherever a wall
 * stands, a withheld piece was, or two pieces stopped being neighbours.
 */
import { describe, expect, it } from 'vitest'
import {
  alignEvidencePieces,
  alignSequences,
  INFOGRAPHIC_ALIGN_LIMITS,
  survivingEvidence,
} from '../src/infographics/index'

function lcs(a: readonly number[], b: readonly number[]): number {
  const row = new Array<number>(b.length + 1).fill(0)
  for (const x of a) {
    let diagonal = 0
    for (let j = 1; j <= b.length; j++) {
      const up = row[j]!
      row[j] = x === b[j - 1] ? diagonal + 1 : Math.max(row[j]!, row[j - 1]!)
      diagonal = up
    }
  }
  return row[b.length]!
}

describe('alignSequences', () => {
  it('matches a longest common subsequence in order', () => {
    let seed = 11
    const next = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % n
    }
    for (let round = 0; round < 200; round++) {
      const a = Array.from({ length: next(25) }, () => next(4))
      const b = Array.from({ length: next(25) }, () => next(4))
      const match = alignSequences(a, b)!
      let last = -1
      let count = 0
      match.forEach((j, i) => {
        if (j < 0) return
        expect(j).toBeGreaterThan(last)
        expect(b[j]).toBe(a[i])
        last = j
        count++
      })
      expect(count).toBe(lcs(a, b))
    }
  })

  it('keeps the limits of the HTML editor: 2,000 edits and 20 million steps', () => {
    expect(INFOGRAPHIC_ALIGN_LIMITS).toEqual({ edits: 2000, steps: 20_000_000 })
    const a = Array.from({ length: 50 }, (_, i) => i)
    const b = Array.from({ length: 50 }, (_, i) => i + 100)
    expect(alignSequences(a, b, { edits: 20, steps: 1e9 })).toBeNull()
    expect(alignSequences(a, b, { edits: 1000, steps: 10 })).toBeNull()
  })
})

describe('alignEvidencePieces', () => {
  it('keeps the pieces still in place and breaks where neighbours were parted', () => {
    const result = alignEvidencePieces(['a', 'b', null, 'c', 'd'], ['a', 'x', 'b', 'c', 'd'])!
    expect(result.kept).toEqual([true, true, false, true, true])
    // b no longer follows a; the withheld piece is cut and c follows a cut piece
    expect(result.breakBefore).toEqual([false, true, true, false, false])
  })

  it('never matches a withheld piece, even against another withheld piece', () => {
    const result = alignEvidencePieces([null, 'a'], [null, 'a'])!
    expect(result.kept).toEqual([false, true])
  })

  it('gives up past its limits', () => {
    expect(alignEvidencePieces(['a', 'b'], ['c', 'd'], { edits: 1, steps: 100 })).toBeNull()
  })
})

describe('survivingEvidence', () => {
  const START = [
    ['Sales 2024', 'Seoul 45', 'Busan 25'],
    ['Staff', 'Planning 5'],
  ]

  it('keeps an unchanged document whole, one passage per part', () => {
    expect(survivingEvidence(START, START)).toEqual([
      'Sales 2024 Seoul 45 Busan 25',
      'Staff Planning 5',
    ])
  })

  it('does not join two parts, even when the walls between them go', () => {
    expect(survivingEvidence(START, [START.flat()])).toEqual([
      'Sales 2024 Seoul 45 Busan 25',
      'Staff Planning 5',
    ])
  })

  it('splits where a new wall now stands between two pieces', () => {
    const now = [['Sales 2024', 'Seoul 45'], ['Busan 25'], ['Staff', 'Planning 5']]
    expect(survivingEvidence(START, now)).toEqual([
      'Sales 2024 Seoul 45',
      'Busan 25',
      'Staff Planning 5',
    ])
  })

  it('leaves out a changed piece and splits around it', () => {
    const now = [
      ['Sales 2024', 'Seoul 50', 'Busan 25'],
      ['Staff', 'Planning 5'],
    ]
    expect(survivingEvidence(START, now)).toEqual(['Sales 2024', 'Busan 25', 'Staff Planning 5'])
  })

  it('never offers text written since the start, and splits around an insertion', () => {
    const now = [
      ['Sales 2024', 'Incheon 30', 'Seoul 45', 'Busan 25'],
      ['Staff', 'Planning 5'],
    ]
    const out = survivingEvidence(START, now)!
    expect(out).toEqual(['Sales 2024', 'Seoul 45 Busan 25', 'Staff Planning 5'])
    expect(out.join('\n')).not.toContain('Incheon')
  })

  it('matches a moved piece at most once, in order', () => {
    const out = survivingEvidence([['a 1', 'b 2', 'c 3']], [['b 2', 'c 3', 'a 1']])!
    expect(out).toEqual(['b 2 c 3'])
    // a swap keeps at most one of the two, never both
    const swapped = survivingEvidence([['a 1'], ['b 2']], [['b 2'], ['a 1']])!
    expect(swapped.length).toBeLessThanOrEqual(1)
  })

  it('matches a copied piece once', () => {
    expect(survivingEvidence([['a 1']], [['a 1', 'a 1']])).toEqual(['a 1'])
    expect(survivingEvidence([['a 1', 'a 1']], [['a 1']])).toEqual(['a 1'])
  })

  it('never quotes across a withheld piece, in either document', () => {
    expect(survivingEvidence([['Seoul', null, '45']], [['Seoul', null, '45']])).toEqual([
      'Seoul',
      '45',
    ])
    expect(survivingEvidence([['Seoul', '45']], [['Seoul', null, '45']])).toEqual(['Seoul', '45'])
  })

  it('keeps a withheld mark inside a piece as it is, so no quote crosses it', () => {
    const piece = 'Seoul ￼ 45'
    expect(survivingEvidence([[piece]], [[piece]])).toEqual([piece])
  })

  it('compares pieces with whitespace collapsed and skips empty ones', () => {
    expect(
      survivingEvidence([['  Seoul\n 45 ', ' ', 'Busan 25']], [['Seoul 45', 'Busan  25']]),
    ).toEqual(['Seoul 45 Busan 25'])
  })

  it('backs nothing when nothing survives', () => {
    expect(survivingEvidence(START, [['other'], []])).toEqual([])
    expect(survivingEvidence([], [])).toEqual([])
  })

  it('backs nothing when the documents are too far apart to align', () => {
    const before = [Array.from({ length: 1100 }, (_, i) => `old ${i}`)]
    const after = [Array.from({ length: 1100 }, (_, i) => `new ${i}`)]
    expect(survivingEvidence(before, after)).toBeNull()
    expect(survivingEvidence(START, [['x']], { edits: 2, steps: 1e9 })).toBeNull()
  })
})
