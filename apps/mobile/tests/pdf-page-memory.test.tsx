// What the pages give back when they leave: their bitmaps, also when they go without leaving the
// render window first, and what PDF.js read of them. And pages a flick rushes past are not drawn.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PdfArrangement } from '../src/renderer/editors/pdf/view/layout'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'

vi.mock('../src/renderer/editors/pdf/view/pdfjs', () => ({
  AnnotationMode: { DISABLE: 0, ENABLE: 1, ENABLE_FORMS: 2, ENABLE_STORAGE: 3 },
  TextLayer: class {
    render() {
      return Promise.resolve()
    }
  },
}))

import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { PageThumb } from '../src/renderer/editors/pdf/features/pages/PageThumb'
import { ZoomPicture } from '../src/renderer/editors/pdf/features/ink/zoom/ZoomPicture'
import { PdfPageCanvas } from '../src/renderer/editors/pdf/view/PdfPageCanvas'
import { INITIAL_PDF_VIEW_STATE, PdfViewer } from '../src/renderer/editors/pdf/view/PdfViewer'
import { pdfPageGeom } from '../src/renderer/editors/pdf/view/model'
import { notePagesMoved } from '../src/renderer/editors/pdf/view/pagePresses'
import { drawPagePictures } from '../src/renderer/editors/pdf/view/text/pagePictures'

const PAGES = 60
const VIEW_W = 616
const VIEW_H = 800

/** Pages as PDF.js keeps them: one object each, holding what it read until cleaned up. */
function fakeDoc() {
  /** Page numbers in the order their renders began. */
  const renders: number[] = []
  const cleanups: number[] = []
  const canvases: HTMLCanvasElement[] = []
  const waiting: (() => void)[] = []
  const control = { hold: false, broken: false, busy: false, picture: false }
  const pages = Array.from({ length: PAGES }, (_, i) => ({
    rotate: 0,
    view: [0, 0, 600, 800],
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
    getAnnotations: () => new Promise(() => {}),
    streamTextContent: () => null,
    cleanup: () => {
      cleanups.push(i + 1)
      return !control.busy
    },
    render: ({ canvas }: { canvas: HTMLCanvasElement }) => {
      renders.push(i + 1)
      canvases.push(canvas)
      let fail = (_: Error) => {}
      const promise = new Promise<void>((resolve, reject) => {
        fail = reject
        if (control.broken) reject(new Error('the photo is dead'))
        else if (control.hold) waiting.push(resolve)
        else resolve()
      })
      const fnArray = [OPS.showText, ...(control.picture ? [OPS.paintImageXObject] : [])]
      return {
        promise,
        cancel: () => fail(new Error('cancelled')),
        _internalRenderTask: { operatorList: { fnArray, argsArray: fnArray.map(() => []) } },
      }
    },
  }))
  const doc = {
    numPages: PAGES,
    annotationStorage: { getRawValue: () => undefined, setValue: () => {}, remove: () => {} },
    getPage: async (n: number) => pages[n - 1],
  } as unknown as PDFDocumentProxy
  /** Canvases that still hold a bitmap. */
  const held = () => canvases.filter((c) => c.width * c.height > 0)
  return { doc, renders, cleanups, canvases, waiting, control, held }
}

const modelOf = (doc: PDFDocumentProxy) =>
  ({
    proxy: doc,
    pages: Array.from({ length: PAGES }, () => ({
      width: 600,
      height: 800,
      rotate: 0,
      origin: [0, 0],
      userUnit: 1,
    })),
    failedPages: new Set<number>(),
  }) as unknown as PdfOpenedDocument

let root: Root
let host: HTMLElement

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
/** The clock goes on from test to test: the app remembers when the pages last moved. */
let clock = 0
beforeEach(() => {
  vi.useFakeTimers()
  vi.advanceTimersByTime((clock += 60_000))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null as never)
  Element.prototype.scrollTo = (() => {}) as unknown as typeof Element.prototype.scrollTo
  const inView = (size: number) =>
    function (this: HTMLElement) {
      return this.classList.contains('m-pdf-scroll') ? size : 0
    }
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(inView(VIEW_W))
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(inView(VIEW_H))
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  Reflect.deleteProperty(Element.prototype, 'scrollTo')
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const show = async (what: React.ReactNode) => {
  await act(async () => root.render(what))
  await wait(0)
}
const canvas = (doc: PDFDocumentProxy, props: { rendered?: boolean; scale?: number } = {}) => (
  <PdfPageCanvas doc={doc} pageNo={1} scale={props.scale ?? 1} rendered={props.rendered ?? true} />
)

describe('a page that leaves', () => {
  it('gives its bitmap back when it goes from the document at once', async () => {
    const { doc, held } = fakeDoc()
    await show(canvas(doc))
    expect(held()).toHaveLength(1)
    await show(null)
    expect(held()).toHaveLength(0)
  })

  it('gives it back also when it goes while it is drawn', async () => {
    const { doc, held, control, canvases } = fakeDoc()
    control.hold = true
    await show(canvas(doc))
    expect(canvases).toHaveLength(1)
    await show(null)
    expect(held()).toHaveLength(0)
  })

  it('is forgotten by PDF.js once, out of the render window or out of the document', async () => {
    const { doc, cleanups } = fakeDoc()
    await show(canvas(doc))
    await show(canvas(doc, { rendered: false }))
    expect(cleanups).toEqual([1])
    await show(null)
    expect(cleanups).toEqual([1])

    await show(canvas(doc))
    await show(null)
    expect(cleanups).toEqual([1, 1])
  })

  it('is not forgotten while it is in view: a zoom does not read it again', async () => {
    const { doc, cleanups, renders } = fakeDoc()
    await show(canvas(doc))
    await show(canvas(doc, { scale: 2 }))
    await show(canvas(doc, { scale: 3 }))
    expect(renders).toEqual([1, 1, 1])
    expect(cleanups).toEqual([])
  })

  it('is not forgotten while the pane beside it, or the zoom strip, shows it too', async () => {
    const { doc, cleanups } = fakeDoc()
    const geom = pdfPageGeom(modelOf(doc), 0)
    const strip = (
      <ZoomPicture
        key="strip"
        {...{ doc, geom, pageIndex: 0, x: 0, y: 0, zoom: 2, width: 100, height: 50 }}
      />
    )
    const one = <div key="one">{canvas(doc)}</div>
    const two = <div key="two">{canvas(doc)}</div>
    await show([one, two, strip])
    await wait(100)
    await show([two, strip])
    expect(cleanups).toEqual([])
    await show([strip])
    expect(cleanups).toEqual([])
    await show([])
    expect(cleanups).toEqual([1])
  })
})

describe('a page whose picture was lost', () => {
  /** What a small copy of the page shows. */
  let plain = true
  beforeEach(() => {
    plain = true
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(
      () =>
        ({
          drawImage: () => {},
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            data: new Uint8ClampedArray(w * h * 4).map((_, i) => (plain || i > 99 ? 255 : 0)),
          }),
        }) as never,
    )
  })

  it('is read and drawn again once when its photo left nothing on it', async () => {
    const { doc, renders, cleanups, control } = fakeDoc()
    control.picture = true
    await show(canvas(doc))
    expect(renders).toEqual([1])
    await wait(500)
    expect(cleanups).toEqual([1])
    expect(renders).toEqual([1, 1])
    // a blank scan stays one
    await wait(5000)
    expect(renders).toEqual([1, 1])
  })

  it('is left alone when something shows, or when it has no photo', async () => {
    const { doc, renders, cleanups, control } = fakeDoc()
    await show(canvas(doc))
    await wait(1000)
    plain = false
    control.picture = true
    await show(canvas(doc, { scale: 2 }))
    await wait(1000)
    expect(renders).toEqual([1, 1])
    expect(cleanups).toEqual([])
  })

  it('is not looked at while the pages move, nor right after', async () => {
    const { doc, renders, control } = fakeDoc()
    control.picture = true
    await show(canvas(doc))
    const reads = vi.mocked(HTMLCanvasElement.prototype.getContext).mock.calls
    const before = reads.length
    for (let t = 0; t < 3000; t += 100) {
      notePagesMoved()
      await wait(100)
    }
    await wait(250)
    expect(reads).toHaveLength(before)
    expect(renders).toEqual([1])
    await wait(600)
    expect(renders).toEqual([1, 1])
  })

  it('is made small by the browser before it is read, where it can', async () => {
    const { doc, renders, control } = fakeDoc()
    control.picture = true
    const close = vi.fn()
    const shrink = vi.fn(async () => ({ close }))
    vi.stubGlobal('createImageBitmap', shrink)
    await show(canvas(doc))
    await wait(500)
    expect(shrink).toHaveBeenCalledWith(
      expect.any(HTMLCanvasElement),
      expect.objectContaining({ resizeWidth: 32, resizeHeight: 32 }),
    )
    expect(close).toHaveBeenCalledOnce()
    expect(renders).toEqual([1, 1])

    // refused: the page itself is read, as where the browser cannot
    shrink.mockRejectedValue(new Error('no'))
    await show(canvas(doc, { scale: 2 }))
    await wait(500)
    expect(renders).toEqual([1, 1, 1, 1])
    vi.unstubAllGlobals()
  })

  it('is left alone when it goes while it is read', async () => {
    const { doc, renders, control, held } = fakeDoc()
    control.picture = true
    let answer = (_: unknown) => {}
    vi.stubGlobal('createImageBitmap', () => new Promise((resolve) => (answer = resolve)))
    await show(canvas(doc))
    await wait(500)
    await show(null)
    await act(async () => answer({ close: () => {} }))
    await wait(1000)
    expect(renders).toEqual([1])
    expect(held()).toHaveLength(0)
    vi.unstubAllGlobals()
  })

  it('is drawn again when PDF.js fails on it, once', async () => {
    const { doc, renders, cleanups, control } = fakeDoc()
    control.broken = true
    await show(canvas(doc))
    await wait(1000)
    expect(cleanups).toEqual([1])
    expect(renders).toEqual([1, 1])
    control.broken = false
    await show(canvas(doc, { scale: 2 }))
    expect(host.querySelector('canvas')).not.toBeNull()
  })

  it('comes back each time the graphics process does', async () => {
    const { doc, renders } = fakeDoc()
    await show(canvas(doc))
    for (const drawn of [2, 3]) {
      await act(async () => {
        host.querySelector('canvas')!.dispatchEvent(new Event('contextrestored'))
      })
      await wait(0)
      expect(renders).toHaveLength(drawn)
    }
  })

  it('waits while another is drawing the page: PDF.js keeps the dead photo until then', async () => {
    const { doc, renders, control } = fakeDoc()
    await show(canvas(doc))
    control.busy = true
    await act(async () => {
      host.querySelector('canvas')!.dispatchEvent(new Event('contextrestored'))
    })
    await wait(1000)
    expect(renders).toHaveLength(1)
    control.busy = false
    await wait(500)
    expect(renders).toHaveLength(2)
  })
})

describe('a small picture of a page', () => {
  it('leaves nothing behind once the organizer drew it, or gave it up', async () => {
    let meet: (entries: { isIntersecting: boolean }[]) => void = () => {}
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(tell: typeof meet) {
          meet = tell
        }
        observe() {}
        disconnect() {}
      },
    )
    const { doc, cleanups, control, held } = fakeDoc()
    await show(<PageThumb doc={doc} pageNo={3} rotationDelta={0} />)
    await act(async () => meet([{ isIntersecting: true }]))
    expect(cleanups).toEqual([3])
    expect(held()).toHaveLength(1)

    control.hold = true
    await show(<PageThumb doc={doc} pageNo={4} rotationDelta={0} />)
    expect(cleanups).toEqual([3])
    await show(null)
    expect(cleanups).toEqual([3, 4])
    expect(held()).toHaveLength(0)
    vi.unstubAllGlobals()
  })

  it('leaves nothing behind in the text without the pages', async () => {
    const { doc, cleanups } = fakeDoc()
    const picture = document.createElement('canvas')
    drawPagePictures(modelOf(doc), 6, [{ box: [0, 0, 100, 100], canvas: picture, width: 100 }])
    await wait(0)
    expect(picture.dataset.drawn).toBe('true')
    expect(cleanups).toEqual([7])
  })
})

const LABELS = {
  page: (n: number) => `p${n}`,
  brokenPage: 'broken',
  internalLink: 'link',
  scrollbar: 'scroll',
  scrollPosition: (n: number, count: number) => `${n}/${count}`,
}
const ARRANGEMENTS: readonly (readonly [string, PdfArrangement])[] = [
  ['one below the other', { spread: 'one', flow: 'down' }],
  ['two to a row', { spread: 'two', flow: 'down' }],
  ['a screen for each, sideways', { spread: 'one', flow: 'across' }],
  ['a screen for each two, sideways', { spread: 'two', flow: 'across' }],
]

describe.each(ARRANGEMENTS)('flicking through pages, %s', (_, arrangement) => {
  const side = arrangement.flow === 'across' ? 'scrollLeft' : 'scrollTop'
  const screen = arrangement.flow === 'across' ? VIEW_W : VIEW_H
  let current = -1
  const scroller = () => host.querySelector<HTMLElement>('[data-testid="pdf-scroll"]')!
  /** Moves on at `speed` screens a second for `ms`, as the browser tells of it: once a frame. */
  const move = async (speed: number, ms: number) => {
    for (let t = 0; t < ms; t += 16) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(16)
        scroller()[side] += (speed * screen * 16) / 1000
        scroller().dispatchEvent(new Event('scroll'))
      })
    }
  }
  const drawnPages = () =>
    [...host.querySelectorAll<HTMLElement>('.m-pdf-page[data-rendered="true"]')].map((el) =>
      Number(el.dataset.page),
    )
  const open = (doc: PDFDocumentProxy) =>
    show(
      <PdfViewer
        model={modelOf(doc)}
        arrangement={arrangement}
        initialView={INITIAL_PDF_VIEW_STATE}
        onViewChange={() => {}}
        onCurrentPageChange={(p) => void (current = p)}
        onGoToDest={() => {}}
        labels={LABELS}
      />,
    )

  it('draws none of those that rush past, and the ones it stops at', async () => {
    const { doc, renders, cleanups, held } = fakeDoc()
    await open(doc)
    await move(8, 1600)
    const passed = current
    expect(passed).toBeGreaterThan(8)
    // drawn before it was told from a turned page: the first two screens and their neighbours
    const rows = arrangement.spread === 'two' ? 2 : 1
    const early = Math.max(...renders)
    expect(early).toBeLessThan(passed - 2 * rows)
    // the page boxes went along
    expect(host.querySelector(`.m-pdf-page[data-page="${passed}"]`)).not.toBeNull()

    await wait(150)
    expect(drawnPages()).toContain(current)
    expect(renders).toContain(current + 1)
    const now = new Set(drawnPages().map((p) => p + 1))
    expect(renders.filter((n) => n > early && !now.has(n))).toEqual([])
    // the pages it came from hold nothing any more
    expect(held()).toHaveLength(now.size)
    expect([...new Set(cleanups)].sort((a, b) => a - b)).toEqual(
      [...new Set(renders)].filter((n) => !now.has(n)).sort((a, b) => a - b),
    )
  })

  it('is not taken in by a busy moment, when the timers come before the scrolling', async () => {
    const { doc, renders } = fakeDoc()
    await open(doc)
    await move(8, 800)
    const before = renders.length
    const real = performance.now.bind(performance)
    for (let i = 1; i <= 4; i++) {
      // nothing ran for 300 ms: the timers are due, then the frame tells of the scrolling first
      await act(async () => {
        vi.spyOn(performance, 'now').mockImplementation(() => real() + i * 300)
        vi.advanceTimersToNextTimer()
        scroller()[side] += 2.4 * screen
        scroller().dispatchEvent(new Event('scroll'))
      })
      await wait(16)
    }
    expect(renders).toHaveLength(before)
    await wait(150)
    expect(renders).toContain(current + 1)
  })

  it('draws them again as soon as it slows down, before it stops', async () => {
    const { doc, renders } = fakeDoc()
    await open(doc)
    await move(8, 1200)
    const before = renders.length
    await move(1, 160)
    expect(renders.length).toBeGreaterThan(before)
    expect(renders).toContain(current + 1)
  })

  it('draws what shows before the pages beside it', async () => {
    const { doc, renders, control, waiting } = fakeDoc()
    await open(doc)
    await move(1.5, 2000)
    await wait(200)
    renders.length = 0
    control.hold = true
    await act(async () => {
      scroller()[side] = 8 * screen
      scroller().dispatchEvent(new Event('scroll'))
    })
    await wait(0)
    const row = arrangement.spread === 'two' ? 2 : 1
    const inView = [...renders]
    expect(inView).toContain(current + 1)
    expect(inView.length).toBeLessThan(drawnPages().length)
    expect(inView).not.toContain(Math.min(...drawnPages()) + 1)
    // then its neighbours, one at a time
    for (let done = 0; done < 2 * row; done++) {
      const begun = renders.length
      await act(async () => waiting.splice(0).forEach((finish) => finish()))
      await wait(0)
      expect(renders).toHaveLength(begun + 1)
    }
    expect([...renders].sort((a, b) => a - b)).toEqual(drawnPages().map((p) => p + 1))
  })

  it('draws every page when it goes slowly', async () => {
    const { doc, renders } = fakeDoc()
    await open(doc)
    await move(1.5, 4000)
    expect(current).toBeGreaterThan(3)
    for (let n = 1; n <= current + 1; n++) expect(renders).toContain(n)
    expect(drawnPages()).toContain(current)
  })
})
