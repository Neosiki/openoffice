/**
 * Building the units of a file while its parts are read: the paragraph as it grows, the
 * table row whose first text names the others, and one unit for a text that is written
 * twice.
 */
import type { ManualReason, PlaceWhere } from './types'
import { textOf, type Run, type Span, type UnitSource } from './units'

const SHORT_STRING = 13

/** The text on its own: a slice of a part would keep the whole part in memory */
export const detached = (text: string) => (text.length < SHORT_STRING ? text : ` ${text}`.slice(1))

/** Whether there is anything to find in it */
export const hasText = (text: string) => /\S/.test(text)

export const labelOf = (text: string): string | undefined =>
  text.replace(/\s+/g, ' ').trim() || undefined

interface UnitDetails {
  where: PlaceWhere
  rowLabel?: string
  /** why the app shows a place here and does not change it */
  manual?: ManualReason
  copies?: Run[][]
  stale?: Span[]
}

/**
 * A unit without an id yet: `UnitList.done` numbers them. `text`: what the runs read as,
 * for a caller that has it already.
 */
export function unitSource(
  runs: Run[],
  details: UnitDetails,
  text: string = detached(textOf(runs)),
): UnitSource {
  const { where, rowLabel, manual, copies = [], stale = [] } = details
  return {
    unit: {
      id: '',
      where,
      text,
      ...(rowLabel !== undefined && { rowLabel }),
      editable: manual === undefined,
      ...(manual !== undefined && { manual }),
    },
    runs,
    copies,
    stale,
  }
}

/**
 * Text that a file holds twice, once for newer and once for older programs: each unit of
 * the second list that reads like one of the first becomes its copy, in order. What the
 * second has alone stays a unit of its own.
 */
export function withCopies(units: UnitSource[], again: readonly UnitSource[]): UnitSource[] {
  const waiting = new Map<string, { sources: UnitSource[]; next: number }>()
  const keyOf = ({ unit }: UnitSource) => `${unit.manual ?? ''}\n${unit.text}`
  for (const source of units) {
    const same = waiting.get(keyOf(source))
    if (same) same.sources.push(source)
    else waiting.set(keyOf(source), { sources: [source], next: 0 })
  }
  const out = [...units]
  for (const copy of again) {
    const same = waiting.get(keyOf(copy))
    const source = same?.sources[same.next++]
    if (source) {
      source.copies.push(copy.runs, ...copy.copies)
      source.stale.push(...copy.stale)
    } else {
      out.push(copy)
    }
  }
  return out
}

/** The units of a file in the order they are read */
export class UnitList {
  private current: UnitSource[] = []
  private readonly outer: { list: UnitSource[]; branches: UnitSource[][] }[] = []
  private readonly claimed = new Set<string>()

  /** How many units there are so far, which is the id of the next one */
  get size(): number {
    return this.current.length
  }

  /** Takes a part on. False when it has been read already: two slides can show one chart. */
  claim(part: string): boolean {
    if (this.claimed.has(part)) return false
    this.claimed.add(part)
    return true
  }

  add(source: UnitSource): void {
    if (hasText(source.unit.text)) this.current.push(source)
  }

  addAll(sources: readonly UnitSource[]): void {
    for (const source of sources) this.add(source)
  }

  /** Text that is not in the characters of a part (a name in an attribute), only shown */
  addNote(text: string, where: PlaceWhere, manual: ManualReason): void {
    this.add(unitSource([{ fixed: text }], { where, manual }))
  }

  /** The name a table cell has as a field; `cell`: where it is written */
  addCellName(text: string, cell: Span): void {
    const details = { where: { area: 'field' as const }, manual: 'field' as const }
    this.add(unitSource([{ fixed: text, nameOf: cell }], details))
  }

  /** Two or more ways to write the same content follow, each between `openBranch` and the next */
  openAlternates(): void {
    this.outer.push({ list: this.current, branches: [] })
    this.current = []
  }

  openBranch(): void {
    this.current = []
    this.outer.at(-1)?.branches.push(this.current)
  }

  closeAlternates(): void {
    const alternates = this.outer.pop()
    if (!alternates) return
    const [first = [], ...others] = alternates.branches
    this.current = alternates.list
    this.addAll(withCopies(first, others.flat()))
  }

  /** The units with their ids, which hold as long as the file's bytes do */
  done(): UnitSource[] {
    this.current.forEach((source, n) => (source.unit.id = String(n)))
    return this.current
  }
}

/** What the text of a paragraph is inside of, when that keeps the app from changing it */
export interface Hold {
  manual?: ManualReason
}

/**
 * How many fields and controls may be open around one text. Documents have a few; a file
 * with thousands is made to keep the app busy.
 */
export const MAX_OPEN_HOLDS = 1000

/** The text of a paragraph while it is read, apart from what in it the app does not change */
export class Paragraph {
  readonly stale: Span[] = []
  private readonly runs: Run[] = []
  private readonly held = new Map<Hold, Run[]>()
  private readonly alternates: { at: number; branches: Run[][] }[] = []
  private readonly versions: { at: number; count: number; others: Run[][] }[] = []

  put(run: Run, hold: Hold | null): void {
    if (!hold?.manual) {
      this.runs.push(run)
      return
    }
    const runs = this.held.get(hold)
    if (runs) runs.push(run)
    else this.held.set(hold, [run])
  }

  openAlternates(): void {
    this.alternates.push({ at: this.runs.length, branches: [] })
  }

  closeBranch(): void {
    const alternates = this.alternates.at(-1)
    alternates?.branches.push(this.runs.splice(alternates.at))
  }

  /** The first way that has text counts; another that reads the same is changed with it */
  closeAlternates(): void {
    const { at, branches } = this.alternates.pop()!
    const [first, ...others] = branches.filter((runs) => textOf(runs) !== '')
    if (!first) return
    for (const run of first) this.runs.push(run)
    if (others.length > 0) this.versions.push({ at, count: first.length, others })
  }

  /** The paragraph again, with the second (third, ...) way wherever there is one */
  private version(nth: number): Run[] {
    const out: Run[][] = []
    let from = 0
    for (const { at, count, others } of this.versions) {
      const other = others[nth]
      if (!other || at < from) continue
      out.push(this.runs.slice(from, at), other)
      from = at + count
    }
    return [...out, this.runs.slice(from)].flat()
  }

  /** Adds the paragraph's units and gives back what it reads as */
  finish(list: UnitList, where: PlaceWhere, rowLabel?: string): string {
    const { runs, stale } = this
    const text = textOf(runs)
    const copies: Run[][] = []
    const apart: Run[][] = []
    const ways = Math.max(0, ...this.versions.map(({ others }) => others.length))
    for (let nth = 0; nth < ways; nth++) {
      const whole = this.version(nth)
      if (textOf(whole) === text) copies.push(whole)
      else apart.push(...this.versions.flatMap(({ others }) => (others[nth] ? [others[nth]] : [])))
    }
    list.add(unitSource(runs, { where, rowLabel, copies, stale }))
    for (const other of apart) list.add(unitSource(other, { where, rowLabel, stale }))
    let all = text
    for (const [{ manual }, held] of this.held) {
      list.add(unitSource(held, { where, rowLabel, manual }))
      all += ` ${textOf(held)}`
    }
    return all
  }
}

interface Row {
  label?: string
  outer: Row | null
  /** what the cell being read holds so far */
  cell: string[]
}

/** The table rows around the text being read. The first text of a row names what follows it. */
export class Rows {
  private row: Row | null = null

  openRow(): void {
    this.row = { outer: this.row, cell: [] }
  }

  closeRow(): void {
    this.row = this.row?.outer ?? null
  }

  openCell(): void {
    if (this.row) this.row.cell = []
  }

  read(text: string): void {
    if (this.row && this.row.label === undefined) this.row.cell.push(text)
  }

  closeCell(): void {
    if (this.row) this.row.label ??= labelOf(this.row.cell.join(' '))
  }

  /** the first text of the row, or of the row around a table inside a cell */
  get label(): string | undefined {
    let { row } = this
    while (row && row.label === undefined) row = row.outer
    return row?.label
  }

  /** What stands in a text box is in no row of the table around it. Gives back the way out. */
  leaveTable(): () => void {
    const { row } = this
    this.row = null
    return () => (this.row = row)
  }
}
