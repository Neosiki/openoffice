import { undoDoubledEscapes } from '@genoffice/agent-core'
import type { Change } from '../../bundle/revise/types'
import { oneLine } from '../blocks'
import { listOf, recordOf } from './command'

/**
 * The changes of a document as a model gives them. Their fields have the names the reasons of
 * `revise` speak of. Models without much care send every field they know of, numbers as texts
 * and one text where a list is due: what can only mean one thing is taken as that.
 */

/** Each names one kind of change; the other fields go with one of them */
const KINDS = [
  ...(['at', 'after', 'remove', 'rowAfter', 'removeRow'] as const),
  ...(['cell', 'rowsAfter', 'removeRows'] as const),
]
type Kind = (typeof KINDS)[number]
type Raw = Record<string, unknown>

const LINE_FIELDS = {
  at: { type: 'integer', description: 'The line that gets a new text. Goes with "text"' },
  text: {
    type: 'string',
    description: 'The whole new text of the line, not only the words that differ. "" empties it',
  },
}

const TEXT_FIELDS = {
  ...LINE_FIELDS,
  after: {
    type: 'integer',
    description: 'New paragraphs come after this line and look like it. Goes with "add"',
  },
  add: { type: 'array', items: { type: 'string' }, description: 'One text for each paragraph' },
  remove: { type: 'integer', description: 'The paragraph to take out. Goes alone' },
  rowAfter: {
    type: 'integer',
    description:
      'A line in a table: a new row comes after its row and looks like it. Goes with "cells"',
  },
  cells: {
    type: 'array',
    items: { type: 'string' },
    description:
      'The texts of the new row from left to right, "" for an empty cell. Leave out a merged cell that reaches further down: it grows by itself. [] gives an empty row',
  },
  removeRow: {
    type: 'integer',
    description: 'A line in a table: its whole row is taken out. Goes alone',
  },
}

const CELL_VALUE = 'a number, a text, or a formula that begins with ='
const SHEET_FIELDS = {
  sheet: {
    type: 'string',
    description: 'The name of the sheet, for all changes of cells and rows',
  },
  cell: {
    type: 'string',
    description: 'One cell, such as "B3". Goes with "sheet" and "value"',
  },
  value: { description: `What the cell holds then: ${CELL_VALUE}. null empties it` },
  rowsAfter: {
    type: 'integer',
    description:
      'New rows come after the row of the sheet with this number. Goes with "sheet", "count" and "cells"',
  },
  count: { type: 'integer', description: 'How many new rows' },
  cells: {
    type: 'array',
    items: { type: 'object' },
    description: `For each new row its values by the letter of the column: {"A": "Snacks", "B": 1200}. A value is ${CELL_VALUE}; write {row} for the number of the new row itself: "=B{row}*C{row}"`,
  },
  removeRows: {
    type: 'array',
    items: { type: 'integer' },
    description: 'The first and the last row to take out: [5, 7]. Goes with "sheet"',
  },
  at: {
    type: 'integer',
    description: 'A line that is no cell, such as a text box. Goes with "text"',
  },
  text: LINE_FIELDS.text,
}

/** The fields one change can have, for the schema of the tool */
export const changeFields = (isWorkbook: boolean): Record<string, object> =>
  isWorkbook ? SHEET_FIELDS : TEXT_FIELDS

const isLeftOut = (value: unknown): boolean =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)

/** 0 is what a model writes into a field it does not mean; only rows can come after row 0 */
const isNamed = (raw: Raw, kind: Kind): boolean =>
  !isLeftOut(raw[kind]) &&
  (Number(raw[kind]) !== 0 || (kind === 'rowsAfter' && Number(raw.count) > 0))

const numberOf = (value: unknown): number | null => {
  const isNumber = typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')
  return isNumber && Number.isInteger(Number(value)) ? Number(value) : null
}

const textOf = (value: unknown): string | null =>
  typeof value === 'string'
    ? undoDoubledEscapes(value)
    : typeof value === 'number'
      ? String(value)
      : null

/** A list, or the one text it would hold. null: something in it is no text */
function textsOf(value: unknown): string[] | null {
  const list = listOf(value)
  const given = list.length === 0 && typeof value === 'string' && value.trim() ? [value] : list
  const texts = given.map((one) => (one === null ? '' : textOf(one)))
  return texts.every((text) => text !== null) ? texts : null
}

/** Without the number and the place that stand before a text the model read */
const withoutPlace = (text: string, at: number): string =>
  text.startsWith(`${at}| `) ? text.slice(`${at}| `.length).replace(/^r\d+c\d+: /, '') : text

/** undefined: no value a cell can have */
function cellValue(value: unknown): string | number | null | undefined {
  if (value === null) return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  // the signs of a formula mean something else
  if (typeof value === 'string' && value.startsWith('=')) return value
  return textOf(value) ?? undefined
}
const NO_VALUE = `is ${CELL_VALUE}, or null`

function rowOf(given: unknown): Record<string, string | number | null> | null {
  if (!given || typeof given !== 'object' || Array.isArray(given)) return null
  const values = Object.entries(given).map(([column, value]) => [column, cellValue(value)])
  return values.some(([, value]) => value === undefined) ? null : Object.fromEntries(values)
}

/** One change, or in words what is wrong with it */
export function readChange(given: unknown): Change | string {
  const raw = recordOf(given)
  const kinds = KINDS.filter((kind) => isNamed(raw, kind))
  const [kind] = kinds
  if (!kind) {
    return `It says not what to do. Give one of ${KINDS.join(', ')}, and what goes with it.`
  }
  if (kinds.length > 1) {
    return `It holds ${kinds.join(' and ')}. One change does one thing: make a change of its own of each.`
  }
  if (kind === 'cell' || kind === 'rowsAfter' || kind === 'removeRows') return onSheet(raw, kind)
  const line = numberOf(raw[kind])
  if (line === null) return `"${kind}" has to be the number of a line.`
  switch (kind) {
    case 'at': {
      const text = textOf(raw.text)
      if (text === null) return '"at" goes with "text", the whole new text of the line.'
      return { at: line, text: withoutPlace(text, line) }
    }
    case 'after': {
      // a break between paragraphs is what a list of them is for
      const add = (textsOf(raw.add) ?? []).flatMap((text) => text.split(/[\r\n]+/))
      const texts = add.filter((text) => text.trim() !== '')
      return texts.length > 0
        ? { after: line, add: texts }
        : '"after" goes with "add", a list with the text of each new paragraph.'
    }
    case 'rowAfter': {
      const cells = textsOf(raw.cells)
      return cells
        ? { rowAfter: line, cells }
        : '"rowAfter" goes with "cells", a list with the text of each cell.'
    }
    case 'remove':
      return { remove: line }
    case 'removeRow':
      return { removeRow: line }
  }
}

function onSheet(raw: Raw, kind: 'cell' | 'rowsAfter' | 'removeRows'): Change | string {
  const sheet = textOf(raw.sheet)
  if (!sheet) return `"${kind}" goes with "sheet", the name of the sheet.`
  if (kind === 'cell') {
    const value = cellValue(raw.value)
    if (value === undefined) return `"cell" goes with "value", which ${NO_VALUE}.`
    return { sheet, cell: String(raw.cell), value }
  }
  if (kind === 'removeRows') {
    const rows = (
      typeof raw.removeRows === 'number' ? [raw.removeRows] : listOf(raw.removeRows)
    ).map(numberOf)
    const [first, last = first] = rows
    if (first === null || first === undefined || last === null || last === undefined) {
      return '"removeRows" has to be the first and the last row, such as [5, 7].'
    }
    return { sheet, removeRows: [first, last] }
  }
  const rowsAfter = numberOf(raw.rowsAfter)
  if (rowsAfter === null) return '"rowsAfter" has to be the number of a row.'
  const given = listOf(raw.cells).map(rowOf)
  const cells = given.filter((row) => row !== null)
  if (cells.length < given.length) {
    return `Each row in "cells" is an object with the letters of columns: {"A": "Snacks", "B": 1200}. A value ${NO_VALUE}.`
  }
  const count = numberOf(raw.count) || cells.length
  if (count === 0) return '"rowsAfter" goes with "count", how many new rows, and "cells".'
  return { sheet, rowsAfter, count, ...(cells.length > 0 && { cells }) }
}

/** Given twice it would be in the document twice */
export const isAdding = (change: Change): boolean =>
  'after' in change || 'rowAfter' in change || 'rowsAfter' in change

/** What a change does, short enough to be told again. `chars`: of its text */
export function changeWords(change: Change, chars: number): string {
  const short = (text: string | number | null) => {
    const line = oneLine(String(text ?? ''))
    return line.length > chars ? `${line.slice(0, chars)}…` : line || '(empty)'
  }
  if ('at' in change) return `${change.at}| ${short(change.text)}`
  if ('after' in change) return `new after ${change.after}: ${change.add.map(short).join(' / ')}`
  if ('remove' in change) return `${change.remove} is taken out`
  if ('rowAfter' in change) {
    return `new row after the one of ${change.rowAfter}: ${change.cells.map(short).join(' | ')}`
  }
  if ('removeRow' in change) return `the row of ${change.removeRow} is taken out`
  const sheet = oneLine(change.sheet)
  if ('cell' in change) return `${sheet}, ${change.cell}: ${short(change.value)}`
  if ('rowsAfter' in change) {
    return `${sheet}: new rows after row ${change.rowsAfter}: ${change.count}`
  }
  return `${sheet}: rows ${change.removeRows.join(' to ')} are taken out`
}

/** What became of the lines the model read, by their numbers */
export function notesOf(changes: readonly Change[]): Map<number, string> {
  const notes = new Map<number, string>()
  for (const change of changes) {
    if ('at' in change) notes.set(change.at, 'you changed it')
    if ('remove' in change) notes.set(change.remove, 'you take it out')
    if ('removeRow' in change) notes.set(change.removeRow, 'you take its row out')
    if ('after' in change) notes.set(change.after, notes.get(change.after) ?? 'you add after it')
    if ('rowAfter' in change) {
      notes.set(change.rowAfter, notes.get(change.rowAfter) ?? 'you add a row after it')
    }
  }
  return notes
}
