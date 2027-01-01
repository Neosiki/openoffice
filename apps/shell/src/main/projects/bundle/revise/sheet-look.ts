/**
 * The file around the command: before it the characters a sheet writes as numbers, and after it
 * the look of the new rows, which are those of the row beside them.
 */
import { OfficeFile } from '../files/ooxml'
import { PartEdits } from '../files/parts'
import { cellAddress, parseCell } from '../files/sheet-refs'
import { scanXml, type Tag } from '../files/xml-text'
import { replaceEntries } from '../files/zip'
import type { NewRow, SheetLayout } from './sheet-layout'

const SHEET_PARTS = /^xl\/.*\.xml$/i
const BY_NUMBER = /&#(?:x([\da-f]+)|(\d+));/gi
const FIRST_LETTER_OUTSIDE_ASCII = 0xa0

/**
 * Some programs write every letter outside of ASCII as `&#50696;`. The writer the command uses
 * takes the names of sheets for something else then, so they become the letters themselves.
 */
export function withLetters(bytes: Uint8Array): Uint8Array {
  const file = new OfficeFile(bytes)
  const edits = new PartEdits(file)
  let isChanged = false
  for (const name of file.names) {
    if (!SHEET_PARTS.test(name)) continue
    const xml = file.xml(name)
    if (!xml.includes('&#')) continue
    const text = xml.replace(BY_NUMBER, (all, hex, decimal) => {
      const code = hex ? parseInt(hex, 16) : Number(decimal)
      const isLetter =
        code >= FIRST_LETTER_OUTSIDE_ASCII && code <= 0x10ffff && !(code >= 0xd800 && code < 0xe000)
      return isLetter ? String.fromCodePoint(code) : all
    })
    if (text === xml) continue
    edits.splice({ part: name, start: 0, end: xml.length }, text)
    isChanged = true
  }
  return isChanged ? replaceEntries(bytes, edits.contents()) : bytes
}

/** What a row says of itself: its height and the style of the cells it does not have */
const ROW_LOOK = ['ht', 'customHeight', 's', 'customFormat'] as const

interface RowSpot {
  /** The end of its first tag, before `>` */
  tagEnd: number
  end: number
  isEmpty: boolean
  attributes: string[]
  cells: { column: number; start: number; nameEnd: number; hasStyle: boolean }[]
}

interface SheetSpots {
  rows: Map<number, RowSpot>
  /** Where a row that is not there goes: the start of each row, and the end of all */
  starts: { row: number; start: number }[]
  end: number
}

const lookOf = (tag: Tag): string[] =>
  ROW_LOOK.flatMap((name) => {
    const value = tag.attr(name)
    return value === undefined ? [] : [`${name}="${value}"`]
  })

function spotsIn(xml: string, wanted: (row: number) => boolean): SheetSpots {
  const out: SheetSpots = { rows: new Map(), starts: [], end: -1 }
  let row = 0
  let column = 0
  let spot: RowSpot | null = null
  scanXml(xml, {
    elements: {
      's:sheetData': {
        close: ({ start }) => (out.end = start),
      },
      's:row': {
        open: (tag) => {
          row = Number(tag.attr('r')) || row + 1
          column = 0
          out.starts.push({ row, start: tag.start })
          spot = null
          if (!wanted(row)) return
          const isEmpty = xml.endsWith('/>', tag.end) && xml[tag.end - 2] === '/'
          const tagEnd = tag.end - (isEmpty ? 2 : 1)
          spot = { tagEnd, end: tag.end, isEmpty, attributes: lookOf(tag), cells: [] }
          out.rows.set(row, spot)
        },
        close: ({ start }) => {
          if (spot && !spot.isEmpty) spot.end = start
        },
      },
      's:c': {
        open: (tag) => {
          column = parseCell(tag.attr('r') ?? '')?.column ?? column + 1
          if (!spot) return
          const nameEnd =
            tag.start + /^<[^\s/>]+/.exec(xml.slice(tag.start, tag.start + 40))![0].length
          spot.cells.push({
            column,
            start: tag.start,
            nameEnd,
            hasStyle: tag.attr('s') !== undefined,
          })
        },
      },
    },
  })
  return out
}

/** The new rows get the styles of the row they were put beside, and its height */
export function withLooks(
  bytes: Uint8Array,
  before: Uint8Array,
  layouts: readonly SheetLayout[],
): Uint8Array {
  const [file, old] = [new OfficeFile(bytes), new OfficeFile(before)]
  const edits = new PartEdits(file)
  let isChanged = false
  for (const { sheet, newRows } of layouts) {
    const own = newRows.filter(({ step }) => step.like !== null)
    if (own.length === 0) continue
    const likes = new Set(own.map(({ step }) => step.like!))
    const looks = spotsIn(old.xml(sheet.part), (row) => likes.has(row)).rows
    const spots = spotsIn(file.xml(sheet.part), (row) => own.some((one) => one.row === row))
    const puts = new Map<number, string>()
    const put = (at: number, text: string) => puts.set(at, (puts.get(at) ?? '') + text)
    for (const { row, step } of [...own].sort((a: NewRow, b: NewRow) => a.row - b.row)) {
      const attributes = looks.get(step.like!)?.attributes ?? []
      const styles = [...(sheet.rows.get(step.like!)?.values() ?? [])]
        .filter(({ style }) => style > 0)
        .sort((a, b) => a.column - b.column)
      const blank = (column: number, style: number) =>
        `<c r="${cellAddress({ row, column })}" s="${style}"/>`
      const spot = spots.rows.get(row)
      if (!spot || spot.isEmpty) {
        const cells = styles.map(({ column, style }) => blank(column, style)).join('')
        if (!cells && attributes.length === 0) continue
        if (spot) throw new Error('a new row is there without its cells')
        const at = spots.starts.find((other) => other.row > row)?.start ?? spots.end
        put(at, `<row ${[`r="${row}"`, ...attributes].join(' ')}>${cells}</row>`)
        continue
      }
      if (spot.attributes.length === 0 && attributes.length > 0) {
        put(spot.tagEnd, ` ${attributes.join(' ')}`)
      }
      for (const { column, style } of styles) {
        const cell = spot.cells.find((one) => one.column === column)
        if (cell && !cell.hasStyle) put(cell.nameEnd, ` s="${style}"`)
        if (cell) continue
        put(spot.cells.find((one) => one.column > column)?.start ?? spot.end, blank(column, style))
      }
    }
    for (const [at, text] of puts) {
      edits.splice({ part: sheet.part, start: at, end: at }, text)
      isChanged = true
    }
  }
  return isChanged ? replaceEntries(bytes, edits.contents()) : bytes
}
