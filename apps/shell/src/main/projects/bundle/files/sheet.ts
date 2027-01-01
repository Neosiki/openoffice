/**
 * Excel workbooks (.xlsx, .xlsm): every cell, comment, drawing and chart title as a unit,
 * and new bytes with only the named characters and values changed. The workbook engine is
 * not involved: what formulas work out is left to the program that opens the file.
 */
import { readCharts, shownPoints, type OnRange } from './chart'
import { OfficeFile, readDiagrams } from './ooxml'
import { readFile, type FileText } from './parts'
import { CellTexts, readCells, readSharedStrings, type Book, type StoredCell } from './sheet-cells'
import { readComments } from './sheet-comments'
import { formatKind, type DateKind } from './sheet-dates'
import { editBook } from './sheet-edit'
import { cellAddress, cellsOfPoint, formulaText, parseCell, parseRanges } from './sheet-refs'
import { Story } from './story'
import type { DocumentText, OpenRefusal, PlaceWhere, TextEdit, TypedEdit } from './types'
import { UnitList } from './unit-list'
import { Characters, textOf, type UnitSource } from './units'
import { scanXml } from './xml-text'
import { FileRefusal } from './zip'

const MAIN =
  /(?:spreadsheetml\.(?:sheet|template)|ms-excel\.(?:sheet|template)\.macroEnabled)\.main\+xml$/

export interface Workbook extends FileText, Book {
  /** the part that lists the sheets, and the one with the texts cells share */
  main: string
  stringsPart: string | undefined
  /** in the order of their tabs */
  sheets: readonly SheetPart[]
}

export interface SheetPart {
  name: string
  part: string
}

/** What the workbook part says: its sheets in order, how it counts days, and the names it gives */
function readMain(file: OfficeFile, main: string) {
  const xml = file.xml(main)
  const characters = new Characters(main, xml)
  const parts = new Map(file.relationsOf(main).map(({ id, target }) => [id, target]))
  const sheets: SheetPart[] = []
  const names: { name: string; formula: string }[] = []
  let from1904 = false
  let name = ''
  const definition = characters.element((pieces) => names.push({ name, formula: textOf(pieces) }))
  scanXml(xml, {
    text: characters.text,
    elements: {
      's:workbookPr': {
        open: (tag) => {
          from1904 = /^(?:1|true)$/.test(tag.attr('date1904') ?? '')
        },
      },
      's:sheet': {
        open: (tag) => {
          const part = parts.get(tag.attr('r:id') ?? '')
          if (part) sheets.push({ name: tag.attr('name') ?? '', part })
        },
      },
      's:definedName': {
        open: (tag) => {
          name = tag.attr('name') ?? ''
          definition.open!(tag)
        },
        close: definition.close,
      },
    },
  })
  return { sheets, names, from1904 }
}

/** The kind of number each cell style shows, in the order cells count the styles */
function readFormats(file: OfficeFile, part: string): (DateKind | 'any' | null)[] {
  const codes = new Map<number, string>()
  const out: (DateKind | 'any' | null)[] = []
  scanXml(file.xml(part), {
    elements: {
      's:numFmt': {
        open: (tag) => codes.set(Number(tag.attr('numFmtId')), tag.attr('formatCode') ?? ''),
      },
      's:xf': {
        open: (tag) => {
          if (tag.parent !== 's:cellXfs') return
          const id = Number(tag.attr('numFmtId') ?? 0)
          out.push(formatKind(id, codes.get(id)))
        },
      },
    },
  })
  return out
}

/** The cells that name the columns of a table. The table repeats their words and must agree with them. */
function headingsOf(file: OfficeFile, sheet: string): Set<string> {
  const out = new Set<string>()
  for (const part of file.related(sheet, 'table')) {
    let [from, to] = [parseCell('A1')!, parseCell('A1')!]
    let hasHeadings = false
    let hasTotals = false
    let column = 0
    scanXml(file.xml(part), {
      elements: {
        's:table': {
          open: (tag) => {
            const [first, last] = (tag.attr('ref') ?? '').split(':').map(parseCell)
            if (first) [from, to] = [first, last ?? first]
            hasHeadings = tag.attr('headerRowCount') !== '0'
            hasTotals = Number(tag.attr('totalsRowCount') ?? 0) > 0
            column = from.column
          },
        },
        's:tableColumn': {
          open: (tag) => {
            if (hasHeadings) out.add(cellAddress({ row: from.row, column }))
            if (hasTotals && tag.attr('totalsRowLabel') !== undefined) {
              out.add(cellAddress({ row: to.row, column }))
            }
            column++
          },
        },
      },
    })
  }
  return out
}

/** The text boxes, diagrams and charts on a sheet. What they took from cells goes to `texts`. */
function readDrawings(file: OfficeFile, { name, part }: SheetPart, texts: CellTexts): UnitSource[] {
  const list = new UnitList()
  const inBox: PlaceWhere = { area: 'textbox', sheet: name }
  const inChart: PlaceWhere = { area: 'chart', sheet: name }
  const shown = shownPoints(inChart)
  const onRange: OnRange = (range) => {
    const cells = parseRanges(range.formula)
    // the numbers behind it are in another workbook
    if (!cells) return shown(range)
    for (const point of range.points) {
      for (const { sheet, address } of cellsOfPoint(cells, range.levels, point)) {
        texts.add(sheet, address, point.pieces)
      }
    }
    return []
  }
  for (const drawing of file.related(part, 'drawing')) {
    const story = new Story(drawing, file.xml(drawing), inBox, list, { keepsName: true })
    /** a shape that shows the text of a cell: its own paragraph repeats it */
    let linked: { cell: string; outer: UnitList } | null = null
    story.elements['xdr:sp'] = {
      open: (tag) => {
        const cell = tag.attr('textlink')
        if (!cell) return
        linked = { cell, outer: story.list }
        story.list = new UnitList()
      },
      close: () => {
        if (!linked) return
        const units = story.list.done()
        story.list = linked.outer
        const [range] = parseRanges(linked.cell) ?? []
        if (range)
          for (const { runs } of units) texts.add(range.sheet, cellAddress(range.from), runs)
        else story.list.addAll(units)
        linked = null
      },
    }
    scanXml(file.xml(drawing), story)
    readCharts(file, drawing, inChart, list, onRange)
    readDiagrams(file, drawing, inBox, list, { keepsName: true })
  }
  return list.done()
}

/** `visit` is told of every cell with the value it was saved with, formulas too */
export function readBook(file: OfficeFile, visit?: (cell: StoredCell) => void): Workbook {
  const [main] = file.partsOf(MAIN)
  if (!main) throw new FileRefusal('damaged', 'no workbook in it')
  const { sheets, names, from1904 } = readMain(file, main)
  const [stringsPart] = file.related(main, 'sharedStrings')
  const [styles] = file.related(main, 'styles')
  const book: Book = {
    file,
    from1904,
    strings: stringsPart ? readSharedStrings(file, stringsPart) : [],
    formats: styles ? readFormats(file, styles) : [],
    texts: new CellTexts(),
    uses: new Map(),
    hasFormulas: false,
    ...(visit && { visit }),
  }
  // a chart can show the cells of any sheet, so all of them are looked at before the cells
  const drawn = sheets.map((sheet) => readDrawings(file, sheet, book.texts))
  const list = new UnitList()
  sheets.forEach(({ name, part }, n) => {
    list.addNote(name, { area: 'sheet-name', sheet: name }, 'sheet-name')
    readCells(book, name, part, headingsOf(file, part), list)
    readComments(file, part, name, list)
    list.addAll(drawn[n]!)
  })
  for (const { name, formula } of names) {
    // the names Excel gives itself: the printed area, a filter
    if (name.startsWith('_xlnm.')) continue
    const text = formulaText(formula)
    list.addNote(text === null ? name : `${name} = ${text}`, { area: 'formula' }, 'formula')
  }
  return { ...book, main, stringsPart, sheets, sources: list.done(), tracked: false }
}

const WORKBOOK = {
  open: (bytes: Uint8Array) => new OfficeFile(bytes),
  read: (file: OfficeFile) => readBook(file),
}

export function readSheet(bytes: Uint8Array): DocumentText | { refused: OpenRefusal } {
  return readFile(bytes, WORKBOOK)
}

/** Tells `visit` of every cell as it was saved, sheet by sheet. False when it cannot be read. */
export function readStoredCells(bytes: Uint8Array, visit: (cell: StoredCell) => void): boolean {
  const read = readFile(bytes, { ...WORKBOOK, read: (file) => readBook(file, visit) })
  return !('refused' in read)
}

/** Throws when an edit cannot be made or the new bytes do not pass the checks */
export function editSheet(
  bytes: Uint8Array,
  edits: readonly TextEdit[],
  typed: readonly TypedEdit[],
): Uint8Array {
  return editBook(bytes, edits, typed, WORKBOOK)
}
