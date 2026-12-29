/** Numbers in Sino-Korean words: 일백이십오만, 이백구십이만, 삼천팔백오십만 */

export const NUMERALS = '일이삼사오육륙칠팔구십백천만억조'

const DIGITS = '영일이삼사오육칠팔구'
const SMALL_UNITS: readonly (readonly [string, number])[] = [
  ['천', 1000],
  ['백', 100],
  ['십', 10],
]
export const BIG_UNITS: readonly (readonly [string, number])[] = [
  ['조', 1e12],
  ['억', 1e8],
  ['만', 1e4],
]

const GROUP =
  SMALL_UNITS.map(([unit]) => `(?:[일이삼사오육륙칠팔구]?${unit})?`).join('') +
  '[일이삼사오육륙칠팔구]?'
const WHOLE = new RegExp(
  `^${BIG_UNITS.map(([unit]) => `(?:(${GROUP})${unit})?`).join('')}(${GROUP})$`,
)

function readGroup(words: string): number {
  let value = 0
  let digit = 0
  for (const word of words) {
    const scale = SMALL_UNITS.find(([unit]) => unit === word)?.[1]
    if (scale) {
      value += (digit || 1) * scale
      digit = 0
    } else {
      digit = DIGITS.indexOf(word === '륙' ? '육' : word)
    }
  }
  return value + digit
}

/** The number, or null for letters that are no well-formed one. A lone digit or unit is none */
export function readNumeral(words: string): number | null {
  const tight = words.replace(/\s/g, '')
  const match = WHOLE.exec(tight)
  if (!match || tight.length < 2) return null
  const groups = match.slice(1) as (string | undefined)[]
  const last = readGroup(groups.pop()!)
  return groups.reduce(
    // "만" alone is one of them: 만오천
    (sum, group, i) => sum + (group === undefined ? 0 : (readGroup(group) || 1) * BIG_UNITS[i]![1]),
    last,
  )
}

/** Writes a number as `like` is written: every 일 in place as contracts have it, or only as spoken */
export function writeNumeral(value: number, like: string): string {
  const spoken = /(?:^|[십백천만억조\s])[십백천]/.test(like) && !/일[십백천]/.test(like)
  const blank = /[조억만](\s)/.exec(like)?.[1] ?? ''
  const group = (number: number) =>
    [...SMALL_UNITS, ['', 1] as const]
      .map(([unit, scale]) => {
        const digit = Math.floor(number / scale) % 10
        if (!digit) return ''
        return (digit === 1 && unit && spoken ? '' : DIGITS[digit]!) + unit
      })
      .join('')
  const parts = BIG_UNITS.map(([unit, scale]) => {
    const number = Math.floor(value / scale) % 1e4
    if (!number) return ''
    return (number === 1 && unit === '만' && spoken ? '' : group(number)) + unit
  })
  return [...parts, group(value % 1e4)].filter(Boolean).join(blank)
}
