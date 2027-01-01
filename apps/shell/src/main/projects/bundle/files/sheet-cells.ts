/**
 * The cells of one sheet as units, and what else its part says: the words of formulas and
 * of lists to choose from, and the lines printed above and below it.
 */
import type { OfficeFile } from './ooxml'
import { readSerial, type DateKind, type ReadDate } from './sheet-dates'
import { cellAddress, formulaText, parseCell, printedTexts } from './sheet-refs'
import type { PlaceWhere } from './types'
import { detached, hasText, labelOf, unitSource, type UnitList } from './unit-list'
import { Characters, textOf, type Piece, type Run, type Span, type UnitSource } from './units'
import { scanXml, type ElementHandler } from './xml-text'

/** One entry of the list of texts that cells share */
export interface SharedString extends Span {
  runs: Piece[]
  text: string
  /** how its characters are read aloud, written over it; it goes when the text changes */
  readings: Span[]
}

/** A number a cell holds as a constant */
export interface TypedCell {
  /** null for a date written out (`2027-03-13T00:00:00`) */
  serial: number | null
  format: DateKind | 'any' | null
}

/** A unit that is a cell */
export interface CellSource extends UnitSource {
  /** what stands between `<v>` and `</v>` */
  value?: Piece
  /** the entry of the shared list it points at */
  string?: number
  typed?: TypedCell
}

/** Text a chart or drawing took from a cell, by the sheet and address it names */
export class CellTexts {
  private readonly bySheet = new Map<string, Map<string, Run[][]>>()
  private readonly taken = new Set<Run[]>()

  add(sheet: string, address: string, runs: Run[]): void {
    const name = sheet.toLowerCase()
    const cells = this.bySheet.get(name) ?? new Map<string, Run[][]>()
    this.bySheet.set(name, cells)
    const own = cells.get(address)
    if (own) own.push(runs)
    else cells.set(address, [runs])
  }

  /** The ones that still read as the cell does; any other is taken from it anew on opening */
  of(sheet: string, address: string, isSame: (text: string) => boolean): Run[][] {
    const own = this.bySheet.get(sheet.toLowerCase())?.get(address) ?? []
    return own.filter((runs) => {
      if (this.taken.has(runs) || !isSame(textOf(runs))) return false
      this.taken.add(runs)
      return true
    })
  }
}

/** `<f>` as it is written: a cell of a shared formula names the group, and only its first one has the text */
export interface StoredFormula {
  text: string
  type: string
  /** the cells of a shared formula, an array or a data table */
  ref?: string
  group?: string
}

/** What a cell holds as the file was saved, also when a formula worked it out */
export interface StoredCell {
  sheet: string
  row: number
  column: number
  /** as the file names it: `s`, `inlineStr`, `str`, `n`, `b`, `e`, `d` */
  type: string
  /** its number in the list of cell formats */
  style: number
  formula?: StoredFormula
  /** what it reads as; '' for an empty cell */
  text: string
  /** set for a number, with what its format makes of it */
  number?: { serial: number; date: ReadDate | null }
  /** what names the cells right of it in its row: the first text of the row so far */
  rowLabel: string | undefined
}

/** What the cells of every sheet of a workbook refer to */
export interface Book {
  file: OfficeFile
  from1904: boolean
  strings: readonly SharedString[]
  /** the kind of number each cell style shows */
  formats: readonly (DateKind | 'any' | null)[]
  texts: CellTexts
  /** how many cells use each shared text */
  uses: Map<number, number>
  hasFormulas: boolean
  /** is told of every cell the file has, in order */
  visit?(cell: StoredCell): void
}

const PRINTED = ['oddHeader', 'oddFooter', 'evenHeader', 'evenFooter', 'firstHeader', 'firstFooter']
const WRITTEN_DATE = /^(\d{4}-\d{2}-\d{2})?T?(?:(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?)?Z?$/

/** Reads the part of a sheet; `headings`: cells that name the columns of a table */
export function readCells(
  book: Book,
  sheet: string,
  part: string,
  headings: ReadonlySet<string>,
  list: UnitList,
): void {
  const xml = book.file.xml(part)
  const characters = new Characters(part, xml, 'cell')
  const inFormula: PlaceWhere = { area: 'formula', sheet }

  let row = 0
  let column = 0
  let rowLabel: string | undefined
  let address = ''
  let type = ''
  let style = 0
  let value: Piece[] = []
  let inline: Piece[] = []
  let formula: string | null = null
  let stored: StoredFormula | undefined
  let reading = false

  const cell = (runs: Run[], text = detached(textOf(runs))): CellSource => {
    const where: PlaceWhere = { area: 'cell', sheet, cell: address }
    const copies = book.texts.of(sheet, address, (own) => own === text)
    const manual = headings.has(address) ? 'field' : undefined
    return unitSource(runs, { where, rowLabel, manual, copies }, text)
  }
  const numberCell = (): CellSource | null => {
    const [piece] = value
    const serial = Number(piece?.text || Number.NaN)
    if (!piece || !Number.isFinite(serial)) return null
    const format = book.formats[style] ?? null
    const date = format && readSerial(serial, format, book.from1904)
    const text = date ? date.text : String(serial)
    const source = cell([{ fixed: text }], text)
    source.value = piece
    source.typed = { serial, format }
    source.unit.typed = date ? { kind: date.kind, value: text } : { kind: 'number', value: serial }
    source.copies = book.texts.of(sheet, address, (own) => own !== '' && Number(own) === serial)
    return source
  }
  const writtenDateCell = (): CellSource | null => {
    const [piece] = value
    const [, date, time] = WRITTEN_DATE.exec(piece?.text ?? '') ?? []
    if (!piece || !(date || time)) return null
    const isMidnight = time === '00:00' && date
    const kind = !date ? 'time' : !time || isMidnight ? 'date' : 'datetime'
    const text = kind === 'time' ? time! : kind === 'date' ? date! : `${date} ${time}`
    const source = cell([{ fixed: text }], text)
    source.value = piece
    source.typed = { serial: null, format: kind }
    source.unit.typed = { kind, value: text }
    return source
  }
  const sharedCell = (): CellSource | null => {
    const [piece] = value
    const index = Number(piece?.text ?? Number.NaN)
    const string = book.strings[index]
    if (!piece || !string) return null
    book.uses.set(index, (book.uses.get(index) ?? 0) + 1)
    const source = cell(string.runs, string.text)
    source.value = piece
    source.string = index
    return source
  }
  const formulaCell = (): void => {
    book.hasFormulas = true
    const text = formulaText(formula!)
    if (text === null) return
    list.add(
      unitSource([{ fixed: `=${text}` }], {
        where: { ...inFormula, cell: address },
        rowLabel,
        manual: 'formula',
      }),
    )
  }

  const storedCell = (): StoredCell => {
    const at = { sheet, row, column, type, style, rowLabel, ...(stored && { formula: stored }) }
    const written = textOf(value)
    if (type === 's') return { ...at, text: book.strings[Number(written)]?.text ?? '' }
    if (type === 'inlineStr') return { ...at, text: textOf(inline) }
    if (type === 'd') {
      const [, date, time] = WRITTEN_DATE.exec(written) ?? []
      const read: ReadDate | null = date
        ? { kind: 'date', text: date }
        : time
          ? { kind: 'time', text: time }
          : null
      return { ...at, text: written, ...(read && { number: { serial: Number.NaN, date: read } }) }
    }
    const serial = Number(written || Number.NaN)
    if (type !== 'n' || !Number.isFinite(serial)) return { ...at, text: written }
    const format = book.formats[style] ?? null
    const date = format && readSerial(serial, format, book.from1904)
    return { ...at, text: written, number: { serial, date } }
  }

  const finishCell = () => {
    let shown = ''
    if (formula !== null) {
      formulaCell()
      if (type === 'str') shown = textOf(value)
    } else {
      const source =
        type === 's'
          ? sharedCell()
          : type === 'inlineStr'
            ? cell(inline)
            : type === 'str'
              ? cell(value)
              : type === 'd'
                ? writtenDateCell()
                : type === 'n'
                  ? numberCell()
                  : null
      if (source) {
        list.add(source)
        if (!source.typed) shown = source.unit.text
      }
    }
    if (rowLabel === undefined && hasText(shown)) rowLabel = labelOf(shown)
    book.visit?.(storedCell())
  }

  /** where a rule or a list belongs: the first cell it is for */
  let ruled: string | undefined
  const ruleFor: ElementHandler['open'] = (tag) => {
    ruled = tag.attr('sqref')?.split(/[\s:]/, 1)[0]
  }
  const rule = characters.element((pieces) => {
    const text = formulaText(textOf(pieces))
    if (text !== null) {
      list.addNote(text, { ...inFormula, ...(ruled && { cell: ruled }) }, 'formula')
    }
  })
  const formulaPieces = characters.element((pieces) => {
    formula = textOf(pieces)
    stored!.text = formula
  })
  const elements: Record<string, ElementHandler> = {
    's:row': {
      open: (tag) => {
        row = Number(tag.attr('r')) || row + 1
        column = 0
        rowLabel = undefined
      },
    },
    's:c': {
      open: (tag) => {
        const written = tag.attr('r')
        const at = written === undefined ? null : parseCell(written)
        if (at) ({ row, column } = at)
        else column++
        address = at ? written! : cellAddress({ row, column })
        type = tag.attr('t') ?? 'n'
        style = Number(tag.attr('s') ?? 0)
        value = []
        inline = []
        formula = null
        stored = undefined
      },
      close: finishCell,
    },
    's:f': {
      open: (tag) => {
        const [ref, group] = [tag.attr('ref'), tag.attr('si')]
        stored = {
          text: '',
          type: tag.attr('t') ?? 'normal',
          ...(ref !== undefined && { ref }),
          ...(group !== undefined && { group }),
        }
        formulaPieces.open!(tag)
      },
      close: formulaPieces.close,
    },
    's:v': characters.element((pieces) => (value = pieces), true),
    's:rPh': { open: () => (reading = true), close: () => (reading = false) },
    's:t': characters.element((pieces) => {
      if (!reading) for (const piece of pieces) inline.push(piece)
    }, true),
    's:conditionalFormatting': { open: ruleFor },
    's:dataValidations': { close: () => (ruled = undefined) },
    's:dataValidation': {
      open: (tag) => {
        ruleFor(tag)
        for (const name of ['promptTitle', 'prompt', 'errorTitle', 'error']) {
          const where: PlaceWhere = { area: 'field', sheet, ...(ruled && { cell: ruled }) }
          list.addNote(tag.attr(name) ?? '', where, 'field')
        }
      },
    },
    's:formula': rule,
    's:formula1': rule,
    's:formula2': rule,
    'xm:f': rule,
  }
  const printed = new Characters(part, xml)
  const line = printed.element((pieces) => {
    const where: PlaceWhere = { area: 'sheet-header', sheet }
    for (const runs of printedTexts(xml, pieces)) list.add(unitSource(runs, { where }))
  })
  for (const name of PRINTED) elements[`s:${name}`] = line
  scanXml(xml, {
    elements,
    text: (start, end, cdata) => {
      characters.text(start, end, cdata)
      printed.text(start, end, cdata)
    },
  })
}

/** The texts cells share, in the order cells count them */
export function readSharedStrings(file: OfficeFile, part: string): SharedString[] {
  const xml = file.xml(part)
  const characters = new Characters(part, xml, 'cell')
  const out: SharedString[] = []
  let current: SharedString | null = null
  /** where the element read last inside an entry began, for the ones that go as a whole */
  let readingFrom = 0
  let reading = false
  const readings: ElementHandler = {
    open: (tag) => {
      readingFrom = tag.start
      reading = true
    },
    close: (tag) => {
      current?.readings.push({ part, start: readingFrom, end: tag.end })
      reading = false
    },
  }
  scanXml(xml, {
    text: characters.text,
    elements: {
      's:si': {
        open: ({ start, end }) => {
          current = { part, start, end, runs: [], text: '', readings: [] }
        },
        close: ({ end }) => {
          if (current) out.push({ ...current, end, text: detached(textOf(current.runs)) })
          current = null
        },
      },
      's:rPh': readings,
      's:phoneticPr': readings,
      's:t': characters.element((pieces) => {
        if (current && !reading) for (const piece of pieces) current.runs.push(piece)
      }, true),
    },
  })
  return out
}
