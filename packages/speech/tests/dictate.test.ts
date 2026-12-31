/** Dictation: what is said comes back while it is said, and the process that does it stays. */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { EAR, seconds } from './fake-kit'
import { nodeHost } from './node-host'

vi.mock('../src/models', async (original) => {
  const fake = (file: string) => ({ file, url: '', mirror: '', bytes: 500, sha256: file })
  const WORDS = fake('words.gguf')
  return {
    ...(await original<typeof import('../src/models')>()),
    ...{ transcribeModel: () => WORDS, SPEECH_MODELS: [WORDS] },
  }
})
const room = vi.hoisted(() => ({ isThere: true }))
vi.mock('../src/effort', () => ({
  threadsFor: () => 2,
  canHearBeside: () => room.isThere,
}))
const { Speech } = await import('../src/speech')

const samples = (loud: readonly number[]) => {
  const bytes = seconds(loud)
  return new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2).slice()
}

describe('Speech.dictate', () => {
  let dir = ''
  let pids: number[] = []
  let speech: InstanceType<typeof Speech>
  const model = (how: object) =>
    writeFile(join(dir, 'models', 'words.gguf'), JSON.stringify(how).padEnd(500))
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'dictate-'))
    await mkdir(join(dir, 'models'))
  })
  afterAll(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  beforeEach(async () => {
    room.isThere = true
    pids = []
    await model({})
    speech = new Speech({
      ...{ kit: '', ear: EAR, host: resolve(__dirname, '../host') },
      ...{ models: join(dir, 'models'), olderModels: [] },
      fetch: () => Promise.reject(new Error('nothing is fetched here')),
      start: (script) => {
        const host = nodeHost(script)
        pids.push(host.pid()!)
        return host
      },
    })
  })
  afterEach(() => speech.stopAll())

  const alive = (pid: number) => {
    try {
      return process.kill(pid, 0)
    } catch {
      return false
    }
  }
  function start(language = 'ko', signal = new AbortController().signal) {
    const said: string[] = []
    const seen: string[] = []
    const one = speech.dictate(language, {
      signal,
      onSaying: ({ settled, loose }) => seen.push(`${settled}|${loose}`),
      onSaid: ({ text }) => said.push(text),
    })
    return { one, said, seen }
  }

  it('hears what came before the model was there, and keeps the process for the next', async () => {
    const first = start()
    first.one.add(samples([200, 201]))
    first.one.finish()
    await first.one.ended
    expect([first.seen, first.said]).toEqual([['|200ko 20', '200ko |201ko'], ['200ko 201ko']])
    // in another language, which has another model
    const second = start('en')
    second.one.add(samples([202]))
    second.one.finish()
    await second.one.ended
    expect(second.said).toEqual(['202en'])
    expect(pids).toHaveLength(1)
    await speech.stopAll()
    expect(alive(pids[0]!)).toBe(false)
  })

  it('finishes the one before when another begins', async () => {
    const first = start()
    first.one.add(samples([200]))
    const second = start()
    second.one.add(samples([201]))
    await first.one.ended
    second.one.finish()
    await second.one.ended
    expect([first.said, second.said]).toEqual([['200ko'], ['201ko']])
  })

  it('ends at once when it is dropped, with its process', async () => {
    await model({ slow: 5000 })
    const stop = new AbortController()
    const { one, said } = start('ko', stop.signal)
    one.add(samples([200, 201]))
    await vi.waitFor(() => expect(pids).toHaveLength(1))
    stop.abort()
    await expect(one.ended).rejects.toThrow()
    expect([said, alive(pids[0]!)]).toEqual([[], false])
  })

  it('says what went wrong when the engine dies, and works again after that', async () => {
    await model({ dieAt: 1 })
    const { one } = start()
    one.add(samples([200]))
    one.finish()
    await expect(one.ended).rejects.toMatchObject({ code: 'engine' })
    await model({})
    const next = start()
    next.one.add(samples([200]))
    next.one.finish()
    await next.one.ended
    expect(next.said).toEqual(['200ko'])
  })

  it('makes way for a recording, and does not begin while there is one', async () => {
    const { one, said } = start()
    one.add(samples([200]))
    speech.setRecording(true)
    await one.ended
    expect(said).toEqual(['200ko'])
    expect(() => start()).toThrow(expect.objectContaining({ code: 'busy' }))
    speech.setRecording(false)
    start().one.finish()
  })

  it('runs beside a note that is written down only where there is room', async () => {
    await model({ slow: 300 })
    const path = join(dir, 'note.s16')
    await writeFile(path, seconds([200, 201]))
    const stop = new AbortController()
    const sound = { sounds: [{ path, startMs: 0, durationMs: 2000, raw: 's16' as const }] }
    const job = speech.hearWords(
      { ...sound, durationMs: 2000, language: 'ko' },
      { signal: stop.signal, onPiece: () => {} },
    )
    room.isThere = false
    expect(() => start()).toThrow(expect.objectContaining({ code: 'busy' }))
    room.isThere = true
    const { one, said } = start()
    one.add(samples([203]))
    one.finish()
    await Promise.all([one.ended, job])
    expect(said).toEqual(['203ko'])
  })
})
