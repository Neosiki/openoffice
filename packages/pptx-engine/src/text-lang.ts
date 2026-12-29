/**
 * Language tags for the text this app writes.
 *
 * PowerPoint picks line-breaking rules by a run's lang / altLang, or by the tag a style level
 * gives it, never by the characters (measured on PowerPoint for Windows with a Korean UI):
 * Hangul without a Korean tag breaks inside words, and so does an English word in a paragraph
 * that allows it (latinLnBrk="1", which a Korean PowerPoint writes into every master). Text
 * typed in PowerPoint always carries the tags, so text written here gets the ones typing it
 * would have given. Text read from a file keeps what the file says.
 */
import type { OpenedPptx } from './index'
import { eaScriptOfLang } from './theme'
import type { Paragraph, TextRun } from './types'

const HANGUL_RE = /[\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\uac00-\ud7ff]/
const KANA_RE = /[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]/
const HAN_RE = /\p{Script=Han}/u
const LATIN_RE = /[A-Za-z\u00c0-\u024f]/

type TextScript = 'ko' | 'ja' | 'han' | 'latin' | 'neutral'

export function textScript(text: string): TextScript {
  if (HANGUL_RE.test(text)) return 'ko'
  if (KANA_RE.test(text)) return 'ja'
  if (HAN_RE.test(text)) return 'han'
  return LATIN_RE.test(text) ? 'latin' : 'neutral'
}

export interface TextLangTags {
  lang: string
  altLang: string
}

/**
 * The tags for `text`, written where the East Asian language is `context` (the language of the
 * text around it, or the deck's). Undefined when nothing says which language it is: text with
 * no tag is then what PowerPoint would treat it as anyway.
 */
export function textLangTags(text: string, context?: string): TextLangTags | undefined {
  const script = textScript(text)
  if (script === 'ko') return { lang: 'ko-KR', altLang: 'en-US' }
  if (script === 'ja') return { lang: 'ja-JP', altLang: 'en-US' }
  if (!context || !eaScriptOfLang(context)) return undefined
  return script === 'latin'
    ? { lang: 'en-US', altLang: context }
    : { lang: context, altLang: 'en-US' }
}

/** ` lang="…" altLang="…"` for a fragment written as a string; '' for text that needs none. */
export function textLangAttrs(text: string, context?: string): string {
  const tags = textLangTags(text, context)
  return tags ? ` lang="${tags.lang}" altLang="${tags.altLang}"` : ''
}

/** rPr attributes for text written with them: tags of another language than the text's give way. */
export function withTextLang(attrs: string, text: string): string {
  const own = textLangTags(text)
  if (!own) return attrs
  const said = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(attrs)?.[1]
  const now = eaScriptOfLang(said('altLang')) ?? eaScriptOfLang(said('lang'))
  if (now === eaScriptOfLang(own.lang)) return attrs
  return textLangAttrs(text) + attrs.replace(/\s(?:lang|altLang)="[^"]*"/g, '')
}

const DECK_LANG_RE =
  /<a:defPPr\b[^>]*>(?:(?!<\/a:defPPr>)[\s\S])*?<a:defRPr\b[^>]*?\slang="([^"]+)"/
const deckLangs = new WeakMap<Uint8Array, string | null>()

/**
 * The language PowerPoint made the deck in (presentation.xml, defaultTextStyle > defPPr). It has
 * no part in laying text out; it says what untagged Latin text and bare ideographs belong to.
 */
export function deckTextLang(opened: Pick<OpenedPptx, 'archive'>): string | undefined {
  const part = opened.archive.entries.get('ppt/presentation.xml')
  if (!part) return undefined
  let lang = deckLangs.get(part)
  if (lang === undefined) {
    lang = DECK_LANG_RE.exec(opened.archive.readText('ppt/presentation.xml') ?? '')?.[1] ?? null
    deckLangs.set(part, lang)
  }
  return lang ?? undefined
}

// a field is left alone: a date field's language is also its format
const written = (run: TextRun): boolean =>
  !!run.text && run.text !== '\n' && !run.rawXml && !run.field

/**
 * Tags the runs `isNew` picks, in place, as text written into the paragraph now. `deckLang` is
 * the deck's language, for a paragraph whose own text does not say.
 */
export function tagWrittenRuns(
  runs: TextRun[],
  deckLang: string | undefined,
  isNew: (run: TextRun, index: number) => boolean,
): void {
  const script = textScript(runs.map((r) => (r.rawXml ? '' : r.text)).join(''))
  const context = script === 'ko' ? 'ko-KR' : script === 'ja' ? 'ja-JP' : deckLang
  runs.forEach((run, i) => {
    if (!written(run) || !isNew(run, i)) return
    const tags = textLangTags(run.text, context)
    if (!tags) return
    run.lang = tags.lang
    run.altLang = tags.altLang
    // what a reparse reads from the two
    const ea = eaScriptOfLang(tags.altLang) ?? eaScriptOfLang(tags.lang)
    run.eaLang = ea ?? 'none'
    if (ea) run.fontScriptHint = ea
  })
}

/** Paragraphs of a new element with their runs tagged; a run that states a language keeps it. */
export function tagNewParagraphs(paragraphs: Paragraph[], deckLang?: string): Paragraph[] {
  return paragraphs.map((p) => {
    const runs = p.runs.map((r) => ({ ...r }))
    tagWrittenRuns(runs, deckLang, (r) => r.lang == null && r.altLang == null)
    return { ...p, runs }
  })
}

/**
 * Whether a run that said `before` now says something of another script, so that the tags it
 * has, or the lack of them, no longer describe its text.
 */
export function textScriptChanged(before: string, after: string): boolean {
  return !before || (before !== after && textScript(before) !== textScript(after))
}
