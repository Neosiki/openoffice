/**
 * Every date, time and amount one document holds, with what people call it there. Pure:
 * several documents that repeat one become a suggestion (`suggest.ts`).
 */
import type { TextUnit } from './files/types'
import { around, inOneLine, paragraphHash } from './paragraph'
import { typedParts } from './typed-cells'
import type { DocumentValues, ValueInDocument } from './types'
import { nameOf, rowName } from './value-names'
import { writtenValues } from './values'
import type { WrittenValue } from './values/types'

/** A shorter line (a heading, a label) is the same in documents that are no copies */
const SHORT_LINE = 5
/** More different values, or lines, do not make the suggestions any better */
const VALUES_KEPT = 5_000
const LINES_KEPT = 1_000

/** What is there for programs, and today's date: nobody keeps those in line */
const isWritten = ({ manual }: TextUnit) => manual !== 'code' && manual !== 'auto-date'

/** Numbers alone in cells are not among them: they only confirm an amount written elsewhere */
function hitsIn(unit: TextUnit): WrittenValue[] {
  if (!unit.typed) return writtenValues(unit.text)
  return typedParts(unit).flatMap(({ kind, value, start, end }) => {
    const text = unit.text.slice(start, end)
    if (kind === 'amount' || (kind === 'time' && !/^\d\d:\d\d$/.test(text))) return []
    const monthDay = kind === 'date' ? { monthDay: text.slice(5) } : {}
    return [{ kind, value, ...monthDay, start, end, text }]
  })
}

/** A Markdown table row is a line: its first cell */
const lineLabel = (text: string) => /^\s*\|\s*([^|]+?)\s*\|/.exec(text)

export function valuesIn(units: readonly TextUnit[]): Omit<DocumentValues, 'version'> {
  const values = new Map<string, { found: ValueInDocument; names: Map<string, number> }>()
  const rows = new Map<string, string>()
  const rowOf = (label: string | undefined) => {
    if (label === undefined) return ''
    let name = rows.get(label)
    if (name === undefined) rows.set(label, (name = rowName(label)))
    return name
  }
  const lines = new Set<string>()

  for (const unit of units) {
    if (!isWritten(unit)) continue
    const { text } = unit
    if (!unit.typed && lines.size < LINES_KEPT) {
      for (const line of text.split(/[\n\r\v\f\u2028\u2029]/)) {
        const plain = line.replace(/\s+/g, ' ').trim()
        if (plain.length > SHORT_LINE) lines.add(paragraphHash(plain))
      }
    }
    const hits = hitsIn(unit)
    if (hits.length === 0) continue
    const cell = lineLabel(text)
    hits.forEach((hit, n) => {
      const { kind, value, monthDay, weekday, currency, start, end } = hit
      // without a year the weekday beside it can tell which one is meant
      const key = JSON.stringify([kind, value, currency, value === null && [monthDay, weekday]])
      let known = values.get(key)
      if (!known) {
        if (values.size >= VALUES_KEPT) return
        const { before, after } = around(text, start, end)
        known = {
          found: {
            kind,
            value,
            ...(monthDay !== undefined && { monthDay }),
            ...(weekday !== undefined && { weekday }),
            ...(currency !== undefined && { currency }),
            places: 0,
            names: [],
            example: { before, hit: inOneLine(hit.text), after },
          },
          names: new Map(),
        }
        values.set(key, known)
      }
      known.found.places++
      const inFirstCell = !cell || start < cell[0].length
      const row = rowOf(unit.rowLabel ?? (inFirstCell ? undefined : cell[1]))
      const name = nameOf(text, hits, n, row)
      if (name) known.names.set(name, (known.names.get(name) ?? 0) + 1)
    })
  }
  return {
    values: [...values.values()].map(({ found, names }) => ({
      ...found,
      names: [...names].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    })),
    lines: [...lines].slice(0, LINES_KEPT),
  }
}
