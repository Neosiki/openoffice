/**
 * The strings of a JSON file with where they stand in it, so that one can be changed
 * without the rest being written out anew.
 */
import { located, type LocatedText } from './located'
import type { Splice } from './text-file'

export interface JsonString {
  kind: 'string'
  /** between the quotes */
  start: number
  end: number
  value: string
}
export interface JsonArray {
  kind: 'array'
  items: JsonNode[]
}
export interface JsonObject {
  kind: 'object'
  /** the last one counts when a name is given twice, as it does for `JSON.parse` */
  members: Map<string, JsonNode>
}
export type JsonNode =
  JsonString | JsonArray | JsonObject | { kind: 'plain'; start: number; end: number }

const BLANK = /[\s:,]*/y
const PLAIN = /[^\s,\]}]+/y
const ESCAPE = /\\/g

const locate = (raw: string): LocatedText =>
  located(raw, ESCAPE, (source, at) => {
    const length = source[at + 1] === 'u' ? 6 : 2
    return { length, text: JSON.parse(`"${source.slice(at, at + length)}"`) as string }
  })

/** The tree of a JSON text; throws when it is none */
export function parseJson(source: string): JsonNode {
  const from = source.startsWith('\ufeff') ? 1 : 0
  JSON.parse(source.slice(from))
  // what follows can take the text to be well formed
  let at = from
  const past = (pattern: RegExp): string => {
    pattern.lastIndex = at
    const [found = ''] = pattern.exec(source) ?? []
    at += found.length
    return found
  }
  const string = (): JsonString => {
    const start = at + 1
    let end = start
    while (source[end] !== '"') end += source[end] === '\\' ? 2 : 1
    at = end + 1
    return { kind: 'string', start, end, value: locate(source.slice(start, end)).text }
  }
  const value = (): JsonNode => {
    past(BLANK)
    const first = source[at]
    if (first === '"') return string()
    if (first !== '[' && first !== '{') {
      const start = at
      return { kind: 'plain', start, end: start + past(PLAIN).length }
    }
    at++
    const items: JsonNode[] = []
    const members = new Map<string, JsonNode>()
    for (past(BLANK); source[at] !== ']' && source[at] !== '}'; past(BLANK)) {
      if (first === '[') items.push(value())
      else members.set(string().value, value())
    }
    at++
    return first === '[' ? { kind: 'array', items } : { kind: 'object', members }
  }
  return value()
}

/** The splice that puts a text in the place of the characters `from`..`to` of a string */
export function changeIn(
  source: string,
  { start, end }: Pick<JsonString, 'start' | 'end'>,
  changes: readonly { from: number; to: number; text: string }[],
): Splice[] {
  const { at } = locate(source.slice(start, end))
  return changes.map(({ from, to, text }) => ({
    start: start + at(from),
    end: start + at(to),
    text: JSON.stringify(text).slice(1, -1),
  }))
}

/** Whether two trees are the same but for the strings that `mayDiffer` in the first one */
export function sameJson(
  before: string,
  was: JsonNode,
  after: string,
  now: JsonNode,
  mayDiffer: (string: JsonString) => boolean,
): boolean {
  const same = (one: JsonNode, other: JsonNode | undefined): boolean => {
    if (one.kind === 'string') {
      return other?.kind === 'string' && (one.value === other.value || mayDiffer(one))
    }
    if (one.kind === 'plain') {
      return (
        other?.kind === 'plain' &&
        before.slice(one.start, one.end) === after.slice(other.start, other.end)
      )
    }
    if (one.kind === 'array') {
      return (
        other?.kind === 'array' &&
        one.items.length === other.items.length &&
        one.items.every((item, n) => same(item, other.items[n]))
      )
    }
    return (
      other?.kind === 'object' &&
      one.members.size === other.members.size &&
      [...one.members].every(([name, member]) => same(member, other.members.get(name)))
    )
  }
  return same(was, now)
}
