// Reading scanned pages in the PDF editor (decision 0275): what the recognizer's lines become
// (find, selection, AI text) and the pass itself — asked for, from the page on screen, one page
// at a time, held while the app is away or saving, stopped and gone on with.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SearchIndex } from '../../pdf/src/renderer/search'
import { quadToRect, type PageGeom } from '../../pdf/src/renderer/annotations'
import { selectionQuads } from '../src/renderer/editors/pdf/features/annot/textRuns'
import type { OcrDevice, OcrPagePicture } from '../src/renderer/editors/pdf/ocr/ocrDevice'
import {
  carryOcrPages,
  indexWithOcr,
  ocrPageOf,
  ocrPagesOf,
  ocrTextLayer,
  runsWithOcr,
} from '../src/renderer/editors/pdf/ocr/ocrPages'
import {
  createOcrReader,
  type OcrOutcome,
  type OcrReader,
  type OcrReaderOptions,
} from '../src/renderer/editors/pdf/ocr/ocrReader'
import { rangeText, wordAt } from '../src/renderer/editors/pdf/view/textSelectionModel'
import { searchPdf } from '../src/renderer/editors/pdf/view/PdfSearchBar'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'

const GEOM: PageGeom = { pw: 400, ph: 500, rot: 0, x0: 0, y0: 0, userUnit: 1 }
const line = (text: string, y = 0.8, x1 = 0.6) => ({
  text,
  box: { x0: 0.1, y0: y, x1, y1: y + 0.04 },
  confidence: 0.9,
})
const entry = (text: string) => ({ text, lower: text.toLowerCase(), items: [] })

describe('recognized lines as page text', () => {
  it('keeps words apart, finds them near their place and copies them with their spaces', () => {
    const page = ocrPageOf([line('도서관 이용 안내'), line('둘째 줄', 0.7)], GEOM)!
    expect(page.data.entry.text).toBe('도서관 이용 안내\n둘째 줄\n')
    expect(page.data.words.map((w) => w.text)).toEqual(['도서관', '이용', '안내', '둘째', '줄'])
    const [first, second, third] = page.data.words
    expect(first!.rect[0]).toBeCloseTo(40)
    expect(third!.rect[2]).toBeCloseTo(240)
    expect(second!.rect[0]).toBeGreaterThan(first!.rect[2])

    // a press on the middle word picks it, and a pick over two lines reads as written
    const [x1, y1, x2, y2] = second!.rect
    const word = wordAt(page.runs, (x1 + x2) / 2, (y1 + y2) / 2)!
    expect(rangeText(page.runs, word).trim()).toBe('이용')
    const all = { start: { run: 0, offset: 0 }, end: { run: 4, offset: 1 } }
    expect(rangeText(page.runs, all)).toBe('도서관 이용 안내\n둘째 줄')
  })

  it.each([0, 90, 180, 270])('puts the runs on the ink of a page turned by %i degrees', (rot) => {
    const geom = { ...GEOM, rot }
    const page = ocrPageOf([line('Turned page', 0.8)], geom)!
    const { rect } = page.data.words[0]!
    const quads = selectionQuads(page.runs, { run: 0, offset: 0 }, { run: 0, offset: 6 })
    quadToRect(quads[0]!).forEach((v, i) => expect(v).toBeCloseTo(rect[i]!, 3))
    // the run goes where the shown line goes: right on the screen
    const [cos, sin] = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] }[rot]!
    expect(page.runs[0]!.cos).toBeCloseTo(cos!)
    expect(page.runs[0]!.sin).toBeCloseTo(sin!)
  })

  it('leaves out what the recognizer is unsure of, and a page of nothing else', () => {
    expect(ocrPageOf([{ ...line('smudge'), confidence: 0.1 }], GEOM)).toBeNull()
    expect(ocrPageOf([], GEOM)).toBeNull()
  })

  it('lies over the text of its own document only', () => {
    const model = {}
    const page = ocrPageOf([line('scan text')], GEOM)!
    ocrPagesOf(model).add(1, page)
    const index: SearchIndex = [entry('typed'), entry('')]
    expect(indexWithOcr(model, index).map((e) => e.text)).toEqual(['typed', 'scan text\n'])
    expect(indexWithOcr({}, index)).toBe(index)
    expect(runsWithOcr(model, 1, [])).toBe(page.runs)
    expect(runsWithOcr(model, 0, [])).toEqual([])
  })
})

describe('the text layer a save writes', () => {
  const read = (...pages: number[]) => {
    const model = {}
    for (const i of pages) ocrPagesOf(model).add(i, ocrPageOf([line(`page ${i} text`)], GEOM)!)
    return model
  }
  const pagesOf = (model: object) => ocrTextLayer(model, () => GEOM).map((i) => i.pageIndex)

  it('is invisible, one insert per line, and skips a page about to go', () => {
    const inserts = ocrTextLayer(read(0, 2), (i) => (i === 2 ? null : GEOM))
    expect(inserts).toHaveLength(1)
    expect(inserts[0]).toMatchObject({ pageIndex: 0, text: 'page 0 text', invisible: true })
    expect(inserts[0]!.fitWidth).toBeCloseTo(200)
  })

  it('goes over to the saved document in its new page order, without being written twice', () => {
    const old = read(0, 1, 3)
    ocrPagesOf(old).settle(2)
    const next = {}
    // page 2 was taken out and page 3 now comes first; page 1 did not go into the file whole
    carryOcrPages(old, next, [3, 0, 1], { tried: true, missing: new Set([1]) })
    const pages = ocrPagesOf(next)
    expect([0, 1, 2].map((i) => pages.isSettled(i, 0))).toEqual([true, true, true])
    // in the file now: the document's own text serves; the third stays readable here
    expect([0, 1, 2].map((i) => pages.get(i)?.data.entry.text)).toEqual([
      undefined,
      undefined,
      'page 1 text\n',
    ])
    expect(pagesOf(next)).toEqual([])
  })

  it('is still to be written after a save that did not take it', () => {
    const next = {}
    carryOcrPages(read(0), next, [0], { tried: false, missing: new Set() })
    expect(pagesOf(next)).toEqual([0])
  })
})

// ── the pass ────────────────────────────────────────────────────────────────

/** `texts`: the text layer of each page ('' for a scan). */
function fakeModel(texts: readonly string[], over: Partial<PdfOpenedDocument> = {}) {
  return {
    pages: texts.map(() => ({ width: 400, height: 500, rotate: 0, origin: [0, 0], userUnit: 1 })),
    failedPages: new Set<number>(),
    encrypted: false,
    readOnlyReason: null,
    proxy: {
      getPage: async (n: number) => ({
        getTextContent: async () => ({ items: [{ str: texts[n - 1] }] }),
      }),
    },
    searchIndex: { get: async () => texts.map(entry), clear: () => {} },
    ...over,
  } as unknown as PdfOpenedDocument
}

const TYPED = 'a page with typed text'
const offlineError = new Error('offline')

function setup(texts: readonly string[], over: Partial<OcrReaderOptions> = {}) {
  let model = fakeModel(texts)
  const listeners = new Set<() => void>()
  const log = {
    drawn: [] as number[],
    recognized: 0,
    finished: [] as OcrOutcome[],
    consent: 0,
    /** Pictures alive at once (drawn and not yet recognized). */
    open: 0,
    mostOpen: 0,
  }
  const at = { page: 0, busy: false, ink: true as boolean | null, consent: true, online: true }
  const device: OcrDevice = {
    capability: async () => ({
      platform: 'android',
      scannerSupported: true,
      ocrSupported: true,
      koreanOcrSupported: true,
      usesMlKit: true,
    }),
    recognize: async (picture) => {
      log.recognized += 1
      log.open -= 1
      return [line(`text of ${picture.width}`)]
    },
    isOffline: (err) => err === offlineError,
  }
  const reader = createOcrReader({
    device,
    getModel: () => model,
    subscribeModel: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    geomOf: () => GEOM,
    currentPage: () => at.page,
    isDeleted: () => false,
    isBusy: () => at.busy,
    draw: async (_model, pageIndex): Promise<OcrPagePicture | null> => {
      log.drawn.push(pageIndex)
      log.open += 1
      log.mostOpen = Math.max(log.mostOpen, log.open)
      return { bytes: new Uint8Array([1]), width: pageIndex, height: 1 }
    },
    pageInk: () => at.ink,
    langs: () => ['ko-KR'],
    online: () => at.online,
    hasConsent: () => at.consent,
    giveConsent: () => {
      log.consent += 1
      at.consent = true
    },
    onFinish: (outcome) => log.finished.push(outcome),
    ...over,
  })
  readers.push(reader)
  return {
    reader,
    device,
    log,
    at,
    model: () => model,
    replace(next: PdfOpenedDocument) {
      model = next
      for (const listener of [...listeners]) listener()
    },
    phase: () => reader.getState().phase,
  }
}

const readers: OcrReader[] = []
let visibility: DocumentVisibilityState = 'visible'
beforeEach(() => {
  vi.useFakeTimers()
  visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
})
afterEach(() => {
  for (const reader of readers.splice(0)) reader.dispose()
  vi.restoreAllMocks()
  vi.useRealTimers()
})
const later = (ms = 5000) => vi.advanceTimersByTimeAsync(ms)

describe('offering to read', () => {
  it('reads nothing by itself: a scan on screen only brings the offer', async () => {
    const { reader, phase, log } = setup(['', ''])
    await reader.look(0)
    await later()
    expect(phase()).toBe('offer')
    expect(log.drawn).toEqual([])
  })

  it('says nothing for typed pages, empty paper and the picture on a cover', async () => {
    const typed = setup([TYPED, TYPED])
    await typed.reader.look(0)
    expect(typed.phase()).toBe('idle')
    const paper = setup(['', ''])
    paper.at.ink = false
    await paper.reader.look(0)
    expect(paper.phase()).toBe('idle')
    const cover = setup(['', TYPED])
    await cover.reader.look(0)
    expect(cover.phase()).toBe('idle')
    // a scan between typed pages is one
    const mixed = setup([TYPED, '', TYPED])
    await mixed.reader.look(1)
    expect(mixed.phase()).toBe('offer')
  })

  it('stays away once closed, until text is wanted', async () => {
    const { reader, phase } = setup(['', ''])
    await reader.look(0)
    reader.dismiss()
    await reader.look(1)
    expect(phase()).toBe('idle')
    await reader.want(1)
    expect(phase()).toBe('offer')
  })

  it('is found again by a search without a hit or by the AI, wherever the scan is', async () => {
    const { reader, phase, log } = setup([TYPED, '', ''], {
      // only the first page is on screen
      pageInk: (i) => (i === 0 ? true : null),
      draw: async (_model, i) => {
        log.drawn.push(i)
        return i === 1 ? null : { bytes: new Uint8Array([1]), width: 1, height: 1 }
      },
    })
    await reader.want(null)
    expect(phase()).toBe('offer')
    // empty paper is looked at once, and is no scan
    expect(log.drawn).toEqual([1, 2])
    reader.dismiss()
    await reader.want(1)
    expect(phase()).toBe('idle')
    expect(log.drawn).toEqual([1, 2])
    await Promise.all([reader.want(2), reader.want(2), reader.want(2)])
    expect(log.drawn).toEqual([1, 2, 2])
    expect(phase()).toBe('offer')
  })

  it('tells why a protected document is not read, only where text is wanted', async () => {
    const protectedModel = fakeModel([''], { encrypted: true })
    const locked = setup([''], { getModel: () => protectedModel })
    await locked.reader.look(0)
    expect(locked.phase()).toBe('idle')
    await locked.reader.want(0)
    expect(locked.reader.getState()).toMatchObject({ phase: 'refused', refusal: 'protected' })
    locked.reader.dismiss()
    locked.reader.start()
    await later()
    expect(locked.phase()).toBe('refused')
    expect(locked.log.drawn).toEqual([])
  })

  it('offers nothing on a device that cannot read', async () => {
    const it = setup([''])
    it.device.capability = async () => {
      throw new Error('no such command')
    }
    await it.reader.look(0)
    expect(it.phase()).toBe('idle')
    await it.reader.want(0)
    expect(it.reader.getState()).toMatchObject({ phase: 'refused', refusal: 'unsupported' })
  })
})

describe('reading', () => {
  it('starts at the page on screen, goes round once, and holds one picture at a time', async () => {
    const texts = Array.from({ length: 30 }, (_, i) => (i === 5 ? TYPED : ''))
    const { reader, at, log, phase, model } = setup(texts)
    at.page = 20
    reader.start()
    await later(60_000)
    expect(log.drawn).toHaveLength(29)
    expect(log.drawn.slice(0, 3)).toEqual([20, 21, 22])
    expect(log.drawn).not.toContain(5)
    expect(new Set(log.drawn).size).toBe(29)
    expect(log.mostOpen).toBe(1)
    expect(phase()).toBe('idle')
    expect(log.finished).toEqual([{ read: 29, failed: [], total: 29 }])
    expect((await searchPdf(model(), 'text of 21'))[0]!.pageIndex).toBe(21)
  })

  it('asks before the first use where the recognizer reports to its maker', async () => {
    const { reader, at, log, phase } = setup([''])
    at.consent = false
    reader.start()
    await later()
    expect(phase()).toBe('consent')
    reader.consent(false)
    expect(phase()).toBe('offer')
    expect(log.drawn).toEqual([])
    reader.start()
    await later()
    reader.consent(true)
    await later()
    expect(log.consent).toBe(1)
    expect(log.finished).toHaveLength(1)
  })

  it('stops at once and goes on with the pages that are left', async () => {
    const { reader, device, log, phase, model } = setup(['', '', ''])
    const answers: (() => void)[] = []
    const recognize = device.recognize
    device.recognize = async (...args) => {
      await new Promise<void>((resolve) => answers.push(resolve))
      return recognize(...args)
    }
    reader.start()
    await later()
    answers.shift()!()
    await later()
    expect(reader.getState()).toMatchObject({ phase: 'reading', done: 1, total: 3 })
    reader.stop()
    expect(reader.getState()).toMatchObject({ phase: 'stopped', done: 1, total: 3 })
    // the page that was with the recognizer is kept when it comes back
    reader.start()
    await later()
    expect(log.drawn).toEqual([0, 1])
    answers.shift()!()
    await later()
    expect(ocrPagesOf(model()).get(1)).toBeTruthy()
    expect(log.drawn).toEqual([0, 1, 2])
    answers.shift()!()
    await later()
    expect(phase()).toBe('idle')
  })

  it('waits out the download of the recognizer and goes on by itself', async () => {
    const { reader, device, log } = setup(['', ''])
    const recognize = device.recognize
    const start = Date.now()
    device.recognize = async (...args) => {
      if (Date.now() - start < 20_000) throw offlineError
      return recognize(...args)
    }
    reader.start()
    await later()
    expect(reader.getState()).toMatchObject({ phase: 'reading', gettingModel: true, done: 0 })
    await later(25_000)
    expect(reader.getState().gettingModel).toBe(false)
    expect(log.drawn).toEqual([0, 1])
    expect(log.finished).toEqual([{ read: 2, failed: [], total: 2 }])
  })

  it('can be stopped during that download, and gives up after two minutes', async () => {
    const { reader, device, phase } = setup(['', ''])
    device.recognize = async () => {
      throw offlineError
    }
    reader.start()
    await later()
    reader.stop()
    expect(phase()).toBe('stopped')
    reader.start()
    await later(60_000)
    expect(phase()).toBe('reading')
    await later(90_000)
    expect(phase()).toBe('offline')
  })

  it('says at once that a connection is needed when there is none, and tries again when asked', async () => {
    const { reader, device, log, phase, at } = setup(['', ''])
    at.online = false
    const recognize = device.recognize
    device.recognize = async () => {
      throw offlineError
    }
    reader.start()
    await later()
    expect(phase()).toBe('offline')
    expect(log.drawn).toEqual([0])
    device.recognize = recognize
    reader.start()
    await later()
    expect(log.finished).toEqual([{ read: 2, failed: [], total: 2 }])
  })

  it('goes past a page it cannot read and names it', async () => {
    const { reader, device, log } = setup(['', '', ''])
    const recognize = device.recognize
    device.recognize = async (picture, langs) => {
      if (picture.width === 1) throw new Error('recognizer failed')
      return recognize(picture, langs)
    }
    reader.start()
    await later()
    expect(log.finished).toEqual([{ read: 2, failed: [1], total: 3 }])
  })

  it('waits while the app is away, and repeats a page the system cut off then', async () => {
    const { reader, device, log } = setup(['', ''])
    const recognize = device.recognize
    let first = true
    device.recognize = async (...args) => {
      if (first) {
        first = false
        visibility = 'hidden'
        throw new Error('interrupted')
      }
      return recognize(...args)
    }
    reader.start()
    await later(60_000)
    expect(log.drawn).toEqual([0])
    expect(log.recognized).toBe(0)
    visibility = 'visible'
    await later()
    expect(log.drawn).toEqual([0, 1])
    expect(log.finished).toEqual([{ read: 2, failed: [], total: 2 }])
  })

  it('waits for a save, then goes on in the saved document without reading pages twice', async () => {
    const { reader, device, at, log, model, replace } = setup(['', '', ''])
    const recognize = device.recognize
    device.recognize = async (...args) => {
      at.busy = true
      return recognize(...args)
    }
    reader.start()
    await later()
    expect(log.drawn).toEqual([0])
    const saved = fakeModel(['', '', ''])
    carryOcrPages(model(), saved, [0, 1, 2], { tried: false, missing: new Set() })
    device.recognize = recognize
    at.busy = false
    replace(saved)
    await later()
    expect(log.drawn).toEqual([0, 1, 2])
    expect(ocrPagesOf(saved).size).toBe(3)
  })

  it('ends with a document that is not the same one saved (a redaction)', async () => {
    const { reader, at, log, phase, replace } = setup(['', ''])
    at.busy = true
    reader.start()
    await later()
    at.busy = false
    const redacted = fakeModel(['', ''])
    replace(redacted)
    await later()
    expect(log.drawn).toEqual([])
    expect(phase()).toBe('idle')
    expect(ocrPagesOf(redacted).size).toBe(0)
  })

  it('reads a page without text once more after it was turned', async () => {
    let rot = 0
    const { reader, device, log } = setup([''], { geomOf: () => ({ ...GEOM, rot }) })
    const recognize = device.recognize
    device.recognize = async () => []
    reader.start()
    await later()
    reader.start()
    await later()
    expect(log.drawn).toEqual([0])
    rot = 90
    device.recognize = recognize
    reader.start()
    await later()
    expect(log.drawn).toEqual([0, 0])
    expect(log.finished.map((o) => [o.read, o.total])).toEqual([
      [0, 1],
      [0, 0],
      [1, 1],
    ])
  })

  it('has nothing to do in a document that is all text', async () => {
    const { reader, log } = setup([TYPED])
    reader.start()
    await later()
    expect(log.finished).toEqual([{ read: 0, failed: [], total: 0 }])
  })
})
