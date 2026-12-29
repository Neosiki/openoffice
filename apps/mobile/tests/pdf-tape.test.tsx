// Tape (docs/plans/mobile-pdf-study.md): laying a strip along a line of print, lifting it while
// reading, taking strips off, and what is saved. Lifting is only a matter of the screen.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import {
  onPage,
  tapeFromDrag,
  tapeKey,
  TAPE_COLORS,
} from '../src/renderer/editors/pdf/features/ink/tape/tapeModel'
import { printLines } from '../src/renderer/editors/pdf/features/ink/tape/printLines'
import { buildSavePdfRequest } from '../src/renderer/editors/pdf/edit/saveRequest'
import {
  click,
  drawn,
  finish,
  ko,
  mount,
  open,
  openPanel,
  ops,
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
beforeEach(setUp)
afterEach(tearDown)

const strips = () => [...document.querySelectorAll<HTMLElement>('[data-testid="pdf-tape"]')]
const lifted = () => strips().map((s) => s.dataset.lifted === 'true')
type Opened = Awaited<ReturnType<typeof open>>
const tapesOf = (edit: Opened['edit']) =>
  edit.store.getSnapshot().drawings.flatMap(({ input }) => (input.kind === 'tape' ? [input] : []))

/** Drags over page 0 from one point of the 400 × 500 page to another (y from the top). */
function drag(from: [number, number], to: [number, number]) {
  const k = pageWidth(0) / 400
  const at = ([x, y]: [number, number]): [number, number] => [x * k, y * k]
  const middle: [number, number] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]
  stroke(q('pdf-tape-surface-0')!, [at(from), at(middle), at(to)])
}

async function editing(bytes?: Uint8Array) {
  const file = await open(bytes ?? (await pdf(2)))
  const screen = mount(file.doc, { mode: 'edit' })
  await rest()
  click(q('pdf-tool-tape'))
  await rest()
  return { ...file, screen }
}

/** Two strips saved in a file. */
async function taped() {
  const { edit, saved, screen } = await editing()
  drag([40, 97], [90, 98])
  drag([50, 200], [150, 260])
  expect(await edit.services.saveNow()).toBe(true)
  screen.unmount()
  return saved.at(-1)!
}

describe('laying tape', () => {
  it('covers the line of print a drag goes along, in the chosen color', async () => {
    const { edit } = await editing()
    // "Page 1" stands at y 86..103 from the top of the page
    drag([40, 97], [90, 101])
    const [strip] = tapesOf(edit)
    expect(strip).toMatchObject({ pageIndex: 0, color: TAPE_COLORS[0] })
    const [x1, y1, x2, y2] = strip!.rect
    expect([x1, x2]).toEqual([expect.closeTo(40, 1), expect.closeTo(90, 1)])
    // the line, not where the pen went: its letters stand on y 400
    expect(y1).toBeLessThan(400)
    expect(y2).toBeGreaterThan(409)
    expect(y2 - y1).toBeLessThan(24)
    expect(strips()).toHaveLength(1)

    click(q('pdf-tool-tape'))
    click(q('pdf-tape-color-3'))
    drag([50, 200], [150, 260])
    expect(tapesOf(edit)[1]).toMatchObject({ color: TAPE_COLORS[3] })
    expect(tapesOf(edit)[1]!.rect.map(Math.round)).toEqual([50, 240, 150, 300])
    expect(q('pdf-tool-tape')!.querySelector('[data-ink-color]')).not.toBeNull()
    edit.services.undo()
    expect(tapesOf(edit)).toHaveLength(1)
  })

  it('is as tall as the line it begins on, a title as well as small print', () => {
    const line = (y: number, height: number) => ({ x: 40, y, width: 200, height })
    const lines = [line(80, 50), line(140, 10)]
    expect(tapeFromDrag([50, 110], [120, 114], lines)).toEqual([50, 76, 70, 58])
    expect(tapeFromDrag([120, 145], [50, 146], lines)).toEqual([50, 139.2, 70, 11.6])
    // beside any line
    expect(tapeFromDrag([50, 300], [120, 302], lines)).toEqual([50, 290, 70, 20])
    // straight down over several lines
    expect(tapeFromDrag([60, 85], [61, 285], lines)).toEqual([35, 85, 50, 200])
  })

  it('follows print that stands upright on a turned page', () => {
    const lines = [
      { x: 300, y: 40, width: 20, height: 400, upright: true },
      { x: 270, y: 40, width: 20, height: 400, upright: true },
    ]
    // along the line: as wide as the line, as long as the drag
    expect(tapeFromDrag([310, 100], [312, 180], lines)).toEqual([298.4, 100, 23.2, 80])
    // across both of them: not the whole length of the lines
    expect(tapeFromDrag([312, 100], [272, 100], lines)).toEqual([272, 90, 40, 20])
  })

  it('stays on the page, whichever way it lies', async () => {
    const page = { width: 400, height: 500 }
    // straight across the lines at the left edge, and past the lower right corner
    expect(onPage(tapeFromDrag([4, 85], [5, 285], []), page)).toEqual([0, 85, 14, 200])
    expect(onPage([380, 490, 50, 20], page)).toEqual([380, 490, 20, 10])
    expect(onPage([400, 490, 50, 20], page)).toBeNull()
    const { edit } = await editing()
    drag([350, 300], [460, 300])
    expect(tapesOf(edit)[0]!.rect[2]).toBeCloseTo(400, 1)
  }, 60_000)

  it('reads which way the print of a page runs', async () => {
    const { edit } = await open(await pdf(1))
    const model = edit.getModel()
    const upright = async (rot: 0 | 90) =>
      (await printLines(model, 0, { pw: 400, ph: 500, rot, x0: 0, y0: 0 })).map(
        (line) => line.upright,
      )
    expect(await upright(0)).toEqual([false])
    expect(await upright(90)).toEqual([true])
  })

  it('picks the strip that is tapped, to change its color or take it off', async () => {
    const { edit } = await editing()
    drag([50, 200], [150, 260])
    drag([80, 230], [81, 230])
    expect(tapesOf(edit)).toHaveLength(1)
    expect(q('pdf-tape-ring')).not.toBeNull()
    click(q('pdf-tape-menu-color'))
    click(document.querySelector<HTMLElement>('.m-pdf-mark-menu [data-testid="pdf-tape-color-2"]'))
    expect(tapesOf(edit)[0]!.color).toEqual(TAPE_COLORS[2])
    // it stays picked, and the tool's own color stays what it was
    expect(q('pdf-tape-ring')).not.toBeNull()
    click(q('pdf-tape-menu-delete'))
    expect(tapesOf(edit)).toEqual([])
    expect(q('pdf-tape-menu')).toBeNull()
    drag([80, 230], [81, 230])
    expect(q('pdf-tape-menu')).toBeNull()
  })

  it('takes them all off in one step, the ones of the file too, and says how many', async () => {
    const { edit } = await editing(await taped())
    await until(() => strips().length === 2, 'the strips of the file')
    drag([200, 300], [300, 380])
    const said: unknown[] = []
    const { showToast } = edit.services
    Object.assign(edit.services, { showToast: (m: unknown) => said.push(m) })
    click(q('pdf-tool-tape'))
    click(q('pdf-tape-remove-all'))
    Object.assign(edit.services, { showToast })
    expect(said).toEqual([ko('pdfTapeRemoved', { n: 3 })])
    expect(strips()).toHaveLength(0)
    const request = buildSavePdfRequest(edit.store.getSnapshot(), edit.getModel())
    expect(request.annotDeletes).toHaveLength(2)
    edit.services.undo()
    await rest()
    expect(strips()).toHaveLength(3)
  })
})

describe('reading over tape', () => {
  it('lifts the strip that is pressed and lays it back, and changes nothing', async () => {
    const { doc, edit } = await open(await taped())
    setWidth(412)
    mount(doc)
    await until(() => strips().length === 2, 'the strips of the file')
    expect(lifted()).toEqual([false, false])
    click(strips()[0]!)
    expect(lifted()).toEqual([true, false])
    expect(strips()[0]!.getAttribute('aria-pressed')).toBe('true')
    click(strips()[0]!)
    expect(lifted()).toEqual([false, false])

    const eye = () => q('pdf-tape-eye')!
    expect(eye().getAttribute('aria-label')).toBe(ko('pdfTapeShowAll'))
    click(eye())
    expect(lifted()).toEqual([true, true])
    expect(eye().getAttribute('aria-label')).toBe(ko('pdfTapeCoverAll'))
    // one put back: the eye shows all again
    click(strips()[1]!)
    expect(lifted()).toEqual([true, false])
    expect(eye().getAttribute('aria-label')).toBe(ko('pdfTapeShowAll'))
    click(eye())
    click(eye())
    expect(lifted()).toEqual([false, false])
    expect(edit.services.hasPendingEdits()).toBe(false)
  })

  it('leaves the strips it draws out of the page picture, and paints them in the previews', async () => {
    const bytes = await taped()
    drawn.renders = []
    const { doc } = await open(bytes)
    mount(doc)
    await until(() => strips().length === 2, 'the strips of the file')
    await rest(200)
    const pages = drawn.renders.filter((r) => r.page === 0 && !r.thumb)
    expect(pages.at(-1)!.hidden).toHaveLength(2)
    click(strips()[0]!)
    await openPanel()
    finish()
    await until(() => ops(0, 'fill').length > 0, 'the preview is painted')
    // covered there, also the one that is lifted on the page
    const colors = ops(0, 'fill').map((c) => c.fill)
    expect(colors.slice(-2)).toEqual([colors.at(-1), colors.at(-1)])
    expect(drawn.renders.filter((r) => r.thumb && r.page === 0).at(-1)!.hidden).toHaveLength(2)
  })

  it('keeps lifted what was lifted through a save, and covers with a new strip', async () => {
    const { edit, screen } = await editing()
    drag([40, 97], [90, 98])
    drag([50, 200], [150, 260])
    screen.set({ mode: 'view' })
    click(strips()[1]!)
    // the picture may be drawn anew, the strips do not move by a hundredth of a pixel
    const spots = () =>
      strips().map((s) => [s.style.left, s.style.top].map((v) => parseFloat(v).toFixed(1)))
    const before = spots()
    expect(await edit.services.saveNow()).toBe(true)
    await until(() => strips().length === 2, 'the strips of the saved file')
    expect(lifted()).toEqual([false, true])
    expect(spots()).toEqual(before)

    click(q('pdf-tape-eye'))
    expect(lifted()).toEqual([true, true])
    screen.set({ mode: 'edit' })
    click(q('pdf-tool-tape'))
    drag([200, 300], [300, 380])
    expect(lifted()).toEqual([true, true, false])
  })

  it('has no eye and reads nothing for a file without tape', async () => {
    const { doc, edit } = await open(await pdf(1))
    const read = edit.services.engine()
    let asked = 0
    const { readSavedAnnots } = read
    Object.assign(read, {
      readSavedAnnots: (...args: Parameters<typeof readSavedAnnots>) => {
        asked++
        return readSavedAnnots.apply(read, args)
      },
    })
    mount(doc)
    await rest(120)
    expect(q('pdf-tape-eye')).toBeNull()
    expect(asked).toBe(0)
  })
})

describe('the saved strip', () => {
  it('is a filled square of our own over what is written, with the print left under it', async () => {
    const file = await PDFDocument.load(await taped())
    const annots = file.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray)
    expect(annots.size()).toBe(2)
    const strip = annots.lookup(0, PDFDict)
    expect(String(strip.get(PDFName.of('Subtype')))).toBe('/Square')
    expect(strip.has(PDFName.of('GenOfficeTape'))).toBe(true)
  })

  it('has one name before and after the save, wherever it was laid', async () => {
    const { edit } = await editing()
    // edges that a second rounding would push over
    for (let i = 0; i < 12; i++) drag([40.4 + i * 0.0187, 200 + i], [150.4 + i * 0.0187, 260 + i])
    for (const { pageIndex, rect } of tapesOf(edit)) {
      const [x1, y1, x2, y2] = rect
      const points = [x1, y1, x2, y1, x2, y2]
      const saved = points.map((v) => Math.round(v * 100) / 100)
      expect(tapeKey({ pageIndex, points })).toBe(tapeKey({ pageIndex, points: saved }))
    }
  })
})
