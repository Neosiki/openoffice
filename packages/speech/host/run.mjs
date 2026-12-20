/**
 * The process that hears: one of them for each step of a job (src/process.ts
 * starts it), so that the memory of one model has gone back before the next is
 * loaded, and stopping is ending the process.
 *
 * It is sent one task and answers with messages. It says what went wrong in
 * words of its own: nothing here names a file or quotes what was said.
 */
import { speechFinder } from './detect.mjs'
import { loadDetector, loadModel } from './engine.mjs'
import { Leveller } from './level.mjs'
import { hearNote } from './pieces.mjs'
import { readSound, SoundError } from './sound.mjs'

/** Each feed gives back every turn so far, so a long sound is fed in large parts. */
const FEED_MS = 30_000

/** @typedef {import('../src/messages').Task} Task */
/** @typedef {import('../src/messages').Message} Message */

/** @param {Task} task @param {(message: Message) => void} tell */
async function findVoices({ kit, model, threads, tool, sounds, durationMs }, tell) {
  const loaded = await loading(loadModel(kit, model))
  const stream = await loaded.createDiarizeSession({ nThreads: threads }).stream()
  const leveller = new Leveller()
  let atMs = 0
  for await (const part of readSound(sounds, tool, {
    fromMs: 0,
    toMs: durationMs,
    partMs: FEED_MS,
  })) {
    await stream.feed(leveller.push(part))
    atMs = Math.min(durationMs, atMs + FEED_MS)
    tell({ kind: 'progress', atMs })
  }
  await stream.feed(leveller.end())
  const { segments } = await stream.flush()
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
async function writeDown({ kit, model, threads, tool, sounds, ...task }, tell) {
  const [loaded, detector] = await loading(Promise.all([loadModel(kit, model), loadDetector(kit)]))
  const session = loaded.createSession({ nThreads: threads })
  const { language } = task
  const pieces = hearNote({
    ...task,
    read: async (fromMs, toMs) => {
      const stretch = { fromMs, toMs, partMs: toMs - fromMs }
      for await (const part of readSound(sounds, tool, stretch)) return part
      return new Float32Array(0)
    },
    transcribe: (pcm) =>
      session.run(pcm, {
        timestamps: 'word',
        // fillers and words said twice are left out
        transcriptStyle: 'clean',
        ...(language === null ? {} : { language }),
      }),
    findSpeech: speechFinder(detector.createVadSession({ nThreads: 1 })),
    // Held to one language, the engine makes up words for a long silence. Left to itself it does not.
    skipSilence: language !== null,
  })
  for await (const piece of pieces) tell(piece)
}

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
    await (task.step === 'voices' ? findVoices : writeDown)(task, tell)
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
