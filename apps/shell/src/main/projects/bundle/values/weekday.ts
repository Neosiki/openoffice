/** The weekday written beside a date: in brackets, after a comma, or before the date */
import { weekdayOf } from './calendar'
import type { DateCore } from './date'
import {
  anyWeekdays,
  bracketWeekdays,
  foreignWeekdays,
  fullWeekdays,
  monthNames,
  nameLike,
  once,
  type LanguagePicker,
  type NameForm,
} from './names'
import { matchAt, type Span } from './scan'

export interface BesideWeekday extends Span {
  /** 0 (Sunday) to 6; null for one that cannot be written anew */
  day: number | null
  /** What stands before and after the date once it falls on `day` */
  write(day: number): { before: string; after: string; doubt?: 'unknown-weekday' }
}

/** A weekday name in the text: what it can be, where it is, and the brackets that close it in */
interface Found extends Span {
  forms: readonly NameForm[]
  dotted: boolean
  bracketed: boolean
  around: Span
}

const OPEN = '[(\\[<〔【〈《「『]'
const CLOSE = '[)\\]>〕】〉》」』]'
const LETTER = '[\\p{L}\\p{M}]'
/** The marks a text file sets a date in bold with, or an asterisk of a note: "**3월 13일**(토)" */
const MARKS = '[*_]{0,3}'
const WORD_END = '(?![\\p{L}\\p{M}\\p{N}])'

function patterns() {
  const full = fullWeekdays().pattern
  const any = anyWeekdays().pattern
  const bracket = bracketWeekdays().pattern
  const sticky = (source: string) => new RegExp(source, 'uy')
  return {
    bracket: sticky(`(${MARKS}\\s{0,3}${OPEN}\\s{0,2})(${bracket})(\\.?)${WORD_END}`),
    /** "(토·일)", "토요일과 일요일": two days, of which only the first is the date's */
    another: sticky(`\\s{0,2}(?:[·ㆍ,~/&+-]|및|와|과)\\s{0,2}(?:${bracket})(?!${LETTER})`),
    // a name in Hangul or Chinese characters may have a particle right after it
    full: sticky(
      `(${MARKS}\\s{0,3}(?:은|이|인|[,،])?\\s{0,3}${MARKS})(${full})()(?:(?<=[\\p{sc=Hang}\\p{sc=Hani}])|(?!${LETTER}))`,
    ),
    short: sticky(`(\\s{0,3},?\\s{0,3})(${any})(\\.?)${WORD_END}`),
  }
}
let compiled: ReturnType<typeof patterns> | undefined

const OPENS = new RegExp(OPEN)
const CLOSES = new RegExp(`\\s{0,2}${CLOSE}`, 'y')
const IN_BRACKETS = new RegExp(`${MARKS}\\s{0,3}${OPEN}([^()\\[\\]\\n]{1,20}?)${CLOSE}`, 'y')
const WORD_AFTER = new RegExp(`\\s{0,2},?\\s{1,3}(${LETTER}{5,20})(?!${LETTER})`, 'uy')
const WORD_BEFORE = new RegExp(`(?<=(?<!${LETTER})(${LETTER}{3,20})\\.?[,،]?\\s{1,3})`, 'uy')
/**
 * What may stand between a weekday and the date after it, with the dot of a short name.
 * Only Vietnamese names end in a digit: "Thứ 7"
 */
const GAPS_BEFORE = [
  '(\\.?)([,،]?\\s{0,3})',
  '(\\.?)([,،]?\\s{1,3}(?:den|the|on|le|el|ngày)\\s{1,2}|ที่\\s{1,2}|인\\s{1,2})',
  `(\\.?)(\\s{0,2}${OPEN}\\s{0,2})`,
].map((gap) => new RegExp(`(?<=(?:${LETTER}|(?:Thứ |T)\\d)${gap})`, 'uy'))

const JOINS_NAME = /[\p{L}\p{M}\p{N}]/u
const NEVER_BEFORE = /[\d~:;/-]/

/** "every Saturday, from 13 March": that weekday is not the date's own */
const EVERY = /(?:매주|격주|매월|매달|every|each)\s{0,2}$/i
/** Words in brackets that speak of a day of the week without being the name of one */
const ABOUT_WEEKDAYS =
  /[월화수목금토일]\s?(?:요|욜)|^(?:놀|첫|둘|셋|넷|매주|격주|마지막).{0,6}[월화수목금토일]$|주말|평일|휴일|연휴/
/** Short names that stand beside a date in numbers without a bracket or a comma */
const PLAIN_SHORT = ['en', 'ja', 'zh', 'zh-TW']
/** "3월 13일 토 14:00": a single syllable there, and nothing it could be the start of */
const KOREAN_SHORT_END = /\s{0,3}(?:$|[,.)\]]|\d{1,2}\s?[:시]|오전|오후)/y

const isForeign = (word: string) => foreignWeekdays().has(word.toLowerCase())
const ofLanguages = (forms: readonly NameForm[], langs: readonly string[]) =>
  forms.filter((form) => langs.includes(form.lang))

function foundAfter(match: RegExpExecArray, forms: readonly NameForm[], closing = ''): Found {
  const [, lead, name, dot] = match as unknown as [string, string, string, string]
  const start = match.index + lead.length
  const end = start + name.length + dot.length
  const around = { start: match.index, end: end + closing.length }
  return { start, end, forms, dotted: dot === '.', bracketed: OPENS.test(lead), around }
}

function afterDate(twin: string, core: DateCore): Found | 'unknown' | undefined {
  const re = (compiled ??= patterns())
  const next = twin.slice(core.end, core.end + 7).replace(/^[\s*_]+/, '')[0] ?? ''
  if (OPENS.test(next)) {
    const match = matchAt(re.bracket, twin, core.end)
    if (match) {
      const end = re.bracket.lastIndex
      if (matchAt(re.another, twin, end)) return 'unknown'
      const forms = bracketWeekdays().read(match[2]! + match[3]!)
      return foundAfter(match, forms, matchAt(CLOSES, twin, end)?.[0])
    }
    const inside = matchAt(IN_BRACKETS, twin, core.end)?.[1]
    const speaksOfOne =
      inside !== undefined &&
      (ABOUT_WEEKDAYS.test(inside) || inside.split(/[^\p{L}\p{M}]+/u).some(isForeign))
    return speaksOfOne ? 'unknown' : undefined
  }
  if (!/[,،\p{L}]/u.test(next)) return undefined
  const full = matchAt(re.full, twin, core.end)
  if (full) {
    return matchAt(re.another, twin, re.full.lastIndex)
      ? 'unknown'
      : foundAfter(full, fullWeekdays().read(full[2]!))
  }
  const short = matchAt(re.short, twin, core.end)
  if (short) {
    const forms = anyWeekdays().read(short[2]! + short[3]!)
    const plain = ofLanguages(forms, core.names?.map((form) => form.lang) ?? PLAIN_SHORT)
    if (plain.length) return foundAfter(short, plain)
    const korean = ofLanguages(forms, ['ko'])
    if (
      korean.length &&
      /\s/.test(short[1]!) &&
      matchAt(KOREAN_SHORT_END, twin, re.short.lastIndex)
    )
      return foundAfter(short, korean)
  }
  const word = matchAt(WORD_AFTER, twin, core.end)?.[1]
  return word && isForeign(word) ? 'unknown' : undefined
}

/** The weekday name that ends before `at`, over a gap that may be there or not */
function nameBefore(twin: string, at: number): { start: number; end: number; gap: string } | null {
  for (const pattern of GAPS_BEFORE) {
    const match = matchAt(pattern, twin, at)
    if (!match) continue
    const [, dot, gap] = match as unknown as [string, string, string]
    const end = at - gap.length
    const name = anyWeekdays().endingAt(twin, end - dot.length)
    if (!name) continue
    const start = end - dot.length - name.length
    if (!JOINS_NAME.test(twin.charAt(start - 1))) return { start, end, gap }
  }
  return null
}

function beforeDate(twin: string, core: DateCore, free: number): Found | 'unknown' | undefined {
  // the usual neighbour is a number or a mark, and no weekday ends in one
  if (NEVER_BEFORE.test(twin.charAt(core.start - 1))) return undefined
  const found = nameBefore(twin, core.start)
  if (found && found.start >= free) {
    const { start, end, gap } = found
    const name = twin.slice(start, end)
    const opened = OPENS.test(gap)
    let forms = fullWeekdays().read(name)
    if (!forms.length) {
      const short = anyWeekdays().read(name)
      const signed = name.endsWith('.') || /[,،]/.test(gap)
      if (core.names)
        forms = ofLanguages(
          short,
          core.names.map((form) => form.lang),
        )
      else if (signed) forms = short.filter((form) => form.lang !== 'ko')
      else forms = ofLanguages(short, opened ? [...PLAIN_SHORT, 'ko'] : PLAIN_SHORT)
    }
    if (forms.length && !EVERY.test(twin.slice(Math.max(0, start - 8), start))) {
      const closing = opened ? (matchAt(CLOSES, twin, core.end)?.[0] ?? '') : ''
      const around = { start, end: core.end + closing.length }
      return { start, end, forms, dotted: name.endsWith('.'), bracketed: opened, around }
    }
  }
  const word = matchAt(WORD_BEFORE, twin, core.start)?.[1]
  return word && isForeign(word) && !anyWeekdays().read(word).length ? 'unknown' : undefined
}

/** Whether a date begins there: "토요일 3월 13일, 일요일 3월 14일" */
const datePattern = once(() => new RegExp(`[,،]?\\s{0,3}(?:\\d|${monthNames().pattern})`, 'uy'))

/** With a weekday on both sides, the one that is the date's own */
function ownWeekday(twin: string, core: DateCore, before: Found, after: Found): Found {
  const { year, month, day } = core
  if (year !== null) {
    const real = weekdayOf({ year, month, day })
    return before.forms.some(({ index }) => index === real) ? before : after
  }
  return matchAt(datePattern(), twin, after.end) ? before : after
}

/**
 * Finds the weekday beside `core`, and with it the language of a month name both share.
 * What stands before `free` belongs to another date.
 */
export function weekdayBeside(
  text: string,
  twin: string,
  core: DateCore,
  free: number,
  language: LanguagePicker,
): BesideWeekday | undefined {
  const after = afterDate(twin, core)
  const settled = after === 'unknown' || after?.bracketed
  const before = settled ? undefined : beforeDate(twin, core, free)
  const both = typeof after === 'object' && typeof before === 'object'
  const found = both ? ownWeekday(twin, core, before, after) : (after ?? before)
  if (!found) return undefined
  if (found === 'unknown') {
    const { start, end } = core
    return { start, end, day: null, write: () => ({ before: '', after: '' }) }
  }
  let { forms } = found
  if (core.names) {
    const shared = ofLanguages(
      forms,
      core.names.map((form) => form.lang),
    )
    if (shared.length) {
      forms = shared
      core.names = ofLanguages(
        core.names,
        shared.map((form) => form.lang),
      )
    }
  }
  // "SO" is a Sunday in German and a Saturday in Czech: the date tells where it has its year
  const { year, month, day } = core
  const real = year === null ? undefined : weekdayOf({ year, month, day })
  const written = (forms.find(({ index }) => index === real) ?? forms[0]!).index
  forms = forms.filter(({ index }) => index === written)
  /** Null when the languages it can be name that day differently and nothing tells which it is */
  const nameOf = (next: number): string | null => {
    if (next === written) return text.slice(found.start, found.end)
    const names = new Set(forms.map((form) => nameLike(form, found.dotted, next)))
    if (names.size === 1) return [...names][0]!
    const lang = language(forms.map((form) => form.lang))
    const form = forms.find((each) => each.lang === lang)
    return form ? nameLike(form, found.dotted, next) : null
  }
  const start = Math.min(core.start, found.around.start)
  const end = Math.max(core.end, found.around.end)
  return {
    start,
    end,
    day: written,
    write: (next) => {
      const name = nameOf(next)
      const renamed = (from: number, to: number) =>
        name === null || found.start < from || found.end > to
          ? text.slice(from, to)
          : text.slice(from, found.start) + name + text.slice(found.end, to)
      const beside = { before: renamed(start, core.start), after: renamed(core.end, end) }
      return name === null ? { ...beside, doubt: 'unknown-weekday' } : beside
    },
  }
}
