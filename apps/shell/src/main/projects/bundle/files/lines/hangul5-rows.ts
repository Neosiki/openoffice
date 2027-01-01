/**
 * Rows of a table of a binary Hangul file (.hwp) put in and taken out. What the table
 * counts follows as Hangul 2024 writes it when a row is put in below another: the cells of
 * each row, the addresses, how far merged cells reach, the height. A zone, a stretch of
 * cells with one border, takes in every row made like one of its own.
 */
import { packedRecord, TABLE, type RecordNode } from '../hangul5-file'
import { CELL_ROW, type CellRecord } from '../hangul5-text'
import { childOf } from '../hangul5-write'
import { holdsObjects, type SectionEdit } from './hangul5-records'
import { LineRefused } from './types'

/** Where the control of a table has its height */
const TABLE_HEIGHT = 20
/** The record of a table: its rows, and how many cells begin in each */
const ROW_COUNT = 4
const ROW_SIZES = 18
/** The header of a cell */
const CELL_FLAGS = 6
const CELL_COLUMN = 8
const CELL_ROW_SPAN = 14
const CELL_HEIGHT = 20
const CELL_FIXED_END = 34
/** Up to here a cell has no name, and nothing else that is its own */
const CELL_WIDTH_END = 38
const CELL_END = 47
/** a cell of the heading that is repeated on every page */
const IS_HEADING = 4
/** the cell someone was last in */
const IS_ACTIVE = 0x400
/** first row, first column, last row, last column, border */
const ZONE_SIZE = 10

/** A cell with the rows it reaches over, the first and the last one counted */
interface Reach {
  cell: CellRecord
  column: number
  first: number
  last: number
}

interface Row {
  /** the cells that begin in it */
  cells: CellRecord[]
  /** all that are seen in it, by their column */
  seen: Reach[]
  /** as high as its highest cell */
  height: number
  /** how high Hangul makes the cells of a new row after it: as the lowest one */
  low: number
}

/** A row of the table as it is to be: one it had, or one like it */
interface NewRow {
  origin: number
  texts?: readonly string[]
}

export class TableEdit {
  private readonly rows: Row[] = []
  /** whether the records of the table say what its cells do */
  private isRegular: boolean
  private readonly removed = new Map<number, number>()
  private readonly added = new Map<number, (readonly string[])[]>()
  private readonly record: RecordNode | undefined

  /** `cells`: all of the table, in the order they are written */
  constructor(
    private readonly section: SectionEdit,
    private readonly control: RecordNode,
    cells: readonly CellRecord[],
  ) {
    this.record = childOf(control, TABLE)
    this.isRegular = cells.every((cell) => this.takeCell(cell)) && this.countsMatch()
    if (this.isRegular) this.isRegular = this.lookAtRows()
  }

  /** False for a cell that is cut short or does not follow the ones before it */
  private takeCell(cell: CellRecord): boolean {
    const { body, end } = cell.head
    if (end - body < CELL_FIXED_END || cell.paragraphs.length === 0) return false
    const at = this.section.stream.data.readUInt16LE(body + CELL_ROW)
    if (at !== this.rows.length - 1 && at !== this.rows.length) return false
    const row = this.rows[at] ?? { cells: [], seen: [], height: 0, low: 0 }
    row.cells.push(cell)
    this.rows[at] = row
    return true
  }

  /** Which cells are seen in each row, and how high it is; false when one reaches out of the table */
  private lookAtRows(): boolean {
    const { data } = this.section.stream
    const { rows } = this
    const heights = rows.map((): number[] => [])
    for (const [first, { cells }] of rows.entries()) {
      for (const cell of cells) {
        const { body } = cell.head
        const span = Math.max(1, data.readUInt16LE(body + CELL_ROW_SPAN))
        if (first + span > rows.length) return false
        const column = data.readUInt16LE(body + CELL_COLUMN)
        const reach = { cell, column, first, last: first + span - 1 }
        for (let row = first; row <= reach.last; row++) rows[row]!.seen.push(reach)
        if (span === 1) heights[first]!.push(data.readUInt32LE(body + CELL_HEIGHT))
      }
    }
    rows.forEach((row, n) => {
      row.seen.sort((a, b) => a.column - b.column)
      // with nothing but merged cells in it, a row has its part of them
      const parts = row.seen.map(({ cell, first, last }) =>
        Math.floor(data.readUInt32LE(cell.head.body + CELL_HEIGHT) / (last - first + 1)),
      )
      const own = heights[n]!.length > 0 ? heights[n]! : parts
      row.height = Math.max(...own)
      row.low = Math.min(...own)
    })
    return true
  }

  private countsMatch(): boolean {
    const { data } = this.section.stream
    const { record, control, rows } = this
    if (!record || control.end - control.body < TABLE_HEIGHT + 4) return false
    const count =
      record.end - record.body >= ROW_SIZES ? data.readUInt16LE(record.body + ROW_COUNT) : 0
    if (count !== rows.length || record.end - record.body < ROW_SIZES + count * 2) return false
    for (let row = 0; row < count; row++) {
      const size = data.readUInt16LE(record.body + ROW_SIZES + row * 2)
      if (size === 0 || size !== rows[row]?.cells.length) return false
    }
    return true
  }

  private rowOf(cell: CellRecord): number {
    return this.rows.findIndex((row) => row?.cells.includes(cell))
  }

  /** The cells a new row after this one gets: the others go on through it */
  private endingIn(row: number): Reach[] {
    return this.rows[row]!.seen.filter(({ last }) => last === row)
  }

  add(edit: number, cell: CellRecord, texts: readonly string[]): void {
    if (!this.isRegular) throw new LineRefused(edit, 'unsupported')
    const row = this.rowOf(cell)
    const free = this.endingIn(row).length
    if (free === 0) throw new LineRefused(edit, 'merged-cells')
    if (texts.length > free) throw new LineRefused(edit, 'too-many-cells')
    const there = this.added.get(row)
    if (there) there.push(texts)
    else this.added.set(row, [texts])
  }

  remove(edit: number, cell: CellRecord): void {
    if (!this.isRegular) throw new LineRefused(edit, 'unsupported')
    const row = this.rowOf(cell)
    const { stream } = this.section
    const objects = this.rows[row]!.cells.some(({ paragraphs }) =>
      paragraphs.some((paragraph) => holdsObjects(stream, paragraph)),
    )
    if (objects) throw new LineRefused(edit, 'holds-objects')
    this.removed.set(row, edit)
  }

  /** All cells of the row a cell is in */
  cellsBeside(cell: CellRecord): readonly CellRecord[] {
    return this.rows[this.rowOf(cell)]!.cells
  }

  /** The units of the rows that go, from one number up to another */
  removedUnits(): { from: number; to: number }[] {
    return [...this.removed.keys()].map((row) => {
      const { cells } = this.rows[row]!
      return { from: cells[0]!.units.from, to: cells.at(-1)!.units.to }
    })
  }

  finish(): void {
    const { section, control, record, removed } = this
    const rows = this.rows.flatMap((_, origin): NewRow[] => [
      ...(removed.has(origin) ? [] : [{ origin }]),
      ...(this.added.get(origin) ?? []).map((texts) => ({ origin, texts })),
    ])
    if (rows.length === 0) throw new LineRefused(Math.max(...removed.values()), 'last-row')
    this.fitMerged(rows)
    let height = section.content(control).readUInt32LE(TABLE_HEIGHT)
    for (const row of removed.keys()) {
      const { cells, height: own } = this.rows[row]!
      section.drop(cells[0]!.head.index, this.endOfRow(row))
      height -= own
    }
    rows.forEach(({ origin, texts }, address) => {
      const { cells, low } = this.rows[origin]!
      if (texts) {
        const bytes = this.endingIn(origin).map(({ cell }, n) =>
          this.cellLike(cell, address, low, texts[n] ?? ''),
        )
        const { level } = cells[0]!.head
        section.insert(this.endOfRow(origin), level, true, Buffer.concat(bytes))
        height += low
      } else if (address !== origin) {
        for (const { head } of cells) section.content(head).writeUInt16LE(address, CELL_ROW)
      }
    })
    section.content(control).writeUInt32LE(Math.max(0, height), TABLE_HEIGHT)
    section.replace(record!, this.counted(section.content(record!), rows))
    section.forgetLinesAround(record!)
  }

  /** Merged cells reach over the rows that are left of theirs and those put in between them */
  private fitMerged(rows: readonly NewRow[]): void {
    const merged = this.rows.flatMap(({ seen }, row) =>
      seen.filter(({ first, last }) => first === row && last > first),
    )
    for (const { cell, first, last } of merged) {
      const now = rows.filter(
        ({ origin, texts }) => origin >= first && (texts ? origin < last : origin <= last),
      )
      const goneBy = this.removed.get(first)
      if (goneBy !== undefined) {
        // its text would go, and the rows below it be left without the cell
        if (now.length > 0) throw new LineRefused(goneBy, 'merged-cells')
        continue
      }
      const were = last - first + 1
      const isSame = now.length === were && now.every(({ texts }) => !texts)
      if (isSame) continue
      const head = this.section.content(cell.head)
      let height = head.readUInt32LE(CELL_HEIGHT)
      // Hangul leaves it as it is for a row that comes: the cell is as high as its rows anyway
      for (let row = first; row <= last; row++) {
        if (this.removed.has(row)) height -= this.rows[row]!.height
      }
      head.writeUInt16LE(now.length, CELL_ROW_SPAN)
      head.writeUInt32LE(Math.max(0, height), CELL_HEIGHT)
    }
  }

  private endOfRow(row: number): number {
    return this.section.endOf(this.rows[row]!.cells.at(-1)!.paragraphs.at(-1)!)
  }

  /** A cell that looks like another one: its width, margins, border and protection */
  private cellLike(
    { head, paragraphs }: CellRecord,
    address: number,
    height: number,
    text: string,
  ): Buffer {
    const { data } = this.section.stream
    const own = Buffer.from(data.subarray(head.body, Math.min(head.end, head.body + CELL_END)))
    own.writeUInt16LE(1, 0)
    own.writeUInt16LE(own.readUInt16LE(CELL_FLAGS) & ~(IS_HEADING | IS_ACTIVE), CELL_FLAGS)
    own.writeUInt16LE(address, CELL_ROW)
    own.writeUInt16LE(1, CELL_ROW_SPAN)
    own.writeUInt32LE(height, CELL_HEIGHT)
    if (own.length > CELL_WIDTH_END) own.fill(0, CELL_WIDTH_END)
    const paragraph = this.section.paragraphLike(paragraphs[0]!, text, { isLast: true })
    return Buffer.concat([packedRecord(head, own), paragraph])
  }

  /** The record of the table with these rows */
  private counted(was: Buffer, rows: readonly NewRow[]): Buffer {
    const afterSizes = ROW_SIZES + this.rows.length * 2
    const head = Buffer.from(was.subarray(0, ROW_SIZES))
    head.writeUInt16LE(rows.length, ROW_COUNT)
    const sizes = Buffer.alloc(rows.length * 2)
    rows.forEach(({ origin, texts }, n) => {
      sizes.writeUInt16LE(
        texts ? this.endingIn(origin).length : this.rows[origin]!.cells.length,
        n * 2,
      )
    })
    // the border of the table, and the number of its zones, which older files do not have
    const zonesAt = afterSizes + 4
    if (was.length < zonesAt) return Buffer.concat([head, sizes, was.subarray(afterSizes)])
    const count = was.readUInt16LE(afterSizes + 2)
    const zonesEnd = Math.min(was.length, zonesAt + count * ZONE_SIZE)
    const zones: Buffer[] = []
    for (let at = zonesAt; at + ZONE_SIZE <= zonesEnd; at += ZONE_SIZE) {
      const zone = this.movedZone(was.subarray(at, at + ZONE_SIZE), rows)
      if (zone) zones.push(zone)
    }
    const counts = Buffer.from(was.subarray(afterSizes, zonesAt))
    counts.writeUInt16LE(zones.length, 2)
    return Buffer.concat([head, sizes, counts, ...zones, was.subarray(zonesEnd)])
  }

  /** The zone over the rows that are left of its own and those made like them */
  private movedZone(was: Buffer, rows: readonly NewRow[]): Buffer | null {
    const [first, last] = [was.readUInt16LE(0), was.readUInt16LE(4)]
    const inside = rows.flatMap(({ origin }, address) =>
      first <= origin && origin <= last ? [address] : [],
    )
    if (inside.length === 0) return null
    const zone = Buffer.from(was)
    zone.writeUInt16LE(inside[0]!, 0)
    zone.writeUInt16LE(inside.at(-1)!, 4)
    return zone
  }
}
