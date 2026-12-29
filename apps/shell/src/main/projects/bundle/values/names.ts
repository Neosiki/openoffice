/**
 * Month and weekday names of the app's languages, as `Intl` writes them: found in a
 * text in any of their forms and written again in the same form.
 */
import { LANGS } from '@genoffice/i18n'

/** One way a name can be read: the language and the form it is in */
export interface NameForm {
  lang: string
  /** 0 for January, or for Sunday */
  index: number
  /** All twelve months, or seven weekdays, in this form */
  names: readonly string[]
  /** The same ones written out, to tell an abbreviation from a whole word */
  full: readonly string[]
  /** How the text spells it: march, MARCH */
  cased(name: string): string
}

export interface NameTable {
  /** An alternation for a regular expression, longest name first, without a final dot */
  pattern: string
  /** The forms a word can be, those spelled as `Intl` spells them alone if there are any */
  read(word: string): readonly NameForm[]
  /** The longest name that ends at `end`, without a dot; much faster than a pattern looking back */
  endingAt(text: string, end: number): string | undefined
}

export const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')

const SPELLINGS: ((lang: string) => (name: string) => string)[] = [
  () => (name) => name,
  (lang) => (name) => name.toLocaleUpperCase(lang),
  (lang) => (name) => name.toLocaleLowerCase(lang),
  (lang) => (name) => name.charAt(0).toLocaleUpperCase(lang) + name.slice(1),
]

const undotted = (name: string) => name.replace(/\.$/, '')

function tableOf(
  languages: readonly string[],
  formsOf: (lang: string) => { names: string[]; full: string[] }[],
): NameTable {
  const forms = languages.flatMap((lang) => formsOf(lang).map((form) => ({ lang, ...form })))
  const words = new Map<string, NameForm[]>()
  for (const spelling of SPELLINGS) {
    // a word is kept in the first spelling that has it: "april" is Dutch before it is English
    const found = new Map<string, NameForm[]>()
    for (const { lang, names, full } of forms) {
      const cased = spelling(lang)
      names.forEach((name, index) => {
        const word = undotted(cased(name))
        if (!word || words.has(word)) return
        const same = found.get(word) ?? []
        if (same.some((form) => form.lang === lang)) return
        found.set(word, [...same, { lang, index, names, full, cased }])
      })
    }
    for (const [word, same] of found) words.set(word, same)
  }
  const longestFirst = [...words.keys()].sort((a, b) => b.length - a.length)
  const lengths = [...new Set(longestFirst.map((word) => word.length))]
  return {
    pattern: longestFirst.map((word) => escaped(word).replace(/ /g, '\\s{1,2}')).join('|'),
    read: (word) => words.get(word) ?? words.get(undotted(word).replace(/\s+/g, ' ')) ?? [],
    endingAt: (text, end) => {
      const length = lengths.find((each) => each <= end && words.has(text.slice(end - each, end)))
      return length === undefined ? undefined : text.slice(end - length, end)
    },
  }
}

/** The names `Intl` gives for these days, with one set of options */
function named(
  lang: string,
  part: 'month' | 'weekday',
  options: Intl.DateTimeFormatOptions,
): string[] {
  const format = new Intl.DateTimeFormat(lang, {
    timeZone: 'UTC',
    calendar: 'gregory',
    numberingSystem: 'latn',
    ...options,
  })
  const days =
    part === 'month'
      ? Array.from({ length: 12 }, (_, month) => Date.UTC(2027, month, 13))
      : // 14 March 2027 was a Sunday
        Array.from({ length: 7 }, (_, day) => Date.UTC(2027, 2, 14 + day))
  return days.map((day) => format.formatToParts(day).find(({ type }) => type === part)?.value ?? '')
}

/** Tables and patterns this large are made when the first text needs them */
export const once = <T>(make: () => T): (() => T) => {
  let made: { value: T } | undefined
  return () => (made ??= { value: make() }).value
}

const WITH_DAY = { day: 'numeric', year: 'numeric' } as const

/**
 * Months that have names. A language that numbers them has none here. Many languages
 * decline a month beside its day ("13 marca", but "marzec"), so each comes in both.
 */
export const monthNames = once(() =>
  tableOf(LANGS, (lang) => {
    const full = named(lang, 'month', { month: 'long', ...WITH_DAY })
    if (/^\d/.test(full[0]!)) return []
    const alone = named(lang, 'month', { month: 'long' })
    return [
      { names: full, full },
      { names: alone, full: alone },
      { names: named(lang, 'month', { month: 'short', ...WITH_DAY }), full },
      { names: named(lang, 'month', { month: 'short' }), full: alone },
      // British English abbreviates September as "Sept"
      ...(lang === 'en' ? [{ names: named('en-GB', 'month', { month: 'short' }), full }] : []),
    ].filter(({ names }) => !/^\d/.test(names[0]!))
  }),
)

const longWeekday = (lang: string) => {
  const full = named(lang, 'weekday', { weekday: 'long' })
  return { names: full, full }
}
const shortWeekdays = (lang: string) => {
  const { full } = longWeekday(lang)
  return [
    { names: named(lang, 'weekday', { weekday: 'short', month: 'long', ...WITH_DAY }), full },
    { names: named(lang, 'weekday', { weekday: 'short' }), full },
  ]
}

/** Weekdays written out: such a word is a weekday wherever it stands */
export const fullWeekdays = once(() => tableOf(LANGS, (lang) => [longWeekday(lang)]))

/** Short weekdays too: many are also other words, so where they stand has to tell */
export const anyWeekdays = once(() =>
  tableOf(LANGS, (lang) => [longWeekday(lang), ...shortWeekdays(lang)]),
)

/** And single letters: for brackets after a date only. In Latin and Cyrillic they repeat */
export const bracketWeekdays = once(() =>
  tableOf(LANGS, (lang) => {
    const narrow = named(lang, 'weekday', { weekday: 'narrow' })
    const { full } = longWeekday(lang)
    const telling = new Set(narrow).size === 7 && !/^[\p{sc=Latn}\p{sc=Cyrl}]$/u.test(narrow[0]!)
    return [
      longWeekday(lang),
      ...shortWeekdays(lang),
      ...(telling ? [{ names: narrow, full }] : []),
    ]
  }),
)

/** "AM" and "PM" of the languages that have words of their own for them, by word */
export const dayHalves = once(() => {
  const halves = new Map<string, { afternoon: boolean; pair: readonly [string, string] }>()
  for (const lang of LANGS) {
    const format = new Intl.DateTimeFormat(lang, { timeZone: 'UTC', hour: 'numeric', hour12: true })
    const [morning, afternoon] = [9, 21].map(
      (hour) =>
        format.formatToParts(Date.UTC(2027, 2, 13, hour)).find(({ type }) => type === 'dayPeriod')
          ?.value ?? '',
    ) as [string, string]
    if (!morning || morning === afternoon || /^am$/i.test(morning)) continue
    const pair = [morning, afternoon] as const
    halves.set(morning, { afternoon: false, pair }).set(afternoon, { afternoon: true, pair })
  }
  return halves
})

/** Languages the app has no screen in. Their weekdays are recognised, never written */
const OTHER_LANGS =
  'sv da nb fi is et lv lt hu ro bg uk be sr hr sl sk mk sq el ca eu gl ga cy mt fa ur bn ta te ' +
  'mr gu kn ml pa si ne km lo my mn ka hy az kk uz sw fil af'

export const foreignWeekdays = once(() => {
  const words = new Set<string>()
  for (const lang of Intl.DateTimeFormat.supportedLocalesOf(OTHER_LANGS.split(' ')))
    for (const { names } of [longWeekday(lang), ...shortWeekdays(lang)])
      for (const name of names) {
        const word = undotted(name).toLocaleLowerCase(lang)
        if (word.length > 2) words.add(word)
      }
  return words
})

/**
 * Everyday words of the languages that share names: "April" and "September" alone are
 * the same in five of them
 */
const EVERYDAY: Record<string, RegExp> = {
  en: /\b(?:the|of|on|and|to|in|for|will|at|is|we|by)\b/gi,
  de: /\b(?:der|die|das|und|am|im|den|von|bis|ist|wir)\b/gi,
  id: /\b(?:tanggal|hari|dan|yang|di|pada|untuk|dengan|akan|dari)\b/gi,
  ms: /\b(?:tarikh|hari|dan|yang|di|pada|untuk|dengan|akan|daripada)\b/gi,
  nl: /\b(?:de|het|een|en|van|op|voor|is|tot|wij)\b/gi,
  es: /\b(?:el|la|los|las|y|en|del|para|con|se|fecha)\b/gi,
  pt: /\b(?:o|a|os|as|e|em|do|da|dia|para|com|data)\b/gi,
  it: /\b(?:il|lo|la|gli|e|di|del|per|con|si|data)\b/gi,
  fr: /\b(?:le|la|les|et|en|du|des|pour|avec|au)\b/gi,
}
/** Enough to tell a language by, however long the paragraph is */
const CLUE_CHARS = 2_000

export type LanguagePicker = (languages: readonly string[]) => string | undefined

/** Picks the language the text around a date is most likely in, or none when nothing tells */
export function languageIn(text: string): LanguagePicker {
  const counts = new Map<string, number>()
  const count = (lang: string) => {
    let known = counts.get(lang)
    if (known === undefined) {
      const words = EVERYDAY[lang]
      known = words ? (text.slice(0, CLUE_CHARS).match(words)?.length ?? 0) : 0
      counts.set(lang, known)
    }
    return known
  }
  return (languages) => {
    const [best, next] = [...languages].sort((a, b) => count(b) - count(a))
    if (best === undefined || count(best) === 0) return undefined
    return next !== undefined && count(next) === count(best) ? undefined : best
  }
}

/** The name of `index` the way `form` and the text around it write such names */
export function nameLike(form: NameForm, dotted: boolean, index: number): string {
  const own = form.names[form.index]!
  const next = form.names[index]!
  const word = form.cased(undotted(next))
  if (dotted === own.endsWith('.')) return next.endsWith('.') ? `${word}.` : word
  // "Mar." where the language itself has no dot: the next one takes it unless it is whole ("May")
  return dotted && undotted(next) !== form.full[index] ? `${word}.` : word
}
