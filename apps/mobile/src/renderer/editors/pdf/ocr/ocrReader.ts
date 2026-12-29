// Reads the scanned pages of one open PDF when the person asks for it, page by page from the one
// they look at. No React and no words here: `OcrState` says what is going on, and the screen
// (PdfOcrNotice.tsx, usePdfOcr.tsx) decides how to show it.
//
// The pass itself is the PC's (`runAutoOcr`: order, one page at a time, follows the page on
// screen, no page limit — decision 0171). What a phone adds: nothing runs until it is asked for,
// the pass waits while the app is in the background, while the document is being saved and while
// someone writes on the pages, and one page's picture is gone before the next is drawn.
import {
  createOcrIdleGate,
  isScannedText,
  runAutoOcr,
} from '../../../../../../pdf/src/renderer/ocr-layer'
import type { SearchIndexCache } from '../../../../../../pdf/src/renderer/search'
import type { PageGeom } from '../../../../../../pdf/src/renderer/annotations'
import type { PdfOpenedDocument } from '../view/model'
import { pagesRendering } from '../view/pageRenders'
import { writingOnPages } from '../view/pagePresses'
import type { OcrDevice, OcrPagePicture } from './ocrDevice'
import { ocrPageOf, ocrPagesOf } from './ocrPages'

/** Why the pages of this document cannot be read here. */
export type OcrRefusal = 'protected' | 'unsupported'

export type OcrPhase =
  /** Nothing to say. */
  | 'idle'
  /** A scanned page was seen: reading is offered. */
  | 'offer'
  /** The first use on a phone whose recognizer reports usage to its maker: asked once. */
  | 'consent'
  | 'reading'
  | 'stopped'
  /** The recognizer has to be downloaded first, and that did not happen: most likely no connection. */
  | 'offline'
  /** Text was wanted here and cannot be read; `refusal` says why. */
  | 'refused'

export interface OcrState {
  readonly phase: OcrPhase
  /** Pages gone through in this pass. */
  readonly done: number
  /** Scanned pages of this pass (0 while the pages are looked through). */
  readonly total: number
  /** While reading: the recognizer is being downloaded (first use), the pass goes on by itself. */
  readonly gettingModel: boolean
  /** Null while it may be read (or while that is not known yet, see `known`). */
  readonly refusal: OcrRefusal | null
  /** The device has answered. */
  readonly known: boolean
  /** Reads Latin letters only (iOS 15). */
  readonly latinOnly: boolean
}

/** How a pass that ran to its end came out. */
export interface OcrOutcome {
  /** Pages text was found on. */
  readonly read: number
  /** Pages the recognizer failed on, as original page indices. */
  readonly failed: readonly number[]
  /** Scanned pages the pass went through. */
  readonly total: number
}

export interface OcrReaderOptions {
  readonly device: OcrDevice
  readonly getModel: () => PdfOpenedDocument
  readonly subscribeModel: (listener: () => void) => () => void
  /** The page's geometry with its unsaved rotation. */
  readonly geomOf: (pageIndex: number) => PageGeom
  readonly currentPage: () => number
  /** Pages the person has removed: not read. */
  readonly isDeleted: (pageIndex: number) => boolean
  /** The document is being written: reading waits, the two would need their memory at once. */
  readonly isBusy: () => boolean
  readonly draw: (
    model: PdfOpenedDocument,
    pageIndex: number,
    geom: PageGeom,
  ) => Promise<OcrPagePicture | null>
  /** Whether the page on screen has anything drawn on it; null while that is not known. */
  readonly pageInk: (pageIndex: number) => boolean | null
  readonly langs: () => readonly string[]
  /** False only when the device is sure to have no connection. */
  readonly online: () => boolean
  /** The first-use notice was accepted before (only asked where the recognizer reports usage). */
  readonly hasConsent: () => boolean
  readonly giveConsent: () => void
  readonly onFinish: (outcome: OcrOutcome) => void
}

export interface OcrReader {
  getState(): OcrState
  subscribe(listener: () => void): () => void
  /** The person looks at this page: offers reading the first time it is a scan. */
  look(pageIndex: number): Promise<void>
  /**
   * Text was wanted on a page that has none (null: anywhere in the document, a search without a
   * hit): the offer comes back even after it was closed, or the reason why it cannot be read.
   */
  want(pageIndex: number | null): Promise<void>
  start(): void
  /** The answer to `consent`. */
  consent(agreed: boolean): void
  stop(): void
  /** The offer or the message was closed. */
  dismiss(): void
  dispose(): void
}

const POLL_MS = 200
/**
 * The recognizer's first use fails while it is being downloaded, with the same error as without a
 * connection. It took about 20 seconds on a phone; tried again this often, for this long.
 */
const MODEL_RETRY_MS = 4000
const MODEL_WAIT_MS = 120_000
/** How long the bitmap of the page on screen is waited for before looking at it. */
const INK_TRIES = 15
/** Pages without text that a search without a hit looks at before it lets go. */
const SEARCHED_PAGES = 3

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve()
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', done)
  })
}

const inBackground = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'

/** An index entry the PC pass takes for a page with text, and so leaves alone. */
const LEFT_ALONE = { text: 'settled.', lower: 'settled.', items: [] }

export function createOcrReader(options: OcrReaderOptions): OcrReader {
  const { device } = options
  let state: OcrState = {
    phase: 'idle',
    done: 0,
    total: 0,
    gettingModel: false,
    refusal: null,
    known: false,
    latinOnly: false,
  }
  const listeners = new Set<() => void>()
  const set = (patch: Partial<OcrState>) => {
    const next = { ...state, ...patch }
    if ((Object.keys(next) as (keyof OcrState)[]).every((key) => next[key] === state[key])) return
    state = next
    for (const listener of [...listeners]) listener()
  }

  let disposed = false
  let pass: AbortController | null = null
  /** The offer was closed or answered: it comes back only when text is wanted. */
  let offered = false
  let model = options.getModel()

  let reportsUsage = false
  let asked: Promise<void> | null = null
  /** Asks the device once whether it can read text. */
  const ask = (): Promise<void> => {
    asked ??= (async () => {
      if (model.encrypted) {
        // recognition reads a picture file, and an unlocked copy of a protected document is
        // never written to the device (spec 3.11)
        set({ refusal: 'protected', known: true })
        return
      }
      try {
        const can = await device.capability()
        reportsUsage = can.usesMlKit
        set({
          refusal: can.ocrSupported ? null : 'unsupported',
          latinOnly: can.ocrSupported && !can.koreanOcrSupported,
          known: true,
        })
      } catch {
        set({ refusal: 'unsupported', known: true })
      }
    })()
    return asked
  }

  const textless = async (of: PdfOpenedDocument, pageIndex: number): Promise<boolean> => {
    if (pageIndex < 0 || pageIndex >= of.pages.length || of.failedPages.has(pageIndex + 1)) {
      return false
    }
    try {
      const page = await of.proxy.getPage(pageIndex + 1)
      const { items } = await page.getTextContent()
      return isScannedText(items.map((item) => ('str' in item ? item.str : '')).join(''))
    } catch {
      return false
    }
  }

  const settled = (of: PdfOpenedDocument, pageIndex: number) =>
    ocrPagesOf(of).isSettled(pageIndex, options.geomOf(pageIndex).rot)

  /** A page to read: no text in the file, something drawn on it, and not read before. */
  const isUnreadScan = async (pageIndex: number): Promise<boolean> => {
    const of = model
    if (settled(of, pageIndex) || !(await textless(of, pageIndex))) return false
    for (let tries = 0; tries < INK_TRIES; tries++) {
      if (disposed || of !== model) return false
      const ink = pagesRendering() ? null : options.pageInk(pageIndex)
      if (ink !== null) return ink
      await wait(POLL_MS)
    }
    return false
  }

  const canOffer = () =>
    !disposed && (state.phase === 'idle' || state.phase === 'offer' || state.phase === 'refused')

  const look = async (pageIndex: number) => {
    if (offered || !canOffer() || state.phase === 'offer') return
    await ask()
    if (state.refusal || !(await isUnreadScan(pageIndex))) return
    // a picture on the cover of a book with text is not a scan
    const cover = pageIndex === 0 && model.pages.length > 1 && !(await textless(model, 1))
    if (cover || offered || !canOffer()) return
    offered = true
    set({ phase: 'offer' })
  }

  /** The same for a page that need not be on screen: it is drawn once to look at it. */
  const isUnreadScanAnywhere = async (pageIndex: number): Promise<boolean> => {
    const of = model
    if (settled(of, pageIndex) || !(await textless(of, pageIndex))) return false
    const ink = options.pageInk(pageIndex)
    if (ink !== null) return ink
    const geom = options.geomOf(pageIndex)
    const drawn = await options.draw(of, pageIndex, geom).catch(() => null)
    if (!drawn) ocrPagesOf(of).settle(pageIndex, geom.rot)
    return drawn !== null
  }

  const unreadScanSomewhere = async (): Promise<boolean> => {
    const of = model
    const index = await of.searchIndex.get(of.proxy)
    const pages = index.flatMap((entry, i) =>
      isScannedText(entry.text) && !settled(of, i) && !options.isDeleted(i) ? [i] : [],
    )
    for (const i of pages.slice(0, SEARCHED_PAGES)) {
      if (await isUnreadScanAnywhere(i)) return true
    }
    return false
  }

  let wanting = false
  const want = async (pageIndex: number | null) => {
    // the AI may ask for thirty pages in a row
    if (wanting || !canOffer()) return
    wanting = true
    try {
      await ask()
      const found = pageIndex === null ? unreadScanSomewhere() : isUnreadScanAnywhere(pageIndex)
      if (!(await found.catch(() => false)) || !canOffer()) return
      offered = true
      set({ phase: state.refusal ? 'refused' : 'offer' })
    } finally {
      wanting = false
    }
  }

  /** Holds the pass until reading a page disturbs nobody. */
  const beforePage = async (signal: AbortSignal, quiet: (s: AbortSignal) => Promise<void>) => {
    while (!signal.aborted) {
      if (inBackground() || options.isBusy() || writingOnPages()) {
        await wait(POLL_MS, signal)
        continue
      }
      await quiet(signal)
      // the wait for a quiet moment may have ended in another app
      if (!inBackground() && !options.isBusy()) return
    }
  }

  /** The page a stopped pass had already sent: the next pass starts once it is back. */
  let ending: Promise<void> = Promise.resolve()

  const read = async (after: Promise<void>) => {
    const of = model
    const pages = ocrPagesOf(of)
    const controller = new AbortController()
    const { signal } = controller
    pass?.abort()
    pass = controller
    offered = true
    set({ phase: 'reading', done: 0, total: 0, gettingModel: false })
    await after

    let lastScroll = 0
    const onScroll = () => {
      lastScroll = Date.now()
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('scroll', onScroll, { capture: true, passive: true })
    }
    const quiet = createOcrIdleGate({
      pendingVisibleRenders: () => (pagesRendering() ? 1 : 0),
      lastScrollAt: () => lastScroll,
    })
    const cache: SearchIndexCache = {
      get: (doc) =>
        of.searchIndex
          .get(doc)
          .then((index) =>
            index.map((entry, i) =>
              settled(of, i) || options.isDeleted(i) || of.failedPages.has(i + 1)
                ? LEFT_ALONE
                : entry,
            ),
          ),
      clear: () => {},
    }

    let started = 0
    let found = 0
    let sending: {
      readonly page: number
      readonly geom: PageGeom
      readonly picture: OcrPagePicture
    }
    let offline = false
    const failed: number[] = []
    try {
      const result = await runAutoOcr({
        doc: of.proxy,
        cache,
        fromPage: options.currentPage,
        signal,
        geom: options.geomOf,
        beforeStep: (s) => beforePage(s, quiet),
        onProgress: (_done, total) => {
          if (pass === controller) set({ done: started, total })
          started += 1
        },
        async render(_doc, pageIndex, geom) {
          try {
            const picture = await options.draw(of, pageIndex, geom)
            if (picture) sending = { page: pageIndex, geom, picture }
            // nothing on it: no need to look again
            else pages.settle(pageIndex, geom.rot)
            return picture?.bytes ?? null
          } catch {
            if (!signal.aborted) failed.push(pageIndex)
            return null
          }
        },
        async ocrPage() {
          const { page, geom, picture } = sending
          let again = false
          let waited = 0
          for (;;) {
            const away = inBackground()
            try {
              // the boxes belong to the geometry the picture was drawn with; a page that comes
              // back after a stop is kept too, it is paid for
              const text = ocrPageOf(await device.recognize(picture, options.langs()), geom)
              if (pass === controller) set({ gettingModel: false })
              if (text) {
                found += 1
                pages.add(page, text)
              } else pages.settle(page, geom.rot)
              // kept above: the PC pass has nothing left to build
              return []
            } catch (err) {
              if (signal.aborted) return []
              if (device.isOffline(err)) {
                if (options.online() && waited < MODEL_WAIT_MS) {
                  set({ gettingModel: true })
                  waited += MODEL_RETRY_MS
                  await wait(MODEL_RETRY_MS, signal)
                  await beforePage(signal, quiet)
                  if (signal.aborted) return []
                  continue
                }
                offline = true
                controller.abort()
                return []
              }
              // the system may have cut the work off when the app went to the background
              if (!again && (away || inBackground())) {
                again = true
                await beforePage(signal, quiet)
                if (signal.aborted) return []
                continue
              }
              failed.push(page)
              return []
            }
          }
        },
        onPage: () => {},
      })
      if (pass !== controller) return
      pass = null
      if (offline) set({ phase: 'offline' })
      else {
        set({ phase: 'idle' })
        options.onFinish({ read: found, failed, total: result.total })
      }
    } catch {
      // the document is gone or cannot be read any more
      if (pass === controller) {
        pass = null
        set({ phase: 'idle' })
      }
    } finally {
      if (typeof window !== 'undefined') window.removeEventListener('scroll', onScroll, true)
    }
  }

  const run = () => {
    ending = read(ending)
  }

  const start = () => {
    if (disposed || pass) return
    void ask().then(() => {
      if (disposed || pass) return
      if (state.refusal) set({ phase: 'refused' })
      else if (!reportsUsage || options.hasConsent()) run()
      else set({ phase: 'consent' })
    })
  }

  const unsubscribe = options.subscribeModel(() => {
    const next = options.getModel()
    if (next === model) return
    model = next
    const wasReading = pass !== null
    pass?.abort()
    pass = null
    const { continues } = ocrPagesOf(next)
    // saved while reading: the rest of the pages is still wanted
    if (wasReading && continues) {
      run()
      return
    }
    // what was read did not come along (a redaction, another file's pages): it may be offered anew
    if (!continues) offered = false
    set({ phase: 'idle' })
  })

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    look,
    want,
    start,
    consent(agreed) {
      if (state.phase !== 'consent') return
      if (!agreed) {
        set({ phase: 'offer' })
        return
      }
      options.giveConsent()
      run()
    },
    stop() {
      if (!pass) return
      pass.abort()
      pass = null
      set({ phase: 'stopped' })
    },
    dismiss() {
      if (state.phase !== 'reading') set({ phase: 'idle' })
    },
    dispose() {
      disposed = true
      pass?.abort()
      pass = null
      unsubscribe()
      listeners.clear()
    },
  }
}
