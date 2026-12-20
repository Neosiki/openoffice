#!/usr/bin/env node
/**
 * Finds the sound that is missing from a recording of the known tone that debug builds can put in
 * the microphone's place (TestSound.kt). Its pitch says when each sample was captured, so a hole
 * shows as a jump between the note's time and the time the pitch tells.
 *
 *   node voice-test-sound.mjs <session.json> <sound.s16>
 *
 * The sound is the whole session, 16 kHz mono s16 (`ieum-voice-tool range`). Prints every jump as
 * JSON and fails when one of them is not the length of a gap that session.json has at that place.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const RATE = 16_000
/** The tone of TestSound.kt. */
const PERIOD_S = 10
const LOW = 400
const HIGH = 2_000

const WINDOW_MS = 100
/** Every second sample is enough for 2 kHz. */
const SKIP = 2
/** Pitch read from 100 ms is this exact, and a hole smaller than this is not one. */
const EXACT_MS = 12

/** How well the window that begins at `at` fits the tone from `ms` on, 0 to 1. */
function fit(samples, at, ms) {
  const n = (WINDOW_MS * RATE) / 1000
  let re = 0
  let im = 0
  let own = 0
  for (let i = 0; i < n; i += SKIP) {
    const t = (((ms / 1000 + i / RATE) % PERIOD_S) + PERIOD_S) % PERIOD_S
    const phase = 2 * Math.PI * (LOW * t + ((HIGH - LOW) * t * t) / (2 * PERIOD_S))
    const x = samples[at + i]
    re += x * Math.cos(phase)
    im += x * Math.sin(phase)
    own += x * x
  }
  return own === 0 ? 0 : Math.sqrt((2 * (re * re + im * im)) / (own * (n / SKIP)))
}

function best(samples, at, from, to, step) {
  let found = { ms: from, fit: -1 }
  for (let ms = from; ms <= to; ms += step) {
    const f = fit(samples, at, ms)
    if (f > found.fit) found = { ms, fit: f }
  }
  return found
}

/** The jumps of the captured time against the note's time, in milliseconds. */
export function findJumps(samples) {
  const step = (WINDOW_MS * RATE) / 1000
  const jumps = []
  let ahead = null
  for (let at = 0; at + step <= samples.length; at += step) {
    const noteMs = (at * 1000) / RATE
    if (ahead !== null && best(samples, at, noteMs + ahead - 8, noteMs + ahead + 8, 4).fit > 0.9)
      continue
    const coarse = best(samples, at, 0, PERIOD_S * 1000, 10)
    const found = best(samples, at, coarse.ms - 10, coarse.ms + 10, 1)
    // A window over a hole, or over the fall of the pitch, fits nothing. The next one will.
    if (found.fit < 0.9) continue
    const now = found.ms - noteMs
    if (ahead !== null) {
      const period = PERIOD_S * 1000
      const ms = (((now - ahead) % period) + period) % period
      if (ms > EXACT_MS && ms < period - EXACT_MS) jumps.push({ atMs: noteMs, missingMs: ms })
    }
    ahead = now
  }
  return jumps
}

/** The gaps of the session with what was found there, and the jumps that belong to none. */
export function compare(session, jumps) {
  const left = [...jumps]
  const period = PERIOD_S * 1000
  const gaps = session.gaps.map((gap) => {
    const i = left.findIndex((j) => j.atMs >= gap.atMs - WINDOW_MS && j.atMs <= gap.atMs + 500)
    const found = i < 0 ? null : left.splice(i, 1)[0].missingMs
    return { ...gap, foundMs: found, modulo: gap.lengthMs % period }
  })
  return { gaps, unexplained: left }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [sessionFile, soundFile] = process.argv.slice(2)
  const session = JSON.parse(readFileSync(sessionFile, 'utf8'))
  const bytes = readFileSync(soundFile)
  const samples = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1)
  const result = compare(session, findJumps(samples))
  console.log(
    JSON.stringify(
      { durationMs: session.durationMs, soundMs: samples.length / (RATE / 1000), ...result },
      null,
      1,
    ),
  )
  if (result.unexplained.length > 0) process.exitCode = 1
}
