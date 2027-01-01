/**
 * Web-table paste layout: a table copied from a website, a spreadsheet or
 * another word processor lost its lines, column widths and cell padding,
 * because the table parse rules read no CSS.
 *
 * Two steps, the way the font lane works (paste-web-html.ts):
 *  1. `normalizeWebTableLayout` works out the layout at the HTML level and
 *     writes it onto marker attributes of the table and its cells.
 *  2. The parse rules of the table and cell nodes turn the markers into the
 *     attributes the renderer and the docx writer already know
 *     (`readWebTableMarker`, `readWebCellMarker`).
 *
 * Lines are resolved per grid edge like a browser's collapsed borders: the
 * cells on both sides, their rows, row groups and the table all compete and the
 * widest wins. A kind of edge (frame side, inside horizontal, inside vertical)
 * that looks the same everywhere goes on the table, so rows added later look
 * right; the others go on the cells. A table with no visible line at all is
 * left as it was.
 *
 * Only foreign fragments are normalized (the caller checks
 * `isForeignPasteHtml`), but any clipboard HTML can carry the markers, so the
 * readers accept nothing they have not checked: the values end up in inline
 * CSS and in the document XML.
 *
 * A paste into an existing table takes no markers at all (`markPastedTables`):
 * its cells join that table, and a column width they brought along would be
 * taken over by every row of it.
 *
 * `cellspacing` is not carried: the docx writer has no place for it on a new
 * table, so the screen would show gaps that the saved file does not have.
 */
import type { CellBorder, CellBorders, CellMargins, TableBorders } from '@genoffice/docx-engine'
import type { EditorState } from '@tiptap/pm/state'
import { isInTable } from '@tiptap/pm/tables'

const TABLE_MARKER = 'data-iu-tbl'
const CELL_MARKER = 'data-iu-cell'

const TWIPS_PER_PX = 15
/** CSS px → w:sz (eighths of a point) */
const EIGHTHS_PER_PX = 6
/** the width the docx writer gives a new table without column widths (9360 twips) */
const FULL_WIDTH_PX = 624
/** narrower than this per column, a declared table width says nothing useful */
const MIN_COLUMN_PX = 16
/** Word refuses tables with more columns */
const MAX_COLUMNS = 63
/** spans can claim a grid far larger than the cells that make it */
const MAX_GRID_SLOTS = 1_000_000
const MAX_MARGIN_TWIPS = 1440
const DEFAULT_FONT_PX = 16

const SIDES = ['top', 'right', 'bottom', 'left'] as const
type Side = (typeof SIDES)[number]
const EDGE_KINDS = ['top', 'right', 'bottom', 'left', 'insideH', 'insideV'] as const
type EdgeKind = (typeof EDGE_KINDS)[number]
const LINE_STYLES = ['none', 'single', 'double', 'dashed', 'dotted'] as const

const NO_LINE: CellBorder = { style: 'none' }

export interface WebTableLayout {
  borders?: TableBorders
  colWidthsPct?: number[]
  widthPx?: number
  cellMar?: CellMargins
}

export interface WebCellLayout {
  borders?: CellBorders
  cellMar?: CellMargins
  colwidth?: number[]
}

// ── reading the markers (schema side) ──────────────────────────────────────

/** Table attributes of a marked `<table>`; nothing for one without a usable marker. */
export function readWebTableMarker(element: HTMLElement): WebTableLayout {
  const raw = readRecord(element, TABLE_MARKER)
  if (!raw) return {}
  const borders = checkedLines(raw.borders, EDGE_KINDS)
  const colWidthsPct = checkedNumbers(raw.colWidthsPct, 100)
  const widthPx = checkedNumber(raw.widthPx, 1, FULL_WIDTH_PX)
  const cellMar = checkedMargins(raw.cellMar)
  return {
    ...(borders ? { borders } : {}),
    ...(colWidthsPct ? { colWidthsPct } : {}),
    ...(widthPx !== null ? { widthPx } : {}),
    ...(cellMar ? { cellMar } : {}),
  }
}

/** Cell attributes of a marked `<td>`/`<th>`. */
export function readWebCellMarker(element: HTMLElement): WebCellLayout {
  const raw = readRecord(element, CELL_MARKER)
  if (!raw) return {}
  const borders = checkedLines(raw.borders, SIDES)
  const cellMar = checkedMargins(raw.cellMar)
  const colwidth = checkedNumbers(raw.colwidth, FULL_WIDTH_PX)
  return {
    ...(borders ? { borders } : {}),
    ...(cellMar ? { cellMar } : {}),
    ...(colwidth ? { colwidth } : {}),
  }
}

function readRecord(element: HTMLElement, name: string): Record<string, unknown> | null {
  const value = element.getAttribute(name)
  if (!value) return null
  try {
    return asRecord(JSON.parse(value))
  } catch {
    return null
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function checkedNumber(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && value >= min && value <= max ? value : null
}

function checkedNumbers(value: unknown, max: number): number[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_COLUMNS) return null
  return value.every((n) => checkedNumber(n, 0, max) !== null && n > 0) ? (value as number[]) : null
}

function checkedLines<K extends string>(
  value: unknown,
  kinds: readonly K[],
): Partial<Record<K, CellBorder>> | null {
  const raw = asRecord(value)
  if (!raw) return null
  const out: Partial<Record<K, CellBorder>> = {}
  for (const kind of kinds) {
    const line = asRecord(raw[kind])
    const style = LINE_STYLES.find((known) => known === line?.style)
    if (!line || !style) continue
    if (style === 'none') {
      out[kind] = NO_LINE
      continue
    }
    const szEighths = checkedNumber(line.szEighths, 2, 96)
    const color = typeof line.color === 'string' ? line.color : ''
    if (szEighths === null || !/^(?:auto|[0-9A-F]{6})$/.test(color)) continue
    out[kind] = { style, szEighths, color }
  }
  return Object.keys(out).length > 0 ? out : null
}

function checkedMargins(value: unknown): CellMargins | null {
  const raw = asRecord(value)
  if (!raw) return null
  const out: CellMargins = {}
  for (const side of SIDES) {
    const twips = checkedNumber(raw[side], 0, MAX_MARGIN_TWIPS)
    if (twips !== null) out[side] = twips
  }
  return Object.keys(out).length > 0 ? out : null
}

// ── writing the markers (HTML side) ────────────────────────────────────────

/**
 * The paste lane's step: marks the tables of a foreign fragment that will stand
 * as tables of their own. With the caret or a cell selection in a table
 * (`isInTable`, what the table plugin's paste asks too) the pasted cells go into
 * that table, which keeps its own widths, lines and padding.
 */
export function markPastedTables(html: string, foreign: boolean, state?: EditorState): string {
  if (state && isInTable(state)) return withoutMarkers(html)
  return foreign ? normalizeWebTableLayout(html) : html
}

/** Markers the clipboard already carried, taken out; anything else is returned as it came. */
function withoutMarkers(html: string): string {
  if (!html.includes(TABLE_MARKER) && !html.includes(CELL_MARKER)) return html
  try {
    const { body } = new window.DOMParser().parseFromString(html, 'text/html')
    removeMarkers(body)
    return body.innerHTML
  } catch {
    return html
  }
}

function removeMarkers(root: Element): void {
  for (const marked of root.querySelectorAll(`[${TABLE_MARKER}],[${CELL_MARKER}]`)) {
    marked.removeAttribute(TABLE_MARKER)
    marked.removeAttribute(CELL_MARKER)
  }
}

/**
 * Write each table's layout onto the markers. Returns the input unchanged when
 * the fragment has no table or cannot be read.
 */
export function normalizeWebTableLayout(html: string): string {
  if (!/<table/i.test(html)) return html
  try {
    const doc = new window.DOMParser().parseFromString(html, 'text/html')
    const body = doc.body
    // markers are ours alone: whatever the source put there goes
    removeMarkers(body)
    const tables = [...body.querySelectorAll('table')].filter(
      (table) => !table.classList.contains('doc-table'),
    )
    if (tables.length === 0) return html
    const styles = new StyleReader(doc)
    for (const table of tables) markTable(table, styles)
    return body.innerHTML
  } catch {
    return html
  }
}

interface GridCell {
  element: HTMLTableCellElement
  top: number
  left: number
  /** exclusive */
  bottom: number
  right: number
}

interface Grid {
  rows: HTMLTableRowElement[]
  columns: number
  cells: GridCell[]
  /** row by row: the index of the cell that covers the slot, -1 for none */
  slots: Int32Array
}

function markTable(table: HTMLTableElement, styles: StyleReader): void {
  const grid = gridOf(table)
  if (!grid) return
  const tableLayout: WebTableLayout = {}
  const cellLayouts: WebCellLayout[] = grid.cells.map(() => ({}))
  setLines(table, grid, styles, tableLayout, cellLayouts)
  setMargins(table, grid, styles, tableLayout, cellLayouts)
  // rows of a table inside a cell end up in this one, so its columns are not a grid
  const nested = table.querySelector('table') || table.parentElement?.closest('table')
  if (!nested) setWidths(table, grid, styles, tableLayout, cellLayouts)
  setMarker(table, TABLE_MARKER, tableLayout)
  grid.cells.forEach((cell, i) => setMarker(cell.element, CELL_MARKER, cellLayouts[i]!))
}

function setMarker(element: Element, name: string, layout: object): void {
  if (Object.keys(layout).length > 0) element.setAttribute(name, JSON.stringify(layout))
}

/** The table's own cells on the grid, in document order (the order the parser reads them in). */
function gridOf(table: HTMLTableElement): Grid | null {
  const rows = [...table.querySelectorAll('tr')].filter((row) => row.closest('table') === table)
  const cells: GridCell[] = []
  /** per column: the first row that is free again below a row span */
  const busyUntil: number[] = []
  let columns = 0
  for (const [top, row] of rows.entries()) {
    let left = 0
    for (const element of row.cells) {
      while ((busyUntil[left] ?? 0) > top) left++
      const right = left + Math.max(1, element.colSpan)
      // 0 = down to the last row
      const bottom = Math.min(rows.length, element.rowSpan > 0 ? top + element.rowSpan : Infinity)
      for (let column = left; column < right; column++) busyUntil[column] = bottom
      cells.push({ element, top, left, bottom, right })
      columns = Math.max(columns, right)
      left = right
    }
  }
  if (cells.length === 0 || rows.length * columns > MAX_GRID_SLOTS) return null
  const slots = new Int32Array(rows.length * columns).fill(-1)
  for (const [index, cell] of cells.entries()) {
    for (let row = cell.top; row < cell.bottom; row++) {
      slots.fill(index, row * columns + cell.left, row * columns + cell.right)
    }
  }
  return { rows, columns, cells, slots }
}

interface Line {
  px: number
  style: (typeof LINE_STYLES)[number]
  color: string
}

type Lines = Partial<Record<Side, Line | null>>

function setLines(
  table: HTMLTableElement,
  grid: Grid,
  styles: StyleReader,
  tableLayout: WebTableLayout,
  cellLayouts: WebCellLayout[],
): void {
  const { rows, columns, cells, slots } = grid
  const height = rows.length
  /** edge above row r at column c, and edge left of column c in row r */
  const across: Array<Line | undefined> = new Array((height + 1) * columns)
  const down: Array<Line | undefined> = new Array(height * (columns + 1))
  let drawn = false
  const compete = (edges: Array<Line | undefined>, at: number, line: Line): void => {
    if (line.px > (edges[at]?.px ?? 0)) edges[at] = line
    drawn = true
  }
  const box = (lines: Lines, top: number, left: number, bottom: number, right: number): void => {
    for (let c = left; c < right; c++) {
      if (lines.top) compete(across, top * columns + c, lines.top)
      if (lines.bottom) compete(across, bottom * columns + c, lines.bottom)
    }
    for (let r = top; r < bottom; r++) {
      if (lines.left) compete(down, r * (columns + 1) + left, lines.left)
      if (lines.right) compete(down, r * (columns + 1) + right, lines.right)
    }
  }

  // a `border` attribute draws a thin line around every cell that does not say otherwise
  const attribute = table.getAttribute('border')
  const legacy: Line | null =
    attribute !== null && Number.parseInt(attribute, 10) !== 0
      ? { px: 1, style: 'single', color: 'auto' }
      : null
  const own = styles.lines(table)
  if (legacy) for (const side of SIDES) if (own[side] === undefined) own[side] = legacy
  box(own, 0, 0, height, columns)
  let groupTop = 0
  for (const [r, row] of rows.entries()) {
    box(styles.lines(row), r, 0, r + 1, columns)
    if (rows[r + 1]?.parentElement === row.parentElement) continue
    const group = row.parentElement
    if (group && group !== table) box(styles.lines(group), groupTop, 0, r + 1, columns)
    groupTop = r + 1
  }
  for (const cell of cells) {
    const lines = styles.lines(cell.element)
    const all = legacy
      ? Object.fromEntries(SIDES.map((s) => [s, lines[s] === undefined ? legacy : lines[s]]))
      : lines
    box(all, cell.top, cell.left, cell.bottom, cell.right)
  }
  if (!drawn) return

  // one look for a whole kind of edge → the table draws it
  const looks = new Map<EdgeKind, { line: Line | undefined; same: boolean }>()
  const see = (kind: EdgeKind, line: Line | undefined): void => {
    const look = looks.get(kind)
    if (!look) looks.set(kind, { line, same: true })
    else if (look.same && !sameLine(look.line, line)) look.same = false
  }
  for (let r = 0; r <= height; r++) {
    for (let c = 0; c < columns; c++) {
      const above = r > 0 ? slots[(r - 1) * columns + c]! : -1
      const below = r < height ? slots[r * columns + c]! : -1
      if (above === below) continue
      see(r === 0 ? 'top' : r === height ? 'bottom' : 'insideH', across[r * columns + c])
    }
  }
  for (let r = 0; r < height; r++) {
    for (let c = 0; c <= columns; c++) {
      const before = c > 0 ? slots[r * columns + c - 1]! : -1
      const after = c < columns ? slots[r * columns + c]! : -1
      if (before === after) continue
      see(c === 0 ? 'left' : c === columns ? 'right' : 'insideV', down[r * (columns + 1) + c])
    }
  }
  // a table of one row or one column has no inside edge of that kind to go by:
  // in a plain grid it gets the grid's line, for the rows added later
  const [first, ...others] = [...looks.values()]
  const plain = first!.same && others.every((o) => o.same && sameLine(o.line, first!.line))
  const borders: TableBorders = {}
  for (const kind of EDGE_KINDS) {
    const look = looks.get(kind) ?? { line: first!.line, same: plain }
    borders[kind] = look.same && look.line ? toBorder(look.line) : NO_LINE
  }
  tableLayout.borders = borders

  for (const [i, cell] of cells.entries()) {
    const cellBorders: CellBorders = {}
    const put = (side: Side, kind: EdgeKind, segments: Array<Line | undefined>): void => {
      // the renderer finds the bottom frame by the last row, where a cell that
      // spans down to it does not stand
      const reachesFrame = kind === 'bottom' && cell.bottom - cell.top > 1
      if (looks.get(kind)?.same && !reachesFrame) return
      const line = segments.reduce((a, b) => ((b?.px ?? 0) > (a?.px ?? 0) ? b : a), undefined)
      if (line) cellBorders[side] = toBorder(line)
    }
    const span = (row: number) =>
      across.slice(row * columns + cell.left, row * columns + cell.right)
    const run = (column: number) => {
      const segments: Array<Line | undefined> = []
      for (let r = cell.top; r < cell.bottom; r++) segments.push(down[r * (columns + 1) + column])
      return segments
    }
    put('top', cell.top === 0 ? 'top' : 'insideH', span(cell.top))
    put('right', cell.right === columns ? 'right' : 'insideV', run(cell.right))
    put('bottom', cell.bottom === height ? 'bottom' : 'insideH', span(cell.bottom))
    put('left', cell.left === 0 ? 'left' : 'insideV', run(cell.left))
    if (Object.keys(cellBorders).length > 0) cellLayouts[i]!.borders = cellBorders
  }
}

function sameLine(a: Line | undefined, b: Line | undefined): boolean {
  if (!a || !b) return a === b
  return a === b || (a.px === b.px && a.style === b.style && a.color === b.color)
}

function toBorder(line: Line): CellBorder {
  return {
    style: line.style,
    szEighths: Math.min(96, Math.max(2, Math.round(line.px * EIGHTHS_PER_PX))),
    color: line.color,
  }
}

/** The most common padding goes on the table; cells that differ carry their own. */
function setMargins(
  table: HTMLTableElement,
  grid: Grid,
  styles: StyleReader,
  tableLayout: WebTableLayout,
  cellLayouts: WebCellLayout[],
): void {
  // cellpadding="0" is what spreadsheets write by habit, not a wish for text on the line
  const attribute = styles.length(table.getAttribute('cellpadding') ?? '', table).px
  const fallback = attribute !== null && attribute > 0 ? toTwips(attribute) : null
  const seen = new Map<string, { margins: CellMargins; count: number }>()
  const keys = grid.cells.map(({ element }) => {
    const margins: CellMargins = {}
    for (const side of SIDES) {
      const px = styles.length(styles.value(element, `padding-${side}`), element).px
      const twips = px !== null && px >= 0 ? toTwips(px) : fallback
      if (twips !== null) margins[side] = twips
    }
    const key = JSON.stringify(margins)
    if (key === '{}') return null
    const entry = seen.get(key)
    if (entry) entry.count++
    else seen.set(key, { margins, count: 1 })
    return key
  })
  let common: string | null = null
  for (const [key, { count }] of seen) {
    if (common === null || count > seen.get(common)!.count) common = key
  }
  if (common === null) return
  tableLayout.cellMar = seen.get(common)!.margins
  keys.forEach((key, i) => {
    if (key !== null && key !== common) cellLayouts[i]!.cellMar = seen.get(key)!.margins
  })
}

function toTwips(px: number): number {
  return Math.min(MAX_MARGIN_TWIPS, Math.round(px * TWIPS_PER_PX))
}

interface Length {
  px: number | null
  pct: number | null
}

/**
 * Column proportions, and the width in px when the table is narrower than the
 * text. A wider one fills the text column as before, so it stays on the paper.
 */
function setWidths(
  table: HTMLTableElement,
  grid: Grid,
  styles: StyleReader,
  tableLayout: WebTableLayout,
  cellLayouts: WebCellLayout[],
): void {
  const { columns, cells } = grid
  if (columns > MAX_COLUMNS) return
  const widthOf = (element: Element): Length => {
    const styled = styles.length(styles.value(element, 'width'), element)
    if (styled.px !== null || styled.pct !== null) return styled
    return styles.length(element.getAttribute('width') ?? '', element)
  }
  const declared: Array<Length | undefined> = []
  for (const group of table.children) {
    if (group.tagName !== 'COLGROUP') continue
    for (const col of group.children) {
      const count = Math.min(Math.max(1, (col as HTMLTableColElement).span || 1), MAX_COLUMNS)
      for (let i = 0; i < count && declared.length < columns; i++) declared.push(widthOf(col))
    }
  }
  const known = (length: Length | undefined): boolean =>
    length !== undefined && ((length.px ?? 0) > 0 || (length.pct ?? 0) > 0)
  for (const cell of cells) {
    if (cell.right - cell.left === 1 && !known(declared[cell.left])) {
      declared[cell.left] = widthOf(cell.element)
    }
  }

  const own = widthOf(table)
  const pxSum = Array.from({ length: columns }, (_, c) => declared[c]?.px ?? 0)
  const allPx = pxSum.every((px) => px > 0)
  let total: number | null = null
  if (own.px !== null && own.px >= columns * MIN_COLUMN_PX) total = own.px
  else if (own.pct !== null && own.pct > 0) total = (FULL_WIDTH_PX * own.pct) / 100
  else if (allPx) total = pxSum.reduce((sum, px) => sum + px, 0)

  const shares = columnShares(declared, columns, total)
  if (shares) tableLayout.colWidthsPct = shares
  if (total === null || total >= FULL_WIDTH_PX || total < columns * MIN_COLUMN_PX) return
  // like a column drag: the px live on every cell, and the save reads them there
  const widths = (shares ?? Array.from({ length: columns }, () => 100 / columns)).map((share) =>
    Math.max(1, Math.round((share / 100) * total)),
  )
  tableLayout.widthPx = Math.min(
    FULL_WIDTH_PX,
    widths.reduce((sum, width) => sum + width, 0),
  )
  cells.forEach((cell, i) => {
    cellLayouts[i]!.colwidth = widths.slice(cell.left, cell.right)
  })
}

/** Percentages that add up to 100, or null when the source does not say enough. */
function columnShares(
  declared: ReadonlyArray<Length | undefined>,
  columns: number,
  total: number | null,
): number[] | null {
  const width = (c: number): Length => declared[c] ?? { px: null, pct: null }
  const every = Array.from({ length: columns }, (_, c) => width(c))
  let parts: Array<number | null>
  if (!every.some((w) => (w.px ?? 0) > 0)) parts = every.map((w) => w.pct)
  else if (!every.some((w) => (w.pct ?? 0) > 0)) {
    parts = every.map((w) => (w.px === null ? null : total ? (w.px / total) * 100 : w.px))
  } else if (total) {
    parts = every.map((w) => w.pct ?? (w.px === null ? null : (w.px / total) * 100))
  } else return null
  const missing = parts.filter((part) => part === null).length
  if (missing === columns) return null
  const sum = parts.reduce<number>((acc, part) => acc + (part ?? 0), 0)
  if (missing > 0) {
    // columns without a width share what the others leave
    const relative = total !== null || !every.some((w) => (w.px ?? 0) > 0)
    if (!relative || sum >= 100) return null
    parts = parts.map((part) => part ?? (100 - sum) / missing)
  }
  const whole = parts.reduce<number>((acc, part) => acc + (part ?? 0), 0)
  if (!(whole > 0) || !Number.isFinite(whole)) return null
  // a hidden column keeps a sliver: the grid has no zero-width columns
  const shares = parts.map((part) => Math.max(0.5, ((part ?? 0) / whole) * 100))
  const scale = shares.reduce((acc, share) => acc + share, 0) / 100
  return shares.map((share) => Math.round((share / scale) * 100) / 100)
}

// ── reading CSS ────────────────────────────────────────────────────────────

/**
 * Declared styles of the fragment's elements: the inline style, then the
 * fragment's own `<style>` rules for a class or a tag. Spreadsheets put every
 * cell's lines and padding in such classes and nothing inline. Other selectors
 * are ignored; browsers inline what they copy.
 */
class StyleReader {
  private readonly rules = new Map<string, CSSStyleDeclaration>()
  private readonly lineCache = new Map<string, Lines>()
  private readonly fontCache = new Map<Element, number>()

  constructor(doc: Document) {
    const scratch = doc.implementation.createHTMLDocument('')
    for (const sheet of doc.querySelectorAll('style')) {
      const css = withoutComments(sheet.textContent ?? '').replace(/<!--|-->/g, '')
      for (const chunk of css.split('}')) {
        const [selectors, declarations, ...more] = chunk.split('{')
        if (!selectors || !declarations || more.length > 0 || selectors.includes('@')) continue
        for (const selector of selectors.split(',')) {
          const name = selector.trim().toLowerCase()
          if (!/^(?:[a-z]+|[a-z]*\.[\w-]+)$/.test(name)) continue
          let rule = this.rules.get(name)
          if (!rule) {
            rule = scratch.createElement('div').style
            this.rules.set(name, rule)
          }
          rule.cssText += `;${declarations}`
        }
      }
    }
  }

  /** The declared value of a property, or '' */
  value(element: Element, property: string): string {
    const inline = (element as HTMLElement).style?.getPropertyValue(property)
    if (inline || this.rules.size === 0) return inline ?? ''
    const tag = element.tagName.toLowerCase()
    const classes = [...element.classList].map((name) => `.${name.toLowerCase()}`)
    for (const selector of [...classes.map((name) => tag + name), ...classes, tag]) {
      const value = this.rules.get(selector)?.getPropertyValue(property)
      if (value) return value
    }
    return ''
  }

  /** The lines an element declares: null for a side it says has none, no key for one it leaves open */
  lines(element: Element): Lines {
    const inline = element.getAttribute('style') ?? ''
    const key = `${element.tagName} ${element.getAttribute('class') ?? ''} ${inline}`
    const cached = this.lineCache.get(key)
    if (cached) return { ...cached }
    const lines: Lines = {}
    for (const side of SIDES) {
      const line = this.line(element, side)
      if (line !== undefined) lines[side] = line
    }
    // an em line width depends on where the element stands
    if (!/border[^;]*\dem\b/i.test(inline)) this.lineCache.set(key, lines)
    return { ...lines }
  }

  private line(element: Element, side: Side): Line | null | undefined {
    const style = this.value(element, `border-${side}-style`).toLowerCase()
    const width = this.value(element, `border-${side}-width`).toLowerCase()
    if (!style || style === 'initial' || style === 'inherit' || style === 'unset') {
      // a width without a style draws nothing
      return width ? null : undefined
    }
    if (style === 'none' || style === 'hidden') return null
    const keyword = { thin: 1, medium: 3, thick: 5 }[width]
    const px = keyword ?? (width ? this.length(width, element).px : 3)
    const color = cssColor(this.value(element, `border-${side}-color`))
    if (px === null || px <= 0 || color === null) return null
    const known = style === 'double' || style === 'dashed' || style === 'dotted'
    return { px, style: known ? style : 'single', color }
  }

  /** One CSS length (`600`, `18pt`, `0.4em`, `50%`); nulls for anything else (`auto`, `calc()`) */
  length(value: string, element: Element): Length {
    const match = /^([+-]?(?:\d+\.?\d*|\.\d+))(px|pt|pc|in|cm|mm|q|em|rem|%)?$/i.exec(value.trim())
    const amount = match ? Number(match[1]) : NaN
    if (!match || !Number.isFinite(amount)) return { px: null, pct: null }
    const unit = (match[2] ?? 'px').toLowerCase()
    if (unit === '%') return { px: null, pct: amount }
    if (unit === 'em') return { px: amount * this.fontPx(element), pct: null }
    return { px: amount * PX_PER_UNIT[unit]!, pct: null }
  }

  private fontPx(element: Element): number {
    const known = this.fontCache.get(element)
    if (known !== undefined) return known
    const value = (element as HTMLElement).style?.getPropertyValue('font-size') ?? ''
    const match = /^(\d+\.?\d*|\.\d+)(px|pt|em|rem|%)$/.exec(value)
    const parent = element.parentElement
    const inherited = (): number => (parent ? this.fontPx(parent) : DEFAULT_FONT_PX)
    let px: number
    if (!match) px = inherited()
    else if (match[2] === 'em') px = Number(match[1]) * inherited()
    else if (match[2] === '%') px = (Number(match[1]) / 100) * inherited()
    else px = Number(match[1]) * PX_PER_UNIT[match[2]!]!
    this.fontCache.set(element, px)
    return px
  }
}

const PX_PER_UNIT: Record<string, number> = {
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  rem: DEFAULT_FONT_PX,
}

function withoutComments(css: string): string {
  let out = ''
  let at = 0
  for (;;) {
    const open = css.indexOf('/*', at)
    if (open < 0) return out + css.slice(at)
    out += css.slice(at, open)
    const close = css.indexOf('*/', open + 2)
    if (close < 0) return out
    at = close + 2
  }
}

const NAMED_COLORS: Record<string, string> = {
  black: '000000',
  white: 'FFFFFF',
  gray: '808080',
  grey: '808080',
  silver: 'C0C0C0',
  lightgray: 'D3D3D3',
  lightgrey: 'D3D3D3',
  darkgray: 'A9A9A9',
  darkgrey: 'A9A9A9',
  dimgray: '696969',
  gainsboro: 'DCDCDC',
  whitesmoke: 'F5F5F5',
  red: 'FF0000',
  maroon: '800000',
  orange: 'FFA500',
  yellow: 'FFFF00',
  olive: '808000',
  green: '008000',
  lime: '00FF00',
  teal: '008080',
  aqua: '00FFFF',
  cyan: '00FFFF',
  blue: '0000FF',
  navy: '000080',
  purple: '800080',
  fuchsia: 'FF00FF',
  magenta: 'FF00FF',
}

/** Hex without '#', 'auto' for a color we do not know, null for one that cannot be seen.
 *  A see-through line is blended with the paper: rgba(0,0,0,.12) is light gray, not black. */
function cssColor(value: string): string | null {
  const text = value.trim().toLowerCase()
  if (text === 'transparent') return null
  let channels: number[]
  let alpha = 1
  const hex = /^#([0-9a-f]{3,8})$/.exec(text)?.[1]
  if (hex && hex.length !== 5 && hex.length !== 7) {
    const full = hex.length < 6 ? [...hex].map((digit) => digit + digit).join('') : hex
    channels = [0, 2, 4].map((at) => Number.parseInt(full.slice(at, at + 2), 16))
    if (full.length === 8) alpha = Number.parseInt(full.slice(6), 16) / 255
  } else {
    const rgb =
      /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/.exec(text)
    if (!rgb) return NAMED_COLORS[text] ?? 'auto'
    channels = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]
    if (rgb[4] !== undefined) alpha = Number(rgb[4]) / (rgb[5] ? 100 : 1)
  }
  if (!(alpha > 0) || channels.some((channel) => !Number.isFinite(channel))) return null
  const opacity = Math.min(1, alpha)
  return channels
    .map((channel) => Math.round(Math.min(255, channel) * opacity + 255 * (1 - opacity)))
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
}
