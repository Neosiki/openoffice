// Reading a document aloud from a sentence on: keeps the pages coming, goes back and forth by
// sentences, and starts again where the phone had to stop. No React and no words here.
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import { SpeechReader, type SpeechPause } from '@genoffice/mobile-bridge/speech'
import type { DocumentFlow, FlowPage } from '../../flow'
import { chosenVoice, type AloudPrefs } from './aloudPrefs'
import { aloudSentences, type AloudSentence } from './sentences'

export interface AloudState {
  /** 'waiting': the next page is still being read from the file. */
  readonly phase: 'waiting' | 'speaking' | 'paused' | 'ended'
  readonly reason: SpeechPause | null
  /** With `no-voice`: the language that has none. */
  readonly lang: string | null
  readonly sentence: AloudSentence | null
}

export interface AloudReaderOptions {
  readonly client: Pick<MobileClient, 'transport'>
  readonly flow: Pick<DocumentFlow, 'page'>
  readonly pageCount: number
  /** The language of a page that does not tell its own. */
  readonly lang: string
  readonly prefs: AloudPrefs
  /** What is said of a sentence when a part of it is covered; nothing at all skips it. */
  readonly say?: (sentence: AloudSentence) => string
}

/** Marks that are left of a covered sentence are nothing to say. */
const SAYS = /[\p{L}\p{N}]/u

/** So many sentences before the last known one the next page is asked for. */
const AHEAD = 4
/** The app is in front a moment before the phone lets it speak. */
const COME_BACK_MS = 300

export class AloudReader {
  private readonly speech: SpeechReader
  private readonly listeners = new Set<() => void>()
  private now: AloudState = { phase: 'waiting', reason: null, lang: null, sentence: null }
  /** The sentences of the pages `first`..`last`, without a gap. */
  private known: AloudSentence[] = []
  private first = 0
  private last = -1
  /** The place in `known`. */
  private at = 0
  /** The pages are being asked for; another number once the reader went somewhere else. */
  private walk = 0
  /** The walk whose next page is on its way. */
  private feeding: number | null = null
  /** So many of `known` were given to the voice. */
  private given = 0
  /** The voice has said all it was given: more has to be started, not added. */
  private dry = true
  /** What the voice was given, by sentence. */
  private readonly said = new Map<string, string>()
  /** That is not what it should say any more: the sentence is begun again before it goes on. */
  private stale = false
  private disposed = false
  private prefs: AloudPrefs

  constructor(private readonly options: AloudReaderOptions) {
    this.prefs = options.prefs
    this.speech = new SpeechReader(options.client, { lang: options.lang })
    this.speech.setRate(this.prefs.rate)
    this.speech.onEvent((event) => {
      if (event.type === 'sentence') this.reached(event.id)
      else if (event.type === 'paused')
        this.set({ phase: 'paused', reason: event.reason, lang: event.lang })
      else if (event.type === 'speaking') {
        this.set({ phase: 'speaking', reason: null, lang: null })
        if (this.stale) this.go(this.at)
      } else if (event.type === 'ended' && event.reason === 'done') {
        this.dry = true
        this.goOn()
      }
    })
    document.addEventListener('visibilitychange', this.cameBack)
  }

  getState = (): AloudState => this.now
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  /**
   * Reads from page `index` on; `choose` picks the first sentence among those of the page. Answers
   * false when there is nothing to read up to the end of the document.
   */
  async start(
    index: number,
    choose: (sentences: readonly AloudSentence[]) => number = () => 0,
  ): Promise<boolean> {
    const walk = this.goAway(index)
    const own = await this.sentencesOf(index)
    if (walk !== this.walk) return true
    this.take(index, own)
    if (own.length > 0) {
      this.go(Math.min(Math.max(choose(own), 0), own.length - 1))
      return true
    }
    if (!(await this.more(walk))) {
      if (walk === this.walk) this.set({ phase: 'ended', reason: null })
      return walk !== this.walk
    }
    this.go(0)
    return true
  }

  toggle(): void {
    const { phase } = this.now
    // it has not begun yet
    if (this.known.length === 0) return
    if (phase === 'speaking') this.speech.pause()
    // nothing is said while a page is waited for, and nothing will be when it comes
    else if (phase === 'waiting') this.set({ phase: 'paused', reason: 'paused' })
    // read to the end: once more from the sentence it ended with
    else if (phase === 'ended') {
      this.at = this.known.length
      void this.previous()
    } else if (this.dry) this.goOn()
    else this.resume()
  }

  /** Something was covered or laid open. What the voice has of it is taken back. */
  coverChanged(): void {
    if (this.dry) return
    const given = this.known.slice(this.at, this.given)
    if (given.every((sentence) => this.said.get(sentence.id) === this.wordsOf(sentence))) return
    if (this.now.phase === 'speaking') this.go(this.at)
    else this.stale = true
  }

  async next(): Promise<void> {
    const { walk } = this
    if (this.known.length === 0) return
    if (this.at + 1 >= this.known.length && !(await this.more(walk))) return
    if (walk === this.walk) this.go(this.at + 1)
  }

  async previous(): Promise<void> {
    const { walk } = this
    if (this.known.length === 0) return
    for (;;) {
      for (let at = this.at - 1; at >= 0; at--) {
        if (SAYS.test(this.wordsOf(this.known[at]!))) return this.go(at)
      }
      if (this.first === 0) return this.go(0)
      const page = this.first - 1
      const before = await this.sentencesOf(page)
      if (walk !== this.walk) return
      // another press of the button may have added it meanwhile
      if (page !== this.first - 1) continue
      this.known = [...before, ...this.known]
      this.at += before.length
      this.given += before.length
      this.first = page
    }
  }

  /** Reads on from this sentence. */
  async readFrom(sentence: AloudSentence): Promise<void> {
    const at = this.known.findIndex(({ id }) => id === sentence.id)
    if (at >= 0) this.go(at)
    else {
      await this.start(sentence.pageIndex, (own) => own.findIndex(({ id }) => id === sentence.id))
    }
  }

  setPrefs(prefs: AloudPrefs): void {
    this.prefs = prefs
    this.speech.setRate(prefs.rate)
    this.useVoice()
  }

  dispose(): void {
    this.disposed = true
    this.walk += 1
    document.removeEventListener('visibilitychange', this.cameBack)
    this.speech.dispose()
    this.listeners.clear()
  }

  private set(change: Partial<AloudState>): void {
    if (this.disposed) return
    this.now = { ...this.now, ...change }
    for (const listener of [...this.listeners]) listener()
  }

  private goAway(index: number): number {
    this.speech.stop()
    this.known = []
    this.first = index
    this.last = index - 1
    this.at = 0
    this.given = 0
    this.dry = true
    this.set({ phase: 'waiting', reason: null, sentence: null })
    return ++this.walk
  }

  private take(index: number, sentences: readonly AloudSentence[]): void {
    this.known.push(...sentences)
    this.last = index
  }

  private async sentencesOf(index: number): Promise<AloudSentence[]> {
    // a page that cannot be read has nothing to say
    const page: FlowPage | null = await this.options.flow.page(index).catch(() => null)
    return page ? aloudSentences(page, this.options.lang) : []
  }

  /** Adds the next page with something to read; false at the end of the document. */
  private async more(walk: number): Promise<boolean> {
    const had = this.known.length
    while (walk === this.walk && this.last + 1 < this.options.pageCount) {
      const index = this.last + 1
      const own = await this.sentencesOf(index)
      if (walk !== this.walk) return false
      // another call may have added it meanwhile
      if (index === this.last + 1) this.take(index, own)
      if (this.known.length > had) return true
    }
    return false
  }

  private wordsOf(sentence: AloudSentence): string {
    return this.options.say?.(sentence) ?? sentence.text
  }

  /** The sentences for the voice from `at` on, without what is covered. */
  private toSay(at: number): AloudSentence[] {
    return this.known.slice(at).flatMap((sentence) => {
      const text = this.wordsOf(sentence)
      this.said.set(sentence.id, text)
      return text === sentence.text || SAYS.test(text) ? [{ ...sentence, text }] : []
    })
  }

  private go(from: number): void {
    this.said.clear()
    this.stale = false
    const list = this.toSay(from)
    if (list.length === 0) {
      // all of it is covered: on with the pages after it
      this.at = this.known.length - 1
      this.dry = true
      this.speech.stop()
      return this.goOn()
    }
    const at = this.known.findIndex((sentence, i) => i >= from && sentence.id === list[0]!.id)
    this.at = at
    this.set({ sentence: this.known[at]! })
    this.useVoice()
    this.dry = false
    this.given = this.known.length
    this.speech.speak(list)
    void this.feed()
  }

  private useVoice(): void {
    const lang = this.now.sentence?.lang ?? this.options.lang
    this.speech.setVoice(chosenVoice(this.prefs, lang))
  }

  private reached(id: string): void {
    const at = this.known.findIndex((sentence, i) => i >= this.at && sentence.id === id)
    if (at < 0) return
    const before = this.now.sentence?.lang
    this.at = at
    this.set({ sentence: this.known[at]! })
    if (this.known[at]!.lang !== before) this.useVoice()
    void this.feed()
  }

  /** The page after the last known one, in time. */
  private async feed(): Promise<void> {
    const { walk } = this
    if (this.feeding === walk || this.at + AHEAD < this.known.length) return
    this.feeding = walk
    const more = await this.more(walk)
    if (this.feeding === walk) this.feeding = null
    if (walk !== this.walk) return
    // the voice may have run dry while the page was read; paused meanwhile, it stays so
    if (this.now.phase === 'waiting') this.goOn()
    else if (more && !this.dry && this.given < this.known.length) {
      const added = this.toSay(this.given)
      this.given = this.known.length
      if (added.length > 0) this.speech.speak(added, { append: true })
    }
  }

  /** After the last sentence that was given: the next one, once it is there, or the end. */
  private goOn(): void {
    if (this.at + 1 < this.known.length) this.go(this.at + 1)
    else if (this.last + 1 < this.options.pageCount) {
      this.set({ phase: 'waiting', reason: null })
      void this.feed()
    } else this.set({ phase: 'ended', reason: null })
  }

  private resume(): void {
    if (this.stale) this.go(this.at)
    else this.speech.resume()
  }

  private readonly cameBack = (): void => {
    if (document.visibilityState === 'hidden') return
    setTimeout(() => {
      if (!this.disposed && this.now.reason === 'background') this.resume()
    }, COME_BACK_MS)
  }
}
