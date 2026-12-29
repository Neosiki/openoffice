/** Dates with a month name: 13 March 2027, March 13th, 13. März 2027, 13 de marzo de 2027 */
import { isDay, yearOf } from './calendar'
import type { DateCore } from './date'
import { monthNames, nameLike, type LanguagePicker, type NameForm } from './names'
import { inDigitsOf, piecesOf } from './scan'

/** How a language joins the day to the month where it does more than put a blank there */
const JOINS: Record<string, string> = { de: '.', cs: '.', es: 'de', pt: 'de', he: 'ב' }

/** Thai documents count the years of the Buddhist era */
const BUDDHIST_ERA = 543

const ENGLISH_MARK = '[Ss][Tt]|[Nn][Dd]|[Rr][Dd]|[Tt][Hh]'
const IS_ENGLISH_MARK = new RegExp(`^(?:${ENGLISH_MARK})$`)
/** Four digits right after a date can also be a count: "13 March 1250 seats" */
const YEAR = "(?:1[5-9]|2\\d)\\d\\d|['’‘‛´`]\\d{2}"

function patterns() {
  const month = monthNames().pattern
  const beforeYear =
    '\\s?[-/.]\\s?|\\s{0,2},?\\s{0,3}(?:(?:del?|of|OF|năm|พ\\.ศ\\.|ค\\.ศ\\.)\\s{0,2})?'
  return {
    /** day, mark, join, month, dot, join, year */
    dayFirst: new RegExp(
      `(?<![\\d\\p{sc=Latn}\\p{sc=Cyrl}]|\\d[.,:/])(\\d{1,2})((?:${ENGLISH_MARK}|er|[º°.])?)` +
        `(\\s{0,3}(?:(?:de|of|OF)\\s{1,2}|ב)?|\\s?[-/.]\\s?)(${month})(\\.?)(?![\\p{L}\\p{M}])` +
        `(?:(${beforeYear})(${YEAR}|(?<=[-/.])\\d{2})(?![\\d\\p{L}]|[.,:]\\d))?`,
      'gu',
    ),
    /** month, dot, join, day, mark, join, year */
    monthFirst: new RegExp(
      `(?<![\\p{L}\\p{M}\\p{N}])(${month})(\\.?)(\\s{1,3})(\\d{1,2})((?:${ENGLISH_MARK})?)` +
        `(?:(\\s{0,2},\\s{0,3}|\\s{1,3})(${YEAR})(?![\\d\\p{L}]|[.,:]\\d))?` +
        `(?![\\d\\p{L}]|[.,:/]\\d|\\s?%)`,
      'gu',
    ),
  }
}
let compiled: ReturnType<typeof patterns> | undefined

/** A letter that is no Hangul, Chinese or Japanese one: only then can a month name be here */
const OTHER_LETTER = /(?![\p{sc=Hang}\p{sc=Hani}\p{sc=Hira}\p{sc=Kana}])\p{L}/u

/** Which group of a pattern holds which part of the date; the others are what joins them */
interface Groups {
  day: number
  /** What the day carries: 13th, 1er, 13. */
  mark: number
  month: number
  dot: number
  year: number
}
const DAY_FIRST: Groups = { day: 1, mark: 2, month: 4, dot: 5, year: 7 }
const MONTH_FIRST: Groups = { month: 1, dot: 2, day: 4, mark: 5, year: 7 }

/** Whether this language joins a day to a month like that */
function joinsLike({ lang }: NameForm, mark: string, join: string): boolean {
  if (IS_ENGLISH_MARK.test(mark) || /of/i.test(join)) return lang === 'en'
  return (JOINS[lang] ?? '') === (mark === '.' ? mark : join.replace(/[\s./-]/g, ''))
}

/**
 * Whether a name without a year or a weekday beside it can well be another word: "1 SET",
 * "2 LED", "1. Pro" and "13 may attend" all hold the name of a month in some language.
 */
function isShaky(form: NameForm, name: string, dotted: boolean, joined: boolean): boolean {
  if (form.lang === 'en') return !/^[A-Z]/.test(name)
  const own = form.names[form.index]!
  if (form.names !== form.full) return !(dotted && own.endsWith('.') && joined)
  return name === 'Mac' || (/^\p{Lu}/u.test(own) && !/^\p{Lu}/u.test(name))
}

function englishMark(day: number): string {
  const teen = day > 10 && day < 14
  return (!teen && ['th', 'st', 'nd', 'rd'][day % 10]) || 'th'
}

/** The mark another day carries in the place of `mark` */
function markLike(mark: string, day: number, french: boolean): string {
  if (IS_ENGLISH_MARK.test(mark)) {
    return mark === mark.toUpperCase() ? englishMark(day).toUpperCase() : englishMark(day)
  }
  if (mark === '.') return mark
  // only the first of a month has a mark of its own: "1er mars", "2 mars"
  return french && day === 1 ? 'er' : ''
}

function coreOf(
  text: string,
  match: RegExpExecArray,
  groups: Groups,
  joined: boolean,
  names: readonly NameForm[],
  language: LanguagePicker,
): DateCore | undefined {
  const first = names[0]
  if (!first) return undefined
  const digits = match[groups.year]?.replace(/\D/g, '') ?? ''
  const era = first.lang === 'th' && Number(digits) > 2400 ? BUDDHIST_ERA : 0
  const year = digits ? yearOf(digits) - era : null
  const month = first.index + 1
  const day = Number(match[groups.day])
  if (!isDay(year, month, day)) return undefined
  const short = first.names !== first.full
  const dotted = match[groups.dot] === '.'
  // the dot after a name written out ends the sentence, not the name
  const ending = !short && dotted && match[0].endsWith('.')
  const core: DateCore = {
    start: match.index,
    end: match.index + match[0].length - (ending ? 1 : 0),
    year,
    month,
    day,
    doubt: match[groups.year]?.length === 2 ? 'two-digit-year' : undefined,
    bare:
      year === null && isShaky(first, match[groups.month]!, dotted, joined) ? 'no-date' : undefined,
    names,
    write: (to) => {
      // the weekday beside the date may have settled the language by now
      const forms = core.names ?? names
      const lang = language(forms.map((form) => form.lang))
      const form = forms.find((each) => each.lang === lang) ?? forms[0]!
      const pieces = piecesOf(text, match)
      const put = (group: number, piece: string) => (pieces[group - 1] = piece)
      if (to.day !== day) {
        const written = pieces[groups.day - 1]!
        const digit = String(to.day).padStart(day < 10 ? written.length : 1, '0')
        put(groups.day, inDigitsOf(written, digit))
        const french = forms.every((each) => each.lang === 'fr')
        put(groups.mark, markLike(match[groups.mark]!, to.day, french))
      }
      if (to.month !== month) {
        put(groups.month, nameLike(form, short && dotted, to.month - 1))
        if (short) put(groups.dot, '')
      }
      if (year !== null && to.year !== year) {
        const written = pieces[groups.year - 1]!
        const next = inDigitsOf(written, String(to.year + era).slice(-digits.length))
        put(groups.year, written.slice(0, -digits.length) + next)
      }
      if (ending) put(groups.dot, '')
      return pieces.join('')
    },
  }
  return core
}

export function namedDates(text: string, twin: string, language: LanguagePicker): DateCore[] {
  if (!/\d/.test(twin) || !OTHER_LETTER.test(twin)) return []
  const { dayFirst, monthFirst } = (compiled ??= patterns())
  const cores: DateCore[] = []
  const add = (match: RegExpExecArray, groups: Groups, fits: (form: NameForm) => boolean) => {
    const names = monthNames().read(match[groups.month]! + match[groups.dot]!)
    const fitting = names.filter(fits)
    // only English puts the month before the day
    const forms = fitting.length || groups === MONTH_FIRST ? fitting : names
    const core = coreOf(text, match, groups, fitting.length > 0, forms, language)
    if (core) cores.push(core)
  }
  for (const match of twin.matchAll(dayFirst))
    add(match, DAY_FIRST, (form) => joinsLike(form, match[2]!, match[3]!))
  for (const match of twin.matchAll(monthFirst))
    add(match, MONTH_FIRST, (form) => form.lang === 'en')
  return cores
}
