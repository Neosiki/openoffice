/**
 * Captions from speech, as the editing kit asks for them: in the place of its
 * own "local" service stands the app's, which hears on this computer
 * (`speech-run.mjs`) with a model the shell fetches once (src/main/speech.ts).
 * The kit does the rest: what is said is kept beside the media file, cut into
 * caption lines, and put on the film again as clips are cut and moved.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** the only thing the kit's "local" service makes here, and with what */
const MODELS = { asr: [{ id: 'cohere-transcribe-2-nano', name: 'Cohere Transcribe 2 Nano' }] }

/** Puts the app's way of hearing in `service`, the kit's own object. */
export function hearWith(service, { askShell, ffmpeg, available }) {
  let runs = 0
  const set = (name, get) => Object.defineProperty(service, name, { get, configurable: true })
  set('verbs', () => (available ? ['asr'] : []))
  set('models', () => (available ? MODELS : {}))
  service.ready = () => available
  service.refresh = async () => {}
  service.run = async (verb, args, { root, signal }) => {
    if (verb !== 'asr' || !available) throw new Error(`this app does not do ${verb}`)
    const run = ++runs
    const end = () => void askShell('stopSpeech', { run }).catch(() => {})
    signal?.throwIfAborted()
    signal?.addEventListener('abort', end, { once: true })
    let dir
    try {
      // the model first: the person may say no to fetching it
      await askShell('readySpeech', { run, root })
      dir = await mkdtemp(join(tmpdir(), 'ieum-speech-'))
      const samples = join(dir, 'speech.f32')
      const format = ['-vn', '-ac', '1', '-ar', '16000', '-f', 'f32le']
      await ffmpeg(['-i', join(root, args.src), ...format, samples], { what: 'reading the speech' })
        .done
      const { text, words } = await askShell('hearSpeech', { run, root, samples })
      const dur = words.at(-1)?.end ?? 0
      return {
        files: [],
        index: [{ src: args.src, dur, text, words, transcribed: true }],
        receipt: { provider: 'local', model: MODELS.asr[0].id, src: args.src, text },
      }
    } finally {
      signal?.removeEventListener('abort', end)
      end()
      if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
    }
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
