// Hearing when people speak, for music that steps back while they do: what is
// heard, what is asked, what is kept, and that no captions come of it.
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createSpeechHearing,
  DECLINED,
  DONT_ASK_FILE,
  hearWith,
  // @ts-expect-error plain JavaScript of the host, without types
} from '../host/speech.mjs'

type Clip = {
  id: string
  src: string
  disabled?: boolean
  muted?: boolean
  volume?: number
  sound?: boolean
}
type Track = { muted?: boolean; hidden?: boolean; clips: Clip[] }
type Result = {
  kind: 'none' | 'off' | 'declined' | 'failed' | 'stopped' | 'heard'
  spans?: Map<string, [number, number][]>
  reason?: string
}

const KIT = join(__dirname, '../out/kit/node_modules/openfilm')

let base = ''
beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'speech-hearing-'))
})
afterAll(() => rm(base, { recursive: true, force: true }))

let projects = 0
/** a project folder with these files under assets/ */
async function project(...names: string[]): Promise<string> {
  const root = join(base, `p${++projects}`)
  await mkdir(join(root, 'assets'), { recursive: true })
  for (const name of names) await writeFile(join(root, 'assets', name), `the sound of ${name}`)
  return root
}

const kindOf = (src: string) =>
  /\.(mp4|mov)$/.test(src) ? 'video' : /\.(wav|mp3|m4a)$/.test(src) ? 'sound' : 'still'

/** the shell as the hearing asks it, answering as told */
function shell({
  answer = 'yes' as 'yes' | 'no' | 'fail',
  hear = 'words' as 'words' | 'fail',
  silent = [] as string[],
} = {}) {
  const asked: string[] = []
  const heard: string[] = []
  const askShell = async (op: string, _args: { samples?: string }) => {
    asked.push(op)
    if (op === 'readySpeech') {
      if (answer === 'no') throw new Error(`${DECLINED}The model is needed.`)
      if (answer === 'fail') throw new Error('The model could not be downloaded.')
    }
    if (op === 'hearSpeech') {
      if (hear === 'fail') throw new Error('The speech could not be written down.')
      return {
        text: 'hello there',
        words: [
          { token: 'hello', start: 1, end: 1.4 },
          { token: 'there', start: 1.4, end: 1.9 },
          { token: 'again', start: 4, end: 4.5 },
        ],
      }
    }
    return null
  }
  const ffmpeg = (args: string[]) => {
    asked.push('ffmpeg')
    heard.push(args[args.indexOf('-i') + 1]!)
    return { done: Promise.resolve() }
  }
  const probe = async (_root: string, src: string) => ({ audio: !silent.includes(src) })
  const hearing = createSpeechHearing({
    askShell,
    ffmpeg,
    available: true,
    clipKind: kindOf,
    probe,
  })
  return {
    asked,
    heard,
    askShell,
    ffmpeg,
    heardSpeech: hearing as (root: string, o: object) => Promise<Result>,
  }
}

const film = (...tracks: Track[]) => ({ tracks })
const clip = (src: string, more: Partial<Clip> = {}): Clip => ({ id: src, src, ...more })
/** library music and effects, as the music task marks them */
const library = (c: Clip) => c.src.startsWith('assets/library/')

describe('which clips are heard', () => {
  it('none, and nothing is asked, when no clip has sound', async () => {
    const root = await project('silent.mp4', 'off.wav', 'quiet.wav', 'gone.wav')
    await mkdir(join(root, 'assets', 'library'))
    await writeFile(join(root, 'assets', 'library', 'song.mp3'), 'music')
    const s = shell({ silent: ['assets/silent.mp4'] })
    const result = await s.heardSpeech(root, {
      film: film(
        { clips: [clip('assets/silent.mp4'), clip('assets/photo.png')] },
        { muted: true, clips: [clip('assets/off.wav')] },
        {
          clips: [
            clip('assets/quiet.wav', { volume: 0 }),
            clip('assets/gone.wav', { disabled: true }),
          ],
        },
        { clips: [clip('assets/library/song.mp3')] },
      ),
      exclude: library,
    })
    expect(result.kind).toBe('none')
    expect(s.asked).toEqual([])
  })

  it('the video sound, recordings and imported sounds, each file once', async () => {
    const root = await project('talk.mp4', 'voice.wav')
    await mkdir(join(root, 'assets', 'library'))
    await writeFile(join(root, 'assets', 'library', 'song.mp3'), 'music')
    const s = shell()
    const result = await s.heardSpeech(root, {
      film: film(
        { clips: [clip('assets/talk.mp4'), { ...clip('assets/talk.mp4'), id: 'again' }] },
        { clips: [clip('assets/voice.wav'), clip('assets/library/song.mp3')] },
      ),
      exclude: library,
    })
    expect(result.kind).toBe('heard')
    expect([...result.spans!.keys()].sort()).toEqual(['assets/talk.mp4', 'assets/voice.wav'])
    expect(s.heard.map((file) => file.slice(root.length + 1).replaceAll('\\', '/')).sort()).toEqual(
      ['assets/talk.mp4', 'assets/voice.wav'],
    )
    // the words' seconds in the file, those said together as one
    expect(result.spans!.get('assets/voice.wav')).toEqual([
      [1, 1.9],
      [4, 4.5],
    ])
  })
})

describe('the question about the model', () => {
  it('after a no, is not asked again for that project when music goes in, but is when asked for', async () => {
    const root = await project('voice.wav')
    const other = await project('voice.wav')
    const f = film({ clips: [clip('assets/voice.wav')] })
    const no = shell({ answer: 'no' })
    expect((await no.heardSpeech(root, { film: f })).kind).toBe('declined')
    expect(no.asked).toEqual(['readySpeech', 'stopSpeech'])
    expect(existsSync(join(root, DONT_ASK_FILE))).toBe(true)

    const again = shell({ answer: 'no' })
    expect((await again.heardSpeech(root, { film: f })).kind).toBe('declined')
    expect(again.asked).toEqual([])
    // another project is asked
    await again.heardSpeech(other, { film: f })
    expect(again.asked).toContain('readySpeech')

    const menu = shell({ answer: 'no' })
    expect((await menu.heardSpeech(root, { film: f, explicit: true })).kind).toBe('declined')
    expect(menu.asked).toContain('readySpeech')
  })

  it('is asked again on its own once the person said yes to it', async () => {
    const root = await project('voice.wav', 'more.wav')
    const no = shell({ answer: 'no' })
    await no.heardSpeech(root, { film: film({ clips: [clip('assets/voice.wav')] }) })
    const yes = shell()
    const heard = await yes.heardSpeech(root, {
      film: film({ clips: [clip('assets/voice.wav')] }),
      explicit: true,
    })
    expect(heard.kind).toBe('heard')
    expect(existsSync(join(root, DONT_ASK_FILE))).toBe(false)
    const later = shell()
    await later.heardSpeech(root, { film: film({ clips: [clip('assets/more.wav')] }) })
    expect(later.asked).toContain('hearSpeech')
  })
})

describe('what was heard', () => {
  it('is kept, and a file is not heard again until it changes', async () => {
    const root = await project('voice.wav')
    const f = film({ clips: [clip('assets/voice.wav')] })
    const first = await shell().heardSpeech(root, { film: f })
    const s = shell()
    const second = await s.heardSpeech(root, { film: f })
    expect(s.asked).toEqual([])
    expect(second.spans).toEqual(first.spans)

    const later = new Date(Date.now() + 5000)
    await writeFile(join(root, 'assets', 'voice.wav'), 'another take')
    await utimes(join(root, 'assets', 'voice.wav'), later, later)
    const changed = shell()
    await changed.heardSpeech(root, { film: f })
    expect(changed.asked).toContain('hearSpeech')
  })

  it('is what captions use later: the words are not written down a second time', async () => {
    const root = await project('voice.wav')
    await shell().heardSpeech(root, { film: film({ clips: [clip('assets/voice.wav')] }) })
    const s = shell()
    const service = {} as {
      run(verb: string, args: object, c: object): Promise<{ index: unknown[] }>
    }
    hearWith(service, { askShell: s.askShell, ffmpeg: s.ffmpeg, available: true })
    const made = await service.run('asr', { src: 'assets/voice.wav' }, { root })
    expect(s.asked).toEqual([])
    expect(made.index).toEqual([
      expect.objectContaining({ src: 'assets/voice.wav', text: 'hello there', transcribed: true }),
    ])
  })

  it('for captions is what the music uses too', async () => {
    const root = await project('voice.wav')
    const s = shell()
    const service = {} as { run(verb: string, args: object, c: object): Promise<unknown> }
    hearWith(service, { askShell: s.askShell, ffmpeg: s.ffmpeg, available: true })
    await service.run('asr', { src: 'assets/voice.wav' }, { root })
    const after = shell()
    const result = await after.heardSpeech(root, {
      film: film({ clips: [clip('assets/voice.wav')] }),
    })
    expect(result.kind).toBe('heard')
    expect(after.asked).toEqual([])
  })

  it('makes no captions: nothing beside the media, nothing in the film', async () => {
    const root = await project('voice.wav')
    await shell().heardSpeech(root, { film: film({ clips: [clip('assets/voice.wav')] }) })
    expect((await readdir(join(root, 'assets'))).sort()).toEqual(['voice.wav'])
    expect(existsSync(join(root, 'captions'))).toBe(false)
  })
})

describe('a hearing that fails', () => {
  it('says why once, keeps nothing and does not stop the question', async () => {
    const root = await project('voice.wav', 'more.wav')
    const f = film({ clips: [clip('assets/voice.wav'), clip('assets/more.wav')] })
    const s = shell({ hear: 'fail' })
    const result = await s.heardSpeech(root, { film: f })
    expect(result).toEqual({ kind: 'failed', reason: 'The speech could not be written down.' })
    // the first failure ends it: one reason, not one a file
    expect(s.asked.filter((op) => op === 'hearSpeech')).toHaveLength(1)
    expect(existsSync(join(root, DONT_ASK_FILE))).toBe(false)
    const next = shell()
    expect((await next.heardSpeech(root, { film: f })).kind).toBe('heard')
    expect(next.asked).toContain('hearSpeech')
  })

  it('when the model cannot be had is a failure, not a no', async () => {
    const root = await project('voice.wav')
    const s = shell({ answer: 'fail' })
    const result = await s.heardSpeech(root, { film: film({ clips: [clip('assets/voice.wav')] }) })
    expect(result).toEqual({ kind: 'failed', reason: 'The model could not be downloaded.' })
    expect(existsSync(join(root, DONT_ASK_FILE))).toBe(false)
  })

  it('stops when it is called off', async () => {
    const root = await project('voice.wav')
    const stop = new AbortController()
    stop.abort()
    const s = shell()
    const result = await s.heardSpeech(root, {
      film: film({ clips: [clip('assets/voice.wav')] }),
      signal: stop.signal,
    })
    expect(result.kind).toBe('stopped')
    expect(s.asked).not.toContain('hearSpeech')
  })
})

describe("captions the person asks for, in the kit's own way", () => {
  // the person's no, told apart from a failure, never reaches what the page shows
  it('say no without the mark the server tells it by', async () => {
    const s = shell({ answer: 'no' })
    const service = {} as { run(verb: string, args: object, c: object): Promise<unknown> }
    hearWith(service, { askShell: s.askShell, ffmpeg: s.ffmpeg, available: true })
    const root = await project('voice.wav')
    await expect(service.run('asr', { src: 'assets/voice.wav' }, { root })).rejects.toThrow(
      /^The model is needed\.$/,
    )
  })
})

// the kit is there after `npm run build -w @genoffice/video`; CI's unit tests run without it
describe.runIf(existsSync(KIT))("the kit's automatic captions", () => {
  const load = (file: string) => import(/* @vite-ignore */ pathToFileURL(join(KIT, file)).href)

  it('put no track on a film whose speech was heard for its music', async () => {
    const { filmHtml, clipKind } = await load('plugins/film/lib/film-doc.mjs')
    const { syncSpeechCaptions } = await load('plugins/film/server/caption-tracks.mjs')
    const { writeTranscript, spokenLines } = await load('studio/server/transcripts.mjs')
    const made = async () => {
      const root = await project('voice.wav')
      const value = {
        stage: { w: 1920, h: 1080 },
        tracks: [{ clips: [{ id: 'v', src: 'assets/voice.wav', at: 0, time: [0, 5] }] }],
      }
      await writeFile(join(root, 'film.html'), filmHtml(value))
      return root
    }

    const root = await made()
    const before = await readFile(join(root, 'film.html'), 'utf8')
    const s = shell()
    const hearing = createSpeechHearing({
      askShell: s.askShell,
      ffmpeg: s.ffmpeg,
      available: true,
      clipKind,
    })
    const result = await hearing(root, {
      film: { tracks: [{ clips: [clip('assets/voice.wav')] }] },
    })
    expect(result.kind).toBe('heard')
    expect(await syncSpeechCaptions(root, { label: 'Captions' })).toEqual({})
    expect(await readFile(join(root, 'film.html'), 'utf8')).toBe(before)

    // what it would have done had the words been kept where captions are made from
    const shown = await made()
    const words = [{ token: 'hello', startSec: 1, endSec: 1.4 }]
    await writeTranscript(shown, 'assets/voice.wav', { lines: spokenLines('hello', words, 5000) })
    expect((await syncSpeechCaptions(shown, { label: 'Captions' })).made).toBeTruthy()
  })
})
