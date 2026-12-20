// Captions from speech: the pieces a recording is heard in, the model's
// download, and the app's way of hearing in the editing kit's place for one.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { fetchModel, hasModel, modelSize, removeModel } from '../src/main/speech-model'
// @ts-expect-error plain JavaScript of the host, without types
import { hear, quietEnd, RATE, wordsFrom } from '../host/speech-run.mjs'
// @ts-expect-error plain JavaScript of the host, without types
import { hearWith } from '../host/speech.mjs'

let dir = ''
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'speech-test-'))
})
afterAll(() => rm(dir, { recursive: true, force: true }))

/** loud sound, silent from `from` to `to` (seconds) */
const sound = (seconds: number, quiet: [number, number][] = []) =>
  Float32Array.from({ length: seconds * RATE }, (_, i) =>
    quiet.some(([from, to]) => i >= from * RATE && i < to * RATE) ? 0 : Math.sin(i / 5) / 2,
  )

describe('the pieces a recording is heard in', () => {
  it('end where it is quiet, not in a word', () => {
    const at = quietEnd(sound(30, [[21, 21.5]])) / RATE
    expect(at).toBeGreaterThan(21)
    expect(at).toBeLessThan(21.5)
  })

  it('give one text, with the words at their seconds of the whole', async () => {
    const file = join(dir, 'long.f32')
    await writeFile(file, Buffer.from(sound(50, [[17, 17.6]]).buffer))
    const lengths: number[] = []
    const done: number[] = []
    const { text, words } = await hear({
      file,
      piece: 20,
      transcribe: async (samples: Float32Array) => {
        lengths.push(samples.length / RATE)
        return {
          text: ` part ${lengths.length} `,
          words: [{ text: ' part', t0Ms: 500, t1Ms: 900 }],
        }
      },
      onProgress: (part: number) => done.push(part),
    })
    expect(lengths.reduce((a, b) => a + b)).toBeCloseTo(50)
    expect(lengths[0]).toBeGreaterThan(17)
    expect(lengths[0]).toBeLessThan(17.6)
    expect(text).toBe('part 1 part 2 part 3')
    expect(words[1].start).toBeCloseTo(lengths[0]! + 0.5, 2)
    expect(done.at(-1)).toBe(1)
  })

  it('leave out what is no word', () => {
    expect(wordsFrom([{ text: ' ', t0Ms: 0, t1Ms: 1 }], 0)).toEqual([])
  })
})

describe('the model', () => {
  const bytes = Buffer.from('the model that hears'.repeat(50))
  const model = {
    file: 'm.gguf',
    url: 'https://example.org/m.gguf',
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }
  const signal = new AbortController().signal
  const answer = (body: Buffer, status = 200) =>
    vi.fn(
      async (_url: string, _init: RequestInit) => new Response(new Uint8Array(body), { status }),
    )

  it('gets its name once it is whole and the right one', async () => {
    const path = join(dir, 'a.gguf')
    const done: number[] = []
    expect(await hasModel(path, model)).toBe(false)
    await fetchModel(path, { fetch: answer(bytes), signal, model, onProgress: (d) => done.push(d) })
    expect(await hasModel(path, model)).toBe(true)
    expect(done.at(-1)).toBe(1)
    expect(existsSync(`${path}.part`)).toBe(false)
  })

  it('goes on where an earlier try ended', async () => {
    const path = join(dir, 'b.gguf')
    await writeFile(`${path}.part`, bytes.subarray(0, 300))
    const fetch = answer(bytes.subarray(300), 206)
    await fetchModel(path, { fetch, signal, model })
    expect(fetch.mock.calls[0]![1].headers).toEqual({ Range: 'bytes=300-' })
    expect((await readFile(path)).equals(bytes)).toBe(true)
  })

  it('starts again when the server gives all of it, and keeps what a broken connection gave', async () => {
    const path = join(dir, 'c.gguf')
    const half = fetchModel(path, { fetch: answer(bytes.subarray(0, 300)), signal, model })
    await expect(half).rejects.toThrow(/ended early/)
    await fetchModel(path, { fetch: answer(bytes), signal, model })
    expect(await hasModel(path, model)).toBe(true)
  })

  it('is taken away whole, with what an earlier try left', async () => {
    const path = join(dir, 'e.gguf')
    expect(await modelSize(path)).toBe(0)
    await removeModel(path)
    await writeFile(path, bytes)
    await writeFile(`${path}.part`, bytes)
    expect(await modelSize(path)).toBe(1)
    await removeModel(path)
    expect(await modelSize(path)).toBe(0)
  })

  it('is never another file', async () => {
    const path = join(dir, 'd.gguf')
    const other = fetchModel(path, { fetch: answer(Buffer.alloc(bytes.length)), signal, model })
    await expect(other).rejects.toThrow(/not the one expected/)
    expect(existsSync(path) || existsSync(`${path}.part`)).toBe(false)
  })
})

describe("the kit's place for a service of this computer", () => {
  const words = [{ token: 'hello', start: 0.2, end: 0.6 }]
  const setUp = (refuse = '') => {
    const asked: string[] = []
    const service = {} as {
      verbs: string[]
      ready(): boolean
      run(verb: string, args: object, context: object): Promise<{ index: unknown[] }>
    }
    const askShell = async (op: string) => {
      asked.push(op)
      if (op === refuse) throw new Error('no')
      return op === 'hearSpeech' ? { text: 'hello', words } : null
    }
    const ffmpeg = () => {
      asked.push('ffmpeg')
      return { done: Promise.resolve() }
    }
    return { asked, service, askShell, ffmpeg }
  }

  it('asks for the model before anything, and gives the timed words', async () => {
    const { asked, service, askShell, ffmpeg } = setUp()
    hearWith(service, { askShell, ffmpeg, available: true })
    expect([service.verbs, service.ready()]).toEqual([['asr'], true])
    const made = await service.run('asr', { src: 'assets/a.mp4' }, { root: dir })
    expect(made.index).toEqual([
      { src: 'assets/a.mp4', dur: 0.6, text: 'hello', words, transcribed: true },
    ])
    expect(asked).toEqual(['readySpeech', 'ffmpeg', 'hearSpeech', 'stopSpeech'])
  })

  it('does nothing more when the person says no, or the engine is not there', async () => {
    const no = setUp('readySpeech')
    hearWith(no.service, { ...no, available: true })
    await expect(no.service.run('asr', { src: 'a.mp4' }, { root: dir })).rejects.toThrow('no')
    expect(no.asked).toEqual(['readySpeech', 'stopSpeech'])
    const none = setUp()
    hearWith(none.service, { ...none, available: false })
    expect([none.service.verbs, none.service.ready()]).toEqual([[], false])
  })
})
