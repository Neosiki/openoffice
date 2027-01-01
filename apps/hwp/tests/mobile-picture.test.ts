/** A picture put in at the caret on a phone (studio-plugin/mobile-picture.mjs), on the real engine. */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { insertMobilePicture } from '../studio-plugin/mobile-picture.mjs'
import { bridgeOf } from './table-editor'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

/** A 1×1 PNG; the size it is said to have is the test's. */
const PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
)
const photo = (widthPx: number, heightPx: number, extension = 'png') => ({
  bytes: PNG,
  extension,
  widthPx,
  heightPx,
})

/** Answers the studio's bridge hands on as the engine's text. */
const AS_TEXT =
  /^(pasteHtml|pasteHtmlInCellByPath|pasteInternalInCellByPath|splitParagraph|mergeParagraph|copySelection)$/

type Place = Record<string, unknown>

/** The studio's editor as far as the command uses it, with the caret at `pos`. */
function editor(doc: HwpDocument, pos: Place, mode: Record<string, boolean> = {}) {
  const parsed = bridgeOf(doc)
  const raw = doc as unknown as Record<string, (...args: unknown[]) => unknown>
  const wasm = new Proxy(parsed, {
    get: (bridge, name: string) => {
      if (AS_TEXT.test(name)) return raw[name].bind(doc)
      if (name === 'copyControl') {
        return (sec: number, para: number, ci: number, path = '') =>
          doc.copyControl(sec, para, path, ci)
      }
      return bridge[name]
    },
  })
  const undo: number[] = []
  const state = { pos }
  const ih = {
    isFormMode: () => mode.form === true,
    cursor: {
      getPosition: () => state.pos,
      getRect: () => null,
      isInHeaderFooter: () => mode.header === true,
      isInFootnote: () => mode.footnote === true,
    },
    executeOperation(desc: { operation(bridge: unknown): Place | null }) {
      const before = doc.saveSnapshot()
      const next = desc.operation(wasm)
      if (next === null) return
      undo.push(before)
      state.pos = next
    },
    focus: vi.fn(),
  }
  return {
    state,
    undo,
    put: (request: unknown) => insertMobilePicture({ getInputHandler: () => ih }, request),
  }
}

function blank(text = ''): HwpDocument {
  const doc = HwpDocument.createEmpty()
  doc.createBlankDocument()
  if (text) doc.insertText(0, 0, 0, text)
  return doc
}

interface Laid {
  type: string
  x: number
  y: number
  w: number
  h: number
  cellIdx?: number
}
const pictures = (doc: HwpDocument): Laid[] =>
  Array.from(
    { length: doc.pageCount() },
    (_, page) => (JSON.parse(doc.getPageControlLayout(page)) as { controls: Laid[] }).controls,
  )
    .flat()
    .filter((control) => control.type === 'image')
const textOf = (doc: HwpDocument) =>
  Array.from({ length: doc.getParagraphCount(0) }, (_, para) =>
    doc.getTextRange(0, para, 0, doc.getParagraphLength(0, para)),
  ).join('')

const body = (charOffset: number) => ({ sectionIndex: 0, paragraphIndex: 0, charOffset })

describe('a picture put in on a phone', () => {
  it('stands in the text at the caret, as one undo step', () => {
    const doc = blank('가나다')
    const { put, undo } = editor(doc, body(2))
    expect(put(photo(96, 72))).toEqual({ ok: true })
    const [picture, ...more] = pictures(doc)
    expect(more).toHaveLength(0)
    // not the paper's corner, where the engine puts a new one
    expect(picture.x).toBeGreaterThan(100)
    expect(picture.y).toBeGreaterThan(100)
    expect([Math.round(picture.w), Math.round(picture.h)]).toEqual([96, 72])
    expect(textOf(doc)).toBe('가나다')
    expect(undo).toHaveLength(1)
    doc.restoreSnapshot(undo[0])
    expect(pictures(doc)).toHaveLength(0)
  })

  it('goes after the last one when two are put in', () => {
    const doc = blank('가나다')
    const { put } = editor(doc, body(3))
    put(photo(96, 72))
    expect(put(photo(40, 40))).toEqual({ ok: true })
    const sizes = pictures(doc)
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map(({ w }) => Math.round(w))
    expect(sizes).toEqual([96, 40])
  })

  it('is made to fit: a photo the text’s width, a tall screenshot half its height', () => {
    const wide = blank()
    editor(wide, body(0)).put(photo(4032, 3024))
    const [landscape] = pictures(wide)
    const page = JSON.parse(wide.getPageDef(0)) as Record<string, number>
    const textWidth = (page.width - page.marginLeft - page.marginRight) / 75
    expect(landscape.w).toBeGreaterThan(textWidth * 0.95)
    expect(landscape.w).toBeLessThanOrEqual(textWidth)
    expect(landscape.w / landscape.h).toBeCloseTo(4 / 3, 1)

    const tall = blank()
    editor(tall, body(0)).put(photo(1080, 2400))
    const [screenshot] = pictures(tall)
    expect(screenshot.h).toBeLessThan(page.height / 75 / 2)
    expect(screenshot.h / screenshot.w).toBeCloseTo(2400 / 1080, 1)
    expect(tall.pageCount()).toBe(1)
  })

  it('goes into the cell the caret is in, no wider than it', () => {
    const doc = blank()
    const table = JSON.parse(doc.createTable(0, 0, 0, 2, 3)) as Record<string, number>
    const step = { controlIndex: table.controlIdx, cellIndex: 1, cellParaIndex: 0 }
    const caret = {
      sectionIndex: 0,
      paragraphIndex: 0,
      parentParaIndex: table.paraIdx,
      charOffset: 0,
      ...step,
      cellPath: [step],
    }
    const { put, state } = editor(doc, caret)
    expect(put(photo(4032, 3024))).toEqual({ ok: true })
    const [picture] = pictures(doc)
    expect(picture.cellIdx).toBe(1)
    const cell = JSON.parse(doc.getCellProperties(0, table.paraIdx, table.controlIdx, 1)) as {
      width: number
    }
    expect(picture.w).toBeLessThanOrEqual(cell.width / 75)
    expect(state.pos.cellPath).toHaveLength(1)
    // the caret is after it
    expect(put(photo(20, 20))).toEqual({ ok: true })
    const [first, second] = pictures(doc).sort((a, b) => b.w - a.w)
    expect(second.cellIdx).toBe(1)
    expect(second.y > first.y || second.x > first.x).toBe(true)
  })

  it.each([
    ['a form', { form: true }, photo(10, 10)],
    ['a header', { header: true }, photo(10, 10)],
    ['a note', { footnote: true }, photo(10, 10)],
    ['a kind the document does not take', {}, photo(10, 10, 'webp')],
    ['a picture without a size', {}, photo(0, 10)],
  ])('is refused in %s, and the document stays as it was', (_, mode, request) => {
    const doc = blank('가나다')
    const { put, undo } = editor(doc, body(1), mode)
    expect(put(request)).toEqual({ ok: false })
    expect(pictures(doc)).toHaveLength(0)
    expect(textOf(doc)).toBe('가나다')
    expect(undo).toHaveLength(0)
  })
})
