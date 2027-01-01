/**
 * What is to change in one part, gathered before anything is written, and whether what stays
 * can be: a cell without a paragraph or a table without rows is no document.
 */
import { LineRefused, type LineRefusal } from './types'
import { isMerged, rowsOf, type Grid, type NewCell, type RowAfter } from './xml-grid'
import type { StoryOutline } from './xml-lines'
import type { Elem } from './xml-outline'

export const refuse = (edit: number, why: LineRefusal): never => {
  throw new LineRefused(edit, why)
}

export class PartChange {
  readonly added = new Map<Elem, string[]>()
  readonly removed = new Map<Elem, number>()
  readonly filled = new Map<Elem, { text: string; edit: number }>()
  readonly newRows = new Map<Elem, NewCell[][]>()
  readonly removedRows = new Map<Elem, number>()
  readonly grids = new Set<Grid>()
  /** the breaks of removed paragraphs, by the paragraph (or the one new ones follow) that gets them */
  readonly breaks = {
    ofKept: new Map<Elem, readonly string[]>(),
    ofAdded: new Map<Elem, readonly string[]>(),
  }

  /** how many paragraphs the new rows have, once they are written */
  rowParagraphs = 0

  constructor(
    readonly outline: StoryOutline,
    readonly story: number,
  ) {}

  /** Whether it goes with a row or paragraph that is taken out */
  isGone = (element: Elem): boolean => {
    for (let at: Elem | null = element; at; at = at.parent) {
      if (this.removed.has(at) || this.removedRows.has(at)) return true
    }
    return false
  }

  /** Whether the row around it goes */
  isInRemovedRow = (element: Elem): boolean =>
    element.parent !== null && this.isGone(element.parent)

  /** Whatever has to be looked at closely */
  get wanted(): Elem[] {
    const { added, removed, filled, newRows, removedRows, breaks } = this
    const cells = [...newRows.values()].flat(2).map(({ seen }) => seen.reach.origin)
    return [added, removed, filled, newRows, removedRows, breaks.ofKept]
      .flatMap((some) => [...some.keys()])
      .concat(cells.flatMap(({ parent }) => parent ?? []))
  }

  rowsAfter({ rows }: Grid): RowAfter[] {
    return rows.flatMap(({ row }, was) => [
      ...(this.removedRows.has(row) ? [] : [{ row, was }]),
      ...(this.newRows.get(row) ?? []).map((cells) => ({ like: row, was, cells })),
    ])
  }

  /** To be called when everything is gathered */
  check(): void {
    for (const children of this.holders()) {
      this.checkParagraphsLeft(children)
      this.handBreaksOn(children)
    }
    for (const grid of this.grids) this.checkRowsLeft(grid)
  }

  /** What stands beside the paragraphs that go, for each cell, box, note or body */
  private holders(): (readonly Elem[])[] {
    const { elements } = this.outline
    const parents = new Set<Elem | null>()
    for (const paragraph of this.removed.keys()) {
      if (!this.isInRemovedRow(paragraph)) parents.add(paragraph.parent)
    }
    return [...parents].map(
      (parent) => parent?.children ?? elements.filter((one) => one.parent === null),
    )
  }

  /** A paragraph has to stay in every cell, box and note, and after a table that ends one */
  private checkParagraphsLeft(children: readonly Elem[]): void {
    const { paragraph, table } = this.outline.rules
    let isAny = false
    let isAfterTable = false
    let last: number | undefined
    let lastSinceTable: number | undefined
    for (const child of children) {
      const edit = this.removed.get(child)
      if (edit !== undefined) {
        last = edit
        lastSinceTable = edit
      } else if (child.name === table) {
        if (isAfterTable && lastSinceTable !== undefined) refuse(lastSinceTable, 'last-paragraph')
        isAfterTable = true
        lastSinceTable = undefined
      } else if (child.name === paragraph || child.children.length > 0) {
        // or a control with paragraphs in it
        isAny ||= child.name === paragraph
        isAfterTable = false
      }
      if (this.added.get(child)?.length) {
        isAny = true
        isAfterTable = false
      }
    }
    if (!isAny) refuse(last!, 'last-paragraph')
    if (isAfterTable && lastSinceTable !== undefined) refuse(lastSinceTable, 'last-paragraph')
  }

  /** What comes after a removed paragraph that began a page begins it now */
  private handBreaksOn(children: readonly Elem[]): void {
    const { rules, xml } = this.outline
    let breaks: readonly string[] = []
    let from = 0
    for (const child of children) {
      const edit = this.removed.get(child)
      if (edit !== undefined) {
        const own = rules.breaks?.of(xml, child) ?? []
        if (own.length > 0) from = edit
        breaks = [...new Set([...breaks, ...own])]
      } else if (breaks.length > 0) {
        if (child.name === rules.paragraph) this.breaks.ofKept.set(child, breaks)
        else if (child.name === rules.table || child.children.length > 0) {
          // a table does not begin a page by itself
          refuse(from, 'holds-objects')
        } else continue
        breaks = []
      }
      if (breaks.length > 0 && this.added.get(child)?.length) {
        this.breaks.ofAdded.set(child, breaks)
        breaks = []
      }
    }
  }

  private checkRowsLeft(grid: Grid): void {
    const { removedRows } = this
    const rows = this.rowsAfter(grid)
    if (rows.length === 0) {
      refuse(Math.max(...grid.rows.map(({ row }) => removedRows.get(row)!)), 'last-row')
    }
    for (const { row, cells } of grid.rows) {
      const edit = removedRows.get(row)
      if (edit === undefined) continue
      // its text would go, and the rows below it be left without the cell
      const isNeeded = cells.some(
        ({ cell, isCovered, reach }) =>
          !isCovered && cell === reach.origin && isMerged(reach) && rowsOf(reach, rows).length > 0,
      )
      if (isNeeded) refuse(edit, 'merged-cells')
    }
  }
}
