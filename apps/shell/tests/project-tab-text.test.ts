import { describe, expect, it } from 'vitest'
import { htmlLang, LANGS } from '@genoffice/i18n'
import type { SharedKind } from '@genoffice/project-store/bundle-api'
import { COMMON_CODES } from '../src/main/projects/bundle/values/currencies'
import { parseShared, sayValue } from '../src/main/projects/bundle/values'
import { projectTabStrings, projectTabText } from '../src/renderer/src/i18n/project-tab'
import type { ProjectTabGroup } from '../src/renderer/src/i18n/project-tab/types'
import { diskPath, folderOf, nameOf } from '../src/renderer/src/project/document-path'
import {
  CURRENCIES,
  currencyLabel,
  fieldValue,
  formatValue,
} from '../src/renderer/src/project/format-value'

const HELD = [
  ['date', { value: '2027-03-13' }],
  ['time', { value: '14:00' }],
  ['time', { value: '00:05' }],
  ['time', { value: '12:30' }],
  ['amount', { value: 1_250_000, currency: 'KRW' }],
  ['amount', { value: 1_250_000 }],
  ['amount', { value: 980, currency: 'USD' }],
  ['text', { value: 'City hall, room 2' }],
] as const

describe('values on the screen', () => {
  it('reads as main says it, in every language', () => {
    for (const lang of LANGS) {
      for (const [kind, held] of HELD) {
        expect(formatValue(kind, held, lang), `${lang} ${kind}`).toBe(sayValue(kind, held, lang))
      }
    }
  })

  it('shows a stored value that is none as it is', () => {
    expect(formatValue('date', { value: 'soon' }, 'en')).toBe('soon')
    expect(formatValue('time', { value: '9' }, 'en')).toBe('9')
    expect(formatValue('amount', { value: 0 }, 'en')).toBe('0')
    expect(formatValue('amount', { value: 5, currency: 'no code' }, 'en')).toBe('5')
  })

  it('fills the fields with what main reads back as the same value', () => {
    for (const [kind, held] of HELD) {
      const currency = 'currency' in held ? held.currency : undefined
      const read = parseShared(kind as SharedKind, fieldValue(kind, held), currency)
      expect(read?.value, kind).toBe(held.value)
    }
  })

  it('offers the currencies main finds, by name', () => {
    expect(CURRENCIES).toEqual(COMMON_CODES)
    expect(currencyLabel('KRW', 'en')).toBe('KRW South Korean Won')
    expect(currencyLabel('?', 'en')).toBe('?')
  })
})

describe('paths of documents', () => {
  it('are told apart and joined for either kind of disk', () => {
    expect([nameOf('a/b/c.docx'), folderOf('a/b/c.docx')]).toEqual(['c.docx', 'a/b'])
    expect([nameOf('c.docx'), folderOf('c.docx')]).toEqual(['c.docx', ''])
    expect(diskPath('D:\\work', 'a/c.docx')).toBe('D:\\work\\a\\c.docx')
    expect(diskPath('/home/me/', 'a/c.docx')).toBe('/home/me/a/c.docx')
  })
})

describe('the strings of the project tab', () => {
  const groups = Object.keys(projectTabStrings) as ProjectTabGroup[]
  const params = (text: string) =>
    [...new Set([...text.matchAll(/\{(\w+)[},]/g)].map((match) => match[1]))].sort()

  /** every string with its language and where it is */
  const all = groups.flatMap((group) =>
    LANGS.flatMap((lang) =>
      Object.entries<string>(projectTabStrings[group][lang]).map(([key, text]) => ({
        lang,
        text,
        at: `${lang} ${group}.${key}`,
        english: (projectTabStrings[group].en as Record<string, string>)[key],
      })),
    ),
  )

  it('has the same keys and the same parts to fill in every language', () => {
    for (const group of groups) {
      const keys = Object.keys(projectTabStrings[group].en).sort()
      for (const lang of LANGS) {
        expect(Object.keys(projectTabStrings[group][lang]).sort(), `${lang} ${group}`).toEqual(keys)
      }
    }
    for (const { text, at, english } of all) {
      expect(text, at).toBe(text.trim())
      expect(text, at).not.toBe('')
      expect(params(text), at).toEqual(params(english!))
    }
  })

  it('has a form for every count of the language', () => {
    for (const { lang, text, at } of all) {
      const rules = new Intl.PluralRules(htmlLang(lang))
      const needed = new Set(Array.from({ length: 201 }, (_, count) => rules.select(count)))
      for (const [, , forms] of text.matchAll(/\{(\w+), plural,((?:\s*\w+\s*\{[^{}]*\})+)\s*\}/g)) {
        const said = [...forms!.matchAll(/(\w+)\s*\{/g)].map((match) => match[1])
        expect(said.sort(), at).toEqual([...needed].sort())
      }
    }
  })

  it('fills every part in, also inside its plural forms', () => {
    for (const { lang, text, at } of all) {
      const [, group, key] = /^\S+ (\w+)\.(\w+)$/.exec(at)!
      const values = Object.fromEntries(params(text).map((name) => [name!, 3]))
      const said = projectTabText(lang, group as ProjectTabGroup, key as never, values)
      expect(said, at).not.toMatch(/[{}#]/)
    }
  })

  it('has no word of version control or of the inside of the app in Korean', () => {
    for (const { lang, text, at } of all) {
      if (lang === 'ko') expect(text, at).not.toMatch(/병합|충돌|작업|큐/)
    }
  })

  it('counts in the plural forms of the language', () => {
    const written = (documents: number, places: number) =>
      projectTabText('en', 'shared', 'written', { documents, places })
    expect(written(1, 1)).toBe('1 document, 1 place')
    expect(written(2, 0)).toBe('2 documents, 0 places')
    expect(projectTabText('ko', 'shared', 'written', { documents: 1, places: 2 })).toBe(
      '문서 1개, 2곳',
    )
    const places = (lang: 'ru' | 'ar', count: number) =>
      projectTabText(lang, 'align', 'places', { count })
    expect([1, 3, 5, 21].map((count) => places('ru', count))).toEqual([
      '1 место',
      '3 места',
      '5 мест',
      '21 место',
    ])
    expect([1, 2, 3, 11, 100].map((count) => places('ar', count))).toEqual([
      'موضع واحد',
      'موضعان',
      '3 مواضع',
      '11 موضعًا',
      '100 موضع',
    ])
  })

  it('does not fill in what a name or a file brings along', () => {
    const name = '{when} {count, plural, one {x} other {y}}'
    expect(projectTabText('en', 'documents', 'openFailed', { name })).toBe(`Couldn't open ${name}.`)
  })
})
