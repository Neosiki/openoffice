// [Picture] (docs/plans/mobile-pdf-study.md): a picked photo put on the page, its frame (move, size,
// turn, two fingers), the crop, copy and paste, and the same for a picture that was saved. What the
// browser does with pixels is stood in for: jsdom neither decodes nor draws.
import { act } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PDFArray, PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import type { SavedPageAnnots } from '../../pdf/src/shared/saved-annots'
import { emptyEditSnapshot } from '../src/renderer/editors/pdf/edit/editStore'

const WHOLE =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const CUT =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='
const phone = vi.hoisted(() => ({ picks: true, readable: true, cuts: [] as unknown[] }))

vi.mock('../src/renderer/editors/pickPicture', () => ({
  pickImageFile: async () => (phone.picks ? new File(['x'], 'photo.jpg') : null),
}))
vi.mock('../src/renderer/editors/pdf/features/ink/picture/pictureImage', async (original) => ({
  ...(await original<object>()),
  pictureFromFile: async () =>
    phone.readable ? { image: WHOLE, format: 'png', width: 200, height: 100 } : null,
  drawPicture: async () => true,
  asDrawing: async () => ({ image: WHOLE, format: 'png' }),
  cutPicture: async (_source: unknown, crop: unknown) => {
    phone.cuts.push(crop)
    return { image: CUT, format: 'png', width: 100, height: 100 }
  },
}))

import {
  mainPageElement,
  mainPageElements,
} from '../src/renderer/editors/pdf/features/ink/mainPages'
import { pictureClipboard } from '../src/renderer/editors/pdf/features/ink/picture/clipboard'
import { planMarginRemoval } from '../src/renderer/editors/pdf/features/ink/pageTools/marginPlan'
import {
  drawn,
  ko,
  click,
  mount,
  open,
  pageWidth,
  pdf,
  pointer,
  q,
  rest,
  setUp,
  setUpOnce,
  tearDown,
  tearDownOnce,
  until,
  wait,
} from './helpers/pdfPagePanel'

beforeAll(setUpOnce)
afterAll(tearDownOnce)
beforeEach(() => {
  setUp()
  Object.assign(phone, { picks: true, readable: true, cuts: [] })
  pictureClipboard.set(null)
})
afterEach(tearDown)

type Point = [number, number]
type Opened = Awaited<ReturnType<typeof open>>
const surface = (page = 0) => q(`pdf-picture-surface-${page}`)!
const frame = () => q('pdf-picture-frame')
const pictures = (edit: Opened['edit']) =>
  edit.store
    .getSnapshot()
    .drawings.flatMap(({ input }) => (input.kind === 'picture' ? [input] : []))
const near = (want: readonly number[]) => want.map((v) => expect.closeTo(v, 0) as number)

/** A pointer at a point of the 400 × 500 page (y from the top). */
function at(el: Element, type: string, [x, y]: Point, pointerId = 7, pointerType = 'pen') {
  const k = pageWidth(0) / 400
  pointer(el, type, {
    pointerId,
    pointerType,
    clientX: x * k,
    clientY: y * k,
    buttons: type === 'pointerup' ? 0 : 1,
  })
}
function drag(el: Element, from: Point, to: Point, pointerType = 'pen') {
  at(el, 'pointerdown', from, 7, pointerType)
  at(el, 'pointermove', [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], 7, pointerType)
  at(el, 'pointermove', to, 7, pointerType)
  at(el, 'pointerup', to, 7, pointerType)
}
function tap(point: Point) {
  at(surface(), 'pointerdown', point)
  at(surface(), 'pointerup', point)
}

async function editing(bytes?: Uint8Array) {
  const file = await open(bytes ?? (await pdf(2)))
  const screen = mount(file.doc, { mode: 'edit' })
  await rest()
  const steps = vi.spyOn(file.edit.services, 'dispatch')
  return { ...file, screen, steps }
}
/** One picture in the middle of page 1: 200 × 100 at (100, 200). */
async function withPicture() {
  const file = await editing()
  click(q('pdf-tool-picture'))
  await until(() => frame() !== null, 'the picture is on the page')
  file.steps.mockClear()
  return file
}
/** The same, saved. */
async function saved() {
  const { edit, saved: files, screen } = await withPicture()
  expect(await edit.services.saveNow()).toBe(true)
  screen.unmount()
  return files.at(-1)!
}
/** A saved picture picked by a tap, once its image is read. */
async function pickedSaved() {
  const bytes = await saved()
  phone.picks = false
  const file = await editing(bytes)
  click(q('pdf-tool-picture'))
  await until(() => {
    if (!frame()) tap([200, 250])
    return frame() !== null && q('pdf-picture') !== null
  }, 'the saved picture is picked')
  file.steps.mockClear()
  return file
}

describe('putting a picture in', () => {
  it('asks the phone at once and places the photo upright in the middle, picked', async () => {
    const { edit } = await withPicture()
    expect(pictures(edit)).toEqual([
      {
        kind: 'picture',
        pageIndex: 0,
        image: WHOLE,
        format: 'png',
        box: near([100, 200, 300, 300]),
        angle: 0,
      },
    ])
    expect(q('pdf-picture-menu')).not.toBeNull()
    // another tool lets it go
    click(q('pdf-tool-lasso'))
    expect(frame()).toBeNull()
    expect(q('pdf-picture')).not.toBeNull()
  }, 60_000)

  it('places it by the pages that are worked on, not by the same ones shown beside them', () => {
    // a second view of the document comes first on the screen
    const beside = document.createElement('div')
    beside.innerHTML =
      '<div class="m-pdf-scroll"><div class="m-pdf-page" data-page="0"></div></div>'
    const main = beside.cloneNode(true) as HTMLElement
    main.firstElementChild!.setAttribute('data-main', 'true')
    document.body.append(beside, main)
    expect(mainPageElement(0)).toBe(main.querySelector('.m-pdf-page'))
    expect([...mainPageElements()]).toEqual([main.querySelector('.m-pdf-page')])
    beside.remove()
    main.remove()
  })

  it('changes nothing when nothing is picked, and says when a photo cannot be read', async () => {
    const { edit } = await editing()
    const say = vi.spyOn(edit.services, 'showToast')
    phone.picks = false
    click(q('pdf-tool-picture'))
    await rest()
    expect(say).not.toHaveBeenCalled()
    click(q('pdf-tool-picture'))
    Object.assign(phone, { picks: true, readable: false })
    click(q('pdf-tool-picture'))
    await rest()
    expect(say).toHaveBeenCalledWith({ message: ko('pdfPictureFailed'), tone: 'error' })
    expect(pictures(edit)).toEqual([])
  }, 60_000)
})

describe('the frame', () => {
  it('moves, sizes and turns the picture, one step for each drag', async () => {
    const { edit, steps } = await withPicture()
    drag(q('pdf-picture-body')!, [200, 250], [220, 300])
    expect(steps).toHaveBeenCalledTimes(1)
    expect(pictures(edit)[0]!.box).toEqual(near([120, 150, 320, 250]))

    // the corner under it to the right: the opposite one stays, the shape too
    drag(q('pdf-picture-bottomRight')!, [320, 350], [220, 300])
    expect(pictures(edit)[0]!.box).toEqual(near([120, 200, 220, 250]))

    // the handle stands under the frame: taken to the left, the picture lies on its side
    drag(q('pdf-picture-turn')!, [170, 330], [90, 276])
    expect(pictures(edit)[0]!.angle).toBe(-90)
    expect(steps).toHaveBeenCalledTimes(3)
    act(() => void edit.services.undo())
    expect(pictures(edit)[0]!.angle).toBe(0)
  }, 60_000)

  it('sizes and turns with two fingers, which do not zoom the page', async () => {
    const { edit, steps } = await withPicture()
    const [body, beside] = [q('pdf-picture-body')!, surface()]
    const seen = vi.fn()
    const scroll = q('pdf-scroll')!
    scroll.addEventListener('touchmove', seen)
    at(body, 'pointerdown', [180, 250], 1, 'touch')
    at(beside, 'pointerdown', [220, 250], 2, 'touch')
    act(
      () => void beside.dispatchEvent(new Event('touchmove', { bubbles: true, cancelable: true })),
    )
    // twice as far apart, and a quarter turn
    at(beside, 'pointermove', [200, 290], 2, 'touch')
    at(body, 'pointermove', [200, 210], 1, 'touch')
    expect(steps).not.toHaveBeenCalled()
    at(beside, 'pointerup', [200, 290], 2, 'touch')
    at(body, 'pointerup', [200, 210], 1, 'touch')
    expect(steps).toHaveBeenCalledTimes(1)
    const [picture] = pictures(edit)
    expect(picture!.box).toEqual(near([0, 150, 400, 350]))
    expect(Math.abs(picture!.angle)).toBe(90)
    expect(seen).not.toHaveBeenCalled()
    // without the frame under a finger the page has them
    tap([20, 20])
    act(
      () => void beside.dispatchEvent(new Event('touchmove', { bubbles: true, cancelable: true })),
    )
    expect(seen).toHaveBeenCalledTimes(1)
  }, 60_000)

  it('goes with a tap beside it and comes back with a tap on the picture', async () => {
    const { steps } = await withPicture()
    tap([20, 20])
    expect(frame()).toBeNull()
    await rest()
    tap([200, 250])
    expect(frame()).not.toBeNull()
    await rest()
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')))
    await rest()
    expect(frame()).toBeNull()
    expect(q('pdf-tool-picture')!.getAttribute('aria-pressed')).toBe('true')
    expect(steps).not.toHaveBeenCalled()
  }, 60_000)
})

describe('crop, copy, delete', () => {
  it('keeps the chosen part where it was, and nothing on cancel', async () => {
    const { edit, steps } = await withPicture()
    click(q('pdf-picture-menu-crop'))
    drag(q('pdf-picture-topLeft')!, [100, 200], [150, 225])
    click(q('pdf-picture-menu-cancel'))
    expect(steps).not.toHaveBeenCalled()
    expect(frame()).not.toBeNull()

    click(q('pdf-picture-menu-crop'))
    drag(q('pdf-picture-topLeft')!, [100, 200], [150, 225])
    click(q('pdf-picture-menu-done'))
    await rest()
    expect(phone.cuts).toEqual([
      { left: expect.closeTo(0.25, 2), top: expect.closeTo(0.25, 2), right: 1, bottom: 1 },
    ])
    expect(pictures(edit)).toHaveLength(1)
    expect(pictures(edit)[0]).toMatchObject({ image: CUT, box: near([150, 200, 300, 275]) })
    expect(steps).toHaveBeenCalledTimes(1)
  }, 60_000)

  it('pastes a copy where an empty place is held', async () => {
    const { edit } = await withPicture()
    const hold = async (point: Point) => {
      at(surface(), 'pointerdown', point)
      await wait(560)
      at(surface(), 'pointerup', point)
    }
    tap([20, 20])
    await hold([60, 60])
    expect(q('pdf-picture-menu')).toBeNull()
    tap([200, 250])
    click(q('pdf-picture-menu-copy'))
    await rest()
    await hold([150, 400])
    click(q('pdf-picture-menu-paste'))
    expect(pictures(edit).map((p) => p.box)).toEqual([
      near([100, 200, 300, 300]),
      near([50, 50, 250, 150]),
    ])
    expect(frame()).not.toBeNull()
    click(q('pdf-picture-menu-delete'))
    expect(pictures(edit)).toHaveLength(1)
    expect(frame()).toBeNull()
  }, 60_000)
})

describe('a saved picture', () => {
  it('is drawn by the page until it is picked, and moved without its image', async () => {
    const { edit, steps } = await pickedSaved()
    await rest(150)
    const shown = () => drawn.renders.filter((r) => r.page === 0 && !r.thumb).at(-1)!
    expect(shown().hidden).toHaveLength(1)
    // let go untouched: the page's picture has it again
    tap([20, 20])
    await rest(150)
    expect(q('pdf-picture')).toBeNull()
    expect(shown().hidden).toHaveLength(0)

    tap([200, 250])
    drag(q('pdf-picture-body')!, [200, 250], [200, 300])
    expect(steps).toHaveBeenCalledTimes(1)
    const { pictureMoves, drawings, annotDeletes } = edit.store.getSnapshot()
    expect(pictureMoves![0]).toMatchObject({ box: near([100, 150, 300, 250]), angle: 0 })
    expect([drawings, annotDeletes]).toEqual([[], []])
    tap([20, 20])
    await rest(150)
    expect(q('pdf-picture')).not.toBeNull()
    expect(shown().hidden).toHaveLength(1)
  }, 60_000)

  it('is written anew by a crop, and stays picked', async () => {
    const { edit, saved: files } = await pickedSaved()
    click(q('pdf-picture-menu-crop'))
    drag(q('pdf-picture-bottomRight')!, [300, 300], [200, 300])
    click(q('pdf-picture-menu-done'))
    await rest()
    expect(edit.store.getSnapshot().annotDeletes).toHaveLength(1)
    expect(pictures(edit)[0]).toMatchObject({ image: CUT, box: near([100, 200, 200, 300]) })
    expect(frame()).not.toBeNull()
    expect(await edit.services.saveNow()).toBe(true)
    const annots = (await PDFDocument.load(files.at(-1)!))
      .getPage(0)
      .node.lookup(PDFName.of('Annots'), PDFArray)
    expect(annots.size()).toBe(1)
    expect(annots.lookup(0, PDFDict).has(PDFName.of('GenOfficePicture'))).toBe(true)
  }, 60_000)
})

describe('removing a margin', () => {
  const facts = (over: Partial<SavedPageAnnots>) => () => ({
    saved: {
      pageIndex: 0,
      annots: [],
      originalBox: {
        mediaBox: [0, 0, 400, 500],
        cropBox: null,
        expanded: [0, 0, 600, 500],
      },
      marginAnnots: [{ objNum: 9, subtype: 'Stamp', rect: [450, 100, 550, 200] }],
      ...over,
    } as SavedPageAnnots,
    markups: [],
    notes: [],
  })
  const geom = () => ({ pw: 600, ph: 500, rot: 0, x0: 0, y0: 0 })
  const picture = {
    type: 'stamp' as const,
    pageIndex: 0,
    objNum: 9,
    rect: [450, 100, 550, 200] as [number, number, number, number],
    hasReplies: false,
    signature: false,
    box: [450, 100, 550, 200] as [number, number, number, number],
    angle: 0,
  }

  it('counts pictures by their own name, where they stand now', () => {
    const there = planMarginRemoval([0], emptyEditSnapshot(), facts({ pictures: [picture] }), geom)
    expect([...there.counts]).toEqual([['picture', 1]])
    const annot = { pageIndex: 0, objNum: 9, type: 'stamp' as const, rect: picture.rect }
    const moved = {
      ...emptyEditSnapshot(),
      pictureMoves: [{ id: 'm', annot, box: [100, 100, 200, 200] as typeof picture.box, angle: 0 }],
    }
    const away = planMarginRemoval([0], moved, facts({ pictures: [picture] }), geom)
    expect(away.counts.size).toBe(0)
  })
})
