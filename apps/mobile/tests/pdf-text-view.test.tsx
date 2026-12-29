// The text without the pages (view/text): what is drawn of a real file, the lines for pages without
// text, search and links in it, the size of its letters, and the place that stays while the heights
// of the pages are still being found out (a stand-in layout, as jsdom has none).
import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { PDFName, PDFString, StandardFonts, type PDFDocument } from 'pdf-lib'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setSharedPdfEngine, type PdfEngine } from '../src/renderer/editors/pdf/engine'
import type { FlowPage } from '../src/renderer/editors/pdf/flow'
import { getPdfLook, setPdfLook } from '../src/renderer/editors/pdf/view/look/lookPrefs'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { FlowColumn } from '../src/renderer/editors/pdf/view/text/FlowColumn'
import { PageHeights, readingLine } from '../src/renderer/editors/pdf/view/text/flowPlace'
import type { PdfTextViewHandle } from '../src/renderer/editors/pdf/view/text/PdfTextView'
import {
  forgetTextSizeForTest,
  setTextSizeStep,
  TEXT_SIZE_KEY,
} from '../src/renderer/editors/pdf/view/text/textSize'
import {
  click,
  ko,
  mount,
  open,
  pdf,
  q,
  rest,
  setUp,
  setUpOnce,
  setWidth,
  tearDown,
  tearDownOnce,
  until,
} from './helpers/pdfPagePanel'

beforeAll(setUpOnce)
afterAll(tearDownOnce)
beforeEach(() => {
  setUp()
  forgetTextSizeForTest()
})
afterEach(tearDown)

const view = () => q('pdf-text-view')!
const section = (page: number) => view().querySelector<HTMLElement>(`[data-page="${page}"]`)
const chip = () => q('pdf-page-chip')!.textContent

/** Three pages: a heading with a paragraph and a list, a drawing alone, nothing. */
const mixed = () =>
  pdf(3, (doc: PDFDocument) => {
    const [first, second, third] = doc.getPages()
    const font = doc.embedStandardFont(StandardFonts.Helvetica)
    first!.drawText('Rain falls on the land. Rivers carry it back.', {
      x: 40,
      y: 340,
      size: 10,
      font,
    })
    // one link to a site, on "Rivers", and one to the third page, on "land"
    const width = (text: string) => font.widthOfTextAtSize(text, 10)
    const over = (before: string, word: string) => {
      const from = 40 + width(before)
      return [from, 338, from + width(word), 349]
    }
    const link = (rect: number[], more: Record<string, unknown>) =>
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: rect,
        Border: [0, 0, 0],
        ...more,
      } as never)
    first!.node.set(
      PDFName.of('Annots'),
      doc.context.obj([
        link(over('Rain falls on the land. ', 'Rivers'), {
          A: { S: 'URI', URI: PDFString.of('https://example.org/rivers') },
        }),
        link(over('Rain falls on the ', 'land'), { Dest: [third!.ref, 'Fit'] }),
      ]),
    )
    for (const page of [second!, third!]) page.node.delete(PDFName.of('Contents'))
    second!.drawRectangle({ x: 0, y: 0, width: 400, height: 500 })
  })

async function showText(bytes: Uint8Array) {
  setWidth(390)
  const { doc, edit } = await open(bytes)
  const screen = mount(doc)
  await rest()
  act(() => setPdfLook({ view: 'text' }))
  await until(() => view().querySelector('[data-block]') !== null, 'the text')
  await rest()
  return { screen, edit }
}

describe('the text of a file', () => {
  it('shows the words of the pages near the view, and says which page is read', async () => {
    await showText(await pdf(9))
    expect(section(0)!.textContent).toBe('Page 1')
    expect(section(0)!.getAttribute('aria-label')).toBe(ko('pdfViewPageLabel', { page: 1 }))
    expect(chip()).toBe('1 / 9')
    // another page through the chip's own way
    click(q('pdf-page-chip'))
    const field = document.querySelector<HTMLInputElement>('[role="dialog"] input')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '7')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => void field.closest('form')?.requestSubmit())
    await until(() => section(6)?.textContent === 'Page 7', 'page 7')
    expect(chip()).toBe('7 / 9')
  }, 60_000)

  it('says so where a page has no text, and shows it as printed', async () => {
    await showText(await mixed())
    await until(() => view().querySelector('a') !== null, 'the link to the last page')
    click(view().querySelector('a'))
    const note = () => section(2)?.querySelector('[data-testid="pdf-flow-note"]')
    await until(() => Boolean(note()), 'the empty page')
    expect(note()!.textContent).toContain(ko('pdfFlowEmpty'))
    click(note()!.querySelector('button'))
    await rest()
    expect(getPdfLook().view).toBe('pages')
    expect(q('pdf-text-view')).toBeNull()
    expect(chip()).toBe('3 / 3')
  }, 60_000)

  it('follows the links in it, to a site and to a page', async () => {
    await showText(await mixed())
    await until(() => view().querySelectorAll('a').length === 2, 'the links')
    const links = [...view().querySelectorAll<HTMLAnchorElement>('a')]
    expect(links.map((a) => a.textContent)).toEqual(['land', 'Rivers'])
    expect(links[1]!.getAttribute('href')).toBe('https://example.org/rivers')
    click(links[0]!)
    await until(() => chip() === '3 / 3', 'the third page')
  }, 60_000)

  it('marks what is searched for, each letter of it', async () => {
    await showText(await mixed())
    click(q('editor-more-btn'))
    click(q('editor-more-pdfSearch'))
    const field = q('pdf-search-input') as HTMLInputElement
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        field,
        'RIVERS',
      )
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await until(() => q('pdf-flow-hit-active') !== null, 'the hit')
    expect(q('pdf-flow-hit-active')!.textContent).toBe('Rivers')
  }, 60_000)

  it('has larger letters from its own button, remembered on the device', async () => {
    await showText(await pdf(2))
    const scale = () => view().style.getPropertyValue('--m-flow-scale')
    expect(scale()).toBe('1')
    expect(q('view-tool-fitWidth')).toBeNull()
    click(q('view-tool-pdfTextSize'))
    const larger = document.querySelector<HTMLElement>(`[aria-label="${ko('pdfTextSizeUp')}"]`)
    click(larger)
    expect(scale()).toBe('1.15')
    expect(window.localStorage.getItem(TEXT_SIZE_KEY)).toBe('1.15')
    // the button belongs to the text alone
    act(() => setPdfLook({ view: 'pages' }))
    expect(q('view-tool-pdfTextSize')).toBeNull()
    expect(q('pdf-text-size')).toBeNull()
  }, 60_000)
})

// ── the place in a long document ──

const VIEW = 600
const BLOCK = 100

/** Blocks of one height each, under one another; the letters' size scales them. */
function fakeLayout(scale: () => number) {
  const heightOf = (el: Element): number => {
    if (el.matches('.m-pdf-flow')) return VIEW
    if (el.matches('[data-block]')) return BLOCK * scale()
    if (el.matches('section')) {
      const blocks = el.querySelectorAll('[data-block]').length
      return blocks > 0
        ? blocks * BLOCK * scale()
        : parseFloat((el as HTMLElement).style.minHeight) || 0
    }
    if (el.matches('article'))
      return [...el.children].reduce((sum, child) => sum + heightOf(child), 0)
    return parseFloat((el as HTMLElement).style.height) || 0
  }
  const tops = new WeakMap<Element, number>()
  const end = (el: Element) => Math.max(0, heightOf(el.firstElementChild!) - VIEW)
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(function (this: Element) {
    if (!this.matches('.m-pdf-flow')) return 0
    // a document that got shorter pulls the view up
    return Math.min(tops.get(this) ?? 0, end(this))
  })
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(function (
    this: Element,
    v: number,
  ) {
    tops.set(this, Math.min(Math.max(0, v), end(this)))
  })
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
    return this.matches('.m-pdf-flow') ? heightOf(this.firstElementChild!) : 0
  })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.matches('.m-pdf-flow') ? VIEW : 0
  })
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return heightOf(this)
  })
  /** In the document: under all that stands before it, at each level. */
  const topOf = (el: Element): number => {
    if (el.matches('article')) return 0
    let top = topOf(el.parentElement!)
    for (let b = el.previousElementSibling; b; b = b.previousElementSibling) top += heightOf(b)
    return top
  }
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const top = this.closest('article') ? topOf(this) - this.closest('.m-pdf-flow')!.scrollTop : 0
    const height = heightOf(this)
    return {
      top,
      bottom: top + height,
      height,
      left: 0,
      right: 0,
      width: 0,
      x: 0,
      y: top,
    } as DOMRect
  })
}

describe('the place in a long document', () => {
  let root: Root
  /** Pages asked for and not given yet. */
  let asked: Map<number, () => void>
  const blocksOf = (page: number) => 2 + ((page * 7) % 11)
  const pageOf = (pageIndex: number): FlowPage => ({
    pageIndex,
    status: 'text',
    blocks: Array.from({ length: blocksOf(pageIndex) }, (_, i) => ({
      kind: 'paragraph',
      text: `${pageIndex}:${i}`,
      lines: [],
    })),
  })
  /** Gives the pages that were asked for, as they come. */
  const give = async () => {
    // a page that came in may make room for another one
    for (let quiet = 0; quiet < 3;) {
      await act(async () => {
        quiet = asked.size === 0 ? quiet + 1 : 0
        const all = [...asked.values()]
        asked.clear()
        all.forEach((answer) => answer())
        await new Promise((r) => setTimeout(r, 0))
      })
    }
  }
  let scale = 1
  const current: number[] = []
  const handle = createRef<PdfTextViewHandle>()

  async function show(count: number) {
    asked = new Map()
    scale = 1
    current.length = 0
    fakeLayout(() => scale)
    setSharedPdfEngine({
      flowOpen: async () => ({ pageCount: count }),
      flowPage: (_id: number, index: number) =>
        new Promise<FlowPage>((yes) => asked.set(index, () => yes(pageOf(index)))),
      flowClose: async () => {},
      dispose: () => {},
    } as unknown as PdfEngine)
    const model = {
      pages: Array.from({ length: count }, () => ({})),
      proxy: { getPage: async () => ({ getAnnotations: async () => [] }) },
      originalBytes: new Uint8Array(1),
    } as unknown as PdfOpenedDocument
    const host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    await act(async () =>
      root.render(
        <FlowColumn
          ref={handle}
          model={model}
          startPage={0}
          paper="white"
          lang="ko"
          t={ko}
          onCurrentPageChange={(page) => current.push(page)}
          onShowPage={() => {}}
        />,
      ),
    )
    await give()
  }
  afterEach(() => act(() => root.unmount()))
  /** What stands at the top of the view, and how far below it. */
  const top = () => {
    const block = [...view().querySelectorAll('[data-block]')].find(
      (el) => el.getBoundingClientRect().bottom > 0,
    )!
    return [block.textContent, block.getBoundingClientRect().top]
  }
  const pull = (by: number) =>
    act(() => {
      view().scrollTop += by
      view().dispatchEvent(new Event('scroll'))
    })

  it('has a name, takes the keyboard, and shows a stand-in only for a page that takes long', async () => {
    await show(40)
    expect(view().getAttribute('role')).toBe('region')
    expect(view().getAttribute('aria-label')).toBe(ko('pdfLookText'))
    expect(view().tabIndex).toBe(0)
    const waits = () => [...view().querySelectorAll('[data-testid="pdf-flow-waiting"]')]
    expect(waits()).toHaveLength(0)
    await act(async () => handle.current!.scrollToPage(30))
    expect(waits()).toHaveLength(0)
    await act(() => new Promise<void>((r) => setTimeout(r, 350)))
    expect(waits().length).toBeGreaterThan(0)
    expect(
      waits()
        .filter((w) => w.textContent !== '')
        .map((w) => w.textContent),
    ).toEqual([ko('pdfViewLoading')])
    await give()
    expect(waits()).toHaveLength(0)
  }, 60_000)

  it('goes to a page far down with few pages in the document, and back up without a leap', async () => {
    await show(1000)
    await act(async () => handle.current!.scrollToPage(700))
    await give()
    expect(top()).toEqual(['700:0', expect.closeTo(0, 5)])
    expect(current.at(-1)).toBe(700)
    expect(view().querySelectorAll('[data-page]').length).toBeLessThan(12)
    // each step up is as long on the screen as the finger's, whatever comes in above
    let gone = 0
    const heightAbove = (page: number, block: number) => {
      let sum = block * BLOCK
      for (let i = page; i < 700; i++) sum -= blocksOf(i) * BLOCK
      return sum
    }
    for (let i = 0; i < 40; i++) {
      pull(-150)
      gone += 150
      if (i % 3 === 0) await give()
      const [text, below] = top() as [string, number]
      const [page, block] = text.split(':').map(Number) as [number, number]
      expect(heightAbove(page, block) - below, `step ${i}`).toBeCloseTo(-gone, 5)
    }
  }, 60_000)

  it('stays at the last pages when they are too short to reach the top', async () => {
    // the last one has two blocks
    await show(23)
    await act(async () => handle.current!.scrollToPage(22))
    await give()
    expect(current.at(-1)).toBe(22)
    expect(view().scrollTop).toBeCloseTo(view().scrollHeight - VIEW, 5)
    expect(section(22)!.getBoundingClientRect().top).toBeGreaterThan(300)
  }, 60_000)

  it('keeps the block at the top when the letters change', async () => {
    await show(40)
    await act(async () => handle.current!.scrollToPage(20))
    await give()
    pull(250)
    const [text, below] = top() as [string, number]
    expect(below).toBeCloseTo(-50, 5)
    scale = 2
    await act(async () => setTextSizeStep(7))
    await give()
    // half of it is above the view, as before
    expect(top()).toEqual([text, expect.closeTo(-100, 5)])
    scale = 1
    await act(async () => setTextSizeStep(2))
    await give()
    expect(top()).toEqual([text, expect.closeTo(below, 5)])
  }, 60_000)

  it('keeps it when the document gets shorter than how far down it was read', async () => {
    await show(40)
    scale = 2
    await act(async () => setTextSizeStep(7))
    await give()
    await act(async () => handle.current!.scrollToPage(30))
    await give()
    pull(300)
    const [text, below] = top() as [string, number]
    expect(below).toBeCloseTo(-100, 5)
    const before = view().scrollTop
    scale = 1
    await act(async () => setTextSizeStep(2))
    await give()
    expect(view().scrollHeight).toBeLessThan(before)
    expect(top()).toEqual([text, expect.closeTo(-50, 5)])
  }, 60_000)
})

describe('heights and the reading line', () => {
  it('guesses the pages not seen by the first ones, and does not change its mind', () => {
    const heights = new PageHeights(100, 900)
    expect(heights.between(0, 100)).toBe(90_000)
    ;[100, 200, 300].forEach((height, page) => heights.set(page, height))
    // nothing changes under what is drawn
    expect(heights.of(50)).toBe(900)
    heights.settle()
    expect(heights.of(50)).toBe(200)
    heights.set(3, 5000)
    heights.settle()
    expect(heights.of(50)).toBe(200)
    expect(heights.between(0, 5)).toBe(100 + 200 + 300 + 5000 + 200)
    expect(heights.at(350)).toEqual({ page: 2, into: 50 / 300 })
  })

  it('reads at a third of the view, at the top at the start, at the bottom at the end', () => {
    expect(readingLine(0, 5000, 600)).toBe(0)
    expect(readingLine(1000, 5000, 600)).toBe(200)
    expect(readingLine(5000, 5000, 600)).toBe(599)
    // a document that does not scroll
    expect(readingLine(0, 0, 600)).toBe(0)
  })
})
