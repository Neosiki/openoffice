/**
 * The list PowerPoint makes of a marker typed at the start of a paragraph. It is made when Enter ends
 * the paragraph, and only of the first item: "2." or "b." stays text. Measured in PowerPoint for
 * Windows; the hang of each kind is the engine's.
 */
export interface ListMarker {
  /** the characters that go: the marker and the blanks after it */
  length: number
  bullet: 'char' | 'number'
  bulletChar?: string
  bulletFont?: string
  numType?: string
}

const CHARACTERS: Record<string, readonly [char: string, font?: string]> = {
  '-': ['-'],
  '*': ['\u2022', 'Arial'],
  '>': ['\u00d8', 'Wingdings'],
  '->': ['\u00e8', 'Wingdings'],
  '=>': ['\u00de', 'Symbol'],
  '--': ['n', 'Wingdings'],
}
const NUMBERS: Record<string, string> = {
  '1': 'arabic',
  a: 'alphaLc',
  A: 'alphaUc',
  i: 'romanLc',
  I: 'romanUc',
}

/** The marker `text` starts with, when something follows it. */
export function typedListMarker(text: string): ListMarker | null {
  const typed = /^(\S+)[ \t\u00a0]+(?=\S)/.exec(text)
  if (!typed) return null
  const [{ length }, marker] = typed as unknown as [string, string]
  const character = CHARACTERS[marker]
  if (character) {
    const [bulletChar, bulletFont] = character
    return { length, bullet: 'char', bulletChar, ...(bulletFont ? { bulletFont } : {}) }
  }
  const number = /^(\(?)([1aAiI])([.)])$/.exec(marker)
  if (!number || (number[1] && number[3] === '.')) return null
  const ending = number[1] ? 'ParenBoth' : number[3] === ')' ? 'ParenR' : 'Period'
  return { length, bullet: 'number', numType: `${NUMBERS[number[2]!]}${ending}` }
}

/** How far a new bullet hangs, in pixels of a slide at 96 dpi: 22.5, 27 or 31.5pt, as the engine writes it */
export const bulletHangPx = (bullet: string, numType = ''): number =>
  bullet !== 'number' ? 30 : numType.startsWith('roman') ? 42 : 36
