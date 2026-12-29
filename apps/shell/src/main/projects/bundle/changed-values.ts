/**
 * Which shared values a person changed by hand in one document, told from what its paragraphs
 * held before. Pure: the text is read before.
 *
 * A paragraph counts as changed when it stands where another one stood and still says about
 * the same. A paragraph that moved, went away or is new changes no value, and wherever it is
 * not clear what became of a value nothing is said: a wrong word here is worse than none.
 */
import type { StoredKeptPlace } from '@genoffice/project-store/bundle-api'
import { gapsBetween, matchWords } from './changed-order'
import { parseCell } from './files/sheet-refs'
import type { TextUnit } from './files/types'
import { paragraphHash } from './paragraph'
import { TypedCells, typedParts } from './typed-cells'
import type { LookFor } from './types'
import { findPlaces, parseShared, prepareShared, sameValue, writtenValues } from './values'
import { civilDate, isoDate, weekdayOf } from './values/calendar'
import { particleAfter, readTexts } from './values/text'
import type { CheckReason, HeldValue, SharedValue, WrittenValue } from './values/types'

/** A shared item with its name, which tells two with the same value apart */
export interface NamedValue extends SharedValue {
  name: string
}

/** A value of a shared item that only this document holds, and the paragraph it stands in */
export interface OwnValue extends HeldValue {
  id: string
  /** As `LookPlace.text` names it */
  text: string
}

type Paragraph = Pick<TextUnit, 'where' | 'text' | 'rowLabel' | 'typed'>

/** What a document held when it was last looked at. Lives in memory only */
export interface HeldText {
  /** One number for each paragraph of the document, the same for the same text */
  marks: Int32Array
  /** Those that hold a value of a shared item; `at` is their place among all */
  paragraphs: (Paragraph & { at: number })[]
}

export interface CompareWith {
  shared: readonly NamedValue[]
  /** The places of this document the person left as they are */
  kept: readonly StoredKeptPlace[]
  /** Its cells that shared values are linked to: they say themselves when they change */
  linked: LookFor['linked']
  /** What only this document holds, as far as somebody still has to decide about it */
  own: readonly OwnValue[]
  /** Null: nobody looked at the document before, so there is nothing to compare */
  before: HeldText | null
}

export interface Compared {
  held: HeldText
  /** In the order of the document */
  changed: OwnValue[]
  /** `own` as it is now: null where the document does not say that any more */
  own: (OwnValue | null)[]
}

interface Span {
  start: number
  end: number
}

/** One place of a paragraph or cell, whoever found it */
interface Place extends Span {
  sharedId: string
  was: string
  held: string | number
  current: boolean
  reason?: CheckReason
  others?: string[]
}

/** These doubt the new text of a place, not what stands there now */
const HOLDS_ALL_THE_SAME: ReadonlySet<CheckReason | undefined> = new Set<CheckReason | undefined>([
  undefined,
  'two-items',
  'no-short',
  'inexact',
  'no-weekday',
  'unknown-weekday',
  'range',
])
/** What the person wrote themselves is meant, though its weekday may still be the old one */
const certainIn =
  (own: readonly OwnValue[]) =>
  ({ sharedId, held, reason }: Place): boolean =>
    HOLDS_ALL_THE_SAME.has(reason) || own.some(({ id, value }) => id === sharedId && value === held)
const itemsAt = ({ sharedId, others, reason }: Place) =>
  others && !reason ? [sharedId, ...others] : [sharedId]

/** FNV-1a. Two texts with one number would only hide a change */
function markOf(text: string): number {
  let mark = 0x811c9dc5
  for (let i = 0; i < text.length; i++) mark = Math.imul(mark ^ text.charCodeAt(i), 0x01000193)
  return mark
}

const SHORT_TEXT = 200
const TEXTS_REMEMBERED = 20_000

type Find = (paragraph: Paragraph) => readonly Place[]

function finder(shared: readonly SharedValue[], units: readonly TextUnit[]): Find {
  const items = prepareShared(shared)
  const typed = new TypedCells(items, units)
  // the cells of a workbook say the same short thing again and again
  const known = new Map<string, readonly Place[]>()
  return ({ text, typed: value, where }) => {
    if (value) return typed.placesIn({ id: '', editable: true, where, text, typed: value })
    const same = known.get(text)
    if (same) return same
    const places = findPlaces(text, items)
    if (text.length <= SHORT_TEXT && known.size < TEXTS_REMEMBERED) known.set(text, places)
    return places
  }
}

// ────────────────────────── a paragraph and what became of it ──────────────────────────

const LETTERS = /[\p{L}\p{N}]+/gu

/** What a paragraph says beside its values, in pairs of characters */
function restOf(paragraph: Paragraph, places: readonly Place[]): ReadonlySet<string> {
  if (paragraph.typed) return new Set()
  const { text } = paragraph
  let rest = ''
  let at = 0
  const spans = [...places, ...writtenValues(text)].sort((a, b) => a.start - b.start)
  for (const { start, end } of spans) {
    if (start > at) rest += text.slice(at, start)
    at = Math.max(at, end)
  }
  rest = ((rest + text.slice(at)).match(LETTERS) ?? []).join('')
  const pairs = new Set<string>()
  for (let i = 0; i + 1 < rest.length; i++) pairs.add(rest.slice(i, i + 2))
  if (rest.length === 1) pairs.add(rest)
  return pairs
}

/** 0 to 1: how much two paragraphs say the same, their values left out */
function likeness(was: ReadonlySet<string>, now: ReadonlySet<string>): number {
  if (was.size === 0 && now.size === 0) return 1
  if (was.size === 0 || now.size === 0) return 0
  let shared = 0
  for (const pair of was) if (now.has(pair)) shared++
  // words added to a line leave all that was in it
  const kept = shared / Math.min(was.size, now.size)
  return Math.max((2 * shared) / (was.size + now.size), 0.6 * kept)
}

const LIKE_ENOUGH = 0.5
/** As many paragraphs as before stand here, and this one in the same place among them */
const IN_PLACE = 0.5
const MOST_COMPARED = 20_000

function mayBecome({ where: was }: Paragraph, { where: now }: Paragraph): boolean {
  if (was.area !== now.area || was.sheet !== now.sheet) return false
  return was.cell === undefined || now.cell === undefined || sameColumn(was.cell, now.cell)
}
const sameColumn = (a: string, b: string) => parseCell(a)?.column === parseCell(b)?.column

interface Rewritten {
  was: Paragraph & { at: number }
  now: TextUnit
  /** Its place among all paragraphs */
  at: number
  /** What stands between the same two unchanged paragraphs, before and now */
  around: { was: readonly Paragraph[]; now: readonly TextUnit[] }
}

/** The remembered paragraphs that read differently now, each with what it became */
function rewritten(
  { marks, paragraphs }: HeldText,
  now: Int32Array,
  units: readonly TextUnit[],
  find: Find,
): Rewritten[] {
  const gaps = gapsBetween(marks, now)
  const count = (list: Int32Array, side: 'was' | 'now') => {
    const counts = new Map<number, number>()
    for (const gap of gaps) {
      for (let i = gap[side].from; i < gap[side].to; i++) {
        counts.set(list[i]!, (counts.get(list[i]!) ?? 0) + 1)
      }
    }
    return counts
  }
  // the same text somewhere else: that one only moved
  const take = (counts: Map<number, number>, mark: number) => {
    const left = counts.get(mark) ?? 0
    if (left > 0) counts.set(mark, left - 1)
    return left > 0
  }
  const [here, there] = [count(marks, 'was'), count(now, 'now')]
  const remembered = new Map(paragraphs.map((paragraph) => [paragraph.at, paragraph]))

  return gaps.flatMap((gap) => {
    const [gone, come]: [number[], number[]] = [[], []]
    for (let i = gap.was.from; i < gap.was.to; i++) if (!take(there, marks[i]!)) gone.push(i)
    for (let i = gap.now.from; i < gap.now.to; i++) if (!take(here, now[i]!)) come.push(i)
    const was = gone.flatMap((at, rank) => {
      const paragraph = remembered.get(at)
      return paragraph ? [{ paragraph, rank }] : []
    })
    if (was.length === 0 || come.length === 0) return []
    const inPlace = gone.length === come.length
    if (was.length * come.length > MOST_COMPARED && !inPlace) return []
    const rests = new Map<number, ReadonlySet<string>>()
    const restNow = (rank: number) => {
      let rest = rests.get(rank)
      const unit = units[come[rank]!]!
      if (!rest) rests.set(rank, (rest = restOf(unit, find(unit))))
      return rest
    }
    const many = was.length * come.length > MOST_COMPARED
    const pairs = was.flatMap(({ paragraph, rank: own }) => {
      const rest = restOf(paragraph, find(paragraph))
      const ranks = many ? [own] : come.map((_at, rank) => rank)
      return ranks.flatMap((rank) => {
        const unit = units[come[rank]!]!
        if (!unit.editable || !mayBecome(paragraph, unit)) return []
        const like = likeness(rest, restNow(rank)) + (inPlace && rank === own ? IN_PLACE : 0)
        // a whole other sentence in its place is no change of it
        const isOther = rest.size > 0 && like <= IN_PLACE
        return like >= LIKE_ENOUGH && !isOther ? [{ paragraph, rank, like }] : []
      })
    })
    const taken = new Set<number>()
    const settled = new Map<number, Rewritten>()
    const around = {
      was: was.map(({ paragraph }) => paragraph),
      now: come.map((at) => units[at]!),
    }
    for (const { paragraph, rank } of pairs.sort((a, b) => b.like - a.like)) {
      if (taken.has(rank) || settled.has(paragraph.at)) continue
      taken.add(rank)
      const at = come[rank]!
      settled.set(paragraph.at, { was: paragraph, now: units[at]!, at, around })
    }
    return [...settled.values()].sort((a, b) => a.was.at - b.was.at)
  })
}

// ────────────────────────── what it says instead ──────────────────────────

interface Change extends OwnValue {
  /** The short form of a text changed, not the text itself */
  isShort?: boolean
}

/** A date, time or amount in a paragraph, with the places of shared items it is */
interface Token extends Span {
  key: string
  held: HeldValue | null
  places: Place[]
}

const yearOf = (value: string | number) => Number(String(value).slice(0, 4))

/** A date written without its year: the year it had, or the one beside it that fits the weekday */
function withYear(monthDay: string, weekday: number | undefined, year: number): string | null {
  const dates = [year, year + 1, year - 1].flatMap((each) => {
    const date = civilDate(`${each}-${monthDay}`)
    return date ? [date] : []
  })
  const date = dates.find((each) => weekday === undefined || weekdayOf(each) === weekday)
  return date || dates[0] ? isoDate(date ?? dates[0]!) : null
}

type Written = 'date' | 'time' | 'amount'

class Comparison {
  private readonly items: ReadonlyMap<string, NamedValue>

  constructor(
    private readonly shared: readonly NamedValue[],
    private readonly kept: readonly StoredKeptPlace[],
    private readonly find: Find,
    private readonly isCertain: (place: Place) => boolean,
  ) {
    this.items = new Map(shared.map((item) => [item.id, item]))
  }

  changesIn(pair: Rewritten): Change[] {
    const hash = paragraphHash(pair.was.text)
    const isLeft = ({ sharedId, held }: Place) =>
      this.kept.some(({ id, value, text }) => id === sharedId && value === held && text === hash)
    const lost = this.find(pair.was).filter((place) => this.isCertain(place) && !isLeft(place))
    if (lost.length === 0) return []
    const kinds = new Set(lost.map(({ sharedId }) => this.items.get(sharedId)!.kind))
    return [...kinds].flatMap((kind) => {
      const own = lost.filter(({ sharedId }) => this.items.get(sharedId)!.kind === kind)
      return kind === 'text' ? this.texts(pair, own) : this.values(pair, own, kind)
    })
  }

  /** What the item says at the moment is nothing new, whoever's value it is */
  private isKnown(kind: SharedValue['kind'], held: HeldValue): boolean {
    return this.shared.some(
      (item) =>
        item.kind === kind &&
        (sameValue(kind, item, held) || (kind === 'text' && item.short === held.value)),
    )
  }

  /** Of the items with one value the one the paragraph names; all of them when it names none */
  private owners(places: readonly Place[], { text, rowLabel = '' }: Paragraph): string[] {
    const ids = [...new Set(places.flatMap(itemsAt))]
    const isNamed = (id: string) => {
      const name = this.items.get(id)?.name
      return name !== undefined && name !== '' && `${rowLabel}\n${text}`.includes(name)
    }
    const named = ids.length > 1 ? ids.filter(isNamed) : []
    return named.length > 0 ? named : ids
  }

  private values({ was, now, around }: Rewritten, lost: readonly Place[], kind: Written): Change[] {
    const [first] = lost
    const year = kind === 'date' ? yearOf(first!.held) : 0
    const currency = this.heldAt(first!).currency
    const tokens = (paragraph: Paragraph) => this.tokensIn(paragraph, kind, { year, currency })
    const [before, after] = [tokens(was), tokens(now)]
    const countOf = (list: readonly Token[], key: string) =>
      list.filter((token) => token.key === key).length
    const everywhere = (list: readonly Paragraph[], key: string) =>
      list.reduce((sum, paragraph) => sum + countOf(tokens(paragraph), key), 0)
    const pairs = matchWords(
      before.map(({ key }) => key),
      after.map(({ key }) => key),
    )
    const changes: Change[] = []
    for (const gap of pairs.gaps) {
      const size = Math.min(gap.was.to - gap.was.from, gap.now.to - gap.now.from)
      for (let n = 0; n < size; n++) {
        const [old, next] = [before[gap.was.from + n]!, after[gap.now.from + n]!]
        const places = lost.filter((place) =>
          old.places.some((each) => each.start === place.start && each.sharedId === place.sharedId),
        )
        if (places.length === 0 || !next.held) continue
        if (countOf(after, old.key) >= countOf(before, old.key)) continue
        if (countOf(after, next.key) <= countOf(before, next.key)) continue
        // it stands in the paragraph beside it now
        if (everywhere(around.now, old.key) >= everywhere(around.was, old.key)) continue
        if (this.isKnown(kind, next.held)) continue
        const text = paragraphHash(now.text)
        for (const id of this.owners(places, was)) changes.push({ id, ...next.held, text })
      }
    }
    return changes
  }

  private heldAt({ sharedId, held }: Place): HeldValue {
    const item = this.items.get(sharedId)!
    return [item, ...item.was].find(({ value }) => value === held) ?? item
  }

  private tokensIn(
    paragraph: Paragraph,
    kind: Written,
    like: { year: number; currency: string | undefined },
  ): Token[] {
    const keyOf = ({ value, currency }: HeldValue) =>
      kind === 'amount' ? `${value} ${currency ?? 'KRW'}` : String(value)
    const places = this.find(paragraph).filter(
      (place) => this.items.get(place.sharedId)!.kind === kind,
    )
    const spots = new Map<number, Place[]>()
    for (const place of places) {
      const same = spots.get(place.start)
      if (same) same.push(place)
      else spots.set(place.start, [place])
    }
    const found = [...spots].map(([start, own]) => {
      const { value, currency } = this.heldAt(own[0]!)
      const held = { value, ...(kind === 'amount' && { currency: currency ?? 'KRW' }) }
      return { start, end: own[0]!.end, key: keyOf(held), held, places: own }
    })
    const isFree = (start: number) => !found.some((one) => start >= one.start && start < one.end)
    const written: readonly Partial<WrittenValue & Span>[] = paragraph.typed
      ? typedParts({ id: '', editable: true, ...paragraph })
      : writtenValues(paragraph.text)
    const others = written.flatMap(
      ({ kind: own, start = 0, end = 0, value, monthDay, weekday, currency }): Token[] => {
        if (own !== kind || !isFree(start)) return []
        const said =
          value ?? (monthDay === undefined ? null : withYear(monthDay, weekday, like.year))
        if (said === null) return [{ start, end, key: `?${start}`, held: null, places: [] }]
        const held: HeldValue = {
          value: said,
          ...(kind === 'amount' && { currency: currency ?? like.currency ?? 'KRW' }),
        }
        return [{ start, end, key: keyOf(held), held, places: [] }]
      },
    )
    return [...found, ...others].sort((a, b) => a.start - b.start)
  }

  // ---- texts ----

  /** Where the text of a place ends, without the particle an old one takes along */
  private formAt(text: string, place: Place): { end: number; isShort: boolean } {
    const { value, short } = this.heldAt(place)
    const endOf = (form: string | number | undefined) =>
      form === undefined || form === ''
        ? undefined
        : readTexts(text, String(form)).find(({ start }) => start === place.start)?.end
    const full = endOf(value)
    return full !== undefined
      ? { end: full, isShort: false }
      : { end: endOf(short) ?? place.end, isShort: short !== undefined }
  }

  private texts({ was, now, around }: Rewritten, lost: readonly Place[]): Change[] {
    const count = (paragraph: Paragraph, id: string, isShort: boolean) =>
      this.find(paragraph).filter(
        (place) => place.sharedId === id && this.formAt(paragraph.text, place).isShort === isShort,
      ).length
    const everywhere = (list: readonly Paragraph[], id: string, isShort: boolean) =>
      list.reduce((sum, paragraph) => sum + count(paragraph, id, isShort), 0)
    return lost.flatMap((place) => {
      const here = lost.filter(({ start }) => start === place.start)
      // one text two items have is one change
      if (here[0] !== place) return []
      const { end, isShort } = this.formAt(was.text, place)
      const id = place.sharedId
      if (count(now, id, isShort) >= count(was, id, isShort)) return []
      if (everywhere(around.now, id, isShort) >= everywhere(around.was, id, isShort)) return []
      const said = textInstead(was.text, { start: place.start, end }, now.text)
      const held = said === null ? null : parseShared('text', said)
      if (!held || String(held.value).length < 2 || this.isKnown('text', held)) return []
      const text = paragraphHash(now.text)
      return this.owners(here, was).map((owner) => ({ id: owner, ...held, text, isShort }))
    })
  }
}

const wordsOf = (text: string): (Span & { word: string })[] =>
  [...text.matchAll(/\S+/g)].map(({ 0: word, index }) => ({
    word,
    start: index,
    end: index + word.length,
  }))

/** What stands in `now` where `span` stood in `was`, by whole words; null when nothing does */
function textInstead(was: string, span: Span, now: string): string | null {
  const [before, after] = [wordsOf(was), wordsOf(now)]
  const { gaps, partner } = matchWords(
    before.map(({ word }) => word),
    after.map(({ word }) => word),
  )
  const first = before.findIndex(({ end }) => end > span.start)
  const last = before.filter(({ start }) => start < span.end).length - 1
  if (first < 0 || last < first) return null
  const gapAt = (n: number) => gaps.find((gap) => n >= gap.was.from && n < gap.was.to)
  // other words that changed beside it are told apart by their number
  const start = gapAt(first)
  const from = start ? start.now.from + (first - start.was.from) : partner(first)
  const end = gapAt(last)
  const to = end ? end.now.to - (end.was.to - last - 1) : partner(last) + 1
  if (to <= from) return null

  let said = now.slice(after[from]!.start, after[to - 1]!.end)
  const lead = was.slice(before[first]!.start, span.start)
  const tail = was.slice(span.end, before[last]!.end)
  if (lead && said.startsWith(lead)) said = said.slice(lead.length)
  return withoutTail(was, span, said, tail)
}

/** The new words without what follows them as it followed the old ones: ")에서", "은," */
function withoutTail(text: string, { start, end }: Span, said: string, tail: string): string {
  if (tail === '') return said.replace(/[.,;:]+$/, '')
  if (said.endsWith(tail)) return said.slice(0, -tail.length)
  const word = text.slice(start, end)
  // a particle has another form after another sound
  for (let length = Math.min(tail.length + 2, said.length - 1); length > 0; length--) {
    const next = said.slice(0, -length)
    const fix = particleAfter(text, end, word, next)
    if (fix && said.slice(-length) === fix.now + tail.slice(fix.was.length)) return next
  }
  return said
}

/** A text whose short form changed too, with the new short form; each value of an item once */
function settled(changes: readonly Change[]): OwnValue[] {
  const full = new Map<string, HeldValue>()
  const short = new Map<string, string>()
  for (const { id, value, isShort } of changes) {
    if (isShort === false && !full.has(id)) full.set(id, { value })
    if (isShort && !short.has(id)) short.set(id, String(value))
  }
  const seen = new Set<string>()
  return changes.flatMap(({ isShort, ...change }) => {
    const { id, text } = change
    const [whole, form] = [full.get(id), short.get(id)]
    const isForm = whole !== undefined && form !== undefined && form !== whole.value
    const own = isForm
      ? { ...change, value: isShort ? whole.value : change.value, short: form }
      : change
    const key = JSON.stringify([id, own.value, own.currency, text])
    if (seen.has(key)) return []
    seen.add(key)
    return [own]
  })
}

// ────────────────────────── the whole document ──────────────────────────

/** Items with the values only this document holds among their old ones, so that they are found */
function withOwn(shared: readonly NamedValue[], own: readonly OwnValue[]): NamedValue[] {
  return shared.map((item) => {
    const extra = own
      .filter(({ id }) => id === item.id)
      .map(({ value, currency, short }) => ({
        value,
        ...(currency !== undefined && { currency }),
        ...(short !== undefined && { short }),
      }))
    return extra.length > 0 ? { ...item, was: [...extra, ...item.was] } : item
  })
}

export function compareValues(
  units: readonly TextUnit[],
  { shared, kept, linked, own, before }: CompareWith,
): Compared {
  const items = withOwn(shared, own)
  const isCertain = certainIn(own)
  const find = finder(items, units)
  const links = new Set(linked.map(({ sheet, cell }) => `${sheet}\n${cell}`))
  const held: HeldText = { marks: new Int32Array(units.length), paragraphs: [] }
  const holds = new Map<string, readonly Place[]>()
  const remember = ({ where, text, rowLabel, typed }: TextUnit, at: number) =>
    held.paragraphs.push({
      at,
      where,
      text,
      ...(rowLabel !== undefined && { rowLabel }),
      ...(typed && { typed }),
    })
  units.forEach((unit, at) => {
    const { where, text, editable } = unit
    held.marks[at] = markOf(text)
    if (!editable || (links.size > 0 && links.has(`${where.sheet}\n${where.cell}`))) return
    const places = find(unit).filter(isCertain)
    if (places.length === 0) return
    remember(unit, at)
    if (own.length > 0) holds.set(paragraphHash(text), places)
  })

  const pairs = before ? rewritten(before, held.marks, units, find) : []
  const comparison = new Comparison(items, kept, find, isCertain)
  const became = new Map(pairs.map(({ was, now }) => [paragraphHash(was.text), now.text]))
  const isIn = ({ id, value }: OwnValue, text: string) =>
    holds.get(text)?.some((place) => itemsAt(place).includes(id) && place.held === value) ?? false
  const known = new Set(held.paragraphs.map(({ at }) => at))
  const changed = pairs.flatMap((pair) => {
    const changes = comparison.changesIn(pair)
    // it may be changed once more, or back
    if (changes.length > 0 && !known.has(pair.at)) remember(pair.now, pair.at)
    return changes
  })
  return {
    held,
    changed: settled(changed),
    own: own.map((one) => {
      if (isIn(one, one.text)) return one
      const next = became.get(one.text)
      // without an earlier look any paragraph that says it is as good
      const anywhere = before ? undefined : [...holds.keys()].find((text) => isIn(one, text))
      const text = next === undefined ? anywhere : paragraphHash(next)
      return text !== undefined && isIn(one, text) ? { ...one, text } : null
    }),
  }
}
