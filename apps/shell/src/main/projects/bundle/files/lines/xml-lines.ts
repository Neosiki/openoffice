/**
 * Lines of a file made of XML parts: where its table cells are, and new bytes with
 * paragraphs and rows added and taken out. What a paragraph or a row looks like in a
 * format is in its `LineRules`.
 */
import type { Parts } from '../parts'
import type { UnitSource } from '../units'
import type { BlankCell, DocumentLines, TableSpot } from './types'
import type { Grid } from './xml-grid'
import { around, firstInside, isInside, outlineOf, textInside, type Elem } from './xml-outline'
import type { FieldMark, LineRules, Story } from './xml-rules'

/** Where something is in reading order: a paragraph is read when it ends */
export interface Spot {
  story: number
  at: number
}

export const isAfter = (one: Spot, other: Spot) =>
  one.story > other.story || (one.story === other.story && one.at > other.at)

/** The elements of one part that lines are found by */
export class StoryOutline {
  readonly elements: Elem[]
  /** the tables a reader sees, without what is written again for older programs */
  readonly grids: Grid[]
  readonly allGrids: Grid[]
  private readonly ofCell = new Map<Elem, { grid: Grid; row: number; column: number }>()
  /** the paragraphs that begin, and those that end, in a field that goes on */
  private readonly inField = { begins: new Set<Elem>(), ends: new Set<Elem>() }

  constructor(
    readonly story: Story,
    readonly xml: string,
    readonly rules: Omit<LineRules<never>, 'format' | 'stories'>,
  ) {
    const { paragraph, table, row, cell, boxes, apart, ways, objects, others, style } = rules
    this.elements = outlineOf(
      xml,
      new Set([paragraph, table, row, cell, ...boxes, ...apart, ...ways, ...objects, ...others]),
      style,
    )
    this.allGrids = this.elements
      .filter(({ name }) => name === table)
      .map((element) => rules.gridOf(xml, element))
    this.grids = this.allGrids.filter((grid) => !this.isRepeat(grid.table))
    for (const grid of this.allGrids) {
      grid.rows.forEach(({ row: line, cells }, n) => {
        for (const { cell: own, column } of cells) {
          if (isInside(own, line)) this.ofCell.set(own, { grid, row: n, column })
        }
      })
    }
    const markOf = rules.fieldMarks?.(xml, this.elements)
    const top = this.elements.filter(({ parent }) => !parent)
    if (markOf) this.readFields(top, [], markOf)
  }

  private readFields(
    elements: readonly Elem[],
    open: string[],
    markOf: (element: Elem) => FieldMark | null,
  ): void {
    const { rules, inField } = this
    for (const element of elements) {
      const isParagraph = element.name === rules.paragraph
      if (isParagraph && open.length > 0) inField.begins.add(element)
      this.readFields(element.children, rules.apart.has(element.name) ? [] : open, markOf)
      if (isParagraph && open.length > 0) inField.ends.add(element)
      const mark = markOf(element)
      if (mark?.begins !== undefined) open.push(mark.begins)
      const last = mark?.ends === undefined ? -1 : open.lastIndexOf(mark.ends)
      if (last >= 0) open.splice(last, 1)
    }
  }

  beginsInField = (paragraph: Elem) => this.inField.begins.has(paragraph)
  endsInField = (paragraph: Elem) => this.inField.ends.has(paragraph)

  /** The innermost element that begins at a position or before it */
  elementAt(position: number): Elem | undefined {
    let low = 0
    let high = this.elements.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (this.elements[middle]!.start <= position) low = middle + 1
      else high = middle
    }
    return this.elements[low - 1]
  }

  /** The innermost paragraph around a position */
  paragraphAt(position: number): Elem | null {
    let element = this.elementAt(position) ?? null
    while (element && (element.end <= position || element.name !== this.rules.paragraph)) {
      element = element.parent
    }
    return element
  }

  /** The cell a paragraph is in, itself or through controls; not that around a text box */
  cellAround(paragraph: Elem): Elem | null {
    const found = around(paragraph, new Set([this.rules.cell, ...this.rules.boxes]))
    return found?.name === this.rules.cell ? found : null
  }

  gridAt(cell: Elem | null): { grid: Grid; row: number; column: number } | undefined {
    return cell ? this.ofCell.get(cell) : undefined
  }

  private inWay(element: Elem, way: Elem): Elem[] {
    const out: Elem[] = []
    const look = (from: Elem) => {
      for (const child of from.children) {
        if (child.name === element.name) out.push(child)
        look(child)
      }
    }
    look(way)
    return out
  }

  private waysAround(element: Elem): { own: Elem; all: Elem[] } | null {
    const own = around(element, this.rules.ways)
    if (!own?.parent) return null
    return { own, all: own.parent.children.filter(({ name }) => this.rules.ways.has(name)) }
  }

  isRepeat = (element: Elem): boolean => {
    const ways = this.waysAround(element)
    if (!ways) return false
    return ways.own !== ways.all.find((way) => this.inWay(element, way).length > 0)
  }

  /**
   * The element in each of the ways its content is written, the one that is read first.
   * Null when they are not the same line by line, or lie in one another.
   */
  sameInAll(element: Elem): Elem[] | null {
    const ways = this.waysAround(element)
    if (!ways) return [element]
    if (around(ways.own, this.rules.ways)) return null
    const nth = this.inWay(element, ways.own).indexOf(element)
    const lists = ways.all
      .map((way) => this.inWay(element, way))
      .filter((elements) => elements.length > 0)
    const text = textInside(this.xml, element)
    const isSame = lists.every(
      (elements) =>
        elements.length === lists[0]!.length && textInside(this.xml, elements[nth]!) === text,
    )
    return isSame ? lists.map((elements) => elements[nth]!) : null
  }
}

/** A unit in one of the parts whose lines can change */
export interface PlacedUnit {
  source: UnitSource
  outline: StoryOutline
  paragraph: Elem
  spot: Spot
}

export interface PlacedBlank {
  blank: BlankCell
  outline: StoryOutline
  cell: Elem
}

/** The lines of a file: what units are in which paragraph, and the cells without text */
export class FileLines<File extends Parts> {
  readonly outlines: StoryOutline[]
  /** by the id of the unit */
  readonly units = new Map<string, PlacedUnit>()
  /** the cells that have a name as fields, by the id of the unit it is */
  private readonly named = new Map<string, { outline: StoryOutline; cell: Elem }>()
  readonly blanks: PlacedBlank[] = []

  constructor(
    file: File,
    readonly sources: readonly UnitSource[],
    private readonly rules: LineRules<File>,
  ) {
    this.outlines = rules
      .stories(file)
      .map((story) => new StoryOutline(story, file.xml(story.part), rules))
    const byPart = new Map(this.outlines.map((outline, n) => [outline.story.part, { outline, n }]))
    for (const source of sources) {
      const piece = source.runs.find((run) => 'part' in run)
      const found = piece && 'part' in piece ? byPart.get(piece.part) : undefined
      const paragraph = piece && 'part' in piece && found?.outline.paragraphAt(piece.start)
      this.findNamed(source, byPart)
      if (!found || !paragraph) continue
      const { outline, n } = found
      const spot = { story: n, at: paragraph.end }
      this.units.set(source.unit.id, { source, outline, paragraph, spot })
    }
    this.findBlanks()
  }

  private findNamed(
    { unit, runs }: UnitSource,
    byPart: ReadonlyMap<string, { outline: StoryOutline }>,
  ): void {
    const [run] = runs
    const place = run && 'fixed' in run ? run.nameOf : undefined
    const outline = place && byPart.get(place.part)?.outline
    const cell = outline?.elementAt(place!.start)
    if (outline && cell) this.named.set(unit.id, { outline, cell })
  }

  private findBlanks(): void {
    const { rules, sources } = this
    const full = new Set<Elem>()
    for (const { paragraph } of this.units.values()) {
      let cell = around(paragraph, new Set([rules.cell]))
      while (cell && !full.has(cell)) {
        full.add(cell)
        cell = around(cell, new Set([rules.cell]))
      }
    }
    let next = 0
    this.outlines.forEach((outline, story) => {
      const cells = outline.grids
        .flatMap(({ rows }) => rows.flatMap((row) => row.cells))
        .sort((a, b) => a.cell.end - b.cell.end)
      for (const { cell, isCovered } of cells) {
        const where = rules.placeOf(cell, outline.story.where)
        const paragraph = this.firstParagraph(cell)
        if (isCovered || full.has(cell) || !where || !paragraph || this.hasObjects(cell)) continue
        const { grid, row, column } = outline.gridAt(cell)!
        // the units read before the cell ends come before it
        for (let n = next; n < sources.length; n++) {
          const unit = this.units.get(sources[n]!.unit.id)
          if (!unit) continue
          if (isAfter(unit.spot, { story, at: cell.end })) break
          next = n + 1
        }
        const table = { n: this.numberOf(grid), row: row + 1, column }
        const id = `blank-${this.blanks.length + 1}`
        const before = sources[next]?.unit.id
        this.blanks.push({
          blank: { id, where, table, ...(before !== undefined && { before }) },
          outline,
          cell,
        })
      }
    })
  }

  /** The first paragraph that is the cell's own */
  firstParagraph(cell: Elem): Elem | undefined {
    return firstInside(cell, this.rules.paragraph, this.rules.table)
  }

  private hasObjects(element: Elem): boolean {
    const { objects, table } = this.rules
    return element.children.some(
      (child) => child.name === table || objects.has(child.name) || this.hasObjects(child),
    )
  }

  private readonly numbers = new Map<Elem, number>()
  private numberOf({ table }: Grid): number {
    if (this.numbers.size === 0) {
      const all = this.outlines.flatMap(({ grids }) => grids)
      all.forEach((grid, n) => this.numbers.set(grid.table, n + 1))
    }
    return this.numbers.get(table)!
  }

  get lines(): DocumentLines {
    const tables = new Map<string, TableSpot>()
    const put = (id: string, outline: StoryOutline, cell: Elem | null) => {
      const found = outline.gridAt(cell)
      if (!found) return
      const { grid, row, column } = found
      tables.set(id, { n: this.numberOf(grid), row: row + 1, column })
    }
    for (const [id, { outline, paragraph }] of this.units) {
      put(id, outline, outline.cellAround(paragraph))
    }
    for (const [id, { outline, cell }] of this.named) put(id, outline, cell)
    return { tables, blanks: this.blanks.map(({ blank }) => blank) }
  }
}
