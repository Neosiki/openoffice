/** Finding a value in the units of a file and changing it, as the feature does */
import { expect } from 'vitest'
import type {
  DocumentText,
  OpenRefusal,
  TextEdit,
  TextUnit,
  TypedEdit,
} from '../../src/main/projects/bundle/files/types'
import { markupOf, partOf } from './bundle-files'

export interface Format {
  read(bytes: Uint8Array): DocumentText | { refused: OpenRefusal }
  edit(bytes: Uint8Array, edits: readonly TextEdit[], typed: readonly TypedEdit[]): Uint8Array
}

export function textOfFile(format: Format, bytes: Uint8Array): DocumentText {
  const read = format.read(bytes)
  if ('refused' in read) throw new Error(`refused: ${read.refused}`)
  return read
}

/** every unit that has the value, as short lines: where, what, and why not when it stays */
export function placesOf(document: DocumentText, value: string): string[] {
  return document.units
    .filter((unit) => unit.text.includes(value))
    .map(({ where, text, manual }) => {
      const at = [where.area, where.slide, where.sheet, where.cell].filter(
        (part) => part !== undefined,
      )
      return `${at.join(' ')}: ${text}${manual ? ` [${manual}]` : ''}`
    })
}

/** the edits that put `now` in every place of `was` in these units */
export function editsOf(units: readonly TextUnit[], was: string, now: string): TextEdit[] {
  return units.flatMap((unit) => {
    const edits: TextEdit[] = []
    for (let at = unit.text.indexOf(was); at >= 0; at = unit.text.indexOf(was, at + was.length)) {
      edits.push({ unitId: unit.id, start: at, end: at + was.length, text: now })
    }
    return edits
  })
}

/** changes the value in the units that can change (or in those picked) */
export function changeValue(
  format: Format,
  bytes: Uint8Array,
  was: string,
  now: string,
  pick: (unit: TextUnit) => boolean = () => true,
): Uint8Array {
  const { units } = textOfFile(format, bytes)
  return format.edit(
    bytes,
    editsOf(
      units.filter((unit) => unit.editable && pick(unit)),
      was,
      now,
    ),
    [],
  )
}

/** the parts are the same tag by tag; only the characters between the tags differ */
export function expectSameTags(before: Uint8Array, after: Uint8Array, names: readonly string[]) {
  for (const name of names) {
    expect(markupOf(partOf(after, name)), name).toEqual(markupOf(partOf(before, name)))
  }
}
