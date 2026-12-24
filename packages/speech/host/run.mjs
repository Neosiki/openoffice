/**
 * The process that hears: one of them for each step of a job (src/process.ts
 * starts it), so that the memory of one model has gone back before the next is
 * loaded, and stopping is ending the process.
 *
 * It is sent one task and answers with messages. It says what went wrong in
 * words of its own: nothing here names a file or quotes what was said.
 */
import { compareVoices } from './alike.mjs'
import { speechFinder } from './detect.mjs'
import { loadDetector, loadModel } from './engine.mjs'
import { Leveller } from './level.mjs'
import { hearNote, PIECE_MS } from './pieces.mjs'
import { PER_MS, readSound, SoundError } from './sound.mjs'

/** Each feed gives back every turn so far, so a long sound is fed in large parts. */
const FEED_MS = 30_000

/** @typedef {import('../src/messages').Task} Task */
/** @typedef {import('../src/messages').Message} Message */

/**
 * Who speaks when in one sound, given in parts.
 * @param {import('./engine.mjs').Model} loaded
 * @param {number} threads
 * @param {AsyncIterable<Float32Array> | Iterable<Float32Array>} parts
 */
async function tellApart(loaded, threads, parts) {
  const stream = await loaded.createDiarizeSession({ nThreads: threads }).stream()
  const leveller = new Leveller()
  for await (const part of parts) await stream.feed(leveller.push(part))
  await stream.feed(leveller.end())
  return (await stream.flush()).segments
}

/** @param {Task} task @param {(message: Message) => void} tell */
async function findVoices({ kit, model, threads, tool, sounds, durationMs }, tell) {
  const loaded = await loading(loadModel(kit, model))
  async function* parts() {
    let atMs = 0
    for await (const part of readSound(sounds, tool, {
      fromMs: 0,
      toMs: durationMs,
      partMs: FEED_MS,
    })) {
      yield part
      atMs = Math.min(durationMs, atMs + FEED_MS)
      tell({ kind: 'progress', atMs })
    }
  }
  const segments = await tellApart(loaded, threads, parts())
  const stretches = segments
    .map(({ speakerId, t0Ms, t1Ms }) => ({
      voice: speakerId,
      startMs: Math.round(t0Ms),
      endMs: Math.min(durationMs, Math.round(t1Ms)),
    }))
    .filter(({ startMs, endMs }) => startMs < endMs)
    .sort((a, b) => a.startMs - b.startMs)
  tell({ kind: 'voices', stretches })
}

/** @param {Task} task @param {(message: Message) => void} tell */
async function findAlike({ kit, model, threads, alike, ...task }, tell) {
  if (!alike) return
  const loaded = await loading(loadModel(kit, model))
  /** @param {Float32Array} pcm */
  function* parts(pcm) {
    const size = FEED_MS * PER_MS
    for (let at = 0; at < pcm.length; at += size) yield pcm.subarray(at, at + size)
  }
  const compared = compareVoices({ ...task, alike }, (pcm) =>
    tellApart(loaded, threads, parts(pcm)),
  )
  for await (const one of compared) tell(one)
}

/** @param {Task} task @param {(message: Message) => void} tell */
async function writeDown({ kit, model, threads, atOnce, tool, sounds, ...task }, tell) {
  // One model hears one piece at a time. A short sound is not worth loading it twice.
  const count = Math.min(atOnce, Math.ceil((task.durationMs - task.fromMs) / PIECE_MS))
  const [detector, ...loaded] = await loading(
    Promise.all([
      loadDetector(kit),
      ...Array.from({ length: Math.max(1, count) }, () => loadModel(kit, model)),
    ]),
  )
  const nThreads = Math.max(1, Math.floor(threads / loaded.length))
  const sessions = loaded.map((one) => one.createSession({ nThreads }))
  const { language } = task
  const pieces = hearNote({
    ...task,
    read: async (fromMs, toMs) => {
      const stretch = { fromMs, toMs, partMs: toMs - fromMs }
      for await (const part of readSound(sounds, tool, stretch)) return part
      return new Float32Array(0)
    },
    transcribe: sessions.map(
      (session) => (/** @type {Float32Array} */ pcm) =>
        session.run(pcm, {
          timestamps: 'word',
          // fillers and words said twice are left out
          transcriptStyle: 'clean',
          ...(language === null ? {} : { language }),
        }),
    ),
    findSpeech: speechFinder(detector.createVadSession({ nThreads: 1 })),
    // Held to one language, the engine makes up words for a long silence. Left to itself it does not.
    skipSilence: language !== null,
  })
  for await (const piece of pieces) tell(piece)
}

const STEPS = { voices: findVoices, words: writeDown, alike: findAlike }

class ModelError extends Error {}

/** @template T @param {Promise<T>} model @returns {Promise<T>} */
const loading = (model) =>
  model.catch((error) => {
    throw new ModelError(nameOf(error))
  })

/** @param {unknown} error */
const nameOf = (error) => (error instanceof Error ? error.constructor.name : typeof error)

/** @param {Task} task @param {(message: Message) => void} tell */
async function run(task, tell) {
  try {
    await STEPS[task.step](task, tell)
    tell({ kind: 'end' })
  } catch (error) {
    if (error instanceof SoundError) tell({ kind: 'error', code: 'sound', why: error.code })
    else if (error instanceof ModelError) tell({ kind: 'error', code: 'model', why: error.message })
    else tell({ kind: 'error', code: 'engine', why: nameOf(error) })
  }
}

const parent = /** @type {any} */ (process).parentPort
if (parent) {
  parent.once('message', (/** @type {{ data: Task }} */ { data }) =>
    run(data, (message) => parent.postMessage(message)),
  )
} else if (process.send) {
  process.once('message', (task) =>
    run(/** @type {Task} */ (task), (message) => process.send?.(message)),
  )
  process.on('disconnect', () => process.exit())
}
