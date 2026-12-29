// Tape over the text without the pages: the words under a strip are hidden there too, from the eye
// and from what reads the screen, a press lifts it as on the page, and a picture has its strips on
// it. Strips laid just now and those of the file. A file without tape is read as before.
import { act } from 'react'
import { PDFName, PDFString, StandardFonts, type PDFDocument, type PDFFont } from 'pdf-lib'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  coveredSpans,
  uncoveredText,
  type CoverStrip,
  type FlowPage,
} from '../src/renderer/editors/pdf/flow'
import { setPdfLook } from '../src/renderer/editors/pdf/view/look/lookPrefs'
import { packed } from './helpers/packedPdf'
import {
  click,
  drawn,
  ko,
  mount,
  open,
  pageWidth,
  pdf,
  q,
  rest,
  setUp,
  setUpOnce,
  setWidth,
  stroke,
  tearDown,
  tearDownOnce,
  until,
} from './helpers/pdfPagePanel'

beforeAll(setUpOnce)
afterAll(tearDownOnce)
beforeEach(() => {
  setUp()
  // the text has a size here, and so its pictures are drawn
  for (const [name, size] of [
    ['clientWidth', 340],
    ['clientHeight', 700],
  ] as const) {
    const spy = vi.spyOn(HTMLElement.prototype, name, 'get')
    const others = spy.getMockImplementation()!
    spy.mockImplementation(function (this: HTMLElement) {
      return this.closest('.m-pdf-flow') ? size : others.call(this)
    })
  }
})
afterEach(tearDown)

// ── which letters ──

/** Two lines of ten letters, each letter 10 wide: "aaaaa bbbb" over "ccccc dddd". */
const twoLines: FlowPage = {
  pageIndex: 0,
  status: 'text',
  blocks: [
    {
      kind: 'paragraph',
      text: 'aaaaa bbbb ccccc dddd',
      lines: [0, 1].map((row) => ({
        start: row * 11,
        end: row * 11 + 10,
        box: [0, 90 - row * 12, 100, 100 - row * 12],
        axis: 'x' as const,
        stops: Array.from({ length: 11 }, (_, i) => i * 10),
      })),
    },
  ],
}
const strip = (key: string, box: [number, number, number, number], up = false): CoverStrip => ({
  key,
  box,
  up,
})
const spansOf = (...strips: CoverStrip[]) =>
  (coveredSpans(twoLines, strips).get('0') ?? []).map((s) => [s.start, s.end, s.strip.key])

describe('the letters under a strip', () => {
  it('are those it lies over, on every line of a tall one', () => {
    expect(spansOf(strip('a', [60, 89, 100, 101]))).toEqual([[6, 10, 'a']])
    // one strip over both lines is one stretch, with the space between them
    expect(spansOf(strip('a', [0, 77, 100, 101]))).toEqual([[0, 21, 'a']])
    // its right half: a stretch of each line
    expect(spansOf(strip('a', [60, 77, 100, 101]))).toEqual([
      [6, 10, 'a'],
      [17, 21, 'a'],
    ])
    expect(spansOf(strip('a', [0, 0, 100, 20]))).toEqual([])
    expect(coveredSpans(twoLines, []).size).toBe(0)
  })

  it('stay hidden under a second strip while the first is lifted', () => {
    const wide = [0, 89, 100, 101] as [number, number, number, number]
    const part = [60, 89, 100, 101] as [number, number, number, number]
    expect(spansOf(strip('wide', wide, true), strip('part', part))).toEqual([
      [0, 5, 'wide'],
      [6, 10, 'part'],
    ])
    expect(spansOf(strip('part', part), strip('wide', wide, true))).toEqual([
      [0, 5, 'wide'],
      [6, 10, 'part'],
    ])
  })

  it('are left out of what is said, unless the strip is lifted', () => {
    const { text } = twoLines.blocks[0] as { text: string }
    const said = (up: boolean, start = 0, end = text.length) => {
      const spans = coveredSpans(twoLines, [strip('a', [60, 77, 100, 101], up)]).get('0')
      return uncoveredText(text, start, end, spans).replace(/\s+/g, ' ').trim()
    }
    expect(said(false)).toBe('aaaaa ccccc')
    expect(said(true)).toBe(text)
    // a sentence that begins and ends inside it
    expect(said(false, 7, 10)).toBe('')
    expect(said(false, 7, 14)).toBe('ccc')
  })
})

// ── on the screen ──

const SENTENCE = 'Rain falls on the land. Rivers carry it back.'
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

/** A sentence with a link on "Rivers", and under it a picture 200 × 100. */
async function sheet(): Promise<{ bytes: Uint8Array; font: PDFFont }> {
  let font!: PDFFont
  const pictures: Promise<void>[] = []
  const build = (doc: PDFDocument) => {
    font = doc.embedStandardFont(StandardFonts.Helvetica)
    const page = doc.getPage(0)
    page.drawText(SENTENCE, { x: 40, y: 340, size: 10, font })
    const from = 40 + font.widthOfTextAtSize('Rain falls on the land. ', 10)
    page.node.set(
      PDFName.of('Annots'),
      doc.context.obj([
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [from, 338, from + 28, 349],
          Border: [0, 0, 0],
          A: { S: 'URI', URI: PDFString.of('https://example.org/rivers') },
        } as never),
      ]),
    )
    pictures.push(
      doc
        .embedPng(PNG)
        .then((png) => page.drawImage(png, { x: 100, y: 150, width: 200, height: 100 })),
    )
  }
  const { PDFDocument: Doc } = await import('pdf-lib')
  const doc = await Doc.load(await pdf(1))
  build(doc)
  await Promise.all(pictures)
  return { bytes: await doc.save({ useObjectStreams: false }), font }
}

/** Drags over page 0 of 400 × 500, y from the top. */
function drag(from: [number, number], to: [number, number]) {
  const k = pageWidth(0) / 400
  const at = ([x, y]: [number, number]): [number, number] => [x * k, y * k]
  const middle: [number, number] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]
  stroke(q('pdf-tape-surface-0')!, [at(from), at(middle), at(to)])
}

/** The file open for editing, with tape on "Rivers carry" and on the left half of the picture. */
async function laid() {
  const { bytes, font } = await sheet()
  const file = await open(bytes)
  const screen = mount(file.doc, { mode: 'edit' })
  await rest()
  click(q('pdf-tool-tape'))
  await rest()
  const x = (before: string) => 40 + font.widthOfTextAtSize(before, 10)
  drag([x('Rain falls on the land. '), 157], [x('Rain falls on the land. Rivers carry'), 157])
  drag([100, 250], [200, 350])
  return { ...file, screen }
}

const view = () => q('pdf-text-view')!
const text = () => view().querySelector<HTMLElement>('[data-page="0"]')
const run = () =>
  [...text()!.querySelectorAll<HTMLElement>('[data-text]')].find((el) =>
    el.textContent!.includes('Rain'),
  )!
const tapes = () => [...view().querySelectorAll<HTMLElement>('[data-testid="pdf-flow-tape"]')]
const inWords = () => tapes().find((el) => el.tagName === 'SPAN')!
const onPicture = () => tapes().find((el) => el.tagName === 'BUTTON')!
const lifted = () => [inWords(), onPicture()].map((el) => el.dataset.lifted === 'true')

/** The text as a screen reader has it: names in the place of what they stand for. */
function heard(el: Element): string {
  if (el.getAttribute('aria-hidden') === 'true') return ''
  const name = el.getAttribute('aria-label')
  if (name !== null) return `[${name}]`
  return [...el.childNodes]
    .map((n) => (n instanceof Element ? heard(n) : (n.textContent ?? '')))
    .join('')
}
const strip1 = ko('pdfTapeStrip', { n: 1 })

/** The first page of a run waits for the engine, which can take a while. */
async function drawnText() {
  const there = () => (view()?.querySelector('[data-block]') ?? null) !== null
  for (let i = 0; i < 1500 && !there(); i++) await rest(8)
  expect(there(), 'the text').toBe(true)
}

async function toText() {
  act(() => setPdfLook({ view: 'text' }))
  await drawnText()
  await rest()
}

/** The same for strips just laid, for those of a file, and of one that was compressed since. */
async function shown(where: 'laid' | 'saved' | 'packed') {
  const first = await laid()
  if (where === 'laid') {
    first.screen.set({ mode: 'view' })
    await toText()
    return first
  }
  expect(await first.edit.services.saveNow()).toBe(true)
  first.screen.unmount()
  const file = first.saved.at(-1)!
  const again = await open(where === 'packed' ? await packed(file) : file)
  // the text is what the file is opened with: the answers may not show for a moment either
  act(() => setPdfLook({ view: 'text' }))
  const screen = mount(again.doc)
  await drawnText()
  expect(tapes()).toHaveLength(2)
  await rest()
  return { ...again, screen }
}

describe.each(['laid', 'saved', 'packed'] as const)('tape that is %s, over the text', (where) => {
  it('hides the words, and a press lifts that strip alone', async () => {
    const { edit } = await shown(where)
    const before = edit.services.hasPendingEdits()
    expect(tapes()).toHaveLength(2)
    expect(lifted()).toEqual([false, false])
    expect(inWords().textContent).toBe('Rivers carry')
    expect(heard(run())).toBe(`Rain falls on the land. [${strip1}] it back.`)
    expect(inWords().querySelector('[aria-hidden="true"]')!.textContent).toBe('Rivers carry')
    // what is under it cannot be followed
    expect(view().querySelector('a')).toBeNull()

    click(inWords())
    expect(lifted()).toEqual([true, false])
    expect(inWords().getAttribute('aria-pressed')).toBe('true')
    expect(heard(run())).toBe(SENTENCE)
    click(inWords())
    expect(lifted()).toEqual([false, false])
    act(() => {
      inWords().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(lifted()).toEqual([true, false])
    expect(edit.services.hasPendingEdits()).toBe(before)

    // lifted on the page as well, and the eye is for both
    act(() => setPdfLook({ view: 'pages' }))
    await until(() => q('pdf-tape') !== null, 'the strips on the page')
    const pages = () =>
      [...document.querySelectorAll<HTMLElement>('[data-testid="pdf-tape"]')].map(
        (el) => el.dataset.lifted === 'true',
      )
    expect(pages()).toEqual([true, false])
    await toText()
    click(q('pdf-tape-eye'))
    expect(lifted()).toEqual([true, true])
    click(q('pdf-tape-eye'))
    expect(lifted()).toEqual([false, false])
  }, 90_000)

  it('lies on the picture where it lies on the page, and is not drawn into it', async () => {
    drawn.renders = []
    await shown(where)
    const on = onPicture()
    expect(on.getAttribute('aria-label')).toBe(ko('pdfTapeStrip', { n: 2 }))
    const at = (['left', 'top', 'width', 'height'] as const).map((k) => parseFloat(on.style[k]))
    // the strip goes from the picture's left edge to its middle, over its whole height
    expect(at).toEqual([0, 0, 50, 100].map((v) => expect.closeTo(v, 0)))
    expect(on.parentElement!.querySelector('canvas')).not.toBeNull()
    click(on)
    expect(lifted()).toEqual([false, true])
    if (where === 'laid') return
    const cut = drawn.renders.filter((r) => r.offsetX !== 0)
    expect(cut.length, 'pictures drawn').toBeGreaterThan(0)
    for (const render of cut) expect(render.hidden).toHaveLength(2)
  }, 90_000)
})

it('hides the words all the time a save opens the file again', async () => {
  const { edit } = await shown('laid')
  const bare: string[] = []
  let covered = 0
  const watch = new MutationObserver(() => {
    const here = text()?.querySelector('[data-text]') ? run() : null
    if (!here) return
    if (here.querySelector('[data-testid="pdf-flow-tape"]')) covered++
    else bare.push(here.textContent!)
  })
  watch.observe(document.body, { childList: true, subtree: true })
  const before = edit.getModel()
  expect(await edit.services.saveNow()).toBe(true)
  await until(() => edit.getModel() !== before, 'the saved file')
  await rest(200)
  await drawnText()
  await rest(200)
  watch.disconnect()
  expect(tapes()).toHaveLength(2)
  expect(covered).toBeGreaterThan(0)
  expect(bare).toEqual([])
}, 90_000)

it.each([
  ['of the file', false],
  ['of a compressed file', true],
])(
  'shows no words before it is known where the tape %s is',
  async (_, pack) => {
    const first = await laid()
    expect(await first.edit.services.saveNow()).toBe(true)
    first.screen.unmount()
    const file = first.saved.at(-1)!
    const { doc, edit } = await open(pack ? await packed(file) : file)
    const engine = edit.services.engine()
    const { readSavedAnnots } = engine
    let read = () => {}
    const slow = new Promise<void>((resolve) => (read = resolve))
    Object.assign(engine, {
      readSavedAnnots: async (...args: Parameters<typeof readSavedAnnots>) => {
        await slow
        return readSavedAnnots.apply(engine, args)
      },
    })
    act(() => setPdfLook({ view: 'text' }))
    mount(doc)
    // the text itself would long be there
    await rest(1500)
    expect(view()).not.toBeNull()
    expect(view().querySelector('[data-text]')).toBeNull()
    read()
    await drawnText()
    expect(inWords().dataset.lifted).toBeUndefined()
  },
  90_000,
)

it('is nothing at all in a file without tape', async () => {
  const { bytes } = await sheet()
  setWidth(390)
  const { doc, edit } = await open(bytes)
  const engine = edit.services.engine()
  let asked = 0
  const { readSavedAnnots } = engine
  Object.assign(engine, {
    readSavedAnnots: (...args: Parameters<typeof readSavedAnnots>) => {
      asked++
      return readSavedAnnots.apply(engine, args)
    },
  })
  mount(doc)
  await rest()
  await toText()
  await until(() => view().querySelector('a') !== null, 'the link')
  expect(tapes()).toEqual([])
  expect(heard(run())).toBe(SENTENCE)
  expect(asked).toBe(0)
}, 60_000)

it('shows the words of a compressed file without tape, and reads nothing for it', async () => {
  const { bytes } = await sheet()
  const { doc, edit } = await open(await packed(bytes))
  const read = vi.spyOn(edit.services.engine(), 'readSavedAnnots')
  act(() => setPdfLook({ view: 'text' }))
  mount(doc)
  await drawnText()
  expect(tapes()).toEqual([])
  expect(heard(run())).toBe(SENTENCE)
  expect(read).not.toHaveBeenCalled()
}, 90_000)
