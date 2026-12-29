import type { MobileClient } from '../transport'
import {
  type SpeechBridge,
  type SpeechPiece,
  SpeechRefusal,
  type SpeechSignal,
  type SpeechVoices,
  speechBridge,
} from './bridge'
import { pieceEnd } from './pieces'
import { voiceFor } from './voices'

export interface SpeechSentence {
  /** The screen's own name for it. No two in the queue have the same. */
  readonly id: string
  readonly text: string
  /** BCP-47 or a language of the app. The reader's own when it is left out. */
  readonly lang?: string
}

/** A part of a sentence, in UTF-16 units. */
export interface SpeechRange {
  readonly start: number
  readonly end: number
}

/** Why it does not read on. `resume` goes on from the same place after each of them. */
export type SpeechPause =
  /** `pause` was called. */
  | 'paused'
  /** The app left the front, or the screen went dark. */
  | 'background'
  /** A call or another app has the sound. It goes on by itself when the phone says so. */
  | 'interrupted'
  /** The headphones are gone, and the loudspeaker would have read on. */
  | 'unplugged'
  /** A voice note is being recorded. */
  | 'recording'
  /** No voice on the phone can read the next sentence without the network. */
  | 'no-voice'
  /** The phone has nothing that reads aloud. */
  | 'no-engine'
  | 'failed'

export interface SpeechState {
  readonly phase: 'idle' | 'speaking' | 'paused'
  readonly reason: SpeechPause | null
  /** With `no-voice`: the language that has none. Null when only the chosen voice does not work. */
  readonly lang: string | null
  /** The one being read, also while it is paused. Null while the phone still prepares the first. */
  readonly sentence: string | null
  /** The word being spoken. Null when the phone does not tell. */
  readonly range: SpeechRange | null
}

export type SpeechEvent =
  | { readonly type: 'speaking' }
  | { readonly type: 'sentence' | 'sentence-done'; readonly id: string }
  | ({ readonly type: 'range'; readonly id: string } & SpeechRange)
  | { readonly type: 'paused'; readonly reason: SpeechPause; readonly lang: string | null }
  | { readonly type: 'ended'; readonly reason: 'done' | 'stopped' }

/** What the phone was given and has not finished: a part of the sentence `at`. */
interface Held {
  readonly n: number
  readonly at: number
  readonly from: number
  readonly end: number
  /** After it the sentence has nothing more to say. */
  readonly last: boolean
}

/** So many pieces are with the phone: enough to leave no gap, few enough to be cut again. */
const AHEAD = 3

/** Marks alone are not read, and some engines fail on them. */
const SAYS = /[\p{L}\p{N}\p{S}]/u

const IDLE: SpeechState = { phase: 'idle', reason: null, lang: null, sentence: null, range: null }

let lastRun = 0

/** By the clock, since the native side outlives a page that is loaded again. */
const newRun = (): number => (lastRun = Math.max(lastRun + 1, Date.now()))

/**
 * Reads sentences aloud, one queue at a time. Every event comes after `state` has changed, so
 * `useSyncExternalStore(reader.onEvent, () => reader.state)` works.
 */
export class SpeechReader {
  private readonly bridge: SpeechBridge
  private readonly unlisten: () => void
  private readonly listeners = new Set<(event: SpeechEvent) => void>()
  private readonly lang: string
  private now = IDLE
  private rate = 1
  private voice: string | null = null

  private sentences: readonly SpeechSentence[] = []
  /** The place: `from` in the sentence `at`. All before it was read. */
  private at = 0
  private from = 0
  /** The sentence at the place was told. */
  private begun = false
  /** Where the text begins that the phone was not given. */
  private next = { at: 0, from: 0 }
  private held: Held[] = []

  /** 0 while nothing is read. */
  private run = 0
  private latest = 0
  private given = 0
  private known: SpeechVoices | null = null
  private filling = false

  /** `lang` is that of the sentences that do not name their own. */
  constructor(client: Pick<MobileClient, 'transport'>, { lang }: { readonly lang: string }) {
    this.bridge = speechBridge(client)
    this.lang = lang
    this.unlisten = this.bridge.onSignal((signal) => this.hear(signal))
  }

  get state(): SpeechState {
    return this.now
  }

  readonly onEvent = (listener: (event: SpeechEvent) => void): (() => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  /**
   * Reads these sentences instead of what it has, or after it with `append`. A paused reader stays
   * paused when it gets more.
   */
  speak(
    sentences: readonly SpeechSentence[],
    options: {
      readonly append?: boolean
      readonly rate?: number
      readonly voice?: string | null
    } = {},
  ): void {
    if (options.rate !== undefined) this.setRate(options.rate)
    if (options.voice !== undefined) this.setVoice(options.voice)
    if (options.append && this.now.phase !== 'idle') {
      this.sentences = [...this.sentences, ...sentences]
      void this.fill()
      return
    }
    this.sentences = [...sentences]
    this.at = 0
    this.from = 0
    this.begun = false
    this.wake({ sentence: null, range: null })
  }

  pause(): void {
    // An interrupted one would otherwise go on by itself.
    if (this.now.phase !== 'speaking' && this.now.reason !== 'interrupted') return
    this.halt('paused')
    this.release()
  }

  /** Goes on from the word that was being spoken, or from the sentence if the phone told no words. */
  resume(): void {
    if (this.now.phase === 'paused') this.wake({})
  }

  stop(): void {
    if (this.now.phase !== 'idle') this.end('stopped')
  }

  /** 0.5 to 2, and 1 is normal. A sentence being read goes on with it from the word it is at. */
  setRate(rate: number): void {
    const next = Math.min(2, Math.max(0.5, rate))
    if (next === this.rate) return
    this.rate = next
    if (this.run) this.go()
  }

  /** The id of a voice. It reads what is in its language. Null leaves the choice to the phone. */
  setVoice(id: string | null): void {
    if (id === this.voice) return
    this.voice = id
    if (this.run) this.go()
  }

  dispose(): void {
    this.unlisten()
    this.listeners.clear()
    this.stop()
  }

  private wake(change: Partial<SpeechState>): void {
    // Voices may have come or gone while it was silent.
    if (this.now.phase !== 'speaking') this.known = null
    this.tell({ type: 'speaking' }, { phase: 'speaking', reason: null, lang: null, ...change })
    this.go()
  }

  /** Reads on from the place in a new run. The phone drops what it has of the one before. */
  private go(): void {
    this.run = this.latest = newRun()
    this.held = []
    this.next = { at: this.at, from: this.from }
    void this.fill()
  }

  private halt(reason: SpeechPause, lang: string | null = null): void {
    this.run = 0
    this.held = []
    this.tell({ type: 'paused', reason, lang }, { phase: 'paused', reason, lang })
  }

  private end(reason: 'done' | 'stopped'): void {
    this.run = 0
    this.held = []
    this.sentences = []
    this.tell({ type: 'ended', reason }, IDLE)
    this.release()
  }

  /** The phone falls silent and lets other apps have the sound. */
  private release(): void {
    this.bridge.stop(this.latest).catch(() => undefined)
  }

  private tell(event: SpeechEvent, change: Partial<SpeechState>): void {
    this.now = { ...this.now, ...change }
    // Not at once: a listener may call `pause` or `stop`, in the middle of what goes on here.
    for (const hear of this.listeners) {
      queueMicrotask(() => {
        if (this.listeners.has(hear)) hear(event)
      })
    }
  }

  private hear(signal: SpeechSignal): void {
    if (signal.type === 'again') {
      if (signal.run === this.latest && this.now.reason === 'interrupted') this.resume()
      return
    }
    if (signal.run !== this.run) return
    if (signal.type === 'halt') {
      this.halt(signal.why)
      return
    }
    // One that starts has ended those before it.
    while (this.held.length > 0 && this.held[0].n < signal.n) this.held.shift()
    const piece = this.held[0]
    if (piece?.n !== signal.n) return
    this.reach(piece.at)
    this.begin()
    if (signal.type === 'start') {
      this.from = piece.from
    } else if (signal.type === 'range') {
      const start = piece.from + signal.start
      const end = piece.from + signal.end
      // A wrong one would make a resumed reading leave out text.
      if (start < piece.from || end <= start || end > piece.end) return
      this.from = start
      const range = { start, end }
      this.tell({ type: 'range', id: this.sentences[this.at].id, ...range }, { range })
    } else {
      this.held.shift()
      this.from = piece.end
      if (piece.last) this.finish()
      void this.fill()
    }
  }

  private begin(): void {
    if (this.begun) return
    this.begun = true
    const { id } = this.sentences[this.at]
    this.tell({ type: 'sentence', id }, { sentence: id, range: null })
  }

  private finish(): void {
    const { id } = this.sentences[this.at]
    this.at += 1
    this.from = 0
    this.begun = false
    this.tell({ type: 'sentence-done', id }, { range: null })
  }

  /** Those before the sentence `at` had nothing to say. A screen that counts still hears of them. */
  private reach(at: number): void {
    while (this.at < at) {
      this.begin()
      this.finish()
    }
  }

  /** Keeps the phone supplied. Only one at a time: two calls may arrive in the wrong order. */
  private async fill(): Promise<void> {
    if (this.filling) return
    this.filling = true
    // What is changed together, like the text and the rate, reaches the phone as one.
    await Promise.resolve()
    while (this.run) {
      const run = this.run
      try {
        this.known ??= await this.bridge.voices()
        if (run !== this.run) continue
        const pieces = this.cut(this.known)
        if (pieces.length === 0) {
          if (this.held.length === 0) this.runDry(this.known)
          break
        }
        await this.bridge.speak(run, pieces)
      } catch (error) {
        if (run === this.run) this.refused(error)
      }
    }
    this.filling = false
  }

  /** The next pieces for the phone. None when it has enough, at the end, and without a voice. */
  private cut({ voices, maxText }: SpeechVoices): SpeechPiece[] {
    const pieces: SpeechPiece[] = []
    while (this.held.length < AHEAD && this.next.at < this.sentences.length) {
      const { at, from } = this.next
      const { text, lang } = this.sentences[at]
      if (!SAYS.test(text.slice(from))) {
        this.next = { at: at + 1, from: 0 }
        continue
      }
      const voice = voiceFor(voices, lang ?? this.lang, this.voice)
      if (!voice) break
      const end = pieceEnd(text, from, maxText)
      const last = !SAYS.test(text.slice(end))
      const n = ++this.given
      this.held.push({ n, at, from, end, last })
      pieces.push({ n, text: text.slice(from, end), voice: voice.id, rate: this.rate })
      this.next = last ? { at: at + 1, from: 0 } : { at, from: end }
    }
    return pieces
  }

  /** The phone has read all it had, and there is nothing to give it. */
  private runDry({ engine }: SpeechVoices): void {
    this.reach(this.next.at)
    if (this.next.at === this.sentences.length) {
      this.end('done')
      return
    }
    if (engine) this.halt('no-voice', this.sentences[this.at].lang ?? this.lang)
    else this.halt('no-engine')
    this.release()
  }

  private refused(error: unknown): void {
    const word = error instanceof SpeechRefusal ? error.word : 'failed'
    this.halt(word === 'busy' ? 'interrupted' : word === 'late' ? 'failed' : word)
    this.release()
  }
}
