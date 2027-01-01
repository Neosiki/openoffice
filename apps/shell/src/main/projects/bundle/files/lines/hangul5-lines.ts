/**
 * Adding and removing paragraphs and table rows in Hangul files of the binary form (.hwp,
 * HWP 5). The Hangul engine is not involved: records are put in and taken out, and what
 * counts them follows.
 */
import { rewriteStreams } from '../../../../../../../hwp/src/main/hwp5-file'
import { editHangul5, isZip, PREVIEW, preview, readBinary } from '../hangul5'
import type { RecordNode, RecordStream } from '../hangul5-file'
import type { CellRecord } from '../hangul5-text'
import { changedRecords } from '../hangul5-write'
import type { PieceChanges } from '../parts'
import { changeUnits } from '../text-file'
import type { ManualReason, PlaceWhere, TextEdit } from '../types'
import { hasText } from '../unit-list'
import type { Piece, UnitSource } from '../units'
import type { CharChange } from '../xml-text'
import { faultsIn } from './hangul5-check'
import { HangulLines } from './hangul5-places'
import { byDepth, holdsObjects, SectionEdit } from './hangul5-records'
import { TableEdit } from './hangul5-rows'
import { LineRefused, type LineEdit, type LineFormat } from './types'

/** Text that comes into the file, with where it is read */
interface Added {
  /** how many units of the old file are read before it */
  units: number
  /** the number of the record it is put before, and how deep it lies */
  at: number
  level: number
  isRow: boolean
  texts: readonly string[]
  where: PlaceWhere
  /** the paragraph it follows or fills; none for a row */
  beside?: { node: RecordNode; section: SectionEdit }
  /** the last text of the place it follows, as the preview shows it */
  after?: Piece
}

/** What a unit of the new file has to read as */
interface Wanted {
  text: string
  where: PlaceWhere
  manual?: ManualReason
}

/** The line edits of a file, made in its records */
class LineEdits {
  private readonly sections = new Map<RecordStream, SectionEdit>()
  private readonly tables = new Map<RecordNode, TableEdit>()
  private readonly added: Added[] = []
  /** the paragraphs taken out by themselves */
  private readonly removed = new Set<RecordNode>()

  constructor(
    private readonly lines: HangulLines,
    edits: readonly LineEdit[],
  ) {
    edits.forEach((edit, n) => this.take(n, edit))
  }

  private section(stream: RecordStream): SectionEdit {
    const known = this.sections.get(stream) ?? new SectionEdit(stream)
    this.sections.set(stream, known)
    return known
  }

  private table(cell: CellRecord): TableEdit {
    const known = this.tables.get(cell.table)
    if (known) return known
    const cells = this.lines.tables.find(([first]) => first!.table === cell.table)!
    const table = new TableEdit(this.section(cell.stream), cell.table, cells)
    this.tables.set(cell.table, table)
    return table
  }

  private take(n: number, edit: LineEdit): void {
    switch (edit.kind) {
      case 'add':
        this.addParagraphs(n, edit.after, edit.texts)
        break
      case 'fill':
        this.fill(n, edit.blank, edit.text)
        break
      case 'remove': {
        const { node, stream } = this.lines.named(n, edit.unit)
        if (holdsObjects(stream, node)) throw new LineRefused(n, 'holds-objects')
        this.section(stream).changeOf(node).removedBy = n
        this.removed.add(node)
        break
      }
      case 'add-row':
        this.addRow(n, edit.like, edit.cells)
        break
      case 'remove-row': {
        const cell = this.cell(n, edit.of)
        this.table(cell).remove(n, cell)
      }
    }
  }

  private addParagraphs(n: number, after: string, texts: readonly string[]): void {
    const { node, stream, where } = this.lines.named(n, after)
    const section = this.section(stream)
    if (section.isInField(node)) throw new LineRefused(n, 'holds-objects')
    section.changeOf(node).added.push(...texts)
    this.added.push({
      units: this.lines.unitsUpTo(node),
      at: section.endOf(node),
      level: node.level,
      isRow: false,
      texts,
      where,
      beside: { node, section },
      after: this.lines.lastShown([node]),
    })
  }

  private fill(n: number, blank: string, text: string): void {
    const { node, stream, where } = this.lines.named(n, blank)
    const section = this.section(stream)
    const change = section.changeOf(node)
    if (this.lines.lastUnitOf.has(node) || change.filled !== undefined) {
      throw new Error(`${blank} is not an empty cell`)
    }
    change.filled = text
    // before what is added after it, whichever edit came first
    this.added.unshift({
      units: this.lines.unitsUpTo(node),
      at: section.endOf(node),
      level: node.level,
      isRow: false,
      texts: [text],
      where,
      beside: { node, section },
    })
  }

  private cell(n: number, id: string): CellRecord {
    const cell = this.lines.cellOf.get(this.lines.named(n, id).node)
    if (!cell) throw new LineRefused(n, 'not-a-table')
    return cell
  }

  private addRow(n: number, like: string, texts: readonly string[]): void {
    const cell = this.cell(n, like)
    const table = this.table(cell)
    table.add(n, cell, texts)
    const cells = table.cellsBeside(cell)
    const last = cells.at(-1)!
    this.added.push({
      units: last.units.to,
      at: this.section(cell.stream).endOf(last.paragraphs.at(-1)!),
      level: last.head.level,
      isRow: true,
      texts,
      where: cell.where,
      after: this.lines.lastShown(cells.flatMap(({ paragraphs }) => paragraphs)),
    })
  }

  /** The units that go with the lines taken out */
  private removedUnits(): Set<UnitSource> {
    const { file, paragraphOf } = this.lines
    const out = new Set<UnitSource>()
    for (const [source, node] of paragraphOf) if (this.removed.has(node)) out.add(source)
    for (const table of this.tables.values()) {
      for (const { from, to } of table.removedUnits()) {
        for (const source of file.sources.slice(from, to)) out.add(source)
      }
    }
    return out
  }

  /** The new streams of the file, and what its units have to read as in them */
  make(texts: readonly TextEdit[]): { streams: Map<string, Buffer>; wanted: Wanted[] } {
    const { file } = this.lines
    const gone = this.removedUnits()
    const goneIds = new Set([...gone].map(({ unit }) => unit.id))
    const { changes, wanted } = changeUnits(
      file.sources,
      texts.filter(({ unitId }) => !goneIds.has(unitId)),
    )
    for (const [stream, contents] of changedRecords(changes, file.paragraphs)) {
      this.section(stream).startWith(contents)
    }
    for (const table of this.tables.values()) table.finish()
    const added = this.addedInOrder()
    const streams = new Map<string, Buffer>()
    for (const [stream, section] of this.sections) {
      const emptiedBy = section.finishParagraphs()
      if (emptiedBy !== null) throw new LineRefused(emptiedBy, 'last-paragraph')
      streams.set(stream.path, section.written())
    }
    const shown = preview(file, this.inPreview(changes, gone, added))
    if (shown) streams.set(PREVIEW, shown)
    const readsAs = (source: UnitSource) => wanted.get(source) ?? source.unit.text
    return { streams, wanted: this.wantedUnits(gone, readsAs, added) }
  }

  /** What is added in the order it is read; what stands in a row taken out goes with it */
  private addedInOrder(): Added[] {
    return this.added
      .filter(({ beside }) => !beside?.section.isGone(beside.node))
      .sort((a, b) => a.units - b.units || a.at - b.at || byDepth(a, b))
  }

  /** The units of the new file, in order */
  private wantedUnits(
    gone: ReadonlySet<UnitSource>,
    readsAs: (source: UnitSource) => string,
    added: readonly Added[],
  ): Wanted[] {
    const out: Wanted[] = []
    let next = 0
    const addUpTo = (units: number) => {
      for (; next < added.length && added[next]!.units <= units; next++) {
        const { texts, where } = added[next]!
        for (const text of texts) out.push({ text: text.replace(/\r\n?/g, '\n'), where })
      }
    }
    this.lines.file.sources.forEach((source, n) => {
      addUpTo(n)
      const { where, manual } = source.unit
      if (!gone.has(source)) out.push({ text: readsAs(source), where, manual })
    })
    addUpTo(Infinity)
    return out.filter(({ text }) => hasText(text))
  }

  /** The changes as the preview has them, where all that is added stands beside other text */
  private inPreview(
    changes: PieceChanges,
    gone: ReadonlySet<UnitSource>,
    added: readonly Added[],
  ): PieceChanges {
    const out = new Map<Piece, readonly CharChange[]>(changes)
    for (const { runs } of gone) {
      for (const run of runs) {
        if (!('fixed' in run)) out.set(run, [{ from: 0, to: run.text.length, text: '' }])
      }
    }
    for (const { after, texts } of added) {
      if (!after) continue
      const at = after.text.length
      const text = texts.map((one) => ` ${one}`).join('')
      const own = out.get(after) ?? []
      const last = own.at(-1)
      const isJoined = last !== undefined && last.from === at && last.to === at
      out.set(
        after,
        isJoined
          ? [...own.slice(0, -1), { ...last, text: last.text + text }]
          : [...own, { from: at, to: at, text }],
      )
    }
    return out
  }
}

function editLines(
  bytes: Uint8Array,
  texts: readonly TextEdit[],
  edits: readonly LineEdit[],
): Uint8Array {
  if (edits.length === 0) return editHangul5(bytes, texts, [])
  const before = readBinary(bytes)
  if (before.file.hasSecondBody) throw new LineRefused(0, 'fixed')
  const { streams, wanted } = new LineEdits(new HangulLines(before), edits).make(texts)
  // the container is read back there: every stream not named here is the same to the byte
  const written = rewriteStreams(before.file.opened, streams, new Set([PREVIEW]))
  if (!written) throw new Error('the new file could not be written')

  const after = readBinary(written)
  before.sections.forEach((section, n) => {
    const now = after.sections[n]
    if (!now || faultsIn(now) > faultsIn(section)) throw new Error('the new records do not add up')
  })
  if (after.sources.length !== wanted.length || after.tracked !== before.tracked) {
    throw new Error('the new file has other text')
  }
  after.sources.forEach(({ unit }, n) => {
    const { text, where, manual } = wanted[n]!
    if (unit.text !== text || unit.where.area !== where.area || unit.manual !== manual) {
      throw new Error(`"${unit.text}" is not what unit ${unit.id} has to read as`)
    }
  })
  return new Uint8Array(written)
}

/** `zipped`: how the lines of the zipped form are changed, which can have this name too */
export function hangul5Lines(zipped: () => LineFormat | undefined): LineFormat {
  return {
    lines: (bytes) =>
      isZip(bytes)
        ? (zipped()?.lines(bytes) ?? { tables: new Map(), blanks: [] })
        : new HangulLines(readBinary(bytes)).read(),
    edit: (bytes, texts, edits) => {
      if (!isZip(bytes)) return editLines(bytes, texts, edits)
      const format = zipped()
      if (!format) throw new LineRefused(0, 'unsupported')
      return format.edit(bytes, texts, edits)
    },
  }
}
