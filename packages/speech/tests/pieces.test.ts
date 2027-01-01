import { describe, expect, it } from 'vitest'
import { evened, hearNote, quietEnd, turnsOf, wordsOf } from '../host/pieces.mjs'

const RATE = 16000
type Task = Parameters<typeof hearNote>[0]
type Token = [string, number, number, boolean]

/** Loud sound, silent from `from` to `to` (seconds). */
const sound = (seconds: number, quiet: [number, number][] = []) =>
  Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) =>
    quiet.some(([from, to]) => i >= from * RATE && i < to * RATE) ? 0 : Math.sin(i / 5) / 2,
  )
const one = (seconds: number) => [{ voice: 1, startMs: 0, endMs: seconds * 1000 }]

/** Every part is heard as one word, in its first tenth of a second. */
async function run(pcm: Float32Array, rest: Partial<Task> = {}) {
  const lengths: number[] = []
  const pieces = []
  const steps = hearNote({
    read: async (from, to) => pcm.slice((from * RATE) / 1000, (to * RATE) / 1000),
    hear: async (part): Promise<Token[]> => {
      lengths.push(part.length / RATE)
      return [[`${lengths.length}`, 0, 100, false]]
    },
    stretches: one(pcm.length / RATE),
    fromMs: 0,
    durationMs: Math.floor(pcm.length / 16),
    gaps: [],
    ...rest,
  })
  for await (const piece of steps) pieces.push(piece)
  return { pieces, lengths }
}
const talk = (...turns: [voice: number, startMs: number, endMs: number][]) =>
  turns.map(([voice, startMs, endMs]) => ({ voice, startMs, endMs }))

describe('where a piece ends', () => {
  it('is where it is quiet when one person speaks on, not in a word', () => {
    const at = quietEnd(sound(30, [[21, 21.5]])) / RATE
    expect(at).toBeGreaterThan(21)
    expect(at).toBeLessThan(21.5)
  })

  it('leaves no hole, and the last one ends with the note', async () => {
    const quiet: [number, number][] = [
      [85, 85.4],
      [160, 160.4],
    ]
    const { pieces } = await run(sound(250, quiet))
    expect(pieces.map(({ startMs }) => startMs)).toEqual([
      0,
      ...pieces.slice(0, -1).map((p) => p.endMs),
    ])
    expect(pieces[0]!.endMs).toBeGreaterThan(85_000)
    expect(pieces[0]!.endMs).toBeLessThan(85_400)
    expect(pieces.at(-1)!.endMs).toBe(250_000)
  })

  it('is between two turns when people take them, the latest there is', async () => {
    const stretches = talk([1, 0, 40_000], [2, 41_000, 70_000], [1, 70_800, 200_000])
    const { pieces } = await run(sound(200), { stretches })
    expect(pieces[0]!.endMs).toBe(70_400)
    // The one turn that is left is longer than a piece.
    expect(pieces[1]!.endMs).toBeGreaterThan(130_000)
  })

  it('is not in a turn that another one only interrupts', async () => {
    const stretches = talk([1, 0, 80_000], [2, 50_000, 51_000], [2, 80_600, 100_000])
    const { pieces } = await run(sound(100), { stretches })
    expect(pieces[0]!.endMs).toBe(80_300)
  })

  it('is where it is quiet between two turns, as somebody may speak there', async () => {
    const stretches = talk([1, 0, 70_000], [2, 80_000, 200_000])
    const { pieces } = await run(sound(200, [[71, 71.5]]), { stretches })
    expect(pieces[0]!.endMs).toBeGreaterThan(71_000)
    expect(pieces[0]!.endMs).toBeLessThan(71_500)
  })

  it('is at a gap of the recording, and what goes on there gets the same pieces', async () => {
    const stretches = talk([1, 0, 40_000], [2, 41_000, 70_000], [1, 72_000, 200_000])
    const whole = await run(sound(200), { stretches, gaps: [55_000] })
    expect(whole.pieces[0]!.endMs).toBe(55_000)
    const later = await run(sound(200), { stretches, gaps: [55_000], fromMs: 55_000 })
    const places = (of: typeof whole.pieces) => of.map(({ startMs, endMs }) => [startMs, endMs])
    expect(places(later.pieces)).toEqual(places(whole.pieces.slice(1)))
  })
})

describe('what is heard', () => {
  it('is every voice by itself, with a little around it, and nothing where nobody speaks', async () => {
    const stretches = talk([1, 1000, 3000], [2, 3500, 5000], [1, 9000, 9500])
    const { pieces, lengths } = await run(sound(20, [[5, 9]]), { stretches, durationMs: 9500 })
    expect(lengths).toEqual([2.3, 1.8, 0.65])
    expect(pieces).toMatchObject([{ startMs: 0, endMs: 9500, text: '1 2 3' }])
    expect(pieces[0]!.words.map(({ startMs }) => startMs)).toEqual([850, 3350, 8850])
  })

  it('goes on over the pauses of one voice, but not over another', () => {
    const turns = talk(
      [1, 0, 1000],
      [1, 2000, 3000],
      [2, 3100, 3200],
      [1, 3300, 4000],
      [1, 6000, 7000],
    )
    expect(turnsOf(turns)).toEqual(
      talk([1, 0, 3000], [2, 3100, 3200], [1, 3300, 4000], [1, 6000, 7000]),
    )
  })

  it('is not one voice twice where another is found for a few flashes', async () => {
    const flashes = Array.from({ length: 9 }, (_, i) => [2, 1000 + i * 400, 1060 + i * 400])
    const turns = talk([1, 0, 5000], ...(flashes as [number, number, number][]))
    expect(turnsOf(turns)).toEqual(talk([1, 0, 5000]))
    expect((await run(sound(5), { stretches: turns })).lengths).toEqual([5])
    // A short word alone is one.
    expect(turnsOf(talk([1, 0, 1000], [2, 1500, 1580]))).toHaveLength(2)
  })

  it('is told in the order it was said when two speak at once', async () => {
    const stretches = talk([1, 0, 9000], [2, 2000, 3000])
    const hear = async (part: Float32Array): Promise<Token[]> =>
      part.length > 5 * RATE
        ? [
            ['a', 0, 100, false],
            ['c', 5000, 5100, false],
          ]
        : [['b', 200, 300, false]]
    const { pieces } = await run(sound(10), { stretches, hear })
    expect(pieces[0]!.text).toBe('a b c')
  })

  it('is also what nobody was given, as loud as speech and long enough', async () => {
    const stretches = talk([1, 0, 3000], [2, 9000, 12_000])
    const quiet: [number, number][] = [
      [3, 5],
      [7, 9],
    ]
    const { pieces, lengths } = await run(sound(12, quiet), { stretches })
    expect(lengths).toEqual([3.15, 3.15, 5.7])
    expect(pieces[0]!.text).toBe('1 3 2')
    // Softly, somebody else is meant; for a moment, it is no speech.
    const soft = sound(12, quiet).map((x, i) => (i > 4 * RATE && i < 8 * RATE ? x / 5 : x))
    expect((await run(soft, { stretches })).lengths).toHaveLength(2)
    const short = sound(12, [
      [3, 5],
      [5.3, 9],
    ])
    expect((await run(short, { stretches })).lengths).toHaveLength(2)
    expect((await run(sound(5), { stretches: talk([1, 0, 4000]) })).lengths).toEqual([4.15])
  })

  it('goes by the turn before where a piece has none', async () => {
    const stretches = talk([1, 0, 40_000])
    const far = sound(200).map((x) => x / 100)
    expect((await run(far, { stretches, fromMs: 60_000 })).lengths.length).toBeGreaterThan(1)
    const hum = sound(200).map((x, i) => (i < 40 * RATE ? x : x / 100))
    expect((await run(hum, { stretches, fromMs: 60_000 })).lengths).toEqual([])
  })

  it('is all of it when nobody asked who speaks, and nothing when nobody does', async () => {
    expect((await run(sound(10), { stretches: null })).lengths).toEqual([10])
    const silent = await run(sound(200), { stretches: [] })
    expect(silent.lengths).toEqual([])
    expect(silent.pieces.map(({ text }) => text).join('')).toBe('')
    expect(silent.pieces.at(-1)!.endMs).toBe(200_000)
  })
})

describe('the words', () => {
  it('are put together from syllables, and left alone where a language has no spaces', () => {
    const korean: Token[] = [
      ['합', 0, 100, false],
      ['계', 100, 200, true],
      ['줄', 300, 400, false],
      ['.', 400, 400, true],
    ]
    expect(wordsOf(korean)).toEqual([
      ['합계', 0, 200, false],
      ['줄.', 300, 400, false],
    ])
    const chinese: Token[] = [
      ['合', 0, 100, false],
      ['计', 100, 200, true],
      ['。', 200, 200, true],
    ]
    expect(wordsOf(chinese).map(([text]) => text)).toEqual(['合', '计。'])
  })
})

describe('the loudness', () => {
  const loudest = (pcm: Float32Array) => pcm.reduce((most, x) => Math.max(most, Math.abs(x)), 0)

  it('of somebody far away is brought up, and a near one is left as it is', () => {
    const near = sound(2)
    expect(evened(near)).toBe(near)
    const far = near.map((x) => x / 50)
    expect(loudest(evened(far))).toBeGreaterThan(5 * loudest(far))
    expect(loudest(evened(near.map((x) => x / 1e6)))).toBeLessThan(0.001)
  })

  it('does not go by a knock, and stays within what a number can be', () => {
    const far = sound(2).map((x) => x / 50)
    far.fill(0.9, 1000, 1200)
    const even = evened(far)
    expect(Math.abs(even[20_000]!)).toBeGreaterThan(Math.abs(far[20_000]!))
    expect(loudest(even)).toBeLessThanOrEqual(1)
  })
})
