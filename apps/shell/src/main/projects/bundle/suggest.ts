/**
 * Values that several documents of a project repeat, offered as shared content. Pure and
 * without an AI: it sees what `values-in.ts` found in each document.
 */
import type {
  SharedCellRef,
  SharedKind,
  SharedSuggestion,
} from '@genoffice/project-store/bundle-api'
import type { DocumentValues, ValueInDocument } from './types'
import { sameValue } from './values'
import { civilDate, weekdayOf } from './values/calendar'
import type { HeldValue, SharedValue } from './values/types'

export interface SuggestFrom {
  /** The documents the person makes, in the order of the list */
  documents: readonly { path: string; found: Pick<DocumentValues, 'values' | 'lines'> }[]
  /** What `BundleReader.amountCells` found for `amountsToConfirm` */
  cells?: readonly (SharedCellRef & { value: number })[]
  /** The shared content there is already: its current and old values are not offered */
  shared: readonly (SharedValue & { name?: string })[]
  /** Keys of the suggestions the person does not want to see again */
  dismissed: readonly string[]
}

/** With the cell a shared value can be linked to: `link` says it to the person */
export interface Suggestion extends SharedSuggestion {
  from?: SharedCellRef
}

type Kind = Exclude<SharedKind, 'text'>
type Documents = SuggestFrom['documents']

const EXAMPLES = 3
const SAME_LINES = 0.8
/** A notice of two lines may well quote the plan it belongs to */
const FEWEST_SAME_LINES = 3

function isCopy(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  const [small, large] = a.size < b.size ? [a, b] : [b, a]
  let same = 0
  for (const line of small) if (large.has(line)) same++
  if (same < FEWEST_SAME_LINES) return same > 0 && same === large.size
  return same / small.size >= SAME_LINES
}

/** Two copies of one document repeat everything: the first of them stands for both */
function withoutCopies(documents: Documents): Documents {
  const kept: { document: Documents[number]; lines: ReadonlySet<string> }[] = []
  for (const document of documents) {
    const lines = new Set(document.found.lines)
    if (!kept.some((other) => isCopy(lines, other.lines))) kept.push({ document, lines })
  }
  return kept.map(({ document }) => document)
}

/** The years each day of the calendar is written with, the most frequent first */
function yearsOf(documents: Documents): (value: ValueInDocument) => string | null {
  const counts = new Map<string, Map<string, number>>()
  for (const { kind, value, places } of documents.flatMap(({ found }) => found.values)) {
    if (kind !== 'date' || value === null) continue
    const [year, monthDay] = [String(value).slice(0, 4), String(value).slice(5)]
    const years = counts.get(monthDay) ?? new Map<string, number>()
    counts.set(monthDay, years)
    years.set(year, (years.get(year) ?? 0) + places)
  }
  return ({ monthDay = '', weekday }) => {
    const dates = [...(counts.get(monthDay) ?? [])]
      .sort((a, b) => b[1] - a[1] || Number(b[0]) - Number(a[0]))
      .map(([year]) => `${year}-${monthDay}`)
    const fits = (date: string) => {
      const day = civilDate(date)
      return day !== null && weekdayOf(day) === weekday
    }
    return (weekday === undefined ? undefined : dates.find(fits)) ?? dates[0] ?? null
  }
}

interface Group {
  kind: Kind
  value: string | number
  currency?: string
  places: number
  documents: Set<string>
  names: Map<string, number>
  examples: SharedSuggestion['examples']
}

const amountKey = (currency: string, value: string | number) => `amount:${currency}:${value}`

/** The repeated values, before anything is left out */
function groupsOf(documents: Documents): Map<string, Group> {
  const yearFor = yearsOf(documents)
  const groups = new Map<string, Group>()
  const add = (key: string, path: string, value: Group['value'], found: ValueInDocument) => {
    let group = groups.get(key)
    if (!group) {
      const { kind, currency } = found
      group = {
        kind,
        value,
        ...(currency !== undefined && { currency }),
        places: 0,
        documents: new Set(),
        names: new Map(),
        examples: [],
      }
      groups.set(key, group)
    }
    if (!group.documents.has(path) && group.examples.length < EXAMPLES) {
      group.examples.push({ path, ...found.example })
    }
    group.documents.add(path)
    group.places += found.places
    for (const { name, count } of found.names) {
      group.names.set(name, (group.names.get(name) ?? 0) + count)
    }
  }
  const bare: { path: string; found: ValueInDocument }[] = []
  for (const { path, found } of documents) {
    for (const own of found.values) {
      const value = own.kind === 'date' ? (own.value ?? yearFor(own)) : own.value
      if (value === null) continue
      if (own.kind !== 'amount') add(`${own.kind}:${value}`, path, value, own)
      else if (own.currency) add(amountKey(own.currency, value), path, value, own)
      else bare.push({ path, found: own })
    }
  }
  // a number without a currency only confirms an amount that has one
  const amounts = amountGroups(groups)
  for (const { path, found } of bare) {
    const same = amounts.get(Number(found.value))
    if (same) add(same, path, found.value!, found)
  }
  return groups
}

/** The key of each amount; of one number in two currencies the more frequent */
function amountGroups(groups: ReadonlyMap<string, Group>): Map<number, string> {
  const keys = new Map<number, string>()
  for (const [key, { kind, value, places }] of groups) {
    if (kind !== 'amount') continue
    const other = keys.get(Number(value))
    if (!other || groups.get(other)!.places < places) keys.set(Number(value), key)
  }
  return keys
}

const isHeld = ({ kind, value, currency }: Group, shared: readonly SharedValue[]) => {
  const own: HeldValue = { value, ...(currency !== undefined && { currency }) }
  return shared.some(
    (item) => item.kind === kind && [item, ...item.was].some((held) => sameValue(kind, held, own)),
  )
}

/** The amounts to look up in the cells of the workbooks before `suggest` is asked */
export function amountsToConfirm(documents: Documents): number[] {
  return [...amountGroups(groupsOf(withoutCopies(documents))).keys()]
}

/** Every repeated value, the one in the most documents first, then the one in the most places */
export function suggest({ documents, cells = [], shared, dismissed }: SuggestFrom): Suggestion[] {
  const originals = withoutCopies(documents)
  const groups = groupsOf(originals)
  const paths = new Set(originals.map(({ path }) => path))
  const amounts = amountGroups(groups)
  const cellsOf = new Map<Group, SharedCellRef[]>()
  for (const { value, ...cell } of cells) {
    const key = amounts.get(value)
    if (key === undefined || !paths.has(cell.path)) continue
    const group = groups.get(key)!
    group.documents.add(cell.path)
    group.places++
    cellsOf.set(group, [...(cellsOf.get(group) ?? []), cell])
    if (cell.label) group.names.set(cell.label, (group.names.get(cell.label) ?? 0) + 1)
  }

  const hidden = new Set(dismissed)
  // "Date and time: 13 March, 2 p.m." names both: two rows with one name cannot be told apart
  const taken = new Set(shared.map(({ name }) => name))
  const nameFor = (name: string) => {
    if (name.length < 2 || taken.has(name)) return ''
    taken.add(name)
    return name
  }
  return [...groups]
    .filter(
      ([key, group]) => group.documents.size > 1 && !hidden.has(key) && !isHeld(group, shared),
    )
    .sort(([, a], [, b]) => b.documents.size - a.documents.size || b.places - a.places)
    .map(([key, group]): Suggestion => {
      const { kind, value, currency, names, examples } = group
      const name = [...names].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
      // without the name of its row a cell is not found again once rows moved
      const named = (cellsOf.get(group) ?? []).filter(({ label }) => label)
      const from = named.find(({ label }) => label === name) ?? named[0]
      return {
        key,
        kind,
        name: nameFor(name),
        value,
        ...(currency !== undefined && { currency }),
        documents: group.documents.size,
        places: group.places,
        examples,
        ...(from && { link: { path: from.path, label: from.label }, from }),
      }
    })
}
