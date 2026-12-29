// @vitest-environment node
/**
 * Brush and dashed pens, tape, pictures, bookmarks and recordings through the real save path,
 * read back with their own readers and drawn by both PDF.js (the screen) and PDFium (other
 * viewers' engine). A request without these fields is held to its bytes by save-baseline.test.ts.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  decodePDFRawStream,
  type PDFRawStream,
} from 'pdf-lib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createCanvas } from '@napi-rs/canvas'
import { AnnotationMode, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { strokeOutline } from '@genoffice/ink-engine'
import { readBookmarks } from '../src/main/bookmarks'
import { readInkAnnots } from '../src/main/ink-annot'
import { attachmentLabels } from '../src/main/pdf-attachments'
import { stripCommentAnnotsBytes } from '../src/main/annot-strip'
import { withoutRecordingsAndBookmarks } from '../src/main/own-marks'
import { decryptDocument } from '../src/main/pdf-crypt'
import { readPictureImage } from '../src/main/picture-annot'
import { readEditableAnnots } from '../src/main/read-editable-annots'
import { readPictureOf, readSoundOf, readStudyParts } from '../src/main/read-study-parts'
import { readRecordings, readRecordingSound, recordingLabels } from '../src/main/recordings'
import { applySaveRequest, saveRequestHasEdits } from '../src/main/save-pdf'
import { loadPdfium, withDocument } from '../src/main/text-edit'
import type {
  DrawingInput,
  NotePaper,
  NotePaperStyle,
  RecordingInput,
  SavePdfRequest,
} from '../src/shared/ipc'
import { installFixedClock } from './helpers/fixed-clock'

type Rgb = [number, number, number]
type Box = [number, number, number, number]

const request = (over: Partial<SavePdfRequest> = {}): SavePdfRequest => ({
  path: '/tmp/study.pdf',
  markups: [],
  drawings: [],
  formValues: [],
  stamps: [],
  ...over,
})

const W = 300
const H = 400
const BLUE: Rgb = [0, 0, 1]

async function blankPdf(pages = 1, prepare?: (doc: PDFDocument) => void): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage([W, H])
  prepare?.(doc)
  return doc.save({ useObjectStreams: false })
}

const load = (bytes: Uint8Array) => PDFDocument.load(bytes, { updateMetadata: false })
const save = async (bytes: Uint8Array, over: Partial<SavePdfRequest>) =>
  applySaveRequest(bytes, request(over))
const annotsOn = async (bytes: Uint8Array, page = 0) =>
  (await readEditableAnnots(bytes, [page]))[0]!

/** [r, g, b] at a point of page 1 in PDF user space, as one renderer draws it */
type Pixels = (x: number, y: number) => number[]

async function drawnByPdfJs(bytes: Uint8Array): Promise<Pixels> {
  const task = getDocument({ data: bytes.slice() })
  const page = await (await task.promise).getPage(1)
  const viewport = page.getViewport({ scale: 1, rotation: 0 })
  const canvas = createCanvas(viewport.width, viewport.height)
  const context = canvas.getContext('2d')
  await page.render({
    canvas: canvas as unknown as HTMLCanvasElement,
    canvasContext: context as unknown as CanvasRenderingContext2D,
    viewport,
    annotationMode: AnnotationMode.ENABLE,
  }).promise
  await task.destroy()
  return (x, y) => Array.from(context.getImageData(Math.round(x), Math.round(H - y), 1, 1).data)
}

async function drawnByPdfium(bytes: Uint8Array): Promise<Pixels> {
  const m = await loadPdfium()
  const data = await withDocument(m, bytes, async (doc) => {
    const page = m._FPDF_LoadPage(doc, 0)
    const buf = m._malloc(W * H * 4)
    const bmp = m._FPDFBitmap_CreateEx(W, H, 4, buf, W * 4)
    m._FPDFBitmap_FillRect(bmp, 0, 0, W, H, 0xffffffff)
    // FPDF_ANNOT
    m._FPDF_RenderPageBitmap(bmp, page, 0, 0, W, H, 0, 1)
    const copy = m.HEAPU8.slice(buf, buf + W * H * 4)
    m._FPDFBitmap_Destroy(bmp)
    m._free(buf)
    m._FPDF_ClosePage(page)
    return copy
  })
  return (x, y) => {
    const at = (Math.round(H - y) * W + Math.round(x)) * 4
    return [data[at + 2]!, data[at + 1]!, data[at]!]
  }
}

const NAMES: Record<string, Rgb> = {
  red: [1, 0, 0],
  green: [0, 1, 0],
  blue: [0, 0, 1],
  yellow: [1, 1, 0],
  white: [1, 1, 1],
}
/** The nearest of NAMES */
const colorAt = (pixels: Pixels, x: number, y: number): string => {
  const p = pixels(x, y)
  const far = (c: Rgb) => Math.hypot(...c.map((v, i) => v * 255 - p[i]!))
  return Object.entries(NAMES).sort((a, b) => far(a[1]) - far(b[1]))[0]![0]
}

const bothRenderers = async (bytes: Uint8Array, check: (pixels: Pixels, by: string) => void) => {
  check(await drawnByPdfJs(bytes), 'PDF.js')
  check(await drawnByPdfium(bytes), 'PDFium')
}

/** Red top left, green top right, blue bottom left, yellow bottom right */
function quarters(format: 'png' | 'jpeg'): string {
  const canvas = createCanvas(80, 40)
  const context = canvas.getContext('2d')
  const fills = ['#f00', '#0f0', '#00f', '#ff0']
  fills.forEach((fill, i) => {
    context.fillStyle = fill
    context.fillRect((i % 2) * 40, i < 2 ? 0 : 20, 40, 20)
  })
  const bytes = format === 'png' ? canvas.encodeSync('png') : canvas.encodeSync('jpeg', 95)
  return bytes.toString('base64')
}

const picture = (over: Partial<Extract<DrawingInput, { kind: 'picture' }>> = {}): DrawingInput => ({
  kind: 'picture',
  pageIndex: 0,
  image: quarters('png'),
  format: 'png',
  box: [100, 200, 180, 240],
  angle: 0,
  ...over,
})

const hasBytes = (file: Uint8Array, part: Uint8Array): boolean =>
  Buffer.from(file).includes(Buffer.from(part))

let restoreClock: () => void = () => {}
beforeAll(() => {
  restoreClock = installFixedClock()
})
afterAll(() => restoreClock())

describe('brush and dashed pens', () => {
  const path = Array.from({ length: 21 }, (_, i) => [50 + i * 10, 100]).flat()
  const xyp = Array.from({ length: 21 }, (_, i) => [50 + i * 10, 100, 0.9]).flat()

  it('fills the brush and keeps its widths, wider than the pen and thin at the end', async () => {
    const { polygon, widths } = strokeOutline(xyp, { width: 8, tool: 'brush' })
    const { bytes } = await save(await blankPdf(), {
      drawings: [
        {
          kind: 'ink',
          pageIndex: 0,
          color: BLUE,
          width: 8,
          tool: 'brush',
          paths: [path],
          widths: [Array.from(widths)],
          outlines: [Array.from(polygon)],
        },
      ],
    })
    const [read] = readInkAnnots(await load(bytes), 0)
    expect(read).toMatchObject({ tool: 'brush', ours: true, width: 8 })
    expect(Math.max(...read!.widths![0]!)).toBeGreaterThan(10)
    expect(read!.widths![0]!.at(-1)).toBeLessThan(2)
    await bothRenderers(bytes, (pixels, by) => {
      expect(colorAt(pixels, 150, 104), by).toBe('blue')
      expect(colorAt(pixels, 247, 104), by).toBe('white')
    })
  })

  it('leaves the gaps of the dashed pen and says so in the border style', async () => {
    const { bytes } = await save(await blankPdf(), {
      drawings: [
        { kind: 'ink', pageIndex: 0, color: BLUE, width: 4, tool: 'dashed', paths: [path] },
      ],
    })
    const doc = await load(bytes)
    const [read] = readInkAnnots(doc, 0)
    expect(read).toMatchObject({ tool: 'dashed', ours: true })
    expect(read!.widths).toBeUndefined()
    const dict = doc.context.lookup(PDFRef.of(read!.objNum), PDFDict)
    const border = dict.lookup(PDFName.of('BS'), PDFDict)
    expect(border.lookup(PDFName.of('S'))).toBe(PDFName.of('D'))
    await bothRenderers(bytes, (pixels, by) => {
      const along = Array.from({ length: 180 }, (_, i) => colorAt(pixels, 60 + i, 100))
      const share = along.filter((c) => c === 'blue').length / along.length
      expect(share, by).toBeGreaterThan(0.45)
      expect(share, by).toBeLessThan(0.75)
    })
  })

  it('ties ink to the recording it was written during, one time for each stroke', async () => {
    const strokes = [path, path.map((v, i) => (i % 2 ? v + 50 : v))]
    const ink = { kind: 'ink', pageIndex: 0, color: BLUE, width: 2, tool: 'ballpoint' } as const
    const { bytes } = await save(await blankPdf(), {
      drawings: [
        { ...ink, paths: strokes, recording: 'rec-1', times: [1200.4, 5300] },
        // a time is missing: which stroke it belongs to cannot be told, so none is kept
        { ...ink, paths: strokes, recording: 'rec-1', times: [1200] },
      ],
    })
    const [timed, untimed] = readInkAnnots(await load(bytes), 0)
    expect(timed).toMatchObject({ recording: 'rec-1', times: [1200, 5300] })
    expect(untimed!.recording).toBeUndefined()
    expect(untimed!.times).toBeUndefined()
    const [read] = (await annotsOn(bytes)).annots
    expect(read).toMatchObject({ type: 'ink', recording: 'rec-1', times: [1200, 5300] })
  })
})

describe('tape', () => {
  const withWords = () =>
    blankPdf(1, (doc) => {
      const page = doc.getPages()[0]!
      page.drawRectangle({ x: 60, y: 60, width: 100, height: 20 })
    })
  const tape = (over: object = {}): DrawingInput => ({
    kind: 'tape',
    pageIndex: 0,
    color: [1, 1, 0],
    rect: [170, 90, 50, 50],
    ...over,
  })

  it('covers what is under it and reads back as tape over its whole box', async () => {
    const { bytes } = await save(await withWords(), { drawings: [tape()] })
    const { annots } = await annotsOn(bytes)
    expect(annots).toHaveLength(1)
    expect(annots[0]).toMatchObject({
      type: 'square',
      tape: true,
      rect: [50, 50, 170, 90],
      points: [50, 50, 170, 90],
      color: [1, 1, 0],
    })
    await bothRenderers(bytes, (pixels, by) => {
      expect(colorAt(pixels, 100, 70), by).toBe('yellow')
      expect(colorAt(pixels, 52, 52), by).toBe('yellow')
      expect(colorAt(pixels, 180, 70), by).toBe('white')
    })
  })

  it('stays tape when it is moved in place, and when it is rewritten in another color', async () => {
    const first = (await save(await withWords(), { drawings: [tape()] })).bytes
    const { objNum, rect } = (await annotsOn(first)).annots[0]!
    const at = { pageIndex: 0, objNum, subtype: 'square' as const, rect }
    const moved = await save(first, { annotMoves: [{ ...at, dx: 20, dy: 100 }] })
    expect((await annotsOn(moved.bytes)).annots[0]).toMatchObject({
      tape: true,
      points: [70, 150, 190, 190],
    })
    const again = await save(first, {
      annotDeletes: [{ ...at, replaceKey: 'k' }],
      drawings: [tape({ color: BLUE, replaces: 'k' })],
    })
    expect(again.skippedRewrites).toBeUndefined()
    const { annots } = await annotsOn(again.bytes)
    expect(annots).toHaveLength(1)
    expect(annots[0]).toMatchObject({ tape: true, color: BLUE, authorRaw: 'GenOffice' })
  })

  it('keeps the old strip when the one to take its place has no size', async () => {
    const first = (await save(await withWords(), { drawings: [tape()] })).bytes
    const { objNum, rect } = (await annotsOn(first)).annots[0]!
    const out = await save(first, {
      annotDeletes: [{ pageIndex: 0, objNum, subtype: 'square', rect, replaceKey: 'k' }],
      drawings: [tape({ rect: [50, 50, 50, 90], replaces: 'k' })],
    })
    expect(out.skippedRewrites).toHaveLength(1)
    expect((await annotsOn(out.bytes)).annots).toHaveLength(1)
  })
})

describe('pictures', () => {
  /**
   * Each quarter of the picture is where its box, turned about its centre, puts it: in the middle
   * and by its corner, with nothing beyond the corner.
   */
  const expectAt = (bytes: Uint8Array, [x1, y1, x2, y2]: Box, angle: number) =>
    bothRenderers(bytes, (pixels, by) => {
      const [cx, cy] = [(x1 + x2) / 2, (y1 + y2) / 2]
      const [halfW, halfH] = [(x2 - x1) / 2, (y2 - y1) / 2]
      const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)]
      const at = (x: number, y: number) =>
        colorAt(pixels, cx + x * cos - y * sin, cy + x * sin + y * cos)
      const corners = { red: [-1, 1], green: [1, 1], blue: [-1, -1], yellow: [1, -1] }
      for (const [name, [sx, sy]] of Object.entries(corners)) {
        const near = (d: number) => at(sx! * (halfW - d), sy! * (halfH - d))
        const seen = [at((sx! * halfW) / 2, (sy! * halfH) / 2), near(3), near(-3)]
        expect(seen, `${by} ${name} at ${angle} degrees`).toEqual([name, name, 'white'])
      }
    })

  it.each([0, 90, 180, -90, 30, 217])('stands where it was put, turned by %i', async (angle) => {
    const format = angle === 30 ? 'jpeg' : 'png'
    const box: Box = [100, 200, 180, 240]
    const { bytes } = await save(await blankPdf(), {
      drawings: [picture({ format, image: quarters(format), angle })],
    })
    await expectAt(bytes, box, angle)
    const { pictures, annots } = await annotsOn(bytes)
    expect(annots).toEqual([])
    expect(pictures).toHaveLength(1)
    expect(pictures![0]).toMatchObject({ type: 'stamp', box, angle: angle === 217 ? -143 : angle })
  })

  it('is placed anew without its image being written again, as often as wanted', async () => {
    const image = quarters('jpeg')
    let { bytes } = await save(await blankPdf(), {
      drawings: [picture({ format: 'jpeg', image, angle: 30 })],
    })
    const places: { box: Box; angle: number }[] = [
      { box: [40, 140, 240, 220], angle: 90 },
      { box: [60, 300, 100, 380], angle: -20 },
      { box: [100, 200, 180, 240], angle: 0 },
    ]
    for (const place of places) {
      const { objNum, rect } = (await annotsOn(bytes)).pictures![0]!
      const out = await save(bytes, { pictureMoves: [{ pageIndex: 0, objNum, rect, ...place }] })
      expect(out.skippedPictureMoves).toBeUndefined()
      bytes = out.bytes
      await expectAt(bytes, place.box, place.angle)
      expect((await annotsOn(bytes)).pictures![0]).toMatchObject(place)
      expect(hasBytes(bytes, Buffer.from(image, 'base64'))).toBe(true)
    }
  })

  it('stays put, and is reported, when it is not where the request says', async () => {
    const { bytes } = await save(await blankPdf(), { drawings: [picture()] })
    const { objNum, rect } = (await annotsOn(bytes)).pictures![0]!
    const place = { box: [0, 0, 80, 40] as Box, angle: 0 }
    const out = await save(bytes, {
      pictureMoves: [
        { pageIndex: 0, objNum, rect: [0, 0, 10, 10], ...place },
        { pageIndex: 0, objNum: 9999, rect, ...place },
        { pageIndex: 0, objNum, rect, ...place, box: [5, 5, 5, 50] },
        { pageIndex: 7, objNum, rect, ...place },
      ],
    })
    expect(out.skippedPictureMoves?.map((f) => [f.moveIndex, f.reason])).toEqual([
      [0, 'not-found'],
      [1, 'not-found'],
      [2, 'invalid-place'],
      [3, 'not-found'],
    ])
    expect((await annotsOn(out.bytes)).pictures![0]!.box).toEqual([100, 200, 180, 240])
  })

  it('gives back its image, to be dragged, cropped and copied', async () => {
    const jpeg = quarters('jpeg')
    const canvas = createCanvas(4, 2)
    const context = canvas.getContext('2d')
    context.fillStyle = 'rgb(10, 200, 30)'
    context.fillRect(0, 0, 2, 2)
    const { bytes } = await save(await blankPdf(), {
      drawings: [
        picture({ format: 'jpeg', image: jpeg }),
        // half of it see-through
        picture({ image: canvas.encodeSync('png').toString('base64') }),
      ],
    })
    const doc = await load(bytes)
    const [photo, drawing] = (await annotsOn(bytes)).pictures!
    expect(readPictureImage(doc, 0, photo!.objNum)).toEqual({
      format: 'jpeg',
      bytes: new Uint8Array(Buffer.from(jpeg, 'base64')),
    })
    const image = readPictureImage(doc, 0, drawing!.objNum)
    if (image?.format !== 'rgba') throw new Error('pixels expected')
    expect([image.width, image.height]).toEqual([4, 2])
    const at = (x: number, y: number) => [
      ...image.pixels.slice((y * 4 + x) * 4, (y * 4 + x) * 4 + 4),
    ]
    expect(at(0, 0)).toEqual([10, 200, 30, 255])
    expect(at(1, 1)).toEqual([10, 200, 30, 255])
    expect(at(3, 0)[3]).toBe(0)
    expect(readPictureImage(doc, 0, 9999)).toBeNull()
    expect(readPictureImage(doc, 5, photo!.objNum)).toBeNull()
  })

  it('leaves nothing of a picture that was deleted, or of the whole one after a crop', async () => {
    const whole = quarters('jpeg')
    const { bytes } = await save(await blankPdf(), {
      drawings: [picture({ format: 'jpeg', image: whole })],
    })
    const { objNum, rect } = (await annotsOn(bytes)).pictures![0]!
    const gone = { pageIndex: 0, objNum, subtype: 'stamp' as const, rect }
    const deleted = await save(bytes, { annotDeletes: [gone] })
    expect((await annotsOn(deleted.bytes)).pictures).toBeUndefined()
    expect(hasBytes(deleted.bytes, Buffer.from(whole, 'base64'))).toBe(false)

    const cropped = await save(bytes, {
      annotDeletes: [{ ...gone, replaceKey: 'crop' }],
      drawings: [picture({ box: [100, 200, 140, 240], replaces: 'crop' })],
    })
    expect(cropped.skippedRewrites).toBeUndefined()
    expect((await annotsOn(cropped.bytes)).pictures).toHaveLength(1)
    expect((await annotsOn(cropped.bytes)).pictures![0]!.box).toEqual([100, 200, 140, 240])
    expect(hasBytes(cropped.bytes, Buffer.from(whole, 'base64'))).toBe(false)
  })

  it('reads one that another app moved as no picture of ours', async () => {
    const { bytes } = await save(await blankPdf(), { drawings: [picture()] })
    const doc = await load(bytes)
    const { objNum } = (await annotsOn(bytes)).pictures![0]!
    doc.context
      .lookup(PDFRef.of(objNum), PDFDict)
      .set(PDFName.of('Rect'), doc.context.obj([0, 0, 80, 40]))
    const moved = await doc.save({ useObjectStreams: false })
    expect((await annotsOn(moved)).pictures).toBeUndefined()
  })
})

describe('bookmarks', () => {
  /** Two headings: the first folded over one child, red and bold; the second with an action */
  const withContents = () =>
    blankPdf(3, (doc) => {
      const { context } = doc
      const pages = doc.getPages()
      const root = context.nextRef()
      const [one, two, child] = [context.nextRef(), context.nextRef(), context.nextRef()]
      const dest = (i: number) => [pages[i]!.ref, PDFName.of('Fit')]
      const entry = (title: string, rest: object) => {
        const dict = context.obj(rest as never) as unknown as PDFDict
        dict.set(PDFName.of('Title'), PDFString.of(title))
        return dict
      }
      context.assign(
        one,
        entry('One', {
          Parent: root,
          Next: two,
          First: child,
          Last: child,
          Count: -1,
          Dest: dest(0),
          C: [1, 0, 0],
          F: 2,
        }),
      )
      context.assign(child, entry('Child', { Parent: one, Dest: dest(1) }))
      context.assign(
        two,
        entry('Two', { Parent: root, Prev: one, A: { S: 'GoTo', D: dest(2) as never } }),
      )
      context.assign(
        root,
        context.obj({ Type: 'Outlines', First: one, Last: two, Count: 2 } as never),
      )
      doc.catalog.set(PDFName.of('Outlines'), root)
    })

  type Shown = { title: string; bold?: boolean; items: Shown[] }
  /** The outline as PDF.js lists it (every viewer walks the same links) */
  const listed = async (bytes: Uint8Array): Promise<unknown[]> => {
    const task = getDocument({ data: bytes.slice() })
    const shape = (items: Shown[]): unknown[] =>
      items.map((i) => (i.items.length > 0 ? [i.title, shape(i.items)] : i.title))
    const outline = ((await (await task.promise).getOutline()) ?? []) as unknown as Shown[]
    await task.destroy()
    return shape(outline)
  }
  const countOf = async (bytes: Uint8Array) => {
    const root = (await load(bytes)).catalog.lookup(PDFName.of('Outlines'), PDFDict)
    return root.lookup(PDFName.of('Count'), PDFNumber).asNumber()
  }

  it('makes an outline in a file without one', async () => {
    const { bytes } = await save(await blankPdf(3), {
      bookmarks: {
        add: [
          { title: 'Important', pageIndex: 2, top: 310.123 },
          { title: '  시험 범위 ', pageIndex: 0 },
        ],
      },
    })
    expect(await listed(bytes)).toEqual(['Important', '시험 범위'])
    expect(readBookmarks(await load(bytes))).toEqual([
      { index: 0, title: 'Important', pageIndex: 2, top: 310.12, path: [0] },
      { index: 1, title: '시험 범위', pageIndex: 0, top: null, path: [1] },
    ])
    expect(await countOf(bytes)).toBe(2)
  })

  it('stands after the contents, whose entries stay as they were', async () => {
    const before = await withContents()
    const { bytes } = await save(before, { bookmarks: { add: [{ title: 'Mark', pageIndex: 1 }] } })
    expect(await listed(bytes)).toEqual([['One', ['Child']], 'Two', 'Mark'])
    expect(await countOf(bytes)).toBe(3)
    const entries = async (file: Uint8Array) => {
      const doc = await load(file)
      const root = doc.catalog.lookup(PDFName.of('Outlines'), PDFDict)
      const one = root.lookup(PDFName.of('First'), PDFDict)
      const two = one.lookup(PDFName.of('Next'), PDFDict)
      const child = one.lookup(PDFName.of('First'), PDFDict)
      const next = PDFName.of('Next')
      two.delete(next)
      return [one, two, child].map(String)
    }
    expect(await entries(bytes)).toEqual(await entries(before))
  })

  it('is renamed and taken away by its place and title; others are never touched', async () => {
    let bytes = (
      await save(await withContents(), {
        bookmarks: {
          add: ['A', 'B', 'C'].map((title, i) => ({ title, pageIndex: i })),
        },
      })
    ).bytes
    bytes = (
      await save(bytes, {
        bookmarks: {
          remove: [
            { index: 0, title: 'A' },
            // read before somebody else renamed it: left alone
            { index: 2, title: 'Not C' },
          ],
          rename: [{ index: 1, title: 'B', to: 'Second' }],
          add: [{ title: 'D', pageIndex: 0 }],
        },
      })
    ).bytes
    expect(await listed(bytes)).toEqual([['One', ['Child']], 'Two', 'Second', 'C', 'D'])
    expect(await countOf(bytes)).toBe(5)
    const all = readBookmarks(await load(bytes)).map(({ index, title }) => ({ index, title }))
    bytes = (await save(bytes, { bookmarks: { remove: all } })).bytes
    expect(await listed(bytes)).toEqual([['One', ['Child']], 'Two'])
    expect(await countOf(bytes)).toBe(2)
  })

  it('goes with its page, and leads to the right one after a page is added and moved', async () => {
    const { bytes } = await save(await blankPdf(3), {
      blankPages: [{ pageIndex: 3, width: 200, height: 200 }],
      deletedPages: [1],
      pageOrder: [3, 2, 0],
      bookmarks: {
        add: [
          { title: 'Gone', pageIndex: 1 },
          { title: 'New page', pageIndex: 3 },
          { title: 'Third', pageIndex: 2 },
        ],
      },
    })
    expect(readBookmarks(await load(bytes)).map((b) => [b.title, b.pageIndex])).toEqual([
      ['New page', 0],
      ['Third', 1],
    ])
  })

  it('stays a bookmark when the PC writes the contents anew without knowing which it is', async () => {
    const first = await save(await withContents(), {
      bookmarks: {
        add: [
          { title: 'Mark', pageIndex: 1 },
          { title: 'Other', pageIndex: 2 },
        ],
      },
    })
    const { bytes } = await save(first.bytes, {
      outline: [
        { title: 'Mark', pageIndex: 1 },
        { title: 'One', pageIndex: 0, children: [{ title: 'Mark', pageIndex: 0 }] },
        { title: 'Renamed', pageIndex: 2 },
      ],
    })
    expect(readBookmarks(await load(bytes))).toMatchObject([
      { title: 'Mark', pageIndex: 1, path: [0] },
    ])
  })

  it('is known again when the whole contents are written anew', async () => {
    const { bytes } = await save(await withContents(), {
      outline: [
        { title: 'Chapter', pageIndex: 0, children: [{ title: 'Part', pageIndex: 1 }] },
        { title: 'Mark', pageIndex: 2, bookmark: true },
      ],
    })
    expect(await listed(bytes)).toEqual([['Chapter', ['Part']], 'Mark'])
    expect(readBookmarks(await load(bytes))).toMatchObject([{ title: 'Mark', pageIndex: 2 }])
  })
})

describe('recordings', () => {
  const sound = (seed: number, size = 4000) =>
    Uint8Array.from({ length: size }, (_, i) => (i * 31 + seed * 17 + ((i * i) >> 3)) & 0xff)
  const recording = (id: string, over: Partial<RecordingInput> = {}): RecordingInput => ({
    id,
    name: `Lecture ${id}`,
    createdMs: Date.UTC(2026, 11, 25, 1, 2, 3),
    durationMs: 61_500,
    fileName: 'recording.m4a',
    mime: 'audio/mp4',
    bytes: sound(id.length),
    ...over,
  })

  it('keeps the sound as attached files and lists what is known of them', async () => {
    const { bytes } = await save(await blankPdf(), {
      recordings: { add: [recording('a'), recording('bb', { name: '두 번째' })] },
    })
    const doc = await load(bytes)
    expect(readRecordings(doc)).toEqual([
      {
        id: 'a',
        label: 'recording.m4a',
        name: 'Lecture a',
        createdMs: Date.UTC(2026, 11, 25, 1, 2, 3),
        durationMs: 61_500,
        mime: 'audio/mp4',
        size: 4000,
      },
      expect.objectContaining({ id: 'bb', label: 'recording 2.m4a', name: '두 번째' }),
    ])
    expect(readRecordingSound(doc, 'bb')).toEqual(sound(2))
    expect(readRecordingSound(doc, 'c')).toBeNull()
    expect(attachmentLabels(doc)).toEqual(['recording 2.m4a', 'recording.m4a'])
    expect([...recordingLabels(doc)]).toEqual(['recording.m4a', 'recording 2.m4a'])
  })

  it('is renamed, kept once and taken out with its sound; other attachments stay', async () => {
    const attach = { name: 'notes.txt', bytesBase64: Buffer.from('hello').toString('base64') }
    let { bytes } = await save(await blankPdf(), {
      attachments: { add: [attach] },
      recordings: { add: [recording('a'), recording('bb')] },
    })
    bytes = (
      await save(bytes, {
        recordings: {
          remove: ['a'],
          rename: [
            { id: 'bb', name: 'New name' },
            { id: 'nobody', name: '?' },
          ],
          // the save was repeated after it went through
          add: [recording('bb', { name: 'Again' })],
        },
      })
    ).bytes
    const doc = await load(bytes)
    expect(readRecordings(doc).map((r) => [r.id, r.name])).toEqual([['bb', 'New name']])
    expect(attachmentLabels(doc)).toEqual(['notes.txt', 'recording 2.m4a'])
    expect(hasBytes(bytes, sound(1))).toBe(false)
    expect(hasBytes(bytes, sound(2))).toBe(true)
    bytes = (await save(bytes, { recordings: { remove: ['bb'] } })).bytes
    const last = await load(bytes)
    expect(readRecordings(last)).toEqual([])
    expect(last.catalog.get(PDFName.of('GenOfficeRecordings'))).toBeUndefined()
    expect(attachmentLabels(last)).toEqual(['notes.txt'])
  })

  it('goes altogether when its file is taken out among the attachments', async () => {
    const { bytes } = await save(await blankPdf(), {
      recordings: { add: [recording('a'), recording('bb')] },
    })
    const out = await save(bytes, { attachments: { remove: ['recording.m4a'] } })
    const doc = await load(out.bytes)
    expect(readRecordings(doc).map((r) => r.id)).toEqual(['bb'])
    expect(attachmentLabels(doc)).toEqual(['recording 2.m4a'])
    expect(hasBytes(out.bytes, sound(1))).toBe(false)
    expect(readRecordingSound(doc, 'bb')).toEqual(sound(2))
  })

  it('is left out of a copy without annotations, and the bookmarks with it', async () => {
    const { bytes } = await save(await blankPdf(), {
      drawings: [picture()],
      recordings: { add: [recording('a')] },
      bookmarks: { add: [{ title: 'Mine', pageIndex: 0 }] },
    })
    const clean = await withoutRecordingsAndBookmarks((await stripCommentAnnotsBytes(bytes)).bytes)
    const doc = await load(clean)
    expect([readRecordings(doc), readBookmarks(doc), attachmentLabels(doc)]).toEqual([[], [], []])
    expect(hasBytes(clean, sound(1))).toBe(false)
    // the title as the file writes it: UTF-16 in hex
    const title = new TextEncoder().encode('004D0069006E0065')
    expect([hasBytes(bytes, title), hasBytes(clean, title)]).toEqual([true, false])
    expect((await annotsOn(clean)).pictures).toBeUndefined()
    // a document without them comes back as it was
    const plain = await blankPdf()
    expect(await withoutRecordingsAndBookmarks(plain)).toBe(plain)
  })

  it('does not stop the save of a file whose attachment tree cannot be edited', async () => {
    const tree = await blankPdf(1, (doc) => {
      const { context } = doc
      const kid = context.register(context.obj({ Names: [], Limits: [] }))
      const embedded = context.obj({ Kids: [kid] })
      doc.catalog.set(PDFName.of('Names'), context.obj({ EmbeddedFiles: embedded }))
    })
    const { bytes } = await save(tree, { recordings: { add: [recording('a')] } })
    expect(readRecordingSound(await load(bytes), 'a')).toEqual(sound(1))
    const out = await save(bytes, { recordings: { remove: ['a'] } })
    expect(hasBytes(out.bytes, sound(1))).toBe(false)
  })

  it('is encrypted with the document, and comes back with the password', async () => {
    const { bytes } = await save(await blankPdf(), {
      recordings: { add: [recording('a')] },
      drawings: [picture()],
      bookmarks: { add: [{ title: 'Secret place', pageIndex: 0 }] },
      encryption: {
        userPassword: 'pw',
        ownerPassword: 'pw',
        permissions: { printing: true, modifying: true, annotating: true, copying: true },
      },
      protectionDirty: true,
    })
    expect(hasBytes(bytes, sound(1))).toBe(false)
    const plain = await decryptDocument(bytes, 'pw')
    const doc = await load(plain.bytes)
    expect(readRecordingSound(doc, 'a')).toEqual(sound(1))
    expect(readRecordings(doc)[0]!.name).toBe('Lecture a')
    expect(readBookmarks(doc)[0]!.title).toBe('Secret place')
    // and once more over the protected file, as the phone saves it
    const { objNum, rect } = (await annotsOn(plain.bytes)).pictures![0]!
    const again = await save(bytes, {
      protectionDirty: false,
      decryption: { userPassword: 'pw' },
      pictureMoves: [{ pageIndex: 0, objNum, rect, box: [10, 10, 90, 50], angle: 0 }],
      recordings: { rename: [{ id: 'a', name: 'Renamed' }] },
    })
    expect(again.skippedPictureMoves).toBeUndefined()
    const reopened = await decryptDocument(again.bytes, 'pw')
    expect(readRecordings(await load(reopened.bytes))[0]!.name).toBe('Renamed')
    expect((await annotsOn(reopened.bytes)).pictures![0]!.box).toEqual([10, 10, 90, 50])
    // as an editor asks for them
    const password = { password: 'pw' }
    const parts = await readStudyParts(again.bytes, password)
    expect(parts.bookmarks).toMatchObject([{ index: 0, title: 'Secret place', pageIndex: 0 }])
    expect(parts.recordings).toMatchObject([{ id: 'a', name: 'Renamed', size: sound(1).length }])
    expect(await readSoundOf(again.bytes, 'a', password)).toEqual(sound(1))
    expect(await readSoundOf(again.bytes, 'b', password)).toBeNull()
    const at = (await annotsOn(reopened.bytes)).pictures![0]!.objNum
    expect(await readPictureOf(again.bytes, 0, at, password)).toMatchObject({ width: 80 })
    expect(await readPictureOf(again.bytes, 0, 1, password)).toBeNull()
  })

  it('reads nothing from a file it cannot open', async () => {
    const locked = await save(await blankPdf(), {
      recordings: { add: [recording('a')] },
      encryption: {
        userPassword: 'pw',
        ownerPassword: 'pw',
        permissions: { printing: true, modifying: true, annotating: true, copying: true },
      },
      protectionDirty: true,
    })
    const nothing = { bookmarks: [], recordings: [] }
    expect(await readStudyParts(locked.bytes)).toEqual(nothing)
    expect(await readSoundOf(locked.bytes, 'a')).toBeNull()
    expect(await readStudyParts(Uint8Array.of(1, 2, 3))).toEqual(nothing)
    expect(await readStudyParts(await blankPdf())).toEqual(nothing)
    expect(await readPictureOf(Uint8Array.of(1, 2, 3), 0, 1)).toBeNull()
  })
})

describe('note pages', () => {
  const contentOf = async (paper: NotePaper, paperStyle?: NotePaperStyle) => {
    const { bytes } = await save(await blankPdf(), {
      blankPages: [{ pageIndex: 1, width: 595, height: 842, paper, paperStyle }],
    })
    const doc = await load(bytes)
    const page = doc.getPages()[1]!
    const contents = page.node.Contents()
    const streams =
      contents instanceof PDFArray
        ? contents.asArray().map((r) => doc.context.lookup(r))
        : contents
          ? [contents]
          : []
    return streams
      .map((s) => Buffer.from(decodePDFRawStream(s as PDFRawStream).decode()).toString('latin1'))
      .join('\n')
  }
  const strokes = (ops: string) => (ops.match(/ l$/gm) ?? []).length

  it.each(['dots', 'cornell', 'staff', 'checklist', 'week'] as const)('draws %s', async (paper) => {
    const ops = await contentOf(paper)
    expect(strokes(ops)).toBeGreaterThan(20)
    expect(ops).not.toMatch(/NaN|Infinity|e-\d/)
    // nothing reaches out of the page
    for (const [, x, y] of ops.matchAll(/(-?[\d.]+) (-?[\d.]+) [ml]\b/g)) {
      expect(Number(x)).toBeGreaterThanOrEqual(0)
      expect(Number(x)).toBeLessThanOrEqual(595)
      expect(Number(y)).toBeGreaterThanOrEqual(0)
      expect(Number(y)).toBeLessThanOrEqual(842)
    }
  })

  it('draws closer and wider lines, and cream paper under them', async () => {
    const [narrow, medium, wide] = [
      await contentOf('lined', { spacing: 'narrow' }),
      await contentOf('lined'),
      await contentOf('lined', { spacing: 'wide' }),
    ]
    expect(strokes(narrow)).toBeGreaterThan(strokes(medium))
    expect(strokes(medium)).toBeGreaterThan(strokes(wide))
    expect(medium).not.toContain(' re f')
    expect(await contentOf('blank', { tone: 'cream' })).toContain('0 0 595 842 re f')
    expect(await contentOf('lined', { tone: 'cream' })).toContain('0 0 595 842 re f')
    expect(await contentOf('blank')).toBe('')
  })

  it('has staves of five lines', async () => {
    const lines = strokes(await contentOf('staff'))
    expect(lines % 5).toBe(0)
  })
})

describe('whether a request changes the file', () => {
  const place = { pageIndex: 0, objNum: 1, rect: [0, 0, 1, 1] as Box, box: [0, 0, 1, 1] as Box }

  it('counts the new edits, and not their empty forms', () => {
    const yes: Partial<SavePdfRequest>[] = [
      { pictureMoves: [{ ...place, angle: 0 }] },
      { bookmarks: { add: [{ title: 'a', pageIndex: 0 }] } },
      { bookmarks: { remove: [{ index: 0, title: 'a' }] } },
      { recordings: { rename: [{ id: 'a', name: 'b' }] } },
      { outline: [] },
    ]
    for (const over of yes)
      expect(saveRequestHasEdits(request(over)), JSON.stringify(over)).toBe(true)
    const no: Partial<SavePdfRequest>[] = [
      { pictureMoves: [] },
      { bookmarks: {} },
      { bookmarks: { add: [], remove: [], rename: [] } },
      { recordings: { add: [] } },
    ]
    for (const over of no)
      expect(saveRequestHasEdits(request(over)), JSON.stringify(over)).toBe(false)
  })
})
