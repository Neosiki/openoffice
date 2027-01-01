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
 * The diarizer misses some speech: a few seconds where six take part, and much
 * more where there are more than the eight voices it can tell apart. So what it
 * gave to nobody is heard as well, when it is as loud as speech here. On a talk
 * of more than eight people (2027-01-01) 6% of the letters were wrong with it and
 * 10% without, and the interviews stayed as they were.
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
/** A voice found for less than this while another speaks is a mistake of the diarizer. */
const FLASH_MS = 100
/** Left around a voice: words begin and end more softly than they are told apart. */
const EDGE_MS = 150
/** There is no word in less. */
const LEAST_MS = 100
/** What nobody was given is heard when it is this long, and so loud against the voices. */
const LEFT_MS = 1000
const LEFT_LOUD = 0.3
/** That much of it has to be as loud as is said of it. */
const LEFT_LOUD_MS = 500

/** @typedef {import('./ear.mjs').Token} Token */
/** @typedef {import('@genoffice/voice-note').Stretch} Stretch */
/** @typedef {{ startMs: number, endMs: number }} Part */
/** @typedef {(pcm: Float32Array) => Promise<Token[]>} Hear */

/**
 * The middle of the quietest moment from `first` on.
 * @param {Float32Array} samples
 * @param {number} first
 */
function quietest(samples, first) {
  const size = HUSH * RATE
  let best = samples.length
  let least = Infinity
  for (let at = first; at + size <= samples.length; at += size / 3) {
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

/** Where to end a piece that has no better place: in its last seconds. @param {Float32Array} samples */
export const quietEnd = (samples) =>
  quietest(samples, Math.ceil(samples.length - Math.min(LOOK * RATE, samples.length / 3)))

/** The voices as they are heard, each going on over its short pauses. @param {readonly Stretch[]} stretches */
export function turnsOf(stretches) {
  // Joined over the pauses, a few flashes would be a turn, and what was said in it would be heard twice.
  const isFlash = (/** @type {Stretch} */ one) =>
    one.endMs - one.startMs < FLASH_MS &&
    stretches.some((s) => s.voice !== one.voice && s.startMs <= one.startMs && s.endMs >= one.endMs)
  /** @type {Stretch[]} */
  const turns = []
  const voices = stretches.filter((one) => !isFlash(one))
  for (const one of voices.sort((a, b) => a.startMs - b.startMs)) {
    const last = turns.at(-1)
    if (last && last.voice === one.voice && one.startMs - last.endMs < PAUSE_MS) {
      turns[turns.length - 1] = { ...last, endMs: Math.max(last.endMs, one.endMs) }
    } else turns.push(one)
  }
  return turns
}

/**
 * The last time before `toMs` in which nobody speaks, or one has just ended and
 * the other not begun. Null: somebody speaks all the time.
 * @param {readonly Part[]} turns by their beginning
 * @param {number} fromMs
 * @param {number} toMs
 */
function betweenTurns(turns, fromMs, toMs) {
  let spokenTo = 0
  /** @type {{ from: number, to: number } | null} */
  let found = null
  for (const { startMs, endMs } of [...turns, { startMs: Infinity, endMs: Infinity }]) {
    if (startMs >= spokenTo) {
      const from = Math.max(spokenTo, fromMs)
      const to = Math.min(startMs, toMs)
      if (from <= to) found = { from, to }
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

/** How loud each moment is, the quietest first. @param {Float32Array} pcm */
function momentsOf(pcm) {
  const moments = []
  for (let at = 0; at + FRAME <= pcm.length; at += FRAME) {
    let sum = 0
    for (let i = at; i < at + FRAME; i++) sum += pcm[i] * pcm[i]
    moments.push(Math.sqrt(sum / FRAME))
  }
  return moments.sort((a, b) => a - b)
}

/** What nine of ten moments of a voice stay below, so that a knock does not count. Too little to tell is left as it is. @param {Float32Array} pcm */
function loudnessOf(pcm) {
  const moments = momentsOf(pcm)
  return moments[Math.floor(0.9 * (moments.length - 1))] ?? LOUD
}

/** The same for sound in which somebody may have spoken only for a moment. @param {Float32Array} pcm */
const loudestOf = (pcm) => momentsOf(pcm).at(-1 - Math.round((LEFT_LOUD_MS * PER_MS) / FRAME)) ?? 0

/**
 * A voice as loud as the others, however far from the microphone.
 * @param {Float32Array} pcm
 */
export function evened(pcm, loud = loudnessOf(pcm)) {
  const gain = Math.min(MOST_GAIN, LOUD / Math.max(loud, 1e-6))
  return gain <= 1 ? pcm : pcm.map((x) => Math.max(-1, Math.min(1, x * gain)))
}

/**
 * The sound between the parts of a piece that are heard.
 * @param {readonly { from: number, to: number }[]} parts by their beginning
 * @param {number} startMs
 * @param {number} endMs
 */
function leftBetween(parts, startMs, endMs) {
  const left = []
  let at = startMs
  for (const { from, to } of [...parts, { from: endMs, to: endMs }]) {
    if (from - at >= LEFT_MS) left.push({ from: at, to: from })
    at = Math.max(at, to)
  }
  return left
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

/** The turn that began last before this time, or else the first. @param {readonly Stretch[]} turns @param {number} ms */
const nearestTo = (turns, ms) => turns.filter(({ startMs }) => startMs <= ms).at(-1) ?? turns[0]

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
      if (!between) endMs = at + Math.max(1, Math.floor(quietEnd(whole) / PER_MS))
      else if (between.to - between.from < LEFT_MS) {
        endMs = Math.floor((between.from + between.to) / 2)
      } else {
        // Somebody may speak there whom the diarizer missed.
        const nobody = whole.subarray((between.from - at) * PER_MS, (between.to - at) * PER_MS)
        endMs = between.from + Math.floor(quietest(nobody, 0) / PER_MS)
      }
    }
    const startMs = at
    const soundOf = (/** @type {{ from: number, to: number }} */ { from, to }) =>
      whole.subarray((from - startMs) * PER_MS, (to - startMs) * PER_MS)
    const parts = (turns ?? [{ startMs, endMs }]).flatMap((turn) => {
      if (turn.endMs <= startMs || turn.startMs >= endMs) return []
      const from = Math.max(startMs, turn.startMs - EDGE_MS)
      const to = Math.min(endMs, turn.endMs + EDGE_MS)
      return to - from < LEAST_MS ? [] : [{ from, to }]
    })
    /** @type {Token[]} */
    const words = []
    const write = async (
      /** @type {{ from: number, to: number }} */ { from, to },
      /** @type {number} */ loud,
    ) => {
      for (const [text, a, b, joined] of wordsOf(await hear(evened(soundOf({ from, to }), loud)))) {
        words.push([text, from + a, Math.min(to, from + b), joined])
      }
    }
    const louds = []
    for (const part of parts) {
      const loud = loudnessOf(soundOf(part))
      louds.push(loud)
      await write(part, loud)
    }
    const left = turns?.length ? leftBetween(parts, startMs, endMs) : []
    if (left.length > 0 && louds.length === 0) {
      const near = nearestTo(/** @type {Stretch[]} */ (turns), startMs)
      const toMs = Math.min(near.endMs, near.startMs + pieceMs, durationMs)
      louds.push(loudnessOf(await read(near.startMs, toMs)))
    }
    const voices = louds.sort((a, b) => a - b)[louds.length >> 1] ?? 0
    for (const part of left) {
      const loud = loudestOf(soundOf(part))
      if (loud >= LEFT_LOUD * voices) await write(part, loud)
    }
    // Two may speak at once, and what nobody was given was heard last.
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
