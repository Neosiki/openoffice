/** Adding and taking out lines of a file made in memory, by the texts they have */
import { LINE_FORMATS } from '../../src/main/projects/bundle/files/lines'
import {
  LineRefused,
  type LineEdit,
  type LineRefusal,
} from '../../src/main/projects/bundle/files/lines/types'
import { readDocument } from '../../src/main/projects/bundle/files'
import type { TextEdit, TextUnit } from '../../src/main/projects/bundle/files/types'

/** One file whose units and cells are named by their text */
export class LinesFile {
  private readonly format

  constructor(
    readonly ext: string,
    readonly bytes: Uint8Array,
  ) {
    this.format = LINE_FORMATS.get(ext)!
  }

  get units(): TextUnit[] {
    const read = readDocument(this.ext, this.bytes)
    if ('refused' in read) throw new Error(`refused: ${read.refused}`)
    return read.units
  }

  get texts(): string[] {
    return this.units.map(({ text }) => text)
  }

  get lines() {
    return this.format.lines(this.bytes)
  }

  id(text: string): string {
    const unit = this.units.find((one) => one.text === text)
    if (!unit) throw new Error(`no unit reads ${text}`)
    return unit.id
  }

  /** `table row:column text`, with the unit an empty cell comes before */
  get cells(): string[] {
    const { tables, blanks } = this.lines
    const spot = ({ n, row, column }: { n: number; row: number; column: number }) =>
      `${n} ${row}:${column}`
    const textOf = (id?: string) => this.units.find((unit) => unit.id === id)?.text
    return [
      ...[...tables].map(([id, at]) => `${spot(at)} ${textOf(id)}`),
      ...blanks.map(({ table, before }) => `${spot(table)} - ${textOf(before) ?? 'end'}`),
    ].sort()
  }

  edit(lines: readonly LineEdit[], texts: readonly TextEdit[] = []): LinesFile {
    return new LinesFile(this.ext, this.format.edit(this.bytes, texts, lines))
  }

  add(after: string, ...texts: string[]): LinesFile {
    return this.edit([{ kind: 'add', after: this.id(after), texts }])
  }

  remove(...texts: string[]): LinesFile {
    return this.edit(texts.map((text) => ({ kind: 'remove', unit: this.id(text) })))
  }

  addRow(like: string, ...cells: string[]): LinesFile {
    return this.edit([{ kind: 'add-row', like: this.id(like), cells }])
  }

  removeRow(...of: string[]): LinesFile {
    return this.edit(of.map((text) => ({ kind: 'remove-row', of: this.id(text) })))
  }

  /** the whole text of a unit replaced */
  retext(was: string, now: string): TextEdit {
    return { unitId: this.id(was), start: 0, end: was.length, text: now }
  }
}

/** Why an edit is refused, with the number of the one that is */
export function refusalOf(attempt: () => unknown): [edit: number, why: LineRefusal] | null {
  try {
    attempt()
    return null
  } catch (error) {
    if (error instanceof LineRefused) return [error.edit, error.why]
    throw error
  }
}
