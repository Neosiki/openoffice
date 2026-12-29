/**
 * Rows put into a floating table, one by one: the text below it follows, and at the end of the page
 * the table goes to the next one by itself.
 *
 * The three documents were made in Hangul Office 2024 on 2026-12-27. Each has a table of six rows
 * that takes up the room beside it ("자리차지") and is not divided over pages, 28 lines down a page
 * of its own text: in an empty paragraph, in one with text, and 3000 units below the line of one.
 * float-rows.json is where Hangul has every paragraph from the table's on, after it laid out the
 * same document with so many rows more: the vertical place on its page, which begins again from the
 * top (or from below the table that came over) on the next one.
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
const HANGUL: Record<string, Record<string, number[]>> = JSON.parse(
  String(fixture('float-rows.json')),
)

const TABLE_AT = 28

const placesOf = (doc: HwpDocument): number[] =>
  Array.from(
    { length: doc.getParagraphCount(0) - TABLE_AT },
    (_, i) => JSON.parse(doc.getParagraphLineSegs(0, TABLE_AT + i))[0].vpos,
  )

/** Paragraphs that stand somewhere else than in Hangul, by more than the rounding of a row. */
function strays(places: number[], hangul: number[]) {
  expect(places).toHaveLength(hangul.length)
  return places
    .map((place, i) => ({ para: TABLE_AT + i, place, hangul: hangul[i]! }))
    .filter(({ place, hangul }) => Math.abs(place - hangul) > 12)
}

describe.each(Object.keys(HANGUL))('a floating table that grows (%s)', (name) => {
  const wanted = HANGUL[name]!
  const most = Math.max(...Object.keys(wanted).map(Number))

  it('has the text below it where Hangul has it, on this page and the next', () => {
    const doc = new HwpDocument(fixture(`float-rows-${name}.hwp`))
    for (let more = 0; more <= most; more += 1) {
      if (more > 0) doc.insertTableRow(0, TABLE_AT, 0, 0, true)
      const hangul = wanted[more]
      if (hangul) expect(strays(placesOf(doc), hangul), `${more} rows more`).toEqual([])
    }
  })

  it('has it back when the rows are deleted', () => {
    const doc = new HwpDocument(fixture(`float-rows-${name}.hwp`))
    for (let i = 0; i < most; i += 1) doc.insertTableRow(0, TABLE_AT, 0, 0, true)
    for (let more = most - 1; more >= 0; more -= 1) {
      doc.deleteTableRow(0, TABLE_AT, 0, 1)
      const hangul = wanted[more]
      if (hangul) expect(strays(placesOf(doc), hangul), `${more} rows more`).toEqual([])
    }
  })

  it('is read back the same from the saved document', () => {
    const doc = new HwpDocument(fixture(`float-rows-${name}.hwp`))
    for (let i = 0; i < most; i += 1) doc.insertTableRow(0, TABLE_AT, 0, 0, true)
    const pageOfTable = (one: HwpDocument) =>
      JSON.parse(one.getTableCellBboxes(0, TABLE_AT, 0))[0].pageIndex
    const pages = (one: HwpDocument) =>
      placesOf(one).map(
        (_, i) => JSON.parse(one.getCursorRect(0, TABLE_AT + i, 0)).pageIndex as number,
      )
    expect(pageOfTable(doc)).toBe(1)
    const again = new HwpDocument(doc.exportHwp())
    expect(pageOfTable(again)).toBe(1)
    expect(pages(again)).toEqual(pages(doc))
  })
})
