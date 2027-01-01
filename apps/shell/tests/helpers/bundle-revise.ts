/**
 * Word files made from a list of paragraphs and tables, and a way to add and remove their
 * lines that knows only such files: what changes a document is tested apart from the formats.
 */
import {
  LineRefused,
  type BlankCell,
  type LineEdit,
  type LineFormat,
  type TableSpot,
} from '../../src/main/projects/bundle/files/lines/types'
import type { TextEdit } from '../../src/main/projects/bundle/files/types'
import { partOf } from './bundle-files'
import { officeFile, para, textPara, wordPart } from './bundle-office'

/** A paragraph, or the rows of a table with a text for each cell */
export type Block = string | string[][]

const escaped = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
const written = (text: string) => (text === '' ? para() : textPara(escaped(text)))

export function wordFile(blocks: readonly Block[]): Uint8Array {
  const body = blocks.map((block) => {
    if (typeof block === 'string') return written(block)
    const rows = block.map(
      (cells) => `<w:tr>${cells.map((cell) => `<w:tc>${written(cell)}</w:tc>`).join('')}</w:tr>`,
    )
    return `<w:tbl>${rows.join('')}</w:tbl>`
  })
  return officeFile({ 'word/document.xml': wordPart('document', body.join('')) })
}

const textIn = (xml: string) =>
  [...xml.matchAll(/<w:t[^>]*>([^<]*)/g)]
    .map(([, text]) => text)
    .join('')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&')

export function blocksOf(bytes: Uint8Array): Block[] {
  const [, body = ''] = /<w:body>(.*)<w:sectPr\/>/s.exec(partOf(bytes, 'word/document.xml')) ?? []
  return [...body.matchAll(/<w:tbl>(.*?)<\/w:tbl>|<w:p>(.*?)<\/w:p>/gs)].map(
    ([, table, paragraph]) =>
      table === undefined
        ? textIn(paragraph!)
        : [...table.matchAll(/<w:tr>(.*?)<\/w:tr>/gs)].map(([, row]) =>
            [...row!.matchAll(/<w:tc>(.*?)<\/w:tc>/gs)].map(([, cell]) => textIn(cell!)),
          ),
  )
}

/** Every text of the file in reading order, those of empty cells too */
interface Spot {
  id: string
  text: string
  block: number
  table?: TableSpot
}

function spotsOf(blocks: readonly Block[]): Spot[] {
  const out: Spot[] = []
  let [units, blanks, tables] = [0, 0, 0]
  const id = (text: string) => (text === '' ? `blank ${blanks++}` : String(units++))
  blocks.forEach((block, at) => {
    if (typeof block === 'string') {
      if (block !== '') out.push({ id: id(block), text: block, block: at })
      return
    }
    const n = ++tables
    block.forEach((cells, row) =>
      cells.forEach((text, column) => {
        const table = { n, row: row + 1, column: column + 1 }
        out.push({ id: id(text), text, block: at, table })
      }),
    )
  })
  return out
}

const idOf = (edit: LineEdit): string => {
  if ('unit' in edit) return edit.unit
  if ('blank' in edit) return edit.blank
  if ('after' in edit) return edit.after
  return 'like' in edit ? edit.like : edit.of
}

export const FAKE_LINES: LineFormat = {
  lines(bytes) {
    const spots = spotsOf(blocksOf(bytes))
    const tables = new Map<string, TableSpot>()
    const blanks: BlankCell[] = []
    spots.forEach(({ id, text, table }, n) => {
      if (table && text !== '') tables.set(id, table)
      if (!table || text !== '') return
      const before = spots.slice(n).find((other) => other.text !== '')?.id
      blanks.push({ id, where: { area: 'table' }, table, ...(before !== undefined && { before }) })
    })
    return { tables, blanks }
  },

  edit(bytes: Uint8Array, texts: readonly TextEdit[], edits: readonly LineEdit[]) {
    const blocks = blocksOf(bytes)
    const spots = new Map(spotsOf(blocks).map((spot) => [spot.id, spot]))
    const news = new Map<string, string>()
    for (const { unitId } of texts) {
      const own = texts.filter((edit) => edit.unitId === unitId)
      let { text } = spots.get(unitId)!
      for (const edit of own.sort((a, b) => b.start - a.start)) {
        text = text.slice(0, edit.start) + edit.text + text.slice(edit.end)
      }
      news.set(unitId, text)
    }
    const gone = new Set<string>()
    const after = new Map<string, string[]>()
    const rows = new Map<string, string[][]>()
    const rowOf = ({ n, row }: TableSpot) => `${n} ${row}`
    edits.forEach((edit, n) => {
      const spot = spots.get(idOf(edit))!
      const width = spot.table ? (blocks[spot.block] as string[][])[0]!.length : 0
      if (edit.kind === 'fill') news.set(edit.blank, edit.text)
      if (edit.kind === 'remove') {
        if (spot.table) throw new LineRefused(n, 'last-paragraph')
        gone.add(edit.unit)
      }
      if (edit.kind === 'add') {
        if (spot.table) throw new LineRefused(n, 'unsupported')
        after.set(edit.after, [...(after.get(edit.after) ?? []), ...edit.texts])
      }
      if (edit.kind === 'add-row') {
        if (edit.cells.length > width) throw new LineRefused(n, 'too-many-cells')
        const cells = Array.from({ length: width }, (_, k) => edit.cells[k] ?? '')
        rows.set(rowOf(spot.table!), [...(rows.get(rowOf(spot.table!)) ?? []), cells])
      }
      if (edit.kind === 'remove-row') {
        if ((blocks[spot.block] as string[][]).length === 1) throw new LineRefused(n, 'last-row')
        gone.add(rowOf(spot.table!))
      }
    })
    const own = new Map<number, Spot[]>()
    for (const spot of spots.values()) own.set(spot.block, [...(own.get(spot.block) ?? []), spot])
    return wordFile(
      blocks.flatMap((block, at): Block[] => {
        const here = own.get(at) ?? []
        if (typeof block === 'string') {
          const [spot] = here
          if (!spot) return [block]
          const kept = gone.has(spot.id) ? [] : [news.get(spot.id) ?? block]
          return [...kept, ...(after.get(spot.id) ?? [])]
        }
        const out: string[][] = []
        block.forEach((_cells, row) => {
          const cells = here.filter(({ table }) => table!.row === row + 1)
          const key = rowOf(cells[0]!.table!)
          if (!gone.has(key)) out.push(cells.map(({ id, text }) => news.get(id) ?? text))
          out.push(...(rows.get(key) ?? []))
        })
        return [out]
      }),
    )
  },
}
