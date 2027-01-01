/**
 * Adding and taking out paragraphs and table rows in the parts of a file, together with
 * changes of its text. The new bytes are read again and compared before they are given back.
 */
import { changeUnit, checkParts, editFile, editsByUnit, PartEdits, type Parts } from '../parts'
import type { TextEdit } from '../types'
import type { UnitSource } from '../units'
import { sameMarkup } from '../xml-text'
import { replaceEntries } from '../zip'
import type { LineEdit, LineFormat } from './types'
import { PartChange, refuse } from './xml-change'
import { changesWith, checkLines, type NewLine } from './xml-check'
import { newCells, type Grid, type GridCell, type RowAfter } from './xml-grid'
import { FileLines, type StoryOutline } from './xml-lines'
import { detailsOf, isInside, type Elem } from './xml-outline'
import type { LineRules } from './xml-rules'

/** Every paragraph of a new row is written with an end tag */
const PARAGRAPH_END = /<\/(?:[^\s<>/:]+:)?p>/g

/** Text with line breaks as a reader gives them */
const clean = (text: string) => text.replace(/\r\n?/g, '\n')

class LineChange<File extends Parts> {
  private readonly parts = new Map<StoryOutline, PartChange>()

  constructor(
    private readonly file: File,
    private readonly rules: LineRules<File>,
    private readonly lines: FileLines<File>,
    edits: readonly LineEdit[],
  ) {
    edits.forEach((edit, n) => this.gather(edit, n))
    for (const part of this.parts.values()) {
      part.check()
      for (const [element, edit] of [...part.removed, ...part.removedRows]) {
        if (!rules.isPlain(part.outline.xml, this.detailOf(part, element))) {
          refuse(edit, 'holds-objects')
        }
      }
    }
  }

  private partOf(outline: StoryOutline): PartChange {
    let part = this.parts.get(outline)
    if (!part) {
      part = new PartChange(outline, this.lines.outlines.indexOf(outline))
      this.parts.set(outline, part)
    }
    return part
  }

  private gather(edit: LineEdit, n: number): void {
    if (edit.kind === 'add' || edit.kind === 'remove') {
      const { outline, paragraph } = this.paragraphOf(
        edit.kind === 'add' ? edit.after : edit.unit,
        n,
      )
      const part = this.partOf(outline)
      const inField =
        outline.endsInField(paragraph) ||
        (edit.kind === 'remove' && outline.beginsInField(paragraph))
      if (inField) refuse(n, 'holds-objects')
      for (const same of this.sameInAll(outline, paragraph, n)) {
        if (edit.kind === 'remove') {
          if (!part.removed.has(same)) part.removed.set(same, n)
        } else {
          part.added.set(same, [...(part.added.get(same) ?? []), ...edit.texts.map(clean)])
        }
      }
      return
    }
    if (edit.kind === 'fill') {
      const { outline, cell } = this.blankOf(edit.blank)
      if (this.rules.isShut?.(cell)) refuse(n, 'holds-objects')
      for (const same of this.sameInAll(outline, cell, n)) {
        const paragraph = this.lines.firstParagraph(same)!
        this.partOf(outline).filled.set(paragraph, { text: clean(edit.text), edit: n })
      }
      return
    }
    this.gatherRow(edit, n)
  }

  private gatherRow(edit: Extract<LineEdit, { kind: 'add-row' | 'remove-row' }>, n: number): void {
    const id = edit.kind === 'add-row' ? edit.like : edit.of
    const blank = this.lines.blanks.find((one) => one.blank.id === id)
    const placed = blank ? null : this.paragraphOf(id, n)
    const outline = blank?.outline ?? placed!.outline
    const found = outline.gridAt(blank?.cell ?? outline.cellAround(placed!.paragraph))
    if (!found) return refuse(n, 'not-a-table')
    const { row, cells } = found.grid.rows[found.row]!
    // a row or a cell that a control repeats or fills
    if (row.parent !== found.grid.table || this.rules.isShut?.(row)) refuse(n, 'holds-objects')
    const isLoose = ({ reach: { origin } }: GridCell) => origin.parent?.name !== this.rules.row
    if (cells.some(isLoose)) refuse(n, 'holds-objects')
    const own = cells.filter(({ cell, isCovered }) => isInside(cell, row) && !isCovered)
    const paragraphs = own.flatMap(({ cell }) => this.lines.firstParagraph(cell) ?? [])
    if (paragraphs.some((one) => outline.beginsInField(one) || outline.endsInField(one))) {
      refuse(n, 'holds-objects')
    }
    if (edit.kind === 'add-row') {
      const free = newCells(found.grid, found.row, []).filter(({ text }) => text !== null)
      // merged cells take up the whole of the new row
      if (free.length === 0) refuse(n, 'merged-cells')
      if (edit.cells.length > free.length) refuse(n, 'too-many-cells')
    }
    const part = this.partOf(outline)
    for (const same of this.sameInAll(outline, row, n)) {
      const { grid } = outline.gridAt(this.cellIn(same))!
      const at = grid.rows.findIndex((one) => one.row === same)
      if (this.rules.isUneven?.(outline.xml, grid, at)) refuse(n, 'merged-cells')
      part.grids.add(grid)
      if (edit.kind === 'remove-row') {
        if (!part.removedRows.has(same)) part.removedRows.set(same, n)
      } else {
        const cells = newCells(grid, at, edit.cells.map(clean))
        part.newRows.set(same, [...(part.newRows.get(same) ?? []), cells])
      }
    }
  }

  private cellIn = (row: Elem) => row.children.find(({ name }) => name === this.rules.cell)!

  private paragraphOf(id: string, edit: number) {
    const placed = this.lines.units.get(id)
    if (!placed) {
      const source = this.lines.sources.find(({ unit }) => unit.id === id)
      if (!source) throw new Error(`no unit ${id}`)
      return refuse(edit, source.unit.editable ? 'unsupported' : 'fixed')
    }
    const { outline, paragraph } = placed
    if (!this.rules.placeOf(paragraph, outline.story.where)) refuse(edit, 'unsupported')
    if (this.rules.isShut?.(paragraph)) refuse(edit, 'holds-objects')
    return placed
  }

  private blankOf(id: string) {
    const placed = this.lines.blanks.find(({ blank }) => blank.id === id)
    if (!placed) throw new Error(`no empty cell ${id}`)
    return placed
  }

  private sameInAll(outline: StoryOutline, element: Elem, edit: number): Elem[] {
    return outline.sameInAll(element) ?? refuse(edit, 'unsupported')
  }

  private details = new Map<PartChange, Map<number, Elem>>()
  private detailOf(part: PartChange, element: Elem): Elem {
    let details = this.details.get(part)
    if (!details) {
      details = detailsOf(part.outline.xml, part.wanted, this.rules.style)
      this.details.set(part, details)
    }
    return details.get(element.start)!
  }

  /** Whether the paragraph of a unit is taken out */
  isRemoved = ({ unit }: UnitSource): boolean => {
    const placed = this.lines.units.get(unit.id)
    if (!placed) return false
    return this.parts.get(placed.outline)?.isGone(placed.paragraph) ?? false
  }

  /** Whether anything goes, be it a row without a text */
  get takesOut(): boolean {
    return [...this.parts.values()].some(
      ({ removed, removedRows }) => removed.size + removedRows.size > 0,
    )
  }

  get partNames(): Set<string> {
    return new Set([...this.parts.keys()].map(({ story }) => story.part))
  }

  /** Writes everything, and gives back the lines that are new where they are read */
  write(edits: PartEdits): NewLine[] {
    return [...this.parts.values()].flatMap((part) => this.writePart(part, edits))
  }

  private writePart(change: PartChange, edits: PartEdits): NewLine[] {
    const { rules } = this
    const { outline, story, added, removed, filled, removedRows, isGone, isInRemovedRow } = change
    const { xml } = outline
    const { part } = outline.story
    const lines: NewLine[] = []
    const add = (element: Elem, texts: readonly string[]) => {
      if (outline.isRepeat(element)) return
      lines.push(...texts.map((text) => ({ spot: { story, at: element.end }, text })))
    }
    const insert = (at: number, text: string) => edits.splice({ part, start: at, end: at }, text)

    for (const [paragraph, texts] of added) {
      if (isInRemovedRow(paragraph) || texts.length === 0) continue
      const like = this.detailOf(change, paragraph)
      const breaks = change.breaks.ofAdded.get(paragraph) ?? []
      const made = rules.paragraphsLike(xml, like, texts, breaks)
      insert(paragraph.end, made.xml)
      if (!removed.has(paragraph)) {
        for (const { start, end } of made.drops) edits.splice({ part, start, end }, '')
      }
      add(paragraph, texts)
    }
    for (const [paragraph, breaks] of change.breaks.ofKept) {
      const { text, ...span } = rules.breaks!.before(xml, this.detailOf(change, paragraph), breaks)
      edits.splice({ part, ...span }, text)
    }
    for (const [paragraph, { text, edit }] of filled) {
      if (isGone(paragraph)) continue
      const like = this.detailOf(change, paragraph)
      const made = rules.filled(xml, like, text) ?? refuse(edit, 'holds-objects')
      edits.splice({ part, start: like.start, end: like.end }, made)
      add(paragraph, [text])
    }
    for (const element of [...removed.keys(), ...removedRows.keys()]) {
      if (isInRemovedRow(element)) continue
      edits.splice({ part, start: element.start, end: element.end }, '')
    }

    const ids = new Set<string>()
    const tables = [...change.grids].map((grid) => ({ grid, rows: change.rowsAfter(grid) }))
    for (const { grid, rows } of tables) {
      if (isGone(grid.table)) continue
      rows.forEach((row, at) => {
        if (!('like' in row)) return
        const detailOf = (element: Elem) => this.detailOf(change, element)
        const context = { grid, was: row.was, at, ids, detailOf }
        const made = rules.rowLike(xml, detailOf(row.like), row.cells, context)
        insert(row.like.end, made)
        change.rowParagraphs += made.match(PARAGRAPH_END)?.length ?? 0
        add(
          row.like,
          row.cells.flatMap(({ text }) => text ?? []),
        )
      })
    }
    rules.settle?.({
      part,
      xml,
      outline: outline.elements,
      added: new Map(
        [...added]
          .filter(([one]) => !isInRemovedRow(one))
          .map(([one, texts]) => [one, texts.length]),
      ),
      removed: new Map([...removed].filter(([one]) => !isInRemovedRow(one))),
      tables: tables.filter(({ grid }) => !isGone(grid.table)),
      edits,
      isRepeat: outline.isRepeat,
      refuse,
    })
    return lines
  }

  /** Throws unless the new file has as many paragraphs as it should, and the rows and cells */
  checkCounts(now: File): void {
    const { rules } = this
    const { paragraph } = rules
    for (const [outline, change] of this.parts) {
      const count = (elements: Iterable<Elem>, name: string) =>
        [...elements].filter((element) => element.name === name).length
      const { elements, allGrids } = new FileLines(now, [], rules).outlines[change.story]!
      const stays = outline.elements.filter((element) => !change.isGone(element))
      const paragraphsAdded = [...change.added]
        .filter(([one]) => !change.isInRemovedRow(one))
        .reduce((sum, [, texts]) => sum + texts.length, 0)
      const wanted = count(stays, paragraph) + paragraphsAdded + change.rowParagraphs
      if (count(elements, paragraph) !== wanted) {
        throw new Error(`other paragraphs than wanted in ${outline.story.part}`)
      }
      const grids = outline.allGrids.filter(({ table }) => !change.isGone(table))
      const shapes = grids.map((grid) => shapeAfter(grid, change.rowsAfter(grid)))
      if (JSON.stringify(allGrids.map(shapeOf)) !== JSON.stringify(shapes)) {
        throw new Error(`other rows than wanted in ${outline.story.part}`)
      }
    }
  }
}

/** For each row of a table which of its cells are its own */
const shapeOf = ({ rows }: Grid) =>
  rows.map(({ cells }) => cells.map(({ isCovered }) => !isCovered))

const shapeAfter = (grid: Grid, rows: readonly RowAfter[]) => {
  const was = shapeOf(grid)
  return rows.map((one) =>
    'like' in one ? one.cells.map(({ text }) => text !== null) : was[one.was],
  )
}

/** The lines of one format of XML parts, by its rules */
export function xmlLines<File extends Parts>(rules: LineRules<File>): LineFormat {
  const { format } = rules
  const read = (file: File) => new FileLines(file, format.read(file).sources, rules)
  return {
    lines: (bytes) => read(format.open(bytes)).lines,

    edit(bytes, texts: readonly TextEdit[], edits) {
      if (edits.length === 0) return texts.length === 0 ? bytes : editFile(bytes, texts, format)
      const before = format.open(bytes)
      const was = read(before)
      const change = new LineChange(before, rules, was, edits)
      const parts = new PartEdits(before)
      const wanted = new Map<UnitSource, string>()
      for (const [source, own] of editsByUnit(was.sources, texts)) {
        if (!change.isRemoved(source)) wanted.set(source, changeUnit(parts, source, own))
      }
      const added = change.write(parts)
      const contents = parts.contents()
      const removed = was.sources.filter(change.isRemoved)
      const whole =
        format.follow?.(before, was.sources, changesWith(removed, parts.changes)) ??
        new Map<string, Uint8Array>()
      const written = replaceEntries(bytes, new Map([...contents, ...whole]))

      const after = format.open(written)
      const same = format.sameButText ?? ((_name, old, now) => sameMarkup(old, now))
      const isSame: typeof same = (name, old, now) =>
        change.partNames.has(name) || same(name, old, now)
      checkParts(before, after, new Set(contents.keys()), isSame, whole)
      checkLines(was, read(after), wanted, added, change)
      change.checkCounts(after)
      return written
    },
  }
}
