/**
 * The letters and the words PowerPoint goes through when it animates a text by letter or by word.
 * Counted as PowerPoint for Windows does, taken from the times it writes for what comes after such
 * an effect: 27 texts by letter, 78 by word, 28 of them marked with five languages.
 */
import type { TextRun } from './types'

type Run = Pick<TextRun, 'text' | 'eaLang'>

const SCRIPTS = String.raw`\p{scx=Hang}\p{scx=Hani}\p{scx=Hira}\p{scx=Kana}`
/** Hangul, Chinese characters and kana */
const EAST_ASIAN = String.raw`(?=[\p{L}\p{M}])[${SCRIPTS}]`
const OTHER = String.raw`(?:(?![${SCRIPTS}])[\p{L}\p{M}\p{Nd}])+`

/** Stands around a letter that is a word by itself */
const END = '\u200b'
const SPACE = String.raw`[\s${END}]*`

/**
 * A word has the spaces after it. A change between East Asian and other letters ends it, and so do
 * marks and symbols, a run of which is a word itself. What does not end it is a hyphen or an
 * apostrophe between letters that are not East Asian, and a point, a comma or a colon between
 * digits.
 */
const WORD = new RegExp(
  [
    String.raw`^\s+`,
    String.raw`(?:(?:${EAST_ASIAN})+|[^\s${END}\p{L}\p{M}\p{Nd}]+)${SPACE}`,
    String.raw`${OTHER}(?:(?:[-'’]|(?<=\p{Nd})[.,:](?=\p{Nd}))${OTHER})*${SPACE}`,
  ].join('|'),
  'gu',
)
const EACH = new RegExp(EAST_ASIAN, 'gu')

/** Japanese and Chinese have no spaces between words: there every letter is one. */
const marked = (run: Run): string =>
  run.eaLang === 'ja' || run.eaLang === 'sc' || run.eaLang === 'tc'
    ? run.text.replace(EACH, `${END}$&${END}`)
    : run.text

/** How many letters (type `lt`) or words (`wd`) the paragraphs of a text have */
export const countTextUnits = (
  paragraphs: readonly (readonly Run[])[],
  type: 'lt' | 'wd',
): number =>
  paragraphs.reduce((sum, runs) => {
    const text = runs.map(type === 'wd' ? marked : (run) => run.text).join('')
    if (!text.trim()) return sum
    return sum + (text.match(type === 'lt' ? /\S/gu : WORD)?.length ?? 0)
  }, 0)
