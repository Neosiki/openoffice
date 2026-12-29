/**
 * The order of texts in Excel, which its sort and its comparison operators
 * share: letter case aside, symbols before digits before letters, and hyphens
 * and apostrophes only where two texts are otherwise the same. Read off Excel's
 * own results for 8,000 pairs.
 */

/// Letters that are others to a comparison, two of them mostly.
const SPELLED_AS: Readonly<Record<string, string>> = {
  ...{ ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th', ĳ: 'ij', ǆ: 'dž', ǉ: 'lj', ǌ: 'nj', ǳ: 'dz' },
  ...{ ﬀ: 'ff', ﬁ: 'fi', ﬂ: 'fl', ﬃ: 'ffi', ﬄ: 'ffl', ﬆ: 'st', ς: 'σ' },
}
const SPELLED_OTHERWISE = new RegExp(`[${Object.keys(SPELLED_AS).join('')}]`, 'g')
/// Joiners, marks for the direction of writing and the like: nothing to a comparison.
const NO_LETTER = /[\u00ad\u200c-\u200f\u202a-\u202e\u2060\ufeff]|\ufe0f/g
const UNUSUAL = new RegExp(`${SPELLED_OTHERWISE.source}|${NO_LETTER.source}|[\u0300-\u036f]`)
const OTHER_WIDTH = /[\u3000\u3300-\u33ff\uff00-\uffef]/g

/**
 * What a text has in common with every text that `=` and COUNTIF take for the
 * same. (MATCH and VLOOKUP leave aside nothing but letter case.)
 */
export function comparable(text: string): string {
  const letters = text.toLowerCase()
  if (!UNUSUAL.test(letters)) return letters
  return letters
    .replace(NO_LETTER, '')
    .replace(SPELLED_OTHERWISE, (letter) => SPELLED_AS[letter]!)
    .normalize('NFC')
}

/** The same for XLOOKUP, to which letters of full and of half width are the same too. */
export const comparableInAnyWidth = (text: string): string =>
  comparable(text.replace(OTHER_WIDTH, (letter) => letter.normalize('NFKC')))

const collator = new Intl.Collator('en', { sensitivity: 'accent' })
/// Excel's symbols in its order, which is not the collator's: each of them is
/// compared as the one that has its place there.
const SYMBOLS = [...' !"#$%&()*,./:;?@[\\]^_`{|}~£¥₩€+<=>']
const BY_PLACE = new Map(
  [...SYMBOLS].sort(collator.compare).map((symbol, at) => [SYMBOLS[at]!, symbol] as const),
)
const ANY_SYMBOL = /[ !"#$%&()*,./:;?@[\\\]^_`{|}~£¥₩€+<=>]/g

/** A text as it is compared, with the hyphens and apostrophes taken out of it. */
export interface TextKey {
  readonly text: string
  readonly letters: string
  readonly marks: readonly { readonly at: number; readonly hyphen: boolean }[]
}

export function textKey(text: string): TextKey {
  const marks: { at: number; hyphen: boolean }[] = []
  const letters = comparable(text).replace(/['-]/g, (mark, at: number) => {
    marks.push({ at: at - marks.length, hyphen: mark === '-' })
    return ''
  })
  return { text, letters: letters.replace(ANY_SYMBOL, (symbol) => BY_PLACE.get(symbol)!), marks }
}

/// The later in the text such a mark comes, the less it does to its place.
export function compareTextKeys(left: TextKey, right: TextKey): number {
  const order = collator.compare(left.letters, right.letters)
  if (order !== 0) return order
  for (let at = 0; ; at += 1) {
    const [a, b] = [left.marks[at], right.marks[at]]
    if (!a || !b) return (a ? 1 : 0) - (b ? 1 : 0)
    if (a.at !== b.at) return b.at - a.at
    if (a.hyphen !== b.hyphen) return a.hyphen ? 1 : -1
  }
}

const LETTERS_ONLY = /^[0-9A-Za-z가-힣]*$/
/// Where Chinese characters and Japanese letters go, and the backslash, which is
/// a currency sign on some computers, depends on the language of Windows.
const BY_LANGUAGE = /[\\\p{Cc}\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/u

/// The texts a lookup halves its way through come up again and again.
const keys = new Map<string, TextKey>()
const MOST_KEYS = 20_000

function keyOf(text: string): TextKey {
  let key = keys.get(text)
  if (!key) {
    if (keys.size >= MOST_KEYS) keys.clear()
    keys.set(text, (key = textKey(text)))
  }
  return key
}

/** -1, 0 or 1; null: that depends on the language of the computer. */
export function compareTexts(left: string, right: string): number | null {
  if (LETTERS_ONLY.test(left) && LETTERS_ONLY.test(right)) {
    return Math.sign(collator.compare(left, right))
  }
  if (BY_LANGUAGE.test(left) || BY_LANGUAGE.test(right)) return null
  return Math.sign(compareTextKeys(keyOf(left), keyOf(right)))
}
