import type { StringKey } from './i18n/locale'

const range = (from: number, to: number, skip: readonly number[] = []): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i)
    .filter((code) => !skip.includes(code))
    .map((code) => String.fromCodePoint(code))

interface SymbolSubset {
  key: StringKey
  chars: readonly string[]
}

const COMMON = [
  ...'\u00a9\u00ae\u2122\u00a7\u00b6\u2020\u2021\u2022\u2026\u2013\u2014\u201c\u201d\u2018\u2019\u00ab\u00bb\u00b0\u00b1\u00d7\u00f7\u2260\u2264\u2265\u2248\u221e\u221a\u03c0\u03a9\u00b5\u20ac\u00a3\u00a5\u2190\u2191\u2192\u2193\u2194\u2713\u2717\u2605\u2606',
]
// what Korean documents take from the symbol table over and over
const COMMON_KO = [
  ...'\u203b\u25cb\u25cf\u25ce\u25a1\u25a0\u25c7\u25c6\u25b3\u25b2\u25bd\u25bc\u2606\u2605\u2192\u2190\u2191\u2193\u2194\u21d2\u00b7\u2026\u300c\u300d\u300e\u300f\u3008\u3009\u300a\u300b\u3010\u3011\u3014\u3015\u201c\u201d\u2018\u2019\u2713\u2714\u260e\u261e\u2661\u2665\u266a\u2103\u2030\u00a7\u00d7\u00f7\u00b1\u2260\u2264\u2265\u221e\u2234\u2116\u321c\u2160\u2161\u2162\u2163\u2164',
]

const SUBSETS: readonly SymbolSubset[] = [
  // circled digits and letters, then the bracketed and the circled Hangul
  {
    key: 'ribbonSymEnclosed',
    chars: [...range(0x2460, 0x2473), ...range(0x3260, 0x327b), ...range(0x3200, 0x321c)].concat(
      range(0x2474, 0x2487),
      range(0x24d0, 0x24e9),
    ),
  },
  { key: 'ribbonSymUnits', chars: ['\u2103', '\u2109', '\u212b', ...range(0x3380, 0x33dd)] },
  // the soft hyphen draws nothing
  { key: 'ribbonSymLatin', chars: range(0x00a1, 0x00ff, [0x00ad]) },
  // U+03A2 is unassigned
  { key: 'ribbonSymGreek', chars: [...range(0x0391, 0x03a9, [0x03a2]), ...range(0x03b1, 0x03c9)] },
  { key: 'ribbonSymPunctuation', chars: [...range(0x2010, 0x2027), ...range(0x2030, 0x203e)] },
  { key: 'ribbonSymCurrency', chars: range(0x20a0, 0x20bf) },
  { key: 'ribbonShapeGroupArrows', chars: range(0x2190, 0x21d4) },
  { key: 'ribbonSymMath', chars: [...range(0x2150, 0x215e), ...range(0x2200, 0x226f)] },
  {
    key: 'ribbonShapes',
    chars: [...range(0x25a0, 0x25cf), ...range(0x2600, 0x2606), ...range(0x2660, 0x266f)],
  },
]

/** The Symbol dialog's subsets, in the order they are offered. */
export const symbolSubsets = (lang: string): readonly SymbolSubset[] => [
  { key: 'ribbonSymCommon', chars: lang === 'ko' ? COMMON_KO : COMMON },
  ...SUBSETS,
]

const KEY = 'slides:recent-symbols'
const MAX = 16

export function getRecentSymbols(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(raw)) return []
    const symbols = raw.filter((s): s is string => typeof s === 'string' && s.length > 0)
    return [...new Set(symbols)].slice(0, MAX)
  } catch {
    return []
  }
}

export function pushRecentSymbol(symbol: string): string[] {
  const next = [symbol, ...getRecentSymbols().filter((s) => s !== symbol)].slice(0, MAX)
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // recents are a convenience: a full or unavailable store is not an error
  }
  return next
}
