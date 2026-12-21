/**
 * What is said in a project's media, heard on this computer (decision 0250):
 * by `speech-run.mjs` in a process of its own, with a model the shell fetches
 * once (src/main/speech.ts). No sound and no word leaves this computer, and
 * nothing of it is given to an AI.
 *
 * Two things ask for it.
 *
 * Captions, as the editing kit asks for them (`hearWith`): in the place of its
 * own "local" service stands the app's. The kit does the rest: what is said is
 * kept beside the media file (`name.vtt`), cut into caption lines, and put on
 * the film again as clips are cut and moved.
 *
 * Music that steps back while people speak (`createSpeechHearing`):
 *
 *   const heardSpeech = createSpeechHearing({ askShell, ffmpeg, available, clipKind, probe })
 *   await heardSpeech(root, { film, exclude, explicit, signal })
 *     film      the film's value as read (`{ tracks }`); heard are the clips of
 *               a sound or a video on a track neither muted nor hidden, not
 *               turned off, muted or at volume 0, whose file has sound
 *     exclude   (clip) => true for a clip not to hear: library music and sound
 *               effects, the music the app lays down
 *     explicit  the person or the AI asked for it (the menu, a tool); without
 *               it, it was asked for by music going in
 *     → { kind: 'heard', spans }  spans: Map of each heard clip's `src` to
 *                                 [startSec, endSec][] in that file's own
 *                                 seconds (the caller maps them through the
 *                                 clip's trim and speed), words said together
 *                                 as one
 *     → { kind: 'none' }          no clip has sound: nothing was asked
 *     → { kind: 'off' }           this build cannot hear speech
 *     → { kind: 'declined' }      the person said no to the model, now or, when
 *                                 not explicit, before in this project
 *     → { kind: 'failed', reason } a sentence to show once; nothing is changed
 *     → { kind: 'stopped' }       `signal` called it off
 *
 * Asking: with no model on this computer, the person is asked the question of
 * automatic captions. A no is kept in the project (DONT_ASK_FILE); music going
 * in then never asks again in that project, while the menu or the AI does. A
 * yes, or any hearing done since (captions included), takes the no away.
 *
 * What is heard is kept in the project (HEARD_DIR, one file per media file,
 * with the size and time of the file it was heard from) and not heard again
 * while the file stays the same. It is not kept beside the media file, where
 * the kit makes captions from: the kit puts a caption track on a film with none
 * as soon as anything in it has words there (caption-tracks.mjs
 * syncSpeechCaptions), and no captions come of music. When captions are asked
 * for later, the kit asks `hearWith`, which gives it these words without
 * hearing again; captions made first give their words to the music the same
 * way.
 */
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

/** the only thing the kit's "local" service makes here, and with what */
const MODELS = { asr: [{ id: 'cohere-transcribe-2-nano', name: 'Cohere Transcribe 2 Nano' }] }

/** where a project keeps what was heard in it, one JSON file per media file */
export const HEARD_DIR = '.ieum/speech'
/** the person's no to the model, for music going in to this project */
export const DONT_ASK_FILE = `${HEARD_DIR}/dont-ask.json`
/** what the shell's sentence starts with when the person said no to the model (src/main/speech.ts) */
export const DECLINED = '[declined] '

/** each hearing's number with the shell, for captions and music alike */
let runs = 0

/** `src`'s file in the project, or null when it is not inside it */
function fileOf(root, src) {
  if (typeof src !== 'string' || !src) return null
  const file = resolve(root, src)
  const rel = relative(resolve(root), file)
  return !rel || rel.startsWith('..') || isAbsolute(rel) ? null : file
}

const keptFile = (root, src) =>
  join(root, HEARD_DIR, `${createHash('sha256').update(src).digest('hex').slice(0, 24)}.json`)

/** What was heard in `src`, while the file is still the one it was heard from. */
async function keptHearing(root, src) {
  const file = fileOf(root, src)
  if (!file) return null
  const [kept, now] = await Promise.all([
    readFile(keptFile(root, src), 'utf8').then(JSON.parse, () => null),
    stat(file).catch(() => null),
  ])
  if (!kept || !now || kept.src !== src) return null
  if (kept.size !== now.size || kept.mtimeMs !== now.mtimeMs) return null
  return Array.isArray(kept.words) ? { text: String(kept.text ?? ''), words: kept.words } : null
}

async function keepHearing(root, src, heard) {
  const now = await stat(fileOf(root, src))
  const file = keptFile(root, src)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(
    file,
    JSON.stringify({
      src,
      size: now.size,
      mtimeMs: now.mtimeMs,
      text: heard.text,
      words: heard.words,
    }),
  )
  // the person has the model now: music may ask again
  await rm(join(root, DONT_ASK_FILE), { force: true })
}

/** The model is there, or the person is asked; their no is told apart from a failure. */
async function ready(askShell, run, root) {
  try {
    await askShell('readySpeech', { run, root })
  } catch (error) {
    const said = String(error?.message ?? error)
    if (!said.startsWith(DECLINED)) throw error
    throw Object.assign(new Error(said.slice(DECLINED.length)), { declined: true })
  }
}

/** Hears one media file of the project: its words, in the file's seconds. */
async function hearFile({ askShell, ffmpeg }, root, src, signal) {
  const run = ++runs
  const end = () => void askShell('stopSpeech', { run }).catch(() => {})
  signal?.throwIfAborted()
  signal?.addEventListener('abort', end, { once: true })
  let dir
  try {
    // the model first: the person may say no to fetching it
    await ready(askShell, run, root)
    signal?.throwIfAborted()
    dir = await mkdtemp(join(tmpdir(), 'ieum-speech-'))
    const samples = join(dir, 'speech.f32')
    const format = ['-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le']
    await ffmpeg(['-i', join(root, src), ...format, samples], { what: 'reading the speech' }).done
    signal?.throwIfAborted()
    return await askShell('hearSpeech', { run, root, samples })
  } finally {
    signal?.removeEventListener('abort', end)
    end()
    if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

/** Puts the app's way of hearing in `service`, the kit's own object. */
export function hearWith(service, { askShell, ffmpeg, available }) {
  const set = (name, get) => Object.defineProperty(service, name, { get, configurable: true })
  set('verbs', () => (available ? ['asr'] : []))
  set('models', () => (available ? MODELS : {}))
  service.ready = () => available
  service.refresh = async () => {}
  service.run = async (verb, args, { root, signal }) => {
    if (verb !== 'asr' || !available) throw new Error(`this app does not do ${verb}`)
    // heard already, for music: the same words, not heard again (unless asked to)
    let heard = args.force === true ? null : await keptHearing(root, args.src)
    if (!heard) {
      heard = await hearFile({ askShell, ffmpeg }, root, args.src, signal)
      await keepHearing(root, args.src, heard).catch(() => {})
    }
    const { text, words } = heard
    const dur = words.at(-1)?.end ?? 0
    return {
      files: [],
      index: [{ src: args.src, dur, text, words, transcribed: true }],
      receipt: { provider: 'local', model: MODELS.asr[0].id, src: args.src, text },
    }
  }
}

/** Words as [start, end] seconds, those that touch or overlap as one. */
function spansOf(words) {
  const out = []
  for (const { start, end } of [...words].sort((a, b) => a.start - b.start)) {
    if (!(Number.isFinite(start) && Number.isFinite(end) && end > start)) continue
    const last = out.at(-1)
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else out.push([start, end])
  }
  return out
}

/**
 * Hearing when people speak, for music to step back then; see the top of this
 * file. `clipKind(src)`: the kit's 'video' | 'sound' | …; `probe(root, src)`:
 * the kit's, whether a video has sound (`audio`); without it, every video does.
 */
export function createSpeechHearing({ askShell, ffmpeg, available, clipKind, probe }) {
  /** one hearing of a file at a time, shared by whoever asks */
  const going = new Map()

  async function hasSound(root, clip) {
    const kind = clipKind(clip.src)
    if (kind === 'sound') return true
    if (kind !== 'video') return false
    if (!probe) return true
    return (await probe(root, clip.src).catch(() => null))?.audio === true
  }

  /** the media files heard in the film, each once */
  async function soundFiles(root, film, exclude) {
    const files = new Set()
    for (const track of film?.tracks ?? []) {
      if (track.muted || track.hidden) continue
      for (const clip of track.clips ?? []) {
        if (clip.disabled || clip.muted || (clip.volume !== undefined && clip.volume <= 0)) continue
        if (files.has(clip.src) || !fileOf(root, clip.src) || exclude(clip)) continue
        if (await hasSound(root, clip)) files.add(clip.src)
      }
    }
    return [...files]
  }

  function hearOnce(root, src, signal) {
    const key = `${resolve(root)}\0${src}`
    if (!going.has(key)) {
      const heard = hearFile({ askShell, ffmpeg }, root, src, signal)
        .then(async (said) => {
          await keepHearing(root, src, said)
          return said
        })
        .finally(() => going.delete(key))
      going.set(key, heard)
    }
    return going.get(key)
  }

  return async function heardSpeech(
    root,
    { film, exclude = () => false, explicit = false, signal } = {},
  ) {
    const files = await soundFiles(root, film, exclude)
    if (!files.length) return { kind: 'none' }
    const spans = new Map()
    const unheard = []
    for (const src of files) {
      const kept = await keptHearing(root, src)
      if (kept) spans.set(src, spansOf(kept.words))
      else unheard.push(src)
    }
    if (!unheard.length) return { kind: 'heard', spans }
    if (!available) return { kind: 'off' }
    const dontAsk = join(root, DONT_ASK_FILE)
    if (!explicit && (await stat(dontAsk).catch(() => null))) return { kind: 'declined' }
    for (const src of unheard) {
      try {
        if (signal?.aborted) return { kind: 'stopped' }
        spans.set(src, spansOf((await hearOnce(root, src, signal)).words))
      } catch (error) {
        if (signal?.aborted) return { kind: 'stopped' }
        if (error?.declined) {
          await mkdir(dirname(dontAsk), { recursive: true })
          await writeFile(dontAsk, JSON.stringify({ declined: new Date().toISOString() }))
          return { kind: 'declined' }
        }
        return { kind: 'failed', reason: String(error?.message ?? error) }
      }
    }
    return { kind: 'heard', spans }
  }
}

/**
 * The AI's "make captions of what is said": the same two requests the editing
 * page makes, then the film as they left it. Captions of the person's own are
 * only put aside when that was asked for.
 */
export function createSpeechCaptions({ request, editor, label }) {
  const going = new Map()
  async function make({ id, path, replace }) {
    const stop = new AbortController()
    going.set(path, stop)
    const ask = (rest, body) =>
      request(`/api/plugins/film/projects/${encodeURIComponent(id)}/${rest}`, body, stop.signal)
    try {
      return await editor.captionsFromSpeech({
        path,
        replace,
        hear: () => ask('subtitles/transcribe', {}),
        // puts a track on a film without one, and brings one of speech up to date
        sync: () => ask('caption-tracks/sync', { name: label, label }),
        make: () => ask('caption-tracks/from-subtitles', { name: label }),
        label,
      })
    } finally {
      going.delete(path)
    }
  }
  return { make, stop: ({ path }) => void going.get(path)?.abort() }
}
