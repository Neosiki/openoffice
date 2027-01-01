/** Who may open the microphone for dictation, and that it is taken back however dictation ends. */
import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DICTATION_CHANNELS as CHANNELS } from '@genoffice/electron-utils/dictation'
import {
  grantMicrophone,
  holdsMicrophone,
  returnMicrophone,
} from '@genoffice/electron-utils/microphone-grant'

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (...args: never[]) => unknown>(),
  access: 'granted',
  suspend: () => {},
}))
vi.mock('electron', () => ({
  app: { isPackaged: false },
  net: {},
  utilityProcess: {},
  ipcMain: {
    handle: (name: string, run: () => unknown) => electron.handlers.set(name, run),
    on: (name: string, run: () => unknown) => electron.handlers.set(name, run),
  },
  powerMonitor: { on: (_name: string, run: () => void) => (electron.suspend = run) },
  systemPreferences: {
    getMediaAccessStatus: () => electron.access,
    askForMediaAccess: async () => electron.access === 'granted',
  },
}))

interface Taken {
  options: { signal: AbortSignal; onSaid: (said: { text: string }) => void }
  add: ReturnType<typeof vi.fn>
  finish: ReturnType<typeof vi.fn>
  end: (error?: unknown) => void
}
const engine = vi.hoisted(() => ({
  taken: [] as unknown[],
  isThere: true,
  hasModel: true,
  refuse: null as unknown,
}))
const taken = engine.taken as Taken[]
vi.mock('@genoffice/speech', async (original) => {
  const real = await original<typeof import('@genoffice/speech')>()
  const speech = {
    available: () => engine.isThere,
    models: {
      find: async () => (engine.hasModel ? 'model' : null),
      missing: async () => (engine.hasModel ? [] : [real.TRANSCRIBE_MODEL]),
      get: async () => {},
    },
    dictate: (_language: string, options: Taken['options']) => {
      if (engine.refuse) throw engine.refuse
      let end: Taken['end'] = () => {}
      const ended = new Promise<void>((done, fail) => {
        end = (error) => (error ? fail(error) : done())
        options.signal.addEventListener('abort', () => fail(new Error('aborted')))
      })
      const one = { options, end, add: vi.fn(), finish: vi.fn(), ended }
      engine.taken.push(one)
      return one
    },
  }
  return { ...real, appSpeech: () => speech }
})
const { SpeechError } = await import('@genoffice/speech')
const { registerDictationIpc } = await import('../src/main/dictation-main')

let ids = 100
function page() {
  const sender = Object.assign(new EventEmitter(), {
    id: ids++,
    mainFrame: {},
    isDestroyed: () => false,
    send: vi.fn(),
  })
  const call = (channel: string, arg?: unknown, senderFrame: unknown = sender.mainFrame) =>
    electron.handlers.get(channel)!({ sender, senderFrame } as never, arg as never)
  return {
    ...{ sender, call },
    holds: () => holdsMicrophone(sender as never, true),
    told: () =>
      sender.send.mock.calls.filter(([name]) => name === CHANNELS.event).map(([, one]) => one),
  }
}
const settled = () => new Promise((done) => setTimeout(done, 0))

registerDictationIpc()
beforeEach(async () => {
  for (const { end } of taken.splice(0)) end()
  await settled()
  Object.assign(engine, { isThere: true, hasModel: true, refuse: null })
  electron.access = 'granted'
})

describe('dictation in the shell', () => {
  it('lends the microphone to the page that asked, until the last word', async () => {
    const one = page()
    expect(one.holds()).toBe(false)
    expect(await one.call(CHANNELS.start, 'ko')).toEqual({ ok: true })
    expect(one.holds()).toBe(true)
    const samples = new Int16Array(1600)
    one.call(CHANNELS.sound, samples)
    expect(taken[0]!.add).toHaveBeenCalledWith(samples)
    one.call(CHANNELS.finish)
    expect(taken[0]!.finish).toHaveBeenCalled()
    taken[0]!.options.onSaid({ text: '글' })
    taken[0]!.end()
    await settled()
    expect(one.holds()).toBe(false)
    expect(one.told()).toEqual([{ kind: 'said', text: '글' }, { kind: 'ended' }])
  })

  it.each([
    ['the engine fails', () => taken[0]!.end(new SpeechError('engine', '')), 'failed'],
    ['the page drops it', (one: ReturnType<typeof page>) => one.call(CHANNELS.drop), null],
    [
      'the page is loaded anew',
      (one: ReturnType<typeof page>) => one.sender.emit('did-navigate'),
      null,
    ],
    ['the page is gone', (one: ReturnType<typeof page>) => one.sender.emit('destroyed'), null],
  ])('takes it back when %s', async (_why, happens, reason) => {
    const one = page()
    await one.call(CHANNELS.start, 'ko')
    happens(one)
    await settled()
    expect(one.holds()).toBe(false)
    expect(one.told()).toEqual(reason ? [{ kind: 'ended', reason }] : [])
  })

  it('does not lend it to a frame in the page, or before all is there', async () => {
    const one = page()
    expect(await one.call(CHANNELS.start, 'ko', {})).toMatchObject({ ok: false })
    engine.hasModel = false
    expect(await one.call(CHANNELS.start, 'ko')).toEqual({ ok: false, reason: 'no-model' })
    engine.hasModel = true
    engine.refuse = new SpeechError('busy', '')
    expect(await one.call(CHANNELS.start, 'ko')).toEqual({ ok: false, reason: 'busy' })
    expect(one.holds()).toBe(false)
  })

  it.runIf(process.platform !== 'linux')('says so when the system refuses it', async () => {
    electron.access = 'denied'
    const one = page()
    expect(await one.call(CHANNELS.start, 'ko')).toEqual({ ok: false, reason: 'denied' })
    expect([one.holds(), taken.length]).toEqual([false, 0])
  })

  it('takes nothing from a page that did not begin it, or that is no sound', async () => {
    const [one, other] = [page(), page()]
    await one.call(CHANNELS.start, 'ko')
    other.call(CHANNELS.sound, new Int16Array(1600))
    other.call(CHANNELS.finish)
    one.call(CHANNELS.sound, 'text')
    one.call(CHANNELS.sound, new Int16Array(100_000))
    expect([taken[0]!.add.mock.calls.length, taken[0]!.finish.mock.calls.length]).toEqual([0, 0])
  })

  it('makes way for a narration, and does not begin during one', async () => {
    const [one, slides] = [page(), page()]
    await one.call(CHANNELS.start, 'ko')
    grantMicrophone(slides.sender as never)
    expect(taken[0]!.finish).toHaveBeenCalled()
    taken[0]!.end()
    await settled()
    expect([one.holds(), slides.holds()]).toEqual([false, true])
    expect(await one.call(CHANNELS.start, 'ko')).toEqual({ ok: false, reason: 'busy' })
    returnMicrophone(slides.sender as never)
    expect(await one.call(CHANNELS.start, 'ko')).toEqual({ ok: true })
  })

  it('ends when the computer goes to sleep', async () => {
    await page().call(CHANNELS.start, 'ko')
    electron.suspend()
    expect(taken[0]!.finish).toHaveBeenCalled()
  })

  it('is not there on a computer without an engine', async () => {
    const one = page()
    expect(await one.call(CHANNELS.state)).toMatchObject({ available: true })
    Object.assign(engine, { isThere: false, hasModel: false })
    expect(await one.call(CHANNELS.state)).toMatchObject({ available: false, missingBytes: 0 })
  })
})
