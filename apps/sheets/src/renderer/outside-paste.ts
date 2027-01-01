/**
 * Cells that another program copied: what their texts are in a workbook, and
 * how a table of them gets there.
 *
 * Univer reads the HTML, which stays so. What it made of it did not fit: a text
 * that began with a blank cell lost that cell and its first row moved over,
 * blank cells became empty texts and TRUE a word in the saved file, 12:30 from
 * Excel showed as 0.520833333333333, numbers kept as text lost their zeros, and
 * colours never reached the file. It also made six objects for every cell, five
 * seconds for a table of 20,000 rows; from `WIDE_CELLS` on the table is one
 * change here (wide-edits.ts).
 */
import {
  CellValueType,
  ColorKit,
  ErrorService,
  getNumfmtParseValueFilter,
  ICommandService,
  isFormulaString,
  isTextFormat,
  IUndoRedoService,
  IUniverInstanceService,
  LocaleService,
  ObjectMatrix,
  sequenceExecute,
  Tools,
  WrapStrategy,
  type ICellData,
  type IDocumentData,
  type IRange,
  type IStyleData,
  type Nullable,
  type Workbook,
  type Worksheet,
} from '@univerjs/core'
import {
  AddWorksheetMergeMutation,
  RemoveWorksheetMergeMutation,
  SetRangeValuesMutation,
  SetRangeValuesUndoMutationFactory,
  SetSelectionsOperation,
} from '@univerjs/sheets'
import {
  ISheetClipboardService,
  PREDEFINED_HOOK_NAME_PASTE,
  type IPasteHookValueType,
  type ISheetClipboardHook,
} from '@univerjs/sheets-ui'
import { quotedTextFormula } from '@genoffice/xlsx-gateway/gateway/csv-import'
import { getSystemShortDate } from '@genoffice/xlsx-gateway/shared/short-date'

import { crosses, rowSpans, takesContent, type DiscreteRange, type Place } from './cell-tiles'
import type { CellSpan } from './formula-runs'
import { growGridTo } from './grid-growth'
import { getLang } from './i18n/locale'
import { parseKoreanDateText } from './korean-date-input'
import { parseKoreanTimeText } from './korean-time'
import { parseClipboardText } from './paste-special'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { fontTextStyleOf, toRichTextDocument } from './univer-sync'
import { WIDE_CELLS, type StepMutations, type WideEdits } from './wide-edits'
import { contentsOver, formatsOver, looksOf, type CellValue } from './wide-grid'

/** What a text is once it is in a cell. */
export interface ReadCell {
  readonly value: CellValue
  readonly formula?: string
  /** The number format it brings along, as 50% and 2024-03-05 do. */
  readonly pattern?: string
}

/** The cells of another program, row by row. */
export interface OutsideTable {
  readonly height: number
  readonly width: number
  /** As they were written: a cell for text takes them so. */
  readonly texts: readonly string[]
  readonly cells: readonly ReadCell[]
  /** Only a table with formats has these; a text leaves the cells theirs. */
  readonly looks: readonly (IStyleData | null)[] | null
  readonly rich: ReadonlyMap<number, IDocumentData>
  /** Counted from the table's first cell. */
  readonly merges: readonly CellSpan[]
}

const BLANK: ReadCell = { value: null }
const PLAIN_NUMBER = /^-?\d+(?:\.\d+)?$/
/// 1,234.5 and 12.5%.
const AMOUNT = /^-?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/
const PERCENTAGE = /^-?\d+(?:\.\d+)?%$/
/// What amounts, dates and times are made of. To try whether a text is one
/// takes as long as all the rest there is to do for its cell.
const MAYBE_NUMBER =
  /^(?:[\d\s.,:/()%+\-'\u066B\u066C\p{Sc}]|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|[ap]m?|e)+$/iu
/// Before and after the number format of a cell, in front of its text. Unicode
/// keeps the character for such use inside a program.
const FORMAT_MARK = '\uFDD0'

/** Reads one text after another; most of a table's dates and percentages repeat. */
export function cellReader(): (text: string) => ReadCell {
  const known = new Map<string, ReadCell>()
  return (text) => {
    if (text === '') return BLANK
    const content = text.trim()
    if (PLAIN_NUMBER.test(content)) return { value: losesDigits(content) ? text : Number(content) }
    if (AMOUNT.test(content) || PERCENTAGE.test(content)) {
      const [whole, fine] = content.endsWith('%') ? ['0%', '0.00%'] : ['#,##0', '#,##0.00']
      return { value: amountOf(content), pattern: content.includes('.') ? fine : whole }
    }
    if (/^(?:true|false)$/i.test(content)) return { value: content.length === 4 }
    const isNumber = /\d/.test(content) && (MAYBE_NUMBER.test(content) || isKorean(content))
    if (!isNumber && !text.startsWith('=')) return { value: text }
    let cell = known.get(text)
    if (!cell) known.set(text, (cell = readUncommon(text, content)))
    return cell
  }
}

function readUncommon(text: string, content: string): ReadCell {
  // The way systems export a code so that it keeps its zeros.
  const quoted = quotedTextFormula(content)
  if (quoted !== null) return { value: quoted }
  if (isFormulaString(text)) return { value: null, formula: text }
  const date = isKorean(content) ? parseKoreanDateText(content) : null
  if (date !== null) return { value: date, pattern: getSystemShortDate() }
  const time = isKorean(content) ? parseKoreanTimeText(content) : null
  if (time) return time
  const [, hours, minutes, seconds = '0'] =
    /^(\d{1,4}):([0-5]\d)(?::([0-5]\d))?$/.exec(content) ?? []
  if (Number(hours) > 23) {
    const time = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)
    return { value: time / 86_400, pattern: '[h]:mm:ss' }
  }
  const parsed = getNumfmtParseValueFilter(content)
  if (typeof parsed?.v !== 'number') return { value: text }
  if (parsed.z) return { value: parsed.v, pattern: parsed.z }
  return { value: losesDigits(content) ? text : parsed.v }
}

/// 2026년 10월 29일 and 오후 2:30, as they are typed (korean-date-input.ts).
const isKorean = (content: string): boolean =>
  /\d\s*월\s*\d+\s*일|^오[전후]\s*\d|\d\s*시\s*\d+\s*분/.test(content) && getLang() === 'ko'

/// 12.3 times 0.01 is not the number that 12.3% is.
const amountOf = (content: string): number =>
  Number(content.replaceAll(',', '').replace('%', 'e-2'))

/// The numbers of cards and accounts are not for reckoning.
const losesDigits = (content: string): boolean =>
  Math.abs(Number(content)) > Number.MAX_SAFE_INTEGER

/** The cells of a text: tabs between columns, a cell with line breaks in quotes. */
export function tableOfText(text: string): OutsideTable {
  const rows = parseClipboardText(text)
  const width = rows.reduce((most, row) => Math.max(most, row.length), 0)
  const texts = new Array<string>(rows.length * width).fill('')
  const cells = new Array<ReadCell>(texts.length).fill(BLANK)
  const read = cellReader()
  rows.forEach((row, down) => {
    row.forEach((one, right) => {
      if (one === '') return
      texts[down * width + right] = one
      cells[down * width + right] = read(one)
    })
  })
  return { height: rows.length, width, texts, cells, looks: null, rich: new Map(), merges: [] }
}

/** What Univer reads out of a cell of an HTML table. */
export type HtmlCell = ICellData & { readonly rowSpan?: number; readonly colSpan?: number }

/** The cells of an HTML table. */
export function tableOfHtml(matrix: ObjectMatrix<HtmlCell>): OutsideTable {
  const { endRow, endColumn } = matrix.getDataRange()
  const [height, width] = [endRow + 1, endColumn + 1]
  const texts = new Array<string>(height * width).fill('')
  const cells = new Array<ReadCell>(texts.length).fill(BLANK)
  const looks = new Array<IStyleData | null>(texts.length).fill(null)
  const rich = new Map<number, IDocumentData>()
  const merges: CellSpan[] = []
  const read = cellReader()
  const tidy = styleTidier()
  matrix.forValue((row, column, cell) => {
    if (!cell) return
    const at = row * width + column
    const { v, p, s, rowSpan = 1, colSpan = 1 } = cell
    if (rowSpan > 1 || colSpan > 1) {
      merges.push({
        startRow: row,
        endRow: row + rowSpan - 1,
        startColumn: column,
        endColumn: column + colSpan - 1,
      })
    }
    looks[at] = tidy(s as Nullable<IStyleData>)
    if (typeof v === 'number') {
      texts[at] = String(v)
      const given = looks[at]?.n?.pattern
      cells[at] = given && given !== 'General' ? { value: v, pattern: given } : { value: v }
      return
    }
    const [written = '', pattern, content] = String(v ?? '').split(FORMAT_MARK)
    // Blanks around a text are how the HTML was written.
    const text = (content ?? written).replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '')
    if (text === '') return
    texts[at] = text
    if (p?.body && hasOwnLooks(p)) {
      rich.set(at, p)
      cells[at] = { value: text }
    } else {
      const cell = isTextFormat(pattern) ? { value: text } : read(text)
      cells[at] = pattern ? { ...cell, pattern } : cell
    }
  })
  return { height, width, texts, cells, looks, rich, merges }
}

/// Parts with formats of their own, or lines.
function hasOwnLooks({ body }: IDocumentData): boolean {
  const { dataStream = '', textRuns = [], customRanges = [] } = body ?? {}
  const text = dataStream.replace(/\r\n$/, '')
  return customRanges.length > 0 || /\r/.test(text) || textRuns.some(({ st }) => st < text.length)
}

/** Formats as the rest of the app knows them; cells that look the same get the same one. */
function styleTidier(): (style: Nullable<IStyleData>) => IStyleData | null {
  const known = new Map<string, IStyleData | null>()
  return (style) => {
    if (!style) return null
    const key = JSON.stringify(style)
    if (!known.has(key)) known.set(key, tidyStyle(style))
    return known.get(key)!
  }
}

/** The colours of a style from a page are what the page called them. */
export function tidyStyle(style: IStyleData): IStyleData {
  const { cl, bg, bd, ...rest } = style
  const tidied: IStyleData = { ...rest }
  const [text, fill] = [hexColor(cl?.rgb), hexColor(bg?.rgb)]
  if (text) tidied.cl = { rgb: text }
  if (fill) tidied.bg = { rgb: fill }
  if (bd) {
    tidied.bd = Object.fromEntries(
      Object.entries(bd).map(([side, edge]) => [
        side,
        edge && { ...edge, cl: { rgb: hexColor(edge.cl?.rgb) ?? '#000000' } },
      ]),
    )
  }
  return tidied
}

/** A colour as #RRGGBB, over white where it lets something through; undefined: none, or no colour. */
export function hexColor(color: Nullable<string>): string | undefined {
  if (!color) return undefined
  const kit = new ColorKit(color)
  if (!kit.isValid) return undefined
  const { r, g, b, a = 1 } = kit.toRgb()
  if (a === 0) return undefined
  const part = (one: number): string =>
    Math.round(one * a + 255 * (1 - a))
      .toString(16)
      .padStart(2, '0')
  return `#${part(r)}${part(g)}${part(b)}`.toUpperCase()
}

// ------------------------------------------------------------------ the paste

/// Univer keeps these to itself.
interface HtmlReader {
  convert(html: string): { cellMatrix: ObjectMatrix<HtmlCell> | null }
  _getStyle(node: Element, inherited: string): string
  _getMsoNumfmtForNode(node: Element): string | undefined
  _getCellTextAndRichText(cell: Element, style: string, skeleton: unknown): { cellText: string }
}
interface PasteTarget extends Place {
  readonly pastedRange: DiscreteRange
}
interface PasteData {
  readonly rowProperties: readonly unknown[]
  readonly colProperties: readonly unknown[]
  readonly cellMatrix: ObjectMatrix<ICellData> | null
}
interface PasteService {
  readonly _htmlToUSM: HtmlReader
  getClipboardHooks(): ISheetClipboardHook[]
  addClipboardHook(hook: ISheetClipboardHook): { dispose(): void }
  paste(item: ClipboardItem, pasteType?: IPasteHookValueType): Promise<boolean>
  legacyPaste(html?: string, text?: string, files?: File[]): Promise<boolean>
  rePasteWithPasteType(type: keyof typeof PREDEFINED_HOOK_NAME_PASTE): boolean
  updatePasteOptionsCache(cache: unknown): void
  setShowMenu(show: boolean): void
  _getPastedRange(cells: ObjectMatrix<ICellData>): PasteTarget | null
  _pasteUSM(
    data: PasteData,
    target: PasteTarget,
    type: IPasteHookValueType,
    from?: unknown,
  ): boolean
}

const { DEFAULT_PASTE, SPECIAL_PASTE_VALUE, SPECIAL_PASTE_FORMULA, SPECIAL_PASTE_FORMAT } =
  PREDEFINED_HOOK_NAME_PASTE
const { SPECIAL_PASTE_BESIDES_BORDER } = PREDEFINED_HOOK_NAME_PASTE
interface PasteKind {
  readonly content: boolean
  readonly look: boolean
  /** The cells keep the borders they have. */
  readonly noBorder?: true
}
/** What a paste takes from the table. */
const PASTES: Readonly<Record<string, PasteKind | undefined>> = {
  [DEFAULT_PASTE]: { content: true, look: true },
  [SPECIAL_PASTE_VALUE]: { content: true, look: false },
  [SPECIAL_PASTE_FORMULA]: { content: true, look: false },
  [SPECIAL_PASTE_FORMAT]: { content: false, look: true },
  [SPECIAL_PASTE_BESIDES_BORDER]: { content: true, look: true, noBorder: true },
}
/// Univer's hooks that write what this module writes.
const UNIVERS_OWN = new Set<string>(Object.keys(PASTES))
/// Formats that show no more of a number than its digits.
const DIGITS = /^(?:#,##)?0(?:\.0+)?%?(?:_[ )])?$/
/// Excel's names for the formats it does not spell out.
const NAMED_FORMATS: Readonly<Record<string, string | undefined>> = {
  Fixed: '0.00',
  Standard: '#,##0.00',
  Percent: '0.00%',
  Scientific: '0.00E+00',
}

export function installOutsidePaste(ctx: {
  readonly runtime: UniverRuntime
  readonly lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  readonly edits: WideEdits
}): { dispose(): void } {
  const { runtime, lazyWorkbookRef } = ctx
  const injector = runtime.univer.__getInjector()
  const commands = injector.get(ICommandService)
  const service = injector.get(ISheetClipboardService) as unknown as PasteService
  /// The tables behind the cells handed to Univer.
  const tables = new WeakMap<object, OutsideTable>()
  const sheetAt = ({ unitId, subUnitId }: Place): Nullable<Worksheet> =>
    injector.get(IUniverInstanceService).getUnit<Workbook>(unitId)?.getSheetBySheetId(subUnitId)

  const cellsOf = (table: OutsideTable): ObjectMatrix<ICellData> => {
    const matrix = matrixOf(table)
    tables.set(matrix, table)
    return matrix
  }

  // --------------------------------------------------------------- the HTML

  const reader = service._htmlToUSM
  const prototype = Object.getPrototypeOf(reader) as HtmlReader
  const originalConvert = reader.convert
  reader.convert = (html) => {
    const styles = new Map<string, string>()
    // Most cells of a table are written alike, and a style takes 60 lookups.
    reader._getStyle = (node, inherited) => {
      const own = node.getAttribute('style') ?? ''
      const key = [node.nodeName, node.className, node.id, own, inherited].join('\n')
      let style = styles.get(key)
      if (style === undefined) {
        styles.set(key, (style = prototype._getStyle.call(reader, node, inherited)))
      }
      return style
    }
    const formatOf = (cell: Element): { pattern?: string; isKnown?: boolean } => {
      const name = prototype._getMsoNumfmtForNode.call(reader, cell)
      if (!name || name === 'General') return {}
      const pattern = NAMED_FORMATS[name] ?? name
      if (isTextFormat(pattern)) return { pattern, isKnown: true }
      const content = cell.textContent.trim()
      const isAmount = [PLAIN_NUMBER, AMOUNT, PERCENTAGE].some((one) => one.test(content))
      const isKnown = isAmount ? DIGITS.test(pattern) : pattern.includes('월') && isKorean(content)
      return { pattern, isKnown }
    }
    // With a format Univer tries every text for a date first.
    reader._getMsoNumfmtForNode = (cell) => {
      const { pattern, isKnown } = formatOf(cell)
      return isKnown ? undefined : pattern
    }
    reader._getCellTextAndRichText = (cell, style, skeleton) => {
      const read = prototype._getCellTextAndRichText.call(reader, cell, style, skeleton)
      const { pattern, isKnown } = formatOf(cell)
      if (!isKnown) return read
      return { ...read, cellText: [FORMAT_MARK, pattern, FORMAT_MARK, read.cellText].join('') }
    }
    try {
      // A line break in a cell is followed by the blanks its line of HTML begins with.
      const read = originalConvert.call(reader, html.replace(/(<br\b[^>]*>)\s+/gi, '$1'))
      const { cellMatrix } = read
      return cellMatrix?.hasValue()
        ? { ...read, cellMatrix: cellsOf(tableOfHtml(cellMatrix)) }
        : read
    } finally {
      for (const name of READER_PARTS) delete (reader as Partial<HtmlReader>)[name]
    }
  }

  // --------------------------------------------------------------- the text

  const pasteText = (text: string, pasteType: IPasteHookValueType): boolean => {
    const cellMatrix = cellsOf(tableOfText(text))
    const target = service._getPastedRange(cellMatrix)
    const sheet = target && sheetAt(target)
    if (!target || !sheet) return false
    if (tornMerges(sheet, target.pastedRange)) {
      const words = injector.get(LocaleService)
      injector.get(ErrorService).emit(words.t('sheets-ui.clipboard.paste.overlappingMergedCells'))
      return false
    }
    return service._pasteUSM(
      { rowProperties: [], colProperties: [], cellMatrix },
      target,
      pasteType,
    )
  }

  const originalLegacy = service.legacyPaste
  service.legacyPaste = async (html, text, files) =>
    !html && !files && text && isTable(text)
      ? pasteText(text, DEFAULT_PASTE)
      : originalLegacy.call(service, html, text, files)

  const originalItem = service.paste
  service.paste = async (item, pasteType = DEFAULT_PASTE) => {
    if (item.types.includes('text/plain') && !item.types.some((type) => OTHERS.test(type))) {
      const text = await (await item.getType('text/plain')).text()
      if (isTable(text)) return pasteText(text, pasteType)
    }
    return originalItem.call(service, item, pasteType)
  }

  // ------------------------------------------------------ a table of any size

  /** What a cell of the table is where it goes: one for text keeps what was written. */
  const settle = (table: OutsideTable, at: number, there: string | undefined): ReadCell => {
    const cell = table.cells[at]!
    if (!isTextFormat(there) || cell.value === null) return cell
    return { value: table.texts[at]!, pattern: '@' }
  }

  const hook: ISheetClipboardHook = {
    id: 'ieum.outside-paste',
    // After Univer's own (0) and its formulas (10), before the formulas an HTML table names (20).
    priority: 15,
    onPasteCells(from, to, data, { pasteType }) {
      const table = from ? undefined : tables.get(data)
      const kind = PASTES[pasteType]
      const sheet = sheetAt(to as Place)
      if (!table || !kind || !sheet || (!table.looks && !kind.content)) {
        return { redos: [], undos: [] }
      }
      const lookAt = looksOf(sheet)
      const plain = plainLook(lazyWorkbookRef.current)
      const cellValue: Record<number, Record<number, ICellData>> = {}
      to.range.rows.forEach((row, down) => {
        const line: Record<number, ICellData> = (cellValue[row] = {})
        to.range.cols.forEach((column, right) => {
          const at = (down % table.height) * table.width + (right % table.width)
          const there = lookAt(row, column).style?.n?.pattern
          const cell = settle(table, at, there)
          const look = kind.look ? lookOf(table, at, cell, there) : undefined
          const s = look && table.looks ? { ...plain, ...look } : look
          if (kind.noBorder) delete s?.bd
          const p = table.rich.get(at) ?? linesOf(cell, sheet, row, column)
          line[column] = { ...(kind.content ? contentOf(cell, p) : {}), ...(s ? { s } : {}) }
        })
      })
      const params = { unitId: to.unitId!, subUnitId: to.subUnitId!, cellValue }
      const { id } = SetRangeValuesMutation
      return {
        redos: [{ id, params }],
        undos: [{ id, params: SetRangeValuesUndoMutationFactory(injector, params) }],
      }
    },
  }
  const added = service.addClipboardHook(hook)

  /// Univer gives every cell of a text its default format; those of the cells
  /// it goes to are to stay.
  const withoutUnivers = (paste: () => boolean): boolean => {
    const own = service.getClipboardHooks().flatMap((one) => {
      const { id, onPasteCells } = one
      return UNIVERS_OWN.has(id) && onPasteCells ? [{ one, onPasteCells }] : []
    })
    for (const { one } of own) one.onPasteCells = () => ({ redos: [], undos: [] })
    try {
      return paste()
    } finally {
      for (const { one, onPasteCells } of own) one.onPasteCells = onPasteCells
    }
  }

  // ----------------------------------------------------------- a great table

  let lastPaste: { table: OutsideTable; target: PasteTarget; step: unknown } | null = null

  const pasteWide = (
    table: OutsideTable,
    target: PasteTarget,
    pasteType: IPasteHookValueType,
  ): boolean | undefined => {
    const { unitId, subUnitId, pastedRange } = target
    const { rows, cols } = pastedRange
    const kind = PASTES[pasteType]
    const state = lazyWorkbookRef.current
    const sheet = sheetAt(target)
    if (!kind || kind.noBorder || !sheet) return undefined
    if (rows.length * cols.length < WIDE_CELLS) return undefined
    if (!takesContent(runtime, state, unitId, subUnitId)) return undefined
    if (state!.formulaMode && table.cells.some(({ formula }) => formula)) return undefined
    const [startColumn, endColumn] = [cols[0]!, cols.at(-1)!]
    const areas = rowSpans(rows).map(([startRow, endRow]) => ({
      ...{ startRow, endRow, startColumn, endColumn },
    }))
    const looks = kind.look && table.looks !== null
    const merges = looks ? mergesOf(table, pastedRange, sheet, target, areas) : NO_MERGES
    if (!merges || !growGridTo(runtime, subUnitId, rows.at(-1)! + 1, endColumn + 1))
      return undefined
    const lookAt = looksOf(sheet)
    const placed = (down: number, right: number) => {
      const at = (down % table.height) * table.width + (right % table.width)
      const there = lookAt(rows[down]!, cols[right]!)
      return { at, there, cell: settle(table, at, there.style?.n?.pattern) }
    }
    const content = contentsOver(pastedRange, (down, right) => {
      if (!kind.content) return null
      const { at, cell } = placed(down, right)
      const p = table.rich.get(at) ?? linesOf(cell, sheet, rows[down]!, cols[right]!)
      return p ? { ...cell, p } : cell
    })
    const formats = formatsOver(pastedRange, (down, right) => {
      if (!kind.look) return null
      const { at, there, cell } = placed(down, right)
      const look = lookOf(table, at, cell, there.style?.n?.pattern)
      if (!look) return null
      if (table.looks) {
        const style = () => (Object.keys(look).length > 0 ? look : null)
        return { from: [table.looks[at], cell.pattern], style }
      }
      const from = [cell.pattern, hasLines(cell.value), ...there.from]
      return { from, style: () => ({ ...there.style, ...look }) }
    })
    const range = {
      ...{ startRow: rows[0]!, endRow: rows.at(-1)!, startColumn, endColumn },
    }
    const primary = {
      ...{ actualRow: range.startRow, actualColumn: startColumn },
      ...{ ...range, endRow: range.startRow, endColumn: startColumn },
      ...{ isMerged: false, isMergedMainCell: false },
    }
    const selections = [{ range, primary, style: null }]
    const selected = { id: SetSelectionsOperation.id, params: { unitId, subUnitId, selections } }
    const pasted = ctx.edits.write(
      { unitId, sheetId: subUnitId },
      { areas, ...content, formats },
      {
        first: merges.first,
        then: { redos: [...merges.then.redos, selected], undos: merges.then.undos },
      },
    )
    if (!pasted) return false
    lastPaste = { table, target, step: injector.get(IUndoRedoService).pitchTopUndoElement() }
    if (table.looks) {
      const lines = { rowProperties: [], colProperties: [], cellMatrix: new ObjectMatrix() }
      service.updatePasteOptionsCache({ target, ...lines, pasteType })
      service.setShowMenu(true)
    }
    return true
  }

  const originalCells = service._pasteUSM
  service._pasteUSM = (data, target, pasteType, from) => {
    const table = !from && data.cellMatrix ? tables.get(data.cellMatrix) : undefined
    lastPaste = null
    const paste = () => originalCells.call(service, data, target, pasteType, from)
    const wide = table && pasteWide(table, target, pasteType)
    return wide ?? (table?.looks === null ? withoutUnivers(paste) : paste())
  }

  /// The menu beside a paste: the same table once more, in another way.
  const originalAgain = service.rePasteWithPasteType
  service.rePasteWithPasteType = (type) => {
    const undoRedo = injector.get(IUndoRedoService)
    const top = undoRedo.pitchTopUndoElement()
    if (!lastPaste || !top || lastPaste.step !== top) return originalAgain.call(service, type)
    const { table, target } = lastPaste
    if (!sequenceExecute(top.undoMutations, commands).result) return false
    undoRedo.popUndoToRedo()
    const data = { rowProperties: [], colProperties: [], cellMatrix: cellsOf(table) }
    return service._pasteUSM(data, target, PREDEFINED_HOOK_NAME_PASTE[type])
  }

  return {
    dispose() {
      added.dispose()
      reader.convert = originalConvert
      service.legacyPaste = originalLegacy
      service.paste = originalItem
      service._pasteUSM = originalCells
      service.rePasteWithPasteType = originalAgain
    },
  }
}

const READER_PARTS = ['_getStyle', '_getMsoNumfmtForNode', '_getCellTextAndRichText'] as const
/// With one of these on the clipboard the text is not all there is.
const OTHERS = /^(?:text\/html|image\/)/
const isTable = (text: string): boolean => /[\t\n]/.test(text)

const NO_STEPS: StepMutations = { redos: [], undos: [] }
const NO_MERGES = { first: NO_STEPS, then: NO_STEPS }

/** The table as Univer's hooks read one. */
function matrixOf({ height, width, cells, texts, looks, rich, merges }: OutsideTable) {
  const matrix = new ObjectMatrix<HtmlCell>()
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const at = row * width + column
      const { value, formula } = cells[at]!
      const [p, s] = [rich.get(at), looks?.[at]]
      const v = formula ?? (typeof value === 'boolean' ? texts[at] : value)
      matrix.setValue(row, column, { v, ...(p ? { p } : {}), ...(s ? { s } : {}) })
    }
  }
  for (const { startRow, endRow, startColumn, endColumn } of merges) {
    const [rowSpan, colSpan] = [endRow - startRow + 1, endColumn - startColumn + 1]
    const cell = matrix.getValue(startRow, startColumn)
    matrix.setValue(startRow, startColumn, { ...cell, rowSpan, colSpan })
  }
  return matrix as ObjectMatrix<ICellData>
}

/// Merges that reach over the edge of the cells.
function tornMerges(sheet: Worksheet, { rows, cols }: DiscreteRange): boolean {
  const areas = rowSpans(rows).map(([startRow, endRow]) => ({
    ...{ startRow, endRow, startColumn: cols[0]!, endColumn: cols.at(-1)! },
  }))
  return sheet
    .getMergeData()
    .some((merge) => areas.some((area) => crosses(merge, area)) && !areas.some(holds(merge)))
}

const holds =
  (merge: CellSpan) =>
  (area: CellSpan): boolean =>
    merge.startRow >= area.startRow &&
    merge.endRow <= area.endRow &&
    merge.startColumn >= area.startColumn &&
    merge.endColumn <= area.endColumn

/** All that Univer keeps of a cell's content. */
function contentOf({ value, formula }: ReadCell, p: IDocumentData | undefined): ICellData {
  const empty = { v: null, f: null, si: null, p: null }
  if (formula) return { ...empty, f: formula }
  if (value === null) return empty
  if (p) return { ...empty, p: Tools.deepClone(p), v: String(value) }
  if (typeof value === 'boolean') return { ...empty, v: Number(value), t: CellValueType.BOOLEAN }
  const t = typeof value === 'number' ? CellValueType.NUMBER : CellValueType.STRING
  return { ...empty, v: value, t }
}

/** The format a cell gets; undefined: it keeps its own. `there`: its number format so far. */
function lookOf(
  { looks }: OutsideTable,
  at: number,
  { value, pattern }: ReadCell,
  there: string | undefined,
): IStyleData | undefined {
  if (looks) {
    const { n: _format, ...look } = looks[at] ?? {}
    return pattern ? { ...look, n: { pattern } } : look
  }
  // A number typed into a cell that has a format is shown in that one.
  const isPlain = there === undefined || there === 'General'
  const look = {
    ...(pattern && isPlain ? { n: { pattern } } : {}),
    ...(hasLines(value) ? { tb: WrapStrategy.WRAP } : {}),
  }
  return Object.keys(look).length > 0 ? look : undefined
}

const hasLines = (value: CellValue): value is string =>
  typeof value === 'string' && value.includes('\n')

/** A text with line breaks as the grid shows one. */
function linesOf(
  { value }: ReadCell,
  sheet: Worksheet,
  row: number,
  column: number,
): IDocumentData | undefined {
  if (!hasLines(value)) return undefined
  return toRichTextDocument(value, [], fontTextStyleOf(sheet.getComposedCellStyle(row, column)))!
}

/// What a cell without formats looks like, spelled out: Univer adds the
/// formats of a paste to those that were there.
function plainLook(state: LazyWorkbookState | null): IStyleData {
  const normal = state?.file.styles?.[0]
  const look = {
    ...{ ff: normal?.fontFamily ?? 'Calibri', fs: normal?.fontSize ?? 11 },
    ...{ bl: 0, it: 0, ul: { s: 0 }, st: { s: 0 }, cl: null, bg: null, n: null },
    ...{ ht: 0, vt: 0, tb: 0, tr: { a: 0, v: 0 }, pd: { t: 0, r: 2, b: 2, l: 2 } },
    bd: { t: null, r: null, b: null, l: null },
  }
  return look as unknown as IStyleData
}

/** The merges to undo in the target and those of the table; null: this is not the way. */
function mergesOf(
  { merges, height, width }: OutsideTable,
  { rows, cols }: DiscreteRange,
  sheet: Worksheet,
  { unitId, subUnitId }: Place,
  areas: readonly CellSpan[],
): { first: StepMutations; then: StepMutations } | null {
  if (merges.length > 0 && areas.length > 1) return null
  const there = sheet.getMergeData().filter((merge) => areas.some((area) => crosses(merge, area)))
  const made: IRange[] = []
  for (let down = 0; down < rows.length; down += height) {
    for (let right = 0; right < cols.length; right += width) {
      const [row, column] = [rows[down]!, cols[right]!]
      for (const merge of merges) {
        made.push({
          startRow: merge.startRow + row,
          endRow: merge.endRow + row,
          startColumn: merge.startColumn + column,
          endColumn: merge.endColumn + column,
        })
      }
    }
  }
  const step = (redo: string, undo: string, ranges: readonly IRange[]): StepMutations => {
    if (ranges.length === 0) return NO_STEPS
    const params = () => ({ unitId, subUnitId, ranges: ranges.map((range) => ({ ...range })) })
    return { redos: [{ id: redo, params: params() }], undos: [{ id: undo, params: params() }] }
  }
  const [add, remove] = [AddWorksheetMergeMutation.id, RemoveWorksheetMergeMutation.id]
  return { first: step(remove, add, there), then: step(add, remove, made) }
}
