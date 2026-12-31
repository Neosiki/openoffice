/**
 * Writing down a sound of any length, a piece of at most 90 seconds at a time.
 *
 * The engine takes a sound for one person speaking. Where people take turns it
 * leaves out most of what the quieter one says, so every voice is cut out and
 * heard by itself, brought to the same loudness. Measured on ten interviews of
 * five minutes (2026-12-31): 11.9% wrong letters, against 14.2% when a sound is
 * heard whole, and of the one who asks, far from the microphone, seven times
 * as many letters.
 *
 * Where a piece ends depends only on where it begins, on the voices and on the
 * sound, and a piece is heard on its own. So whoever goes on at the end of a
 * finished piece gets the very pieces an uninterrupted run would have given.
 */
import { PER_MS, RATE } from './sound.mjs'

/** The most a piece has, and the end of it a quiet place is looked for in */
export const PIECE_MS = 90_000
const LOOK = 20
/** A piece may end sooner, between two turns, but not much. */
const LEAST_PIECE_MS = 30_000
/** seconds of sound judged together when looking for a quiet place */
const HUSH = 0.3
/** A voice that comes back so soon, with nobody else between, goes on. */
const PAUSE_MS = 1500
/** Left around a voice: words begin and end more softly than they are told apart. */
const EDGE_MS = 150
/** There is no word in less. */
const LEAST_MS = 100

/** @typedef {import('./ear.mjs').Token} Token */
/** @typedef {import('@genoffice/voice-note').Stretch} Stretch */
/** @typedef {{ startMs: number, endMs: number }} Part */
/** @typedef {(pcm: Float32Array) => Promise<Token[]>} Hear */

/**
 * Where to end a piece: the middle of the quietest moment of its last seconds.
 * @param {Float32Array} samples
 */
export function quietEnd(samples, { rate = RATE, look = LOOK, hush = HUSH } = {}) {
  const size = Math.round(hush * rate)
  const step = Math.round(size / 3)
  let best = samples.length
  let least = Infinity
  for (
    let at = Math.ceil(samples.length - Math.min(look * rate, samples.length / 3));
    at + size <= samples.length;
    at += step
  ) {
    let sum = 0
    for (let i = at; i < at + size; i++) {
      sum += samples[i] * samples[i]
    }
    if (sum < least) {
      least = sum
      best = at + (size >> 1)
    }
  }
  return best
}

/** The voices as they are heard, each going on over its short pauses. @param {readonly Stretch[]} stretches */
export function turnsOf(stretches) {
  /** @type {Stretch[]} */
  const turns = []
  for (const one of [...stretches].sort((a, b) => a.startMs - b.startMs)) {
    const last = turns.at(-1)
    if (last && last.voice === one.voice && one.startMs - last.endMs < PAUSE_MS) {
      turns[turns.length - 1] = { ...last, endMs: Math.max(last.endMs, one.endMs) }
    } else turns.push(one)
  }
  return turns
}

/**
 * The last moment before `toMs` at which nobody speaks, or one has just ended and
 * the other not begun. Null: somebody speaks all the time.
 * @param {readonly Part[]} turns by their beginning
 * @param {number} fromMs
 * @param {number} toMs
 */
function betweenTurns(turns, fromMs, toMs) {
  let spokenTo = 0
  /** @type {number | null} */
  let found = null
  for (const { startMs, endMs } of [...turns, { startMs: Infinity, endMs: Infinity }]) {
    if (startMs >= spokenTo) {
      const from = Math.max(spokenTo, fromMs)
      const to = Math.min(startMs, toMs)
      if (from <= to) found = Math.floor((from + to) / 2)
    }
    if (startMs > toMs) break
    spokenTo = Math.max(spokenTo, endMs)
  }
  return found
}

/** where the loud moments of a voice are brought to, and the highest gain for it */
const LOUD = 0.08
const MOST_GAIN = 30
const FRAME = RATE / 50

/**
 * A voice as loud as the others, however far from the microphone. The loudness that
 * nine of ten of its moments stay below counts, so that a knock does not.
 * @param {Float32Array} pcm
 */
export function evened(pcm) {
  const moments = []
  for (let at = 0; at + FRAME <= pcm.length; at += FRAME) {
    let sum = 0
    for (let i = at; i < at + FRAME; i++) sum += pcm[i] * pcm[i]
    moments.push(Math.sqrt(sum / FRAME))
  }
  if (moments.length === 0) return pcm
  moments.sort((a, b) => a - b)
  const loud = moments[Math.floor(0.9 * (moments.length - 1))]
  const gain = Math.min(MOST_GAIN, LOUD / Math.max(loud, 1e-6))
  return gain <= 1 ? pcm : pcm.map((x) => Math.max(-1, Math.min(1, x * gain)))
}

const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}]/u

/**
 * The engine gives Korean by the syllable. What is written together is one word,
 * except where a language has no spaces: there every token keeps its time.
 * @param {readonly Token[]} tokens
 */
export function wordsOf(tokens) {
  /** @type {Token[]} */
  const words = []
  for (const [text, from, to, joined] of tokens) {
    const last = words.at(-1)
    if (last && joined && !(UNSPACED.test(last[0].slice(-1)) && UNSPACED.test(text))) {
      last[0] += text
      last[2] = Math.max(last[2], to)
    } else words.push([text, from, to, joined && last !== undefined])
  }
  return words
}

/**
 * Writes down the note from `fromMs` to its end.
 *
 * @param {object} task
 * @param {(fromMs: number, toMs: number) => Promise<Float32Array>} task.read
 * @param {Hear} task.hear
 * @param {readonly Stretch[] | null} task.stretches who speaks when; null: it was not asked
 * @param {number} task.fromMs
 * @param {number} task.durationMs
 * @param {readonly number[]} task.gaps where the recording was interrupted; no piece goes across
 * @param {number} [task.pieceMs]
 * @param {number} [task.leastMs]
 * @returns {AsyncGenerator<import('@genoffice/voice-note').HeardText>}
 */
export async function* hearNote({
  read,
  hear,
  stretches,
  fromMs,
  durationMs,
  gaps,
  pieceMs = PIECE_MS,
  leastMs = LEAST_PIECE_MS,
}) {
  const turns = stretches && turnsOf(stretches)
  for (let at = fromMs; at < durationMs;) {
    const stop = Math.min(durationMs, ...gaps.filter((gap) => gap > at))
    const whole = await read(at, Math.min(stop, at + pieceMs))
    let endMs = stop
    if (at + pieceMs < stop) {
      const between = turns && betweenTurns(turns, at + leastMs, at + pieceMs)
      endMs = between ?? at + Math.max(1, Math.floor(quietEnd(whole) / PER_MS))
    }
    const startMs = at
    const parts = (turns ?? [{ startMs, endMs }]).flatMap((turn) => {
      if (turn.endMs <= startMs || turn.startMs >= endMs) return []
      const from = Math.max(startMs, turn.startMs - EDGE_MS)
      const to = Math.min(endMs, turn.endMs + EDGE_MS)
      return to - from < LEAST_MS ? [] : [{ from, to }]
    })
    /** @type {Token[]} */
    const words = []
    for (const { from, to } of parts) {
      const pcm = whole.subarray((from - startMs) * PER_MS, (to - startMs) * PER_MS)
      for (const [text, a, b, joined] of wordsOf(await hear(evened(pcm)))) {
        words.push([text, from + a, Math.min(to, from + b), joined])
      }
    }
    // Two may speak at once.
    words.sort((a, b) => a[1] - b[1])
    yield {
      kind: 'piece',
      startMs,
      endMs,
      text: words.map(([text, , , joined], i) => (i === 0 || joined ? '' : ' ') + text).join(''),
      words: words.map(([text, from, to]) => ({ text, startMs: from, endMs: to })),
    }
    at = endMs
  }
}
