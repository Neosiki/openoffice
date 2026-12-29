// The paper color the pages are looked at in: it changes the look and nothing else. The colors
// themselves are CSS (view/look/paper.css), seen in a browser.
import { act } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PdfEditDocument } from '../src/renderer/editors/pdf/edit'
import { setPdfLook, type PdfPaperColor } from '../src/renderer/editors/pdf/view/look/lookPrefs'
import { annotPictures } from '../src/renderer/editors/pdf/view/look/photos'
import {
  allDrawn,
  click,
  drawn,
  mount,
  open,
  openPanel,
  pdf,
  penOn,
  q,
  rest,
  setUp,
  setUpOnce,
  stroke,
  tearDown,
  tearDownOnce,
  thumbs,
} from './helpers/pdfPagePanel'

beforeAll(setUpOnce)
afterAll(tearDownOnce)
beforeEach(setUp)
afterEach(tearDown)

const stage = () => q('pdf-stage')!
const docState = (doc: PdfEditDocument) => ({
  session: doc.editSession.services.getSession(),
  dirty: true,
  encrypted: false,
  distribution: false,
  trackingDropped: false,
  isUntitled: false,
})

describe('the paper color', () => {
  it('is chosen in the view options and stays while editing', async () => {
    const { doc } = await open(await pdf(2))
    const screen = mount(doc)
    expect(stage().dataset.paper).toBe('white')
    click(q('editor-more-btn'))
    click(q('editor-more-pdfLook'))
    await rest()
    click(q('pdf-look-paper-dark'))
    await rest()
    expect(stage().dataset.paper).toBe('dark')
    expect(q('pdf-look-paper-dark')!.getAttribute('aria-checked')).toBe('true')
    act(() => window.history.back())
    await rest()
    screen.set({ mode: 'edit' })
    await rest()
    expect(stage().dataset.paper).toBe('dark')
  }, 60_000)

  it('leaves the bytes of a save and the page previews as they are', async () => {
    const file = await pdf(2)
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-02T03:04:05Z') })
    let id = 0
    vi.spyOn(globalThis.crypto, 'randomUUID').mockImplementation(
      () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}`,
    )
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const saveOn = async (paper: PdfPaperColor) => {
      id = 0
      drawn.renders.length = 0
      act(() => setPdfLook({ paper }))
      const { doc, saved } = await open(file)
      const screen = mount(doc, { mode: 'edit' })
      await rest()
      stroke(penOn(0), [
        [20, 30],
        [60, 34],
        [90, 40],
      ])
      await rest()
      await openPanel()
      await allDrawn()
      const previews = thumbs().map(({ page, width, hidden }) => ({ page, width, hidden }))
      await act(async () => void (await doc.save!(docState(doc) as never, false)))
      await rest()
      click(q('pdf-page-panel-toggle'))
      screen.unmount()
      return { bytes: saved.at(-1)!, previews }
    }
    const white = await saveOn('white')
    const dark = await saveOn('dark')
    const cream = await saveOn('cream')
    vi.useRealTimers()
    expect(white.bytes.length).toBeGreaterThan(500)
    expect(Buffer.from(dark.bytes).equals(Buffer.from(white.bytes))).toBe(true)
    expect(Buffer.from(cream.bytes).equals(Buffer.from(white.bytes))).toBe(true)
    expect(dark.previews).toEqual(white.previews)
    // the previews are not in what the paper color turns
    expect(document.querySelector('.m-pdf-stage .m-pdf-thumb')).toBeNull()
  }, 90_000)
})

describe('pictures in annotations', () => {
  it('are found, those of the page left out', () => {
    const at = (fn: number, args: unknown = null) => ({ fn, args })
    const list = [
      at(OPS.paintImageXObject, ['page', 10, 10]),
      at(OPS.beginAnnotation, ['1R', [10, 20, 30, 40]]),
      at(OPS.paintImageXObject, ['sign', 10, 10]),
      at(OPS.endAnnotation),
      at(OPS.beginAnnotation, ['2R', [50, 60, 70, 80]]),
      at(OPS.showText, []),
      at(OPS.endAnnotation),
      at(OPS.paintImageXObject, ['late', 10, 10]),
    ]
    expect(
      annotPictures({ fnArray: list.map((o) => o.fn), argsArray: list.map((o) => o.args) }),
    ).toEqual([{ index: 2, image: 'sign' }])
  })
})
