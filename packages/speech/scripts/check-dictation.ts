/**
 * Dictation with the real model, at the speed somebody speaks. Not part of the
 * tests: it needs `ieum-voice-tool` and the transcription model under its own name.
 *
 *   npx tsx packages/speech/scripts/check-dictation.ts <models> <sound.f32> [options]
 *       [--language ko]
 *       [--expect <file>]     what is said in it, to count the letters that are wrong
 *       [--gain 0.05]         as if the person sat farther away
 *
 * The sound is bare 16 kHz numbers. It prints counts and times, never what was
 * said. Run one at a time, on a quiet computer.
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { Speech } from '../src'
import { nodeHost } from '../tests/node-host'

const ROOT = resolve(import.meta.dirname, '..')
const EXE = process.platform === 'win32' ? '.exe' : ''
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    language: { type: 'string', default: 'ko' },
    expect: { type: 'string' },
    gain: { type: 'string', default: '1' },
  },
})
const [models = '', file = ''] = positionals
const speech = new Speech({
  kit: '',
  ear: [resolve(ROOT, `../voice-recorder/native/target/release/ieum-voice-tool${EXE}`)],
  host: join(ROOT, 'host'),
  models: resolve(models),
  olderModels: [],
  fetch: () => Promise.reject(new Error('put the model there first')),
  start: nodeHost,
})

const lettersOf = (text: string) => [...text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')]
function edits(a: readonly string[], b: readonly string[]): number {
  let last = Array.from({ length: b.length + 1 }, (_, i) => i)
  a.forEach((sign, i) => {
    const row = [i + 1]
    b.forEach((other, j) =>
      row.push(Math.min(last[j + 1]! + 1, row[j]! + 1, last[j]! + (sign === other ? 0 : 1))),
    )
    last = row
  })
  return last.at(-1)!
}
const middle = (list: readonly number[]) => [...list].sort((a, b) => a - b)[list.length >> 1] ?? 0

const bytes = readFileSync(file)
const sound = new Float32Array(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
)
const samples = Int16Array.from(sound, (x) => Math.round(x * Number(values.gain) * 32767))

const began = performance.now()
const since = () => performance.now() - began
const said: string[] = []
const shown: number[] = []
let first = 0
const one = speech.dictate(values.language, {
  signal: new AbortController().signal,
  onSaying: () => {
    first ||= since()
    shown.push(since())
  },
  onSaid: ({ text }) => said.push(text),
})
for (let at = 0; at < samples.length; at += 1600) {
  const late = at / 16 - since()
  if (late > 0) await new Promise((done) => setTimeout(done, late))
  one.add(samples.slice(at, at + 1600))
}
const spoken = since()
one.finish()
await one.ended
const gaps = shown.slice(1).map((at, i) => at - shown[i]!)
console.log(
  `${(samples.length / 16000).toFixed(0)} s: first words after ${Math.round(first)} ms, ` +
    `then every ${Math.round(middle(gaps))} ms, ${said.length} stretches, ` +
    `last words ${Math.round(since() - spoken)} ms after the end`,
)
if (values.expect) {
  const right = lettersOf(readFileSync(values.expect, 'utf8'))
  const wrong = edits(lettersOf(said.join(' ')), right)
  console.log(
    `${wrong} of ${right.length} letters wrong (${((100 * wrong) / right.length).toFixed(1)}%)`,
  )
}
await speech.stopAll()
process.exit(0)
