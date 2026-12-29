import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MobileClient } from '../src/transport'
import {
  SPEECH_EVENT,
  speechBridge,
  type SpeechEvent,
  type SpeechPiece,
  SpeechReader,
  SpeechRefusal,
  type SpeechSignal,
  type SpeechVoices,
} from '@genoffice/mobile-bridge/speech'

const VOICES: SpeechVoices = {
  engine: { id: 'engine', name: 'Engine' },
  voices: [
    { id: 'ko-1', name: 'ko-1', lang: 'ko-KR', quality: 300, preferred: true },
    { id: 'ko-2', name: 'ko-2', lang: 'ko-KR', quality: 300, preferred: false },
    { id: 'en-1', name: 'en-1', lang: 'en-US', quality: 300, preferred: true },
  ],
  maxText: 100,
}

/** The native side as `IeumSpeechPlugin` keeps it: numbered runs, and one piece after the other. */
class Phone {
  voices: SpeechVoices = VOICES
  voicesAsked = 0
  run = 0
  /** What is still to be read in this run. */
  queue: SpeechPiece[] = []
  /** Every piece that was accepted, with its run. */
  given: (SpeechPiece & { run: number })[] = []
  stops: number[] = []
  refusal: string | null = null
  private over = true

  readonly client = {
    transport: {
      invoke: async (command: string, args: Record<string, unknown> = {}) => {
        await Promise.resolve()
        if (command === 'mobile_speech_voices') {
          this.voicesAsked++
          return this.voices
        }
        const run = args.run as number
        if (command === 'mobile_speech_stop') {
          this.stops.push(run)
          if (run >= this.run) this.end(run)
          return null
        }
        if (command !== 'mobile_speech_speak') throw new Error(command)
        if (this.refusal) throw this.refusal
        if (run < this.run) throw 'late'
        if (run === this.run && this.over) return null
        if (run > this.run) {
          this.end(run)
          this.over = false
        }
        for (const piece of args.pieces as SpeechPiece[]) {
          this.queue.push(piece)
          this.given.push({ ...piece, run })
        }
        return null
      },
      listen: async () => () => {},
    },
  } as unknown as MobileClient

  private end(run: number) {
    this.run = run
    this.queue = []
    this.over = true
  }

  signal(signal: SpeechSignal) {
    window.dispatchEvent(new CustomEvent(SPEECH_EVENT, { detail: signal }))
  }

  /** Says the word at `word` of the piece that is next in the queue. */
  async word(word: string) {
    const { n, text } = this.queue[0]
    const start = text.indexOf(word)
    if (start < 0) throw new Error(`${word} is not in: ${text}`)
    this.signal({ type: 'start', run: this.run, n })
    this.signal({ type: 'range', run: this.run, n, start, end: start + word.length })
    await settle()
  }

  /** Reads the next piece to its end. */
  async read(): Promise<string> {
    const piece = this.queue.shift()
    if (!piece) throw new Error('nothing to read')
    this.signal({ type: 'start', run: this.run, n: piece.n })
    this.signal({ type: 'done', run: this.run, n: piece.n })
    await settle()
    return piece.text
  }

  async halt(why: Extract<SpeechSignal, { type: 'halt' }>['why']) {
    const { run } = this
    this.end(run)
    this.signal({ type: 'halt', run, why })
    await settle()
  }
}

const settle = () => new Promise((done) => setTimeout(done, 0))

const lines = (...texts: string[]) => texts.map((text, i) => ({ id: `s${i}`, text }))

/** An event in one word, such as `sentence s0` or `range s0 3-5`. */
function short(event: SpeechEvent): string {
  if (event.type === 'range') return `range ${event.id} ${event.start}-${event.end}`
  if ('id' in event) return `${event.type} ${event.id}`
  if (event.type === 'paused') return ['paused', event.reason, event.lang].filter(Boolean).join(' ')
  return event.type === 'ended' ? `ended ${event.reason}` : event.type
}

let phone: Phone
let reader: SpeechReader
let told: string[]

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget())
  phone = new Phone()
  reader = new SpeechReader(phone.client, { lang: 'ko' })
  told = []
  reader.onEvent((event) => told.push(short(event)))
})

afterEach(() => {
  reader.dispose()
  vi.unstubAllGlobals()
})

describe('SpeechReader', () => {
  it('reads the sentences in order and says when each begins, when it is done, and when all are', async () => {
    reader.speak(lines('하나.', '둘.'))
    expect(reader.state).toMatchObject({ phase: 'speaking', sentence: null })
    await settle()
    await phone.word('하나')
    expect(reader.state).toMatchObject({ sentence: 's0', range: { start: 0, end: 2 } })
    expect(await phone.read()).toBe('하나.')
    expect(await phone.read()).toBe('둘.')
    expect(told).toEqual([
      'speaking',
      'sentence s0',
      'range s0 0-2',
      'sentence-done s0',
      'sentence s1',
      'sentence-done s1',
      'ended done',
    ])
    expect(reader.state).toMatchObject({ phase: 'idle', reason: null, sentence: null, range: null })
    // The sound is given back.
    expect(phone.stops).toEqual([phone.run])
  })

  it('keeps a few pieces with the phone and not the whole text', async () => {
    reader.speak(lines('가.', '나.', '다.', '라.', '마.'))
    await settle()
    expect(phone.queue.map(({ text }) => text)).toEqual(['가.', '나.', '다.'])
    await phone.read()
    expect(phone.queue.map(({ text }) => text)).toEqual(['나.', '다.', '라.'])
    expect(phone.voicesAsked).toBe(1)
  })

  it('tells the places in the sentence, also when it had to be cut', async () => {
    phone.voices = { ...VOICES, maxText: 10 }
    const text = '하나 둘 셋, 넷 다섯 여섯'
    reader.speak([{ id: 'long', text }])
    await settle()
    expect(await phone.read()).toBe('하나 둘 셋,')
    await phone.word('다섯')
    const { range } = reader.state
    expect(text.slice(range?.start, range?.end)).toBe('다섯')
    await phone.read()
    expect(told.filter((event) => !event.startsWith('range'))).toEqual([
      'speaking',
      'sentence long',
      'sentence-done long',
      'ended done',
    ])
  })

  it('goes on from the word where it was paused', async () => {
    reader.speak(lines('하나 둘 셋', '넷'))
    await settle()
    await phone.word('둘')
    const before = phone.run
    reader.pause()
    await settle()
    expect(phone.stops).toEqual([before])
    expect(phone.queue).toEqual([])
    expect(reader.state).toMatchObject({
      phase: 'paused',
      reason: 'paused',
      sentence: 's0',
      range: { start: 3, end: 4 },
    })
    reader.resume()
    await settle()
    expect(phone.run).toBeGreaterThan(before)
    expect(phone.queue.map(({ text }) => text)).toEqual(['둘 셋', '넷'])
    // The place is still counted from the beginning of the sentence, which is not told again.
    await phone.word('셋')
    expect(told).toEqual([
      'speaking',
      'sentence s0',
      'range s0 3-4',
      'paused paused',
      'speaking',
      'range s0 5-6',
    ])
  })

  it('goes on from the sentence when the phone tells no words', async () => {
    reader.speak(lines('하나 둘', '셋 넷'))
    await settle()
    await phone.read()
    phone.signal({ type: 'start', run: phone.run, n: phone.queue[0].n })
    reader.pause()
    reader.resume()
    await settle()
    expect(phone.queue.map(({ text }) => text)).toEqual(['셋 넷'])
  })

  it('reads on with a new speed or voice from the word it is at', async () => {
    reader.speak(lines('하나 둘 셋', '넷'), { rate: 1.5 })
    await settle()
    expect(phone.queue[0]).toMatchObject({ rate: 1.5, voice: 'ko-1' })
    await phone.word('둘')
    reader.setRate(2)
    reader.setVoice('ko-2')
    await settle()
    const { run } = phone
    expect(phone.given.filter((piece) => piece.run === run)).toMatchObject([
      { text: '둘 셋', rate: 2, voice: 'ko-2' },
      { text: '넷', rate: 2, voice: 'ko-2' },
    ])
    // The phone began anew once for both.
    expect(new Set(phone.given.map((piece) => piece.run)).size).toBe(2)
    // It was never silent for the listener, and the voices are still known.
    expect(told).toEqual(['speaking', 'sentence s0', 'range s0 3-4'])
    expect(phone.voicesAsked).toBe(1)
  })

  it('keeps the speed between 0.5 and 2 and does not start again for the same one', async () => {
    reader.speak(lines('가'), { rate: 9 })
    await settle()
    expect(phone.queue[0].rate).toBe(2)
    const { run } = phone
    reader.setRate(3)
    await settle()
    expect(phone.run).toBe(run)
    reader.setRate(0)
    await settle()
    expect(phone.queue[0].rate).toBe(0.5)
  })

  it('keeps the chosen voice to its language', async () => {
    reader.speak(
      [
        { id: 'a', text: '하나' },
        { id: 'b', text: 'two', lang: 'en' },
      ],
      {
        voice: 'ko-2',
      },
    )
    await settle()
    expect(phone.queue.map(({ voice }) => voice)).toEqual(['ko-2', 'en-1'])
  })

  it('stops before a sentence that has no voice, and reads it once there is one', async () => {
    reader.speak([
      { id: 'a', text: '하나' },
      { id: 'b', text: 'deux', lang: 'fr' },
    ])
    await settle()
    expect(phone.queue.map(({ text }) => text)).toEqual(['하나'])
    expect(reader.state.phase).toBe('speaking')
    await phone.read()
    expect(told.at(-1)).toBe('paused no-voice fr')
    expect(reader.state).toMatchObject({ phase: 'paused', reason: 'no-voice', lang: 'fr' })
    expect(phone.stops).toEqual([phone.run])

    const french = { id: 'fr-1', name: 'fr-1', lang: 'fr-FR', quality: 300, preferred: true }
    phone.voices = { ...VOICES, voices: [...VOICES.voices, french] }
    reader.resume()
    await settle()
    expect(phone.queue).toMatchObject([{ text: 'deux', voice: 'fr-1' }])
    expect(reader.state).toMatchObject({ phase: 'speaking', reason: null, lang: null })
  })

  it('says so when the phone has nothing that reads', async () => {
    phone.voices = { engine: null, voices: [], maxText: 100 }
    reader.speak(lines('하나'))
    await settle()
    expect(told).toEqual(['speaking', 'paused no-engine'])
  })

  it.each(['background', 'unplugged', 'recording', 'failed'] as const)(
    'keeps the place when the phone stops it: %s',
    async (why) => {
      reader.speak(lines('하나 둘'))
      await settle()
      await phone.word('둘')
      await phone.halt(why)
      expect(told.at(-1)).toBe(`paused ${why}`)
      // Only an interruption ends by itself.
      phone.signal({ type: 'again', run: phone.run })
      await settle()
      expect(reader.state.phase).toBe('paused')
      reader.resume()
      await settle()
      expect(phone.queue.map(({ text }) => text)).toEqual(['둘'])
    },
  )

  it('gives the reason of the phone also when a piece was on its way there', async () => {
    reader.speak(lines('가.', '나.', '다.', '라.'))
    await settle()
    const [{ n }] = phone.queue
    const { run } = phone
    phone.signal({ type: 'done', run, n })
    // The fourth is handed over now, and the phone has just ended the run.
    const halted = phone.halt('unplugged')
    await halted
    expect(told.filter((event) => event.startsWith('paused'))).toEqual(['paused unplugged'])
  })

  it('goes on by itself after an interruption, unless it was paused in the meantime', async () => {
    reader.speak(lines('하나 둘'))
    await settle()
    await phone.word('둘')
    await phone.halt('interrupted')
    const first = phone.run
    phone.signal({ type: 'again', run: first })
    await settle()
    expect(phone.queue.map(({ text }) => text)).toEqual(['둘'])
    expect(phone.run).toBeGreaterThan(first)

    await phone.halt('interrupted')
    reader.pause()
    expect(reader.state.reason).toBe('paused')
    phone.signal({ type: 'again', run: phone.run })
    await settle()
    expect(phone.queue).toEqual([])
    // The phone no longer waits for the sound.
    expect(phone.stops).toEqual([phone.run])
  })

  it.each([
    ['recording', 'recording'],
    ['background', 'background'],
    ['no-engine', 'no-engine'],
    ['no-voice', 'no-voice'],
    ['busy', 'interrupted'],
    ['late', 'failed'],
    ['something else', 'failed'],
  ])('says why when the phone refuses: %s', async (word, reason) => {
    phone.refusal = word
    reader.speak(lines('하나'))
    await settle()
    expect(told).toEqual(['speaking', `paused ${reason}`])
    phone.refusal = null
    reader.resume()
    await settle()
    expect(phone.queue.map(({ text }) => text)).toEqual(['하나'])
  })

  it('takes more while it reads, while it is paused, and after the end', async () => {
    reader.speak(lines('하나'))
    await settle()
    reader.speak([{ id: 'b', text: '둘' }], { append: true })
    await settle()
    expect(phone.queue.map(({ text }) => text)).toEqual(['하나', '둘'])
    reader.pause()
    reader.speak([{ id: 'c', text: '셋' }], { append: true })
    await settle()
    expect(phone.queue).toEqual([])
    expect(reader.state.phase).toBe('paused')
    reader.resume()
    await settle()
    for (const text of ['하나', '둘', '셋']) expect(await phone.read()).toBe(text)
    expect(told.at(-1)).toBe('ended done')
    reader.speak([{ id: 'd', text: '넷' }], { append: true })
    await settle()
    expect(phone.queue.map(({ text }) => text)).toEqual(['넷'])
  })

  it('reads the new text instead of the old one', async () => {
    reader.speak(lines('하나', '둘'))
    await settle()
    await phone.word('하나')
    const old = phone.run
    const { n } = phone.queue[0]
    reader.speak([{ id: 'new', text: '새 글' }])
    expect(reader.state).toMatchObject({ phase: 'speaking', sentence: null, range: null })
    await settle()
    expect(phone.queue.map(({ text }) => text)).toEqual(['새 글'])
    // What the phone still says of the old one does not count.
    phone.signal({ type: 'done', run: old, n })
    phone.signal({ type: 'halt', run: old, why: 'interrupted' })
    await settle()
    expect(reader.state).toMatchObject({ phase: 'speaking', sentence: null })
  })

  it('passes over what has nothing to say, but tells of it', async () => {
    reader.speak(lines(' ', '하나', '* * *', '둘', '…'))
    await settle()
    expect(await phone.read()).toBe('하나')
    expect(await phone.read()).toBe('둘')
    expect(told).toEqual([
      'speaking',
      ...['s0', 's1', 's2', 's3', 's4'].flatMap((id) => [`sentence ${id}`, `sentence-done ${id}`]),
      'ended done',
    ])
  })

  it('is done at once when there is nothing to read', async () => {
    reader.speak([])
    await settle()
    expect(told).toEqual(['speaking', 'ended done'])
  })

  it('does not believe a place outside of the piece', async () => {
    reader.speak(lines('하나 둘'))
    await settle()
    await phone.word('하나')
    const { n } = phone.queue[0]
    for (const [start, end] of [
      [-1, 2],
      [2, 2],
      [4, 99],
      [99, 100],
    ]) {
      phone.signal({ type: 'range', run: phone.run, n, start, end })
    }
    reader.pause()
    reader.resume()
    await settle()
    expect(phone.queue.map(({ text }) => text)).toEqual(['하나 둘'])
  })

  it('takes a sentence for read when the next one starts', async () => {
    reader.speak(lines('하나', '둘'))
    await settle()
    const [, second] = phone.queue
    phone.signal({ type: 'start', run: phone.run, n: second.n })
    await settle()
    expect(told).toEqual(['speaking', 'sentence s0', 'sentence-done s0', 'sentence s1'])
  })

  it('may be stopped by a listener, and the events stay in order', async () => {
    reader.onEvent((event) => {
      if (event.type === 'sentence-done') reader.stop()
    })
    reader.speak(lines(' ', ' ', '하나'))
    await settle()
    expect(told).toEqual(['speaking'])
    await phone.read()
    // Those of the same moment were on their way already.
    expect(told.slice(1)).toEqual([
      'sentence s0',
      'sentence-done s0',
      'sentence s1',
      'sentence-done s1',
      'sentence s2',
      'sentence-done s2',
      'ended stopped',
    ])
    expect(reader.state.phase).toBe('idle')
  })

  it('is taken by the phone also after the page was loaded again', async () => {
    reader.speak(lines('하나'))
    await settle()
    vi.resetModules()
    const page = await import('@genoffice/mobile-bridge/speech')
    const other = new page.SpeechReader(phone.client, { lang: 'ko' })
    other.speak(lines('둘'))
    await settle()
    expect(phone.queue.map(({ text }) => text)).toEqual(['둘'])
    other.dispose()
  })

  it('leaves nothing behind', async () => {
    reader.speak(lines('하나'))
    await settle()
    const { run } = phone
    reader.dispose()
    phone.signal({ type: 'start', run, n: 1 })
    await settle()
    expect(phone.stops).toEqual([run])
    expect(told).toEqual(['speaking'])
  })
})

describe('speechBridge', () => {
  it('turns the word of a refusal into an error that carries it', async () => {
    phone.refusal = 'recording'
    const refused = speechBridge(phone.client).speak(1, [])
    await expect(refused).rejects.toBeInstanceOf(SpeechRefusal)
    await expect(refused).rejects.toMatchObject({ word: 'recording' })
  })
})
