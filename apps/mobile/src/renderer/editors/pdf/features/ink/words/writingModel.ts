// The model that reads handwriting, in the language of the app: whether the phone has it, and
// fetching it once. The download goes on when the sheet that began it is closed; then its end is
// told in a toast. One for the whole app, as is the memory of what was read. No React.
import type { Lang } from '@genoffice/i18n'
import {
  handwritingBridge,
  HandwritingRefusal,
  type HandwritingBridge,
  type HandwritingRefusalWord,
} from '@genoffice/mobile-bridge/handwriting'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import type { MobileStringKey } from '../../../../../i18n/strings'
import { subscribePagePresses, writingOnPages } from '../../../view/pagePresses'
import { WritingReader } from './writingReader'

export interface WritingModelView {
  /**
   * `unknown`: the phone was not asked yet. `none`: it reads no handwriting. `absent`: it can once
   * the model is there.
   */
  readonly phase: 'unknown' | 'none' | 'absent' | 'getting' | 'ready'
  /** What the engine calls the language; null without one */
  readonly tag: string | null
  /** Google's engine: the person is told about it before it is used */
  readonly usesMlKit: boolean
  /** Why the last download did not come */
  readonly why: HandwritingRefusalWord | null
}

export const WHY_KEYS: Record<HandwritingRefusalWord, MobileStringKey> = {
  offline: 'pdfWordsOffline',
  'no-wifi': 'pdfWordsNoWifi',
  space: 'pdfWordsNoSpace',
  'no-model': 'pdfWordsFailed',
  'not-available': 'pdfWordsNotHere',
  failed: 'pdfWordsFailed',
}

/** Ends when no pen or drawing finger is on the pages: reading must not make a stroke stutter. */
export const penLifted = (): Promise<void> =>
  new Promise((done) => {
    const stop = subscribePagePresses(() => setTimeout(look, 0))
    const look = () => {
      if (writingOnPages()) return
      stop()
      done()
    }
    look()
  })

export class WritingModel {
  view: WritingModelView = { phase: 'unknown', tag: null, usesMlKit: false, why: null }
  readonly reader: WritingReader
  private readonly listeners = new Set<() => void>()
  private lang: Lang = 'en'
  readonly stop: () => void
  /** Sheets that show how the download goes */
  private watchers = 0

  constructor(private readonly bridge: HandwritingBridge) {
    this.reader = new WritingReader({
      recognize: async (line) => {
        await penLifted()
        return bridge.recognize(line)
      },
    })
    this.stop = bridge.onChange(() => void this.look(this.lang))
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  readonly getView = (): WritingModelView => this.view

  private show(next: Partial<WritingModelView>): void {
    this.view = { ...this.view, ...next }
    for (const listener of [...this.listeners]) listener()
  }

  /** Asks the phone. A language that the engine does not read is read as English. */
  async look(lang: Lang): Promise<WritingModelView> {
    this.lang = lang
    const state = await this.bridge.state().catch(() => null)
    const known = (wanted: Lang) => state?.languages.find((l) => l.lang === wanted)
    const language = known(lang) ?? known('en')
    if (!state || !language) this.show({ phase: 'none', tag: null, usesMlKit: false })
    else {
      const { tag, downloaded, downloading } = language
      const phase = downloaded ? 'ready' : downloading ? 'getting' : 'absent'
      this.show({
        phase,
        tag,
        usesMlKit: state.usesMlKit,
        ...(phase !== 'absent' && { why: null }),
      })
    }
    return this.view
  }

  /** A sheet says how the download ends, until the returned function is called. */
  watch(): () => void {
    this.watchers++
    return () => void this.watchers--
  }

  /** `say` is told the end when no sheet shows it any more. */
  async download(wifiOnly: boolean, say: (key: MobileStringKey, isError: boolean) => void) {
    const { tag } = this.view
    if (tag === null || this.view.phase !== 'absent') return
    this.show({ phase: 'getting', why: null })
    let why: HandwritingRefusalWord | null = null
    try {
      await this.bridge.download(tag, { wifiOnly })
    } catch (error) {
      why = error instanceof HandwritingRefusal ? error.word : 'failed'
    }
    // another language may be asked for by now
    if (this.view.tag === tag) this.show({ phase: why ? 'absent' : 'ready', why })
    if (this.watchers === 0) say(why ? WHY_KEYS[why] : 'pdfWordsReady', why !== null)
  }
}

let model: WritingModel | null = null

/** The one of the app: a document that is opened again finds what was read of it. */
export function writingModel(client: Pick<MobileClient, 'transport'>): WritingModel {
  model ??= new WritingModel(handwritingBridge(client))
  return model
}

/** For tests: the next one begins anew. */
export function resetWritingModel(): void {
  model?.stop()
  model = null
}

// ---- for the features, which know the services of the open document only -------------------

export interface DocumentWriting {
  readonly model: WritingModel
  /** False: the phone did not take it. */
  readonly copy: (text: string) => Promise<boolean>
}

const documents = new WeakMap<object, DocumentWriting>()

export const setDocumentWriting = (services: object, client: MobileClient): void =>
  void documents.set(services, {
    model: writingModel(client),
    copy: (text) =>
      client.transport.invoke<string>('mobile_clipboard_text', { text }).then(
        () => true,
        () => false,
      ),
  })

export const documentWriting = (services: object): DocumentWriting | null =>
  documents.get(services) ?? null
