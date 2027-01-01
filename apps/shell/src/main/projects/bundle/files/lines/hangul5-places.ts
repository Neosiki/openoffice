/**
 * A binary Hangul file (.hwp) as its paragraphs, tables and empty cells: which record each
 * unit and each cell stands for.
 */
import type { BinaryText } from '../hangul5'
import type { RecordNode, RecordStream } from '../hangul5-file'
import { CELL_ROW, type CellRecord } from '../hangul5-text'
import type { PlaceArea, PlaceWhere } from '../types'
import type { Piece, UnitSource } from '../units'
import { holdsObjects } from './hangul5-records'
import { LineRefused, type BlankCell, type DocumentLines, type TableSpot } from './types'

const isPiece = (run: UnitSource['runs'][number]): run is Piece => !('fixed' in run)

const CELL_COLUMN = 8
const CELL_ROW_SPAN = 14

/** What is not part of the text a person reads as the document: it is only changed in place */
const WITHOUT_LINES: ReadonlySet<PlaceArea> = new Set(['comment', 'master'])

/**
 * The row and the column of each cell. A cell that reaches into the rows below it is counted
 * in each of them, as it is seen.
 */
function spotsIn(cells: readonly CellRecord[]): Map<CellRecord, Omit<TableSpot, 'n'>> {
  const areas = cells.map((cell) => {
    const { data } = cell.stream
    const { body, end } = cell.head
    // a cell cut short is in the first row, as the reader has it
    const [column, row, span] = [CELL_COLUMN, CELL_ROW, CELL_ROW_SPAN].map((at) =>
      body + at + 2 <= end ? data.readUInt16LE(body + at) : 0,
    ) as [number, number, number]
    return { cell, column, row, span }
  })
  const last = areas.reduce((most, { row }) => Math.max(most, row), 0)
  const seen = new Map<number, typeof areas>()
  for (const area of areas) {
    for (let row = area.row; row <= Math.min(last, area.row + Math.max(1, area.span) - 1); row++) {
      const there = seen.get(row)
      if (there) there.push(area)
      else seen.set(row, [area])
    }
  }
  const spots = new Map<CellRecord, Omit<TableSpot, 'n'>>()
  for (const [row, there] of seen) {
    there
      .sort((a, b) => a.column - b.column)
      .forEach(({ cell, row: own }, n) => {
        if (own === row) spots.set(cell, { row: row + 1, column: n + 1 })
      })
  }
  return spots
}

/** A file with the paragraph behind each of its units, and its tables */
export class HangulLines {
  /** the paragraph a unit is in; none for words that belong to an object */
  readonly paragraphOf = new Map<UnitSource, RecordNode>()
  /** the number of the last unit of a paragraph */
  readonly lastUnitOf = new Map<RecordNode, number>()
  readonly cellOf = new Map<RecordNode, CellRecord>()
  /** the cells of each table in the order they are written, the tables as they begin */
  readonly tables: CellRecord[][]
  private readonly blanks: BlankCell[] = []
  private readonly blankCells = new Map<string, CellRecord>()
  private readonly spots = new Map<CellRecord, TableSpot>()
  /** the number of the last piece of a paragraph among those the preview shows */
  private readonly shownAt = new Map<RecordNode, number>()
  private readonly unitsById: Map<string, UnitSource>

  constructor(readonly file: BinaryText) {
    const { sources, paragraphs, sections } = file
    this.unitsById = new Map(sources.map((source) => [source.unit.id, source]))
    sources.forEach((source, n) => {
      const piece = source.runs.find(isPiece)
      const node = piece && paragraphs.get(piece)?.node
      if (!node) return
      this.paragraphOf.set(source, node)
      this.lastUnitOf.set(node, n)
    })
    file.shown.forEach((piece, n) => this.shownAt.set(paragraphs.get(piece)!.node, n))
    const byTable = new Map<RecordNode, CellRecord[]>()
    for (const cell of file.cells) {
      for (const paragraph of cell.paragraphs) this.cellOf.set(paragraph, cell)
      const cells = byTable.get(cell.table)
      if (cells) cells.push(cell)
      else byTable.set(cell.table, [cell])
    }
    const order = new Map(sections.map((stream, n) => [stream, n]))
    this.tables = [...byTable.values()].sort(
      ([a], [b]) =>
        order.get(a!.stream)! - order.get(b!.stream)! || a!.table.index - b!.table.index,
    )
    this.lookAtCells()
  }

  /** Says of every cell where it is, and which are empty */
  private lookAtCells(): void {
    this.tables.forEach((cells, n) => {
      const spots = spotsIn(cells)
      for (const cell of cells) {
        const table = { n: n + 1, ...spots.get(cell)! }
        this.spots.set(cell, table)
        if (!this.isBlank(cell)) continue
        const id = `blank-${this.blanks.length + 1}`
        const before = this.file.sources[cell.units.to]?.unit.id
        this.blankCells.set(id, cell)
        this.blanks.push({ id, where: cell.where, table, ...(before !== undefined && { before }) })
      }
    })
  }

  read(): DocumentLines {
    const tables = new Map<string, TableSpot>()
    for (const [{ unit }, node] of this.paragraphOf) {
      const cell = this.cellOf.get(node)
      if (cell) tables.set(unit.id, this.spots.get(cell)!)
    }
    const cells = new Map(
      Array.from(this.spots, ([{ stream, head }, spot]) => [`${stream.path} ${head.start}`, spot]),
    )
    for (const { unit, runs } of this.file.sources) {
      const [run] = runs
      const cell = run && 'fixed' in run ? run.nameOf : undefined
      if (cell) tables.set(unit.id, cells.get(`${cell.part} ${cell.start}`)!)
    }
    return { tables, blanks: this.blanks }
  }

  private isBlank({ stream, paragraphs, where }: CellRecord): boolean {
    return (
      !WITHOUT_LINES.has(where.area) &&
      paragraphs.length > 0 &&
      !paragraphs.some((node) => this.lastUnitOf.has(node) || holdsObjects(stream, node))
    )
  }

  /** The paragraph a line edit names, by a unit or by an empty cell */
  named(edit: number, id: string): { node: RecordNode; stream: RecordStream; where: PlaceWhere } {
    const blank = this.blankCells.get(id)
    if (blank) return { node: blank.paragraphs[0]!, stream: blank.stream, where: blank.where }
    const source = this.unitsById.get(id)
    if (!source) throw new Error(`no unit ${id}`)
    const node = this.paragraphOf.get(source)
    const { editable, where } = source.unit
    if (!node) throw new LineRefused(edit, editable ? 'unsupported' : 'fixed')
    if (WITHOUT_LINES.has(where.area)) throw new LineRefused(edit, 'unsupported')
    const { stream } = this.file.paragraphs.get(source.runs.find(isPiece)!)!
    return { node, stream, where }
  }

  /** How many units are read up to the end of a paragraph */
  unitsUpTo(node: RecordNode): number {
    const last = this.lastUnitOf.get(node)
    return last === undefined ? this.cellOf.get(node)!.units.to : last + 1
  }

  /** The last text the preview shows of these paragraphs */
  lastShown(nodes: Iterable<RecordNode>): Piece | undefined {
    const places = Array.from(nodes, (node) => this.shownAt.get(node) ?? -1)
    return this.file.shown[Math.max(...places)]
  }
}
