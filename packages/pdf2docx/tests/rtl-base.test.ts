/**
 * Right-to-left lines with numbers and Latin words in them. The hand-built
 * cases follow PDFium's order (runs from the right, each run in reading
 * order); the others go through PDFium itself and need a font with Arabic and
 * Hebrew letters on the machine.
 */
import { existsSync, readFileSync } from 'node:fs'
import bidiFactory from 'bidi-js'
import { describe, expect, it } from 'vitest'
import { analyzeChars, analyzePage, firstStrongDir, groupIntoLines } from '../src/analyze'
import { markReadingSides } from '../src/analyze/rtlBase'
import { parseDocx } from '../../docx-engine/src/index'
import { convertPdfToDocx } from '../src'
import { extractPage, withPdfDocument } from '../src/extract'
import type { Line, PdfChar, RawPath } from '../src/ir'
import { mkChar, mkText } from './helpers/chars'
import { buildCjkPdf } from './helpers/fixtures'
import { loadPdfium } from './helpers/wasm'

const bidi = bidiFactory()

/** what a right-to-left paragraph shows for a text, left to right */
const shown = (logical: string, base: 'rtl' | 'ltr' = 'rtl'): string =>
  bidi.getReorderedString(logical, bidi.getEmbeddingLevels(logical, base))
/** the same places, with the characters as typed (brackets not turned) */
const shownAsTyped = (logical: string): string =>
  bidi
    .getReorderedIndices(logical, bidi.getEmbeddingLevels(logical, 'rtl'))
    .map((i) => logical[i])
    .join('')

/** a drawn line's chars the way PDFium lists them when it reads from the right */
function listed(drawn: string, x = 100, y = 700): PdfChar[] {
  const { chars } = mkText(drawn, x, { y })
  const rtl = (c: PdfChar): boolean => c.script === 'hebrew' || c.script === 'arabic'
  const runs: PdfChar[][] = []
  for (const c of chars) {
    const run = runs.at(-1)
    if (run && rtl(run[0]!) === rtl(c) && c.code !== 0x20 && run[0]!.code !== 0x20) run.push(c)
    else runs.push([c])
  }
  return runs.reverse().flatMap((run) => (rtl(run[0]!) ? run.reverse() : run))
}

const textOf = (line: Line): string => line.spans.map((s) => s.text).join('')
const texts = (chars: PdfChar[]): string[] => analyzeChars(chars).map(textOf)

describe('right-to-left lines stay whole', () => {
  it('goes on after a number or a Latin word wider than a step back', () => {
    for (const text of ['כמות של 1,250.75 במים', 'המים עולים אל Windows מהים', 'שנת 2024']) {
      expect(texts(listed(shown(text)))).toEqual([text])
    }
  })

  it('keeps lines on different baselines apart', () => {
    const chars = [...listed(shown('שנת 2024 כאן')), ...listed(shown('שנת 2025 שם'), 100, 680)]
    expect(texts(chars)).toEqual(['שנת 2024 כאן', 'שנת 2025 שם'])
    // the next column's line, further left and lower
    const columns = [...listed('ןימי', 300), ...listed('לאמש', 100, 680)]
    expect(texts(columns)).toEqual(['ימין', 'שמאל'])
  })

  it('leaves left-to-right lines as they were cut', () => {
    // PDFium reads this one from the right too: as many Hebrew runs as Latin ones
    const { chars, endX } = mkText('the last word is ', 100)
    const word = mkText('םולש', endX).chars.reverse()
    expect(groupIntoLines([...word, ...chars])).toHaveLength(2)
    // cells listed from the right without a right-to-left letter in them
    const row = [...mkText('300', 400).chars, ...mkText('200', 250).chars]
    expect(groupIntoLines(row)).toHaveLength(2)
    const rtlLine = listed('םיימש', 100, 650)
    expect(groupIntoLines([...rtlLine, ...row])).toHaveLength(3)
  })

  it('does not take text to the right for a continuation', () => {
    const left = listed('ןימי', 100)
    const right = listed('לאמש', 101)
    // the second starts back at the first one's right end: overprinted text
    expect(
      groupIntoLines([...left, ...right.map((c) => ({ ...c, originX: c.originX - 60 }))]),
    ).toHaveLength(2)
  })
})

describe('reading direction of a mixed line', () => {
  it('reads a line that ends in a Latin word from the right', () => {
    const text = 'אנחנו משתמשים במערכת Windows'
    expect(texts(mkText(shown(text), 100).chars)).toEqual([text])
  })

  it('takes the direction of a mostly Latin line from the text around it', () => {
    const line = 'חברת Microsoft Corporation'
    const chars = [...listed(shown('המים עולים מהים אל השמים')), ...listed(shown(line), 80, 680)]
    expect(texts(chars)[1]).toBe(line)
    // on its own it is a Latin line that ends in Hebrew letters or starts with them
    expect(texts(mkText('Microsoft Corporation תרבח', 100).chars)).toEqual([
      'Microsoft Corporation חברת',
    ])
  })

  it('keeps a number with the Latin word it follows', () => {
    for (const text of ['השתמשו ב Chrome 120.5 כאן', 'נגיף COVID-19 כאן ושם']) {
      expect(texts(listed(shown(text)))).toEqual([text])
    }
  })

  it('puts the percent sign after the number at either end of an Arabic line', () => {
    for (const text of ['بلغت النسبة 50%', '50% من الماء', 'من 3.5% إلى 7.25% الآن']) {
      expect(texts(listed(shown(text)))).toEqual([text])
    }
  })
})

/** lines of a page, each set against its left or its right margin */
const LEFT = 60
const RIGHT = 540
const widthOf = (drawn: string): number => mkText(drawn, 0).endX
type Drawn = [text: string, base: 'ltr' | 'rtl', x?: number]
function page(lines: Drawn[]): PdfChar[][] {
  return lines.map(([text, base, x], i) => {
    const drawn = shown(text, base)
    const at = x ?? (base === 'ltr' ? LEFT : RIGHT - widthOf(drawn))
    return mkText(drawn, at, { y: 700 - 20 * i }).chars
  })
}

const PROSE = [
  'Read the following sentences aloud and then translate them',
  'into English. Pay attention to the position of the adjective',
  'and compare your answers with those at the back.',
].map((text): Drawn => [text, 'ltr'])

describe('a line with a foreign word at its left end', () => {
  const LEADS: Drawn[] = [
    ['Q1: מה שמך ומאיפה אתה בא', 'ltr'],
    ['e.g. הבית הגדול של המשפחה', 'ltr'],
    ['Gen 1:1 בראשית ברא אלהים', 'ltr'],
    ['가. הילד הקטן הלך אל בית הספר', 'ltr'],
  ]
  const ENDS: Drawn[] = [
    ['אנחנו משתמשים במערכת ההפעלה Windows', 'rtl'],
    ['הילד הקטן גר בעיר London', 'rtl'],
  ]
  const textsOf = (lines: Drawn[]): string[] => lines.map(([text]) => text)

  it('starts with it where lines begin under each other', () => {
    expect(texts(page([...PROSE, ...LEADS]).flat())).toEqual(textsOf([...PROSE, ...LEADS]))
    // nothing but such lines, with more Hebrew letters than others
    expect(texts(page(LEADS).flat())).toEqual(textsOf(LEADS))
  })

  it('ends with it where lines begin at their right ends', () => {
    expect(texts(page([...PROSE, ...ENDS]).flat())).toEqual(textsOf([...PROSE, ...ENDS]))
  })

  it('follows the rest of the text where its place tells nothing', () => {
    const prose = PROSE.map(([text]): Drawn => [text, 'ltr'])
    const alone: Drawn = ['Q1: מה שמך ומאיפה אתה', 'ltr', 150]
    expect(texts(page([...prose, alone]).flat()).at(-1)).toBe(alone[0])
    const hebrew: Drawn[] = [
      ['המים עולים מהים אל השמים ואז חוזרים', 'rtl'],
      ['הילד הלך אל בית הספר של העיר', 'rtl'],
    ]
    const title: Drawn = ['מדריך אל Windows Server', 'rtl', 250]
    expect(texts(page([...hebrew, title]).flat()).at(-1)).toBe(title[0])
  })

  it('is told by the whole page when it stands alone in a table cell', () => {
    const own = (lines: Drawn[]): string[] => {
      const drawn = page(lines)
      markReadingSides(drawn.flat())
      return drawn.flatMap(texts)
    }
    const cells = (x: number, words: string[]): Drawn[] => words.map((text) => [text, 'ltr', x])
    const left = ['Q1: שלום רותי', 'A: שלום דן היום', 'pl. ילדים קטנים']
    expect(own(cells(200, left))).toEqual(left)
    expect(own(ENDS)).toEqual(textsOf(ENDS))
  })

  it('is judged cell by cell where a row holds several', () => {
    const row = (y: number, name: string, city: string): PdfChar[][] => {
      const drawn = shown(city)
      return [
        mkText(shown(name, 'ltr'), 60, { y }).chars,
        mkText(drawn, 500 - widthOf(drawn), { y }).chars,
      ]
    }
    const rows = [
      ...row(700, 'Dan: שלום רותי', 'הילד גר בעיר London'),
      ...row(680, 'Ruth: תודה לך דן', 'נסענו אל York'),
    ]
    markReadingSides(rows.flat())
    expect(rows.flatMap(texts)).toEqual([
      'Dan: שלום רותי',
      'הילד גר בעיר London',
      'Ruth: תודה לך דן',
      'נסענו אל York',
    ])
  })

  it('is judged apart from the numbers in the next cell', () => {
    const cell = (text: string, end: number, y: number): PdfChar[] => {
      const drawn = shown(text)
      return mkText(drawn, end - widthOf(drawn), { y }).chars
    }
    const cities = ['הילד גר בעיר London', 'נסענו אל York']
    const rows = cities.flatMap((text, i) => {
      const y = 500 - 20 * i
      return [cell(text, 250, y), mkText(['1,250', '12'][i]!, 265, { y }).chars]
    })
    markReadingSides([...page([...PROSE, ...PROSE]), ...rows].flat())
    expect(texts(rows[0]!)).toEqual([cities[0]])
    expect(texts(rows[2]!)).toEqual([cities[1]])
  })

  it('is read alike in the cells of a ruled table', () => {
    const words = ['Q1: שלום רותי', 'pl. ילדים קטנים', 'A: שלום דן היום', 'adj. גדול וחזק']
    const chars = words.flatMap((text, i) => {
      const y = 690 - 20 * (i >> 1)
      return mkText(shown(text, 'ltr'), i % 2 ? 266 : 66, { y }).chars
    })
    const rule = (x0: number, y0: number, x1: number, y1: number): RawPath => ({
      subpaths: [
        {
          points: [
            { x: x0, y: y0 },
            { x: x1, y: y1 },
          ],
          closed: false,
          hasCurves: false,
        },
      ],
      filled: false,
      stroked: true,
      fillColor: '000000',
      strokeColor: '000000',
      strokeWidth: 1,
    })
    const { blocks } = analyzePage({
      index: 0,
      widthPt: 612,
      heightPt: 792,
      rotation: 0,
      chars,
      images: [],
      paths: [
        ...[704, 684, 664].map((y) => rule(60, y, 460, y)),
        ...[60, 260, 460].map((x) => rule(x, 664, x, 704)),
      ],
      degraded: false,
      scanned: false,
      hasStructTree: false,
      vectorRegions: [],
      badUnicodeRatio: 0,
    })
    const cells = blocks.flatMap((b) => (b.kind === 'table' ? b.rows.flat() : []))
    const inside = cells.flatMap((cell) => cell.blocks).filter((b) => b.kind === 'text')
    expect(inside.map((b) => b.lines.map(textOf).join())).toEqual(words)
    expect(inside.map((b) => b.dir)).toEqual(['ltr', 'ltr', 'ltr', 'ltr'])
  })

  it('does not count a blank at its end', () => {
    const ends = page([...PROSE, ...ENDS])
    const last = ends.at(-1)!
    last.push(mkChar(' ', RIGHT, { y: last[0]!.originY, width: 3 }))
    expect(texts(ends.flat()).at(-1)!.trim()).toBe(ENDS[1]![0])
  })

  it('keeps a line of spread words whole', () => {
    // set to one width: the gaps are as wide as those between cells
    const spread = (words: string[], y: number): PdfChar[] => {
      const letters = words.reduce((n, word) => n + word.length * 5, 0)
      const gap = (RIGHT - LEFT - letters) / (words.length - 1)
      let x = LEFT
      return words.flatMap((word) => {
        const { chars, endX } = mkText(word, x, { y })
        x = endX + gap
        return chars
      })
    }
    const words = (text: string): string[] => shown(text).split(' ')
    const long = 'מערכת הזאת נבנתה בשנה שעברה על ידי צוות קטן שעבד בעיר עם אנשים טובים של Windows'
    const lines = [long, long.replace('של', 'עם'), long.replace('קטן', 'גדל')]
    const chars = lines.map((text, i) => spread(words(text), 700 - 20 * i))
    markReadingSides(chars.flat())
    expect(chars.flat().filter((c) => c.readsRtl !== true && c.text !== ' ')).toEqual([])
  })
})

describe('a number beside a Latin word in a right-to-left line', () => {
  const read = (text: string): string =>
    texts(
      page([
        ['המים עולים מהים אל השמים ואז חוזרים', 'rtl'],
        [text, 'rtl'],
      ]).flat(),
    )[1]!

  it('stays behind the word, whatever sign is between them', () => {
    for (const sign of [...'_=@#&*?!~|"%$^+;,<>\\–·:.-/', '://a?id=']) {
      for (const text of [`כאן AB${sign}25 בדיוק`, `כאן AB${sign} 25 בדיוק`]) {
        expect(read(text)).toBe(text)
      }
      expect(read(`כאן AB ${sign} 25 בדיוק`)).toBe(`כאן AB ${sign} 25 בדיוק`)
    }
  })

  it('stays behind it to the end of a longer run', () => {
    for (const text of [
      'המאמר Vol. 12, No. 3, pp. 45-67 פורסם',
      'ראו Smith, J. (2019). Water, 12(3), 45-67 שם',
      'בחודש May 12, 2024 נפתח',
      'הפונקציה f(x) = 2x + 1 עולה',
    ]) {
      expect(read(text)).toBe(text)
    }
  })

  it('stays in front of the word where a sign closes it', () => {
    for (const text of [
      'ראו 2019, Smith בעניין זה',
      '3. Windows היא מערכת',
      'שנת 2024: Windows כאן ושם',
      'לא 25; Linux כן בהחלט',
    ]) {
      expect(read(text)).toBe(text)
    }
  })

  it('stays in front of its unit', () => {
    for (const text of [
      'הזיכרון 25 GB, הדיסק 512 GB בלבד',
      'רכב 120 km/h מהיר',
      'נפח 3.5 L',
      'טמפרטורה 25 °C היום',
      'שטח 25 m² כאן',
      'המחיר 1,250 USD ליחידה',
    ]) {
      expect(read(text)).toBe(text)
    }
    // no unit: the last word of a name, or no such unit
    for (const text of ['זיכרון Kingston GB 25 חדש', 'ערוץ BBC 2 משדר']) {
      expect(read(text)).toBe(text)
    }
  })
})

describe('paragraph direction', () => {
  const dir = (...lines: string[]): string =>
    firstStrongDir(lines.flatMap((text) => analyzeChars(mkText(text, 100).chars)))

  it('is right-to-left when a foreign word only leads', () => {
    expect(dir(shown('Windows היא מערכת הפעלה מוכרת'))).toBe('rtl')
  })

  it('is left-to-right when the line that starts with it reads from the left', () => {
    const chars = page([...PROSE, ['adj. גדול גדולה גדולים גדולות', 'ltr']])
    expect(firstStrongDir(analyzeChars(chars.flat()).slice(-1))).toBe('ltr')
    const right = page([...PROSE, ['הילד הקטן גר בעיר London', 'rtl'], ['Windows', 'rtl']])
    expect(firstStrongDir(analyzeChars(right.flat()).slice(-2))).toBe('rtl')
    // a foreign line first, then right-to-left ones
    expect(firstStrongDir(analyzeChars(right.flat()).slice(-2).reverse())).toBe('rtl')
  })

  it('is left-to-right when the right-to-left words are the guests', () => {
    expect(dir('The word םולש means peace')).toBe('ltr')
    expect(dir('Windows 2024')).toBe('ltr')
  })
})

const FONT = [
  'C:\\Windows\\Fonts\\arial.ttf',
  '/System/Library/Fonts/Supplemental/Arial.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
].find((path) => existsSync(path))

const ARABIC = ['الماء', 'يصعد', 'من', 'البحار', 'في', 'المدينة', 'هذا', 'المكان']
const HEBREW = ['המים', 'עולים', 'מהים', 'אל', 'השמים', 'בעיר', 'הזאת', 'כאן']
const GUESTS = [
  '25',
  '3.1%',
  '1,250.75',
  '12/05/2024',
  '+82-2-1234-5678',
  'ABC',
  'Google Chrome 120.5',
  '(Microsoft Office Word Excel)',
  '"Windows"',
]

describe.skipIf(!FONT)('through PDFium', () => {
  const read = async (lines: string[], from: 'left' | 'right' = 'right'): Promise<Line[]> => {
    const pdfium = await loadPdfium()
    const font = readFileSync(FONT!)
    const charsAt = (xs: number[]): PdfChar[] => {
      const drawn = lines.map((text, i) => ({ text, x: xs[i]!, y: 760 - 18 * i, size: 9 }))
      return withPdfDocument(pdfium, buildCjkPdf(pdfium, font, drawn), (doc) =>
        extractPage(pdfium, doc, 0, { renderScale: 1 }),
      ).chars
    }
    // drawn once to measure, then with their right ends under each other
    const first = lines.map(() => 60)
    if (from === 'left') return analyzeChars(charsAt(first))
    const ends = first.map(() => 0)
    for (const c of charsAt(first)) {
      const i = Math.round((760 - c.originY) / 18)
      if (c.text.trim() !== '') ends[i] = Math.max(ends[i]!, c.looseBox.x1)
    }
    return analyzeChars(charsAt(ends.map((end) => 60 + 540 - end)))
  }

  /** lines of `words` with a guest at every place, the ends included, and a bracketed pair */
  const sentences = (words: string[]): string[] => [
    ...GUESTS.flatMap((guest, g) =>
      [0, 2, 4].map((at) => {
        const own = words.map((_, i) => words[(i + g) % words.length]!).slice(0, 4)
        return [...own.slice(0, at), guest, ...own.slice(at)].join(' ')
      }),
    ),
    `${words[0]} (${words[1]} ${words[2]}) ${words[3]}`,
    `${words[0]} (25) ${words[3]} ABC (def) xyz ${words[4]}`,
    `${words[0]} (${words[1]} ABC (def) ${words[2]}) ${words[3]}`,
    `${words[0]} ABC (def) ${words[4]}`,
    `[${words[0]}] {ABC} «${words[1]}» ${words[2]}`,
    // the other half of the pair is on another line
    `${words[0]} (${words[1]} ${words[2]}`,
    `${words[0]} ${words[1]}) ${words[2]} ${words[3]}`,
    `${words[0]} ABC) ${words[2]} ${words[3]}`,
    // more Latin words than others: PDFium reads such a line from the left
    `${words[0]} ABC DEF GHI) ${words[2]}`,
  ]

  for (const [name, words] of Object.entries({ Arabic: ARABIC, Hebrew: HEBREW })) {
    it(`gives ${name} lines back as typed, whatever they hold`, async () => {
      const lines = sentences(words)
      expect((await read(lines.map((text) => shown(text)))).map(textOf)).toEqual(lines)
    })

    it(`gives ${name} lines back when the PDF maps brackets as typed`, async () => {
      const lines = sentences(words)
      expect((await read(lines.map(shownAsTyped))).map(textOf)).toEqual(lines)
    })
  }

  it('keeps a bracket after a Latin word out of the Latin run', async () => {
    const [line] = await read([shown('חברת (Microsoft) בעיר הזאת')])
    expect(line!.spans.map((s) => `${s.dir} ${s.text}`)).toEqual([
      'rtl חברת (',
      'ltr Microsoft',
      'rtl ) בעיר הזאת',
    ])
  })

  it('reads left-to-right lines with a right-to-left word like before', async () => {
    const lines = ['The word םולש means peace', 'Plain line with 3.1% and (brackets)']
    expect((await read(lines, 'left')).map(textOf)).toEqual([
      'The word שלום means peace',
      'Plain line with 3.1% and (brackets)',
    ])
  })

  it('writes one right-to-left paragraph per line of the page', async () => {
    const pdfium = await loadPdfium()
    const lines = ['حوالي 3.1% من الماء عذب', 'يصعد الماء في ABC من البحار']
    const pdf = buildCjkPdf(
      pdfium,
      readFileSync(FONT!),
      lines.map((text, i) => ({ text: shown(text), x: 300, y: 700 - 60 * i })),
    )
    const { blocks } = await parseDocx((await convertPdfToDocx(pdf, { pdfium })).docx)
    const paragraphs = blocks.filter((b) => (b.runs ?? []).length > 0)
    expect(paragraphs.map((b) => b.runs!.map((run) => run.text).join(''))).toEqual(lines)
    expect(paragraphs.map((b) => b.format?.bidi)).toEqual([true, true])
  })
})
