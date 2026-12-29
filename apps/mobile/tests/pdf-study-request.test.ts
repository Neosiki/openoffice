// From the pending edits to the file and back: pictures, tape, bookmarks, contents and recordings
// go through the phone's save request and the save code, and are read again.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { PDFDict, PDFDocument, PDFHexString, PDFName } from 'pdf-lib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readBookmarks } from '../../pdf/src/main/bookmarks'
import { readEditableAnnots } from '../../pdf/src/main/read-editable-annots'
import { readRecordings } from '../../pdf/src/main/recordings'
import { runEditOps, type Op } from '../../pdf/src/renderer/edit-ops'
import { savedAnnotsInUse, type EditSnapshot } from '../../pdf/src/renderer/edit-state'
import type { DrawingInput, OutlineEntryInput } from '../../pdf/src/shared/ipc'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import { emptyEditSnapshot, snapshotHasEdits } from '../src/renderer/editors/pdf/edit/editStore'
import { buildSavePdfRequest } from '../src/renderer/editors/pdf/edit/saveRequest'
import type { PdfRequestExtras } from '../src/renderer/editors/pdf/edit/types'
import {
  bookmarksNow,
  contentsWithout,
  renameBookmarkOp,
  toggleBookmarkOps,
} from '../src/renderer/editors/pdf/view/bookmarks'

// one white pixel
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='

let next = 0
const run = (state: EditSnapshot, ...ops: Op[]): EditSnapshot => {
  const { state: out, plan } = runEditOps(
    state,
    ops,
    {
      readOnly: false,
      pageCount: 3,
      deleted: state.deleted,
      claimedImages: new Set(),
      savedAnnotsInUse: savedAnnotsInUse(state),
    },
    () => `n${next++}`,
  )
  expect(plan.failures).toEqual([])
  return out
}

const pages = Array.from({ length: 3 }, () => ({ width: 300, height: 400 }))
const model = { pages, encrypted: false, password: null } as unknown as Parameters<
  typeof buildSavePdfRequest
>[1]
const requestOf = (edits: EditSnapshot, extras?: PdfRequestExtras) =>
  buildSavePdfRequest(edits, model, extras)

async function blank(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (const _ of pages) doc.addPage([300, 400])
  return doc.save({ useObjectStreams: false })
}

// the phone's engine as its worker runs it, PDFium read from the package
const mobileRequire = createRequire(join(resolve(__dirname, '..'), 'package.json'))
const engine = createInThreadPdfEngine()
beforeAll(() =>
  setEngineAssetLoader(async (asset) => {
    if (asset !== 'pdfium.wasm') throw new Error(`not needed here: ${asset}`)
    return new Uint8Array(readFileSync(mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')))
  }),
)
afterAll(() => setEngineAssetLoader(null))
const saved = async (bytes: Uint8Array, edits: EditSnapshot, extras?: PdfRequestExtras) =>
  (await engine.saveBytes(bytes, requestOf(edits, extras))).bytes
const load = (bytes: Uint8Array) => PDFDocument.load(bytes, { updateMetadata: false })

/** The entries of the file from top to bottom, and whether each leads somewhere. */
async function titles(bytes: Uint8Array): Promise<[string, boolean][]> {
  const doc = await load(bytes)
  const out: [string, boolean][] = []
  const walk = (list: PDFDict | undefined) => {
    let item = list?.lookupMaybe(PDFName.of('First'), PDFDict)
    while (item) {
      const title = item.lookup(PDFName.of('Title'), PDFHexString).decodeText()
      out.push([title, item.has(PDFName.of('Dest'))])
      walk(item)
      item = item.lookupMaybe(PDFName.of('Next'), PDFDict)
    }
  }
  walk(doc.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict))
  return out
}

const picture: DrawingInput = {
  kind: 'picture',
  pageIndex: 0,
  image: PNG,
  format: 'png',
  box: [10, 10, 90, 50],
  angle: 0,
}
const tape: DrawingInput = {
  kind: 'tape',
  pageIndex: 0,
  color: [1, 1, 0],
  rect: [10, 100, 90, 120],
}
const line: DrawingInput = {
  kind: 'line',
  pageIndex: 0,
  color: [0, 0, 0],
  width: 1,
  from: [0, 0],
  to: [9, 9],
}

describe('a request without the new edits', () => {
  it('has none of their fields, so the file comes out as it always did', () => {
    const request = requestOf(run(emptyEditSnapshot(), { op: 'addDrawing', drawing: line }))
    for (const key of ['pictureMoves', 'bookmarks', 'outline', 'recordings'])
      expect(key in request, key).toBe(false)
    expect(request.drawings).toEqual([line])
  })
})

describe('pictures and tape', () => {
  it('lie under and over what is written, whatever came first', () => {
    const edits = run(
      emptyEditSnapshot(),
      ...[tape, line, picture].map((drawing): Op => ({ op: 'addDrawing', drawing })),
    )
    expect(requestOf(edits).drawings.map((d) => d.kind)).toEqual(['picture', 'line', 'tape'])
  })

  it('come back from the file, are placed anew, cropped and deleted', async () => {
    let bytes = await saved(
      await blank(),
      run(
        emptyEditSnapshot(),
        { op: 'addDrawing', drawing: tape },
        { op: 'addDrawing', drawing: picture },
      ),
    )
    const read = async () => (await readEditableAnnots(bytes, [0]))[0]!
    const first = await read()
    expect(first.annots[0]).toMatchObject({ tape: true })
    const annot = () => {
      const { pageIndex, objNum, type, rect } = first.pictures![0]!
      return { pageIndex, objNum, type, rect }
    }
    const placed = run(emptyEditSnapshot(), {
      op: 'placeSavedPicture',
      annot: annot(),
      box: [100, 200, 180, 240],
      angle: 45,
    })
    expect(snapshotHasEdits(placed)).toBe(true)
    bytes = await saved(bytes, placed)
    const second = (await read()).pictures![0]!
    expect(second).toMatchObject({ box: [100, 200, 180, 240], angle: 45 })
    const { pageIndex, objNum, type, rect } = second
    bytes = await saved(
      bytes,
      run(emptyEditSnapshot(), {
        op: 'rewriteSavedAnnot',
        annot: { pageIndex, objNum, type, rect },
        drawings: [{ ...picture, box: [100, 200, 140, 240] }],
      }),
    )
    const cropped = (await read()).pictures!
    expect(cropped).toHaveLength(1)
    expect(cropped[0]!.box).toEqual([100, 200, 140, 240])
  })
})

describe('bookmarks', () => {
  it('are toggled with the page, renamed, and saved beside the contents', async () => {
    let edits = run(
      emptyEditSnapshot(),
      ...toggleBookmarkOps([], 2, 'Page 3'),
      ...toggleBookmarkOps([], 0, 'Page 1'),
    )
    expect(snapshotHasEdits(edits)).toBe(true)
    const bytes = await saved(await blank(), edits)
    const marks = readBookmarks(await load(bytes))
    expect(marks.map((b) => [b.title, b.pageIndex])).toEqual([
      ['Page 3', 2],
      ['Page 1', 0],
    ])
    // on another day: one goes, one gets a name, one is new
    edits = emptyEditSnapshot()
    const now = () => bookmarksNow(edits, marks)
    edits = run(edits, ...toggleBookmarkOps(now(), 2, 'unused'))
    edits = run(edits, renameBookmarkOp(now()[0]!, 'Exam'))
    edits = run(edits, ...toggleBookmarkOps(now(), 1, 'Page 2'))
    expect(now().map((b) => [b.title, b.pageIndex])).toEqual([
      ['Exam', 0],
      ['Page 2', 1],
    ])
    const again = readBookmarks(await load(await saved(bytes, edits)))
    expect(again.map((b) => [b.title, b.pageIndex])).toEqual([
      ['Exam', 0],
      ['Page 2', 1],
    ])
    // put on and taken off again: nothing to save
    const off = run(emptyEditSnapshot(), ...toggleBookmarkOps([], 1, 'x'))
    expect(snapshotHasEdits(run(off, ...toggleBookmarkOps(bookmarksNow(off, []), 1, 'x')))).toBe(
      false,
    )
  })

  it('stay when the contents are written anew', async () => {
    const bytes = await saved(
      await blank(),
      run(emptyEditSnapshot(), ...toggleBookmarkOps([], 2, 'Page 3')),
    )
    const savedBookmarks = readBookmarks(await load(bytes))
    const edits = run(
      emptyEditSnapshot(),
      { op: 'setOutline', outline: [{ title: 'Chapter', pageIndex: 0 }] },
      ...toggleBookmarkOps(savedBookmarks.length ? [] : [], 1, 'Page 2'),
    )
    const out = await saved(bytes, edits, { savedBookmarks })
    expect(readBookmarks(await load(out)).map((b) => [b.title, b.path])).toEqual([
      ['Page 3', [1]],
      ['Page 2', [2]],
    ])
  })

  it('stay beside the contents when pages go, and so do the entries under a page that goes', async () => {
    const bytes = await saved(
      await blank(),
      run(
        emptyEditSnapshot(),
        ...toggleBookmarkOps([], 0, 'Page 1'),
        ...toggleBookmarkOps([], 2, 'Page 3'),
      ),
    )
    const savedBookmarks = readBookmarks(await load(bytes))
    expect(savedBookmarks).toHaveLength(2)
    const entry = (title: string, pageIndex: number, ...children: OutlineEntryInput[]) => ({
      title,
      pageIndex,
      children,
    })
    const nowhere = { title: 'Lost', pageIndex: 0, nowhere: true as const }
    const outline = [
      // two steps down, both above on pages that go
      entry('A', 0, entry('A.1', 1, entry('A.1.a', 2), nowhere)),
      // one after the other
      entry('B', 0),
      entry('C', 1, entry('C.1', 2)),
      entry('D', 2),
    ]
    const edits = run(
      emptyEditSnapshot(),
      { op: 'setOutline', outline },
      { op: 'deletePage', pageIndex: 0 },
      { op: 'deletePage', pageIndex: 1 },
    )
    const request = requestOf(edits, { savedBookmarks })
    const shape = (list: readonly OutlineEntryInput[] = []): unknown[] =>
      list.map((e) => (e.children?.length ? [e.title, shape(e.children)] : e.title))
    expect(shape(request.outline)).toEqual(['A.1.a', 'Lost', 'C.1', 'D', 'Page 3'])
    // what is on the screen is what it was: Undo brings the pages back
    expect(shape(edits.outline!)).toEqual([
      ['A', [['A.1', ['A.1.a', 'Lost']]]],
      'B',
      ['C', ['C.1']],
      'D',
    ])
    const out = await saved(bytes, edits, { savedBookmarks })
    expect(readBookmarks(await load(out)).map((b) => [b.title, b.pageIndex])).toEqual([
      ['Page 3', 0],
    ])
    expect(await titles(out)).toEqual([
      ['A.1.a', true],
      ['Lost', false],
      ['C.1', true],
      ['D', true],
      ['Page 3', true],
    ])
  })

  it('and the contents are gone when all their pages are', async () => {
    const edits = run(
      emptyEditSnapshot(),
      { op: 'setOutline', outline: [{ title: 'A', pageIndex: 0 }] },
      { op: 'deletePage', pageIndex: 0 },
    )
    expect(requestOf(edits).outline).toEqual([])
    const first = await saved(
      await blank(),
      run(emptyEditSnapshot(), { op: 'setOutline', outline: [{ title: 'Old', pageIndex: 0 }] }),
    )
    expect(await titles(first)).toEqual([['Old', true]])
    expect(await titles(await saved(first, edits))).toEqual([])
  })

  it('are left out of the table of contents by their place and title', () => {
    const entry = (title: string, ...items: { title: string; items: never[] }[]) => ({
      title,
      items: items as { title: string; items: never[] }[],
    })
    const contents = [
      entry('One', entry('In') as never, entry('Mark') as never),
      entry('Mark'),
      entry('Two'),
    ]
    const shown = contentsWithout(contents as never[], [
      { path: [0, 1], title: 'Mark' },
      { path: [1], title: 'Mark' },
      // the outline is not what it was when the bookmarks were read
      { path: [2], title: 'Gone' },
    ]) as unknown as typeof contents
    expect(shown.map((e) => [e.title, e.items.map((i) => i.title)])).toEqual([
      ['One', ['In']],
      ['Two', []],
    ])
  })
})

describe('recordings', () => {
  it('are kept with the ink written meanwhile', async () => {
    const recording = {
      id: 'r1',
      name: 'Lecture',
      createdMs: Date.UTC(2026, 11, 25),
      durationMs: 9000,
      fileName: 'recording.opus',
      mime: 'audio/ogg',
      bytes: new Uint8Array(500).fill(7),
    }
    const ink: DrawingInput = {
      kind: 'ink',
      pageIndex: 0,
      color: [0, 0, 0],
      width: 2,
      tool: 'ballpoint',
      paths: [[10, 10, 50, 50]],
      recording: 'r1',
      times: [4200],
    }
    const edits = run(
      emptyEditSnapshot(),
      { op: 'addDrawing', drawing: ink },
      { op: 'addRecording', recording },
    )
    const bytes = await saved(await blank(), edits)
    expect(readRecordings(await load(bytes))).toMatchObject([{ id: 'r1', durationMs: 9000 }])
    expect((await readEditableAnnots(bytes, [0]))[0]!.annots[0]).toMatchObject({
      recording: 'r1',
      times: [4200],
    })
  })
})
