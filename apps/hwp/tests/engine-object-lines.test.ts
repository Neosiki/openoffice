/**
 * Where a line ends that has a table, a picture or an equation treated as a character in it, and
 * where a line stands that a floating table of its paragraph pushes down.
 *
 * Both documents were made in Hangul Office 2024 on 2026-12-27, so the lines the files store are
 * what Hangul does. fixtures/object-lines.hwp holds one paragraph to a question: text around one or
 * more tables, and words stuck to a table or an equation, once in paragraphs that break between
 * words and once in paragraphs that break between letters. fixtures/float-lines.hwp holds one case to
 * a page: a floating table with text or another table in the same paragraph, two of them one after
 * the other, the same at the end of a page, and a title over a table that has no room below it.
 * float-lines.json is the page Hangul's status bar gave for each paragraph.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name))

interface Line {
  textStart: number
  vpos: number
  lineHeight: number
}

const linesOf = (doc: HwpDocument, para: number): Line[] =>
  JSON.parse(doc.getParagraphLineSegs(0, para))

/** An edit that writes nothing: the lines of the paragraph are broken anew all the same. */
const breakAnew = (doc: HwpDocument, para: number) => doc.insertText(0, para, 0, '')

describe('a paragraph with objects treated as characters', () => {
  it('has its lines end where Hangul ends them', () => {
    const doc = new HwpDocument(fixture('object-lines.hwp'))
    const starts = (para: number) => linesOf(doc, para).map(({ textStart }) => textStart)
    const count = doc.getParagraphCount(0)
    expect(count).toBeGreaterThan(50)
    for (let para = 0; para < count; para += 1) {
      const text = `${para}: ${doc.getTextRange(0, para, 0, 60)}`
      const hangul = starts(para)
      breakAnew(doc, para)
      expect(starts(para), text).toEqual(hangul)
    }
  })
})

describe('a paragraph with a floating table', () => {
  const PAGES: number[] = JSON.parse(String(fixture('float-lines.json')))

  /** The table treated as a character in a paragraph: how far down each of its pages it is drawn. */
  function inlineTable(doc: HwpDocument, para: number) {
    for (let ci = 0; ci < 5; ci += 1) {
      try {
        if (!JSON.parse(doc.getTableProperties(0, para, ci)).treatAsChar) continue
        const [first] = JSON.parse(doc.getTableCellBboxes(0, para, ci))
        return { page: first.pageIndex + 1, y: first.y * 75 }
      } catch {
        // not a table
      }
    }
    return null
  }

  /** Every line of text and every table treated as a character: its page, and its place on it. */
  function drawn(doc: HwpDocument) {
    const { marginTop, marginHeader } = JSON.parse(doc.getPageDef(0))
    const top = marginTop + marginHeader
    const places: { para: number; what: string; page: number; y: number }[] = []
    for (let para = 0; para < doc.getParagraphCount(0); para += 1) {
      const table = inlineTable(doc, para)
      if (table) places.push({ para, what: 'table', page: table.page, y: table.y - top })
      if (doc.getParagraphLength(0, para) === 0) continue
      const caret = JSON.parse(doc.getCursorRect(0, para, 0))
      places.push({ para, what: 'text', page: caret.pageIndex + 1, y: caret.y * 75 - top })
    }
    return places
  }

  /** Where Hangul has them: a table stands its margin of 1 mm below the top of its line. */
  function wanted(doc: HwpDocument, para: number, what: string) {
    const lines = linesOf(doc, para)
    const index = what === 'table' ? lines.length - 1 : 0
    const isNextPage = index > 0 && lines[index]!.vpos <= lines[index - 1]!.vpos
    return {
      page: PAGES[para]! + (isNextPage ? 1 : 0),
      y: lines[index]!.vpos + (what === 'table' ? 283 : 0),
    }
  }

  it('has its lines and its tables where Hangul has them', () => {
    const doc = new HwpDocument(fixture('float-lines.hwp'))
    expect(doc.pageCount()).toBe(28)
    const places = drawn(doc)
    expect(places.filter(({ what }) => what === 'table')).toHaveLength(11)
    for (const { para, what, page, y } of places) {
      const hangul = wanted(doc, para, what)
      const name = `the ${what} of ${para}`
      expect(page, name).toBe(hangul.page)
      expect(Math.abs(y - hangul.y), `${name}: ${y}, not ${hangul.y}`).toBeLessThan(160)
    }
  })

  it('has them there still once each paragraph was edited', () => {
    const doc = new HwpDocument(fixture('float-lines.hwp'))
    const before = drawn(doc)
    for (let para = 0; para < doc.getParagraphCount(0); para += 1) breakAnew(doc, para)
    expect(doc.pageCount()).toBe(28)
    drawn(doc).forEach((place, i) => {
      const was = before[i]!
      const name = `the ${place.what} of ${place.para}`
      expect(place.page, name).toBe(was.page)
      expect(Math.abs(place.y - was.y), `${name}: ${place.y}, not ${was.y}`).toBeLessThan(80)
    })
  })
})
