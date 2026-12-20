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
/** Time read from 100 ms of it is this exact, and a hole smaller than this is not one. */
const EXACT_MS = 12

/** The tone's phase at a time. */
function phase(ms) {
  const t = (((ms / 1000) % PERIOD_S) + PERIOD_S) % PERIOD_S
  return 2 * Math.PI * (LOW * t + ((HIGH - LOW) * t * t) / (2 * PERIOD_S))
}

/** The part of the window that begins at `at`, against the tone from `ms` on. */
function against(samples, at, ms, from, to) {
  let re = 0
  let im = 0
  let own = 0
  for (let i = from; i < to; i += SKIP) {
    const p = phase(ms + (i * 1000) / RATE)
    const x = samples[at + i]
    re += x * Math.cos(p)
    im -= x * Math.sin(p)
    own += x * x
  }
  return { re, im, own }
}

const WINDOW = (WINDOW_MS * RATE) / 1000

/** How well the window fits the tone from `ms` on, 0 to 1. */
function fit(samples, at, ms) {
  const { re, im, own } = against(samples, at, ms, 0, WINDOW)
  return own === 0 ? 0 : Math.sqrt((2 * (re * re + im * im)) / (own * (WINDOW / SKIP)))
}

/**
 * How many milliseconds the window is ahead of `ms`. The tone climbs, so sound from elsewhere has
 * another pitch, and its phase runs away between the halves of the window. Right up to 60 ms.
 */
function off(samples, at, ms) {
  const a = against(samples, at, ms, 0, WINDOW / 2)
  const b = against(samples, at, ms, WINDOW / 2, WINDOW)
  const turned = Math.atan2(b.im * a.re - b.re * a.im, b.re * a.re + b.im * a.im)
  const climb = (HIGH - LOW) / PERIOD_S
  return (turned * 1000) / (2 * Math.PI * climb * (WINDOW_MS / 2000))
}

/** The time at which the window was captured, or null when it fits none: it lies over a hole. */
function capturedAt(samples, at, expected) {
  const near = expected === null ? null : expected + off(samples, at, expected)
  if (near !== null && fit(samples, at, near) > 0.95) return near
  let found = { ms: 0, fit: -1 }
  for (let ms = 0; ms < PERIOD_S * 1000; ms += 10) {
    const f = fit(samples, at, ms)
    if (f > found.fit) found = { ms, fit: f }
  }
  const ms = found.ms + off(samples, at, found.ms)
  return fit(samples, at, ms) > 0.95 ? ms : null
}

/** The jumps of the captured time against the note's time, in milliseconds. */
export function findJumps(samples) {
  const period = PERIOD_S * 1000
  const apart = (a, b) => (((a - b) % period) + period) % period
  const isSame = (a, b) => Math.min(apart(a, b), apart(b, a)) <= EXACT_MS
  const jumps = []
  let ahead = null
  /** A new place in time. A window over a small hole can look like one, so the next has to agree. */
  let maybe = null
  for (let at = 0; at + WINDOW <= samples.length; at += WINDOW) {
    const noteMs = (at * 1000) / RATE
    const captured = capturedAt(samples, at, ahead === null ? null : noteMs + ahead)
    if (captured === null) continue
    const now = captured - noteMs
    if (ahead === null) ahead = now
    else if (isSame(now, ahead)) maybe = null
    else if (maybe === null || !isSame(now, maybe.ahead)) maybe = { noteMs, ahead: now }
    else {
      jumps.push({ atMs: maybe.noteMs, missingMs: Math.round(apart(now, ahead)) })
      ;[ahead, maybe] = [now, null]
    }
  }
  if (maybe) jumps.push({ atMs: maybe.noteMs, missingMs: Math.round(apart(maybe.ahead, ahead)) })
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
