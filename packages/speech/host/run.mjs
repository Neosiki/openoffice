/**
 * The process that hears: one of them for each step of a job (src/process.ts
 * starts it), so that the memory of one model has gone back before the next is
 * loaded, and stopping is ending the process.
 *
 * It is sent a task and answers with messages, the last of them `end` or `error`.
 * Only one that tells voices apart in a recording that goes on is sent more: the
 * same task with more of the sound. One that takes dictation is sent the sound itself,
 * and stays for the next time with the model it has loaded. It says what went wrong in words of its own:
 * nothing here names a file or quotes what was said.
 */
import { compareVoices } from './alike.mjs'
import { Ear, EarModelError } from './ear.mjs'
import { loadModel } from './engine.mjs'
import { Leveller } from './level.mjs'
import { hearNote } from './pieces.mjs'
import { PER_MS, readSound, SoundError } from './sound.mjs'

/**
 * Each feed gives back every turn so far, so a long sound is fed in large parts.
 *
 * Each of them is also read by itself. Packed sound that is unpacked from the middle
 * is not the same to the last bit as from the beginning, and that is enough for other
 * voices. So it is always unpacked from the same places, however much there is of it yet.
 */
const PART_MS = 60_000

/** @typedef {import('../src/messages').Task} Task */
/** @typedef {import('../src/messages').Message} Message */

/** Who speaks when in one sound, which is given in parts. They may come at any time. */
class Voices {
  /** how much of the sound it was given */
  atMs = 0
  leveller = new Leveller()

  /** @param {import('./engine.mjs').DiarizeStream} stream */
  constructor(stream) {
    this.stream = stream
  }

  /** @param {import('./engine.mjs').Model} loaded @param {number} threads */
  static async with(loaded, threads) {
    return new Voices(await loaded.createDiarizeSession({ nThreads: threads }).stream())
  }

  /** @param {Float32Array} part */
  async feed(part) {
    await this.stream.feed(this.leveller.push(part))
  }

  async end() {
    await this.stream.feed(this.leveller.end())
    return (await this.stream.flush()).segments
  }
}

/** Of a recording that goes on. @type {Voices | null} */
let begun = null

/** @param {Task} task @param {(message: Message) => void} tell */
async function findVoices({ kit, model, threads, tool, sounds, durationMs, grows }, tell) {
  const voices = begun ?? (await Voices.with(await loading(loadModel(kit, model)), threads))
  begun = voices
  while (voices.atMs < durationMs) {
    const { atMs: fromMs } = voices
    const toMs = Math.min(durationMs, fromMs + PART_MS)
    if (grows && toMs - fromMs < PART_MS) break
    for await (const part of readSound(sounds, tool, { fromMs, toMs, partMs: PART_MS })) {
      await voices.feed(part)
    }
    voices.atMs = toMs
    tell({ kind: 'progress', atMs: toMs })
  }
  if (grows) return
  const segments = await voices.end()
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
    const size = PART_MS * PER_MS
    for (let at = 0; at < pcm.length; at += size) yield pcm.subarray(at, at + size)
  }
  const compared = compareVoices({ ...task, alike }, async (pcm) => {
    const voices = await Voices.with(loaded, threads)
    for (const part of parts(pcm)) await voices.feed(part)
    return voices.end()
  })
  for await (const one of compared) tell(one)
}

/** @param {Task} task @param {(message: Message) => void} tell */
async function writeDown({ ear, model, threads, language, tool, sounds, ...task }, tell) {
  const writer = await opened(Ear.open({ ear, model, language, threads }))
  try {
    const pieces = hearNote({
      ...task,
      stretches: task.stretches ?? null,
      read: async (fromMs, toMs) => {
        const stretch = { fromMs, toMs, partMs: toMs - fromMs }
        for await (const part of readSound(sounds, tool, stretch)) return part
        return new Float32Array(0)
      },
      hear: (pcm) => writer.hear(pcm),
    })
    for await (const piece of pieces) tell(piece)
  } finally {
    writer.close()
  }
}

const WORDS = new Intl.Segmenter(undefined, { granularity: 'word' })

/**
 * What is being said is heard again and again, and changes as more of it comes.
 * What is heard the same twice hardly does: whole words of it are settled.
 * @param {string} before what was heard the last time
 * @param {string} now
 */
function parted(before, now) {
  const last = [...WORDS.segment(before)]
  const words = [...WORDS.segment(now)]
  const changed = words.findIndex(({ segment }, i) => segment !== last[i]?.segment)
  const end = words[changed]?.index ?? now.length
  return { settled: now.slice(0, end), loose: now.slice(end) }
}

/** Takes down what is said. It stays with its model for the next time. */
class Taking {
  /** What came before the model was there. @type {(Int16Array | null)[]} */
  early = []
  /** @type {Ear | null} */
  ear = null

  /** Null: no more is to come. @param {Int16Array | null} samples */
  take(samples) {
    if (!this.ear) this.early.push(samples)
    else if (samples)
      this.ear.ask(
        'S',
        Float32Array.from(samples, (x) => x / 32768),
      )
    else this.ear.ask('F')
  }

  /** @param {Ear} ear @param {(message: Message) => void} tell */
  async run(ear, tell) {
    this.ear = ear
    for (const samples of this.early.splice(0)) this.take(samples)
    let before = ''
    for await (const one of ear.told()) {
      if ('said' in one) tell({ kind: 'said', text: one.said })
      else tell({ kind: 'saying', ...parted(before, one.saying) })
      before = 'said' in one ? '' : one.saying
    }
  }
}

/** What is being said now. @type {Taking | null} */
let taking = null
/** Whoever wrote down the last one, and for which model and language. @type {{ of: string, ear: Promise<Ear> } | null} */
let kept = null

/** @param {Task} task @param {(message: Message) => void} tell */
async function takeDictation({ ear, model, language, threads }, tell) {
  // At once: sound may come while the model is loaded.
  const now = (taking = new Taking())
  const of = `${language} ${model}`
  if (kept?.of !== of) {
    const before = kept
    kept = { of, ear: Ear.open({ ear, model, language, threads }) }
    void before?.ear.then(
      (one) => one.close(),
      () => {},
    )
  }
  await now.run(await opened(kept.ear), tell)
}

const STEPS = { voices: findVoices, words: writeDown, alike: findAlike, dictate: takeDictation }

class ModelError extends Error {}

/** @template T @param {Promise<T>} model @returns {Promise<T>} */
const loading = (model) =>
  model.catch((error) => {
    throw new ModelError(nameOf(error))
  })

/** Fetching the model again helps only when it is the model that failed. @param {Promise<Ear>} ear */
const opened = (ear) =>
  ear.catch((error) => {
    throw error instanceof EarModelError ? new ModelError(nameOf(error)) : error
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

/** @param {Task | import('../src/messages').Input} message @param {(message: Message) => void} tell */
function take(message, tell) {
  if (!('kind' in message)) void run(message, tell)
  else taking?.take(message.kind === 'sound' ? message.samples : null)
}

const parent = /** @type {any} */ (process).parentPort
if (parent) {
  parent.on('message', (/** @type {{ data: Task }} */ { data }) =>
    take(data, (message) => parent.postMessage(message)),
  )
} else if (process.send) {
  process.on('message', (task) =>
    take(/** @type {Task} */ (task), (message) => process.send?.(message)),
  )
  process.on('disconnect', () => process.exit())
}
