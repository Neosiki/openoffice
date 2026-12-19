/**
 * Writes down what is said in a recording, on this computer. One process for
 * one recording (src/main/speech.ts starts it): the model's memory, about
 * 1 GB, goes back when it ends, and stopping is ending it.
 *
 *   node speech-run.mjs <engine's node_modules> <model file> <samples>
 *
 * The samples are 16 kHz mono 32-bit floats. They are read and heard a piece at
 * a time, so a long recording takes no more memory than a short one and it can
 * be told how far it is. A piece ends where it is quietest, never in a word.
 */
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const RATE = 16000
/** seconds a piece has at most, and the end of it a quiet place is looked for in */
const PIECE = 90
const LOOK = 20
/** seconds of sound judged together when looking for a quiet place */
const HUSH = 0.3

/** Where to end a piece: the middle of the quietest moment of its last seconds. */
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
    for (let i = at; i < at + size; i++) sum += samples[i] * samples[i]
    if (sum < least) {
      least = sum
      best = at + (size >> 1)
    }
  }
  return best
}

/** The engine's words as the editing kit takes them: seconds of the whole recording. */
export function wordsFrom(words, startSec) {
  const at = (ms) => Math.round(startSec * 1000 + ms) / 1000
  return words
    .map(({ text, t0Ms, t1Ms }) => ({ token: text.trim(), start: at(t0Ms), end: at(t1Ms) }))
    .filter((word) => word.token)
}

export async function hear({ file, transcribe, onProgress = () => {}, piece = PIECE }) {
  const input = await open(file)
  try {
    const total = Math.floor((await input.stat()).size / 4)
    const words = []
    const text = []
    for (let from = 0; from < total;) {
      const samples = new Float32Array(Math.min(piece * RATE, total - from))
      await input.read(Buffer.from(samples.buffer), 0, samples.byteLength, from * 4)
      const last = from + samples.length >= total
      const part = last ? samples : samples.subarray(0, quietEnd(samples))
      const said = await transcribe(part)
      words.push(...wordsFrom(said.words, from / RATE))
      if (said.text.trim()) text.push(said.text.trim())
      from += part.length
      onProgress(from / total)
    }
    return { text: text.join(' '), words }
  } finally {
    await input.close()
  }
}

if (process.parentPort) {
  const [modules, model, file] = process.argv.slice(2)
  const tell = (message) => process.parentPort.postMessage(message)
  try {
    const engine = await import(
      pathToFileURL(join(modules, 'transcribe-cpp', 'dist', 'index.js')).href
    )
    const loaded = await engine.TranscribeModel.load(model, { backend: 'cpu' })
    const result = await hear({
      file,
      // fillers ("uh") and words said twice are left out, as captions do
      transcribe: (samples) =>
        loaded.transcribe(samples, { timestamps: 'word', transcriptStyle: 'clean' }),
      onProgress: (done) => tell({ done }),
    })
    tell({ result })
  } catch (error) {
    tell({ error: String(error?.message ?? error) })
  }
}
