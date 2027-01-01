/**
 * Whether a formula reaches outside its workbook. The documents a model read can hold
 * instructions, and a formula that opens an address would carry their text away the moment the
 * person opens the file.
 */

const REACHES_OUT = new Set([
  'CALL',
  'COPILOT',
  'DDE',
  'DETECTLANGUAGE',
  'EVALUATE',
  'EXEC',
  'HYPERLINK',
  'IMAGE',
  // a text that names another file or address becomes a reference to it
  'INDIRECT',
  'PY',
  'REGISTER',
  'REGISTER.ID',
  'RTD',
  'SQL.REQUEST',
  'STOCKHISTORY',
  'TRANSLATE',
  'WEBSERVICE',
])

const NAME = /[\p{L}_][\p{L}\p{N}_.]*/gu

/**
 * What of a formula without its texts and quoted sheet names reaches outside the workbook.
 * A name counts without a call too: `MAP(A2:A9, WEBSERVICE)` calls it for every cell.
 */
export function outsideOf(bare: string): string | null {
  if (bare.includes('|')) return 'a formula cannot start another program or read from one'
  const plain = bare.normalize('NFKC')
  for (const match of plain.matchAll(NAME)) {
    const next = plain.slice(match.index + match[0].length).trimStart()[0]
    const name = match[0].toUpperCase().replace(/^(?:_XL[A-Z]+\.|COM\.\w+\.)+/, '')
    const isCube = next === '(' && /^(?:CUBE|IMPORT)/.test(name)
    if (isCube || (next !== '!' && REACHES_OUT.has(name)))
      return `${match[0]} is not available: a formula works with the cells of this workbook only`
  }
  return null
}

/** `'C:\folder\[Book.xlsx]Sheet'` and its kin */
export const NAMES_A_FILE = /[[\]:/\\]/

/** The same question for a formula as a finished file holds it: in A1 addresses */
export function reachesOutOfWorkbook(formula: string): boolean {
  let bare = ''
  for (let i = 0; i < formula.length; i++) {
    const char = formula[i]!
    if (char !== '"' && char !== "'") {
      bare += char
      continue
    }
    const end = closingQuote(formula, i)
    if (end < 0) return true
    if (char === "'" && NAMES_A_FILE.test(formula.slice(i, end))) return true
    bare += ' '
    i = end
  }
  return bare.includes('[') || outsideOf(bare) !== null
}

/** Index of the quote that closes the one at `start`; a doubled quote stays inside */
export function closingQuote(text: string, start: number): number {
  const quote = text[start]!
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] !== quote) continue
    if (text[i + 1] !== quote) return i
    i++
  }
  return -1
}
