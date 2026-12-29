/**
 * Pages of Chinese, Japanese or Korean written from top to bottom: the letters
 * stand upright, but there is no line across the page to read. They ship as a
 * picture (a notice in Excel) instead of as scraps.
 */
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { convertPdfToDocx, convertPdfToPptx, convertPdfToXlsx } from '../src'
import { extractPage, withPdfDocument } from '../src/extract'
import { isWrittenDown } from '../src/extract/written-down'
import { mkChar } from './helpers/chars'
import { loadPdfium } from './helpers/wasm'

type Placed = [text: string, x: number, y: number]

/** letters where they are told to stand as the page is shown, in a font the file only names */
function placedPdf(
  pages: Placed[][],
  font: 'japan' | 'korea' = 'japan',
  rotate: 0 | 90 = 0,
  /** thin black bars on every page: x, y, width, height */
  bars: number[][] = [],
): Uint8Array {
  const [cmap, ordering, base] =
    font === 'japan'
      ? ['UniJIS-UCS2-H', 'Japan1', 'HeiseiMin-W3']
      : ['UniKS-UCS2-H', 'Korea1', 'HYSMyeongJo-Medium']
  const hex = (text: string): string =>
    [...text].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    `<< /Type /Font /Subtype /Type0 /BaseFont /${base} /Encoding /${cmap} /DescendantFonts [4 0 R] >>`,
    `<< /Type /Font /Subtype /CIDFontType0 /BaseFont /${base} /CIDSystemInfo << /Registry (Adobe) /Ordering (${ordering}) /Supplement 1 >> /DW 1000 /FontDescriptor 5 0 R >>`,
    `<< /Type /FontDescriptor /FontName /${base} /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>`,
    ...pages.flatMap((placed, i) => {
      const content = placed
        .map(([text, x, y]) => {
          const matrix = rotate === 90 ? `0 1 -1 0 ${612 - y} ${x}` : `1 0 0 1 ${x} ${y}`
          return `BT /F1 12 Tf ${matrix} Tm <${hex(text)}> Tj ET`
        })
        .concat(bars.map((bar) => `${bar.join(' ')} re f`))
        .join('\n')
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Rotate ${rotate} /Resources << /Font << /F1 3 0 R >> >> /Contents ${7 + i * 2} 0 R >>`,
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      ]
    }),
  ]
  let body = '%PDF-1.4\n'
  const offsets = objects.map((object, i) => {
    const at = body.length
    body += `${i + 1} 0 obj\n${object}\nendobj\n`
    return at
  })
  const xref = offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')
  return new TextEncoder().encode(
    `${body}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${body.length}\n%%EOF\n`,
  )
}

const TEXT =
  '地球の表面の水は一か所にとどまらない海や川から空へ上り雲になって動きまた雨や雪となって降る'
const KOREAN = '강물은산에서시작해바다로간다그길에서마을을지나고논을적시고공장의기계를식힌다'

/** columns from the right, each letter under the one before */
const columns = (text: string, perColumn = 20): Placed[] =>
  [...text].map((c, i) => [c, 520 - Math.floor(i / perColumn) * 24, 720 - (i % perColumn) * 13])
const lines = (text: string, y = 720): Placed[] =>
  (text.match(/.{1,20}/gsu) ?? []).map((line, i) => [line, 72, y - i * 20])

const lettersOf = async (pdf: Uint8Array) => {
  const pdfium = await loadPdfium()
  return withPdfDocument(pdfium, pdf, (doc: number) => extractPage(pdfium, doc, 0))
}

describe('a page written from top to bottom', () => {
  const pdf = () => placedPdf([lines(TEXT), columns(TEXT)])

  it('is a picture in Word and PowerPoint, and only that page', async () => {
    const pdfium = await loadPdfium()
    const docx = await convertPdfToDocx(pdf(), { pdfium })
    expect(docx.pageResults).toMatchObject([
      { status: 'ok' },
      { status: 'degraded', reason: 'vertical-text' },
    ])
    const pptx = await convertPdfToPptx(pdf(), { pdfium })
    expect(pptx.pageResults[1]).toMatchObject({ status: 'degraded', reason: 'vertical-text' })
    const slide = await (
      await JSZip.loadAsync(pptx.pptx)
    )
      .file('ppt/slides/slide2.xml')!
      .async('string')
    expect(slide).toContain('<p:pic>')
    expect(slide).not.toContain('<a:t>')
  })

  it('leaves a notice on its sheet in Excel', async () => {
    const r = await convertPdfToXlsx(pdf(), { pdfium: await loadPdfium() })
    expect(r.pageResults[1]).toMatchObject({ status: 'degraded', reason: 'vertical-text' })
    const sheet = await (
      await JSZip.loadAsync(r.xlsx)
    )
      .file('xl/worksheets/sheet2.xml')!
      .async('string')
    expect(sheet).toContain('Page 2: degraded page (vertical-text)')
  })

  it('is recognized in Korean, and on a sheet that is stored turned', async () => {
    const korean = await lettersOf(placedPdf([columns(KOREAN)], 'korea'))
    expect(korean.degradedReason).toBe('vertical-text')
    const lower = columns(TEXT).map(([c, x, y]): Placed => [c, x, y - 180])
    const turned = await lettersOf(placedPdf([lower], 'japan', 90))
    expect([turned.widthPt, turned.heightPt]).toEqual([792, 612])
    expect(turned.degradedReason).toBe('vertical-text')
  })
})

describe('labels written down on a page that is read across', () => {
  const down = (text: string, x: number, top: number): Placed[] =>
    [...text].map((c, i) => [c, x, top - i * 13])
  const xmlOf = async (file: Uint8Array, part: string) =>
    (await JSZip.loadAsync(file)).file(part)!.async('string')
  /**
   * the rules of a table whose first column is 40 wide: the widths of the others, the heights of
   * its rows, and how many rows a cell of the first column stands beside
   */
  const rules = (widths: number[], heights: number[], span = 1): number[][] => {
    const top = 704
    const sum = (sizes: number[]) => sizes.reduce((all, size) => all + size, 0)
    const [wide, high] = [40 + sum(widths), sum(heights)]
    return [
      [50, top - high, 0.6, high],
      ...[...widths, 0].map((_, i) => [90 + sum(widths.slice(0, i)), top - high, 0.6, high]),
      ...[...heights, 0].map((_, i) => {
        const x = i % span === 0 ? 50 : 90
        return [x, top - sum(heights.slice(0, i)), 50 + wide - x, 0.6]
      }),
    ]
  }

  const REGIONS = ['수도권의지역', '충청권의지역', '호남권의지역', '영남권의지역', '강원과제주']
  /** figures for four years of each region, whose name alone is written down */
  const stats = () => {
    const figure = (r: number, c: number) => `${1000 + r * 37 + c * 211}`
    const placed = REGIONS.flatMap((name, g) => [
      ...down(name, 60, 690 - g * 88),
      ...[0, 1, 2, 3].flatMap((y) =>
        [0, 1, 2, 3].map((c): Placed => [
          figure(g * 4 + y, c),
          100 + c * 90,
          686 - g * 88 - y * 22,
        ]),
      ),
    ])
    const rows = Array.from({ length: 20 }, () => 22)
    return placedPdf([placed], 'korea', 0, rules([90, 90, 90, 90], rows, 4))
  }

  const SUBJECTS = [
    '국어과목',
    '수학과목',
    '영어과목',
    '과학과목',
    '사회과목',
    '음악과목',
    '미술과목',
  ]
  /** marks of twenty pupils under the names of the subjects, which are written down */
  const grades = () => {
    const placed = [
      ...SUBJECTS.flatMap((name, c) => down(name, 104 + c * 50, 690)),
      ...Array.from({ length: 20 }, (_, r) => [
        [`${r + 1}`, 60, 626 - r * 20] as Placed,
        ...SUBJECTS.map((_s, c): Placed => [
          `${60 + ((r * 7 + c * 3) % 40)}`,
          104 + c * 50,
          626 - r * 20,
        ]),
      ]).flat(),
    ]
    const rows = [64, ...Array.from({ length: 20 }, () => 20)]
    return placedPdf(
      [placed],
      'korea',
      0,
      rules(
        SUBJECTS.map(() => 50),
        rows,
      ),
    )
  }

  it.each([
    ['the regions of a table of figures', stats, 80],
    ['the subjects of a sheet of marks', grades, 160],
  ])('leave the table a table: %s', async (_name, pdf, figures) => {
    const pdfium = await loadPdfium()
    const docx = await convertPdfToDocx(pdf(), { pdfium })
    expect(docx.pageResults).toMatchObject([{ page: 1, status: 'ok' }])
    const body = await xmlOf(docx.docx, 'word/document.xml')
    expect(body).toContain('<w:tbl>')
    expect(body).not.toContain('<w:drawing>')
    const xlsx = await convertPdfToXlsx(pdf(), { pdfium })
    expect(xlsx.pageResults).toMatchObject([{ page: 1, status: 'ok' }])
    // cells that hold a number, not its letters
    const sheet = await xmlOf(xlsx.xlsx, 'xl/worksheets/sheet1.xml')
    expect(sheet.match(/<v>\d+<\/v>/g)).toHaveLength(figures)
  })

  it('leave an English page text when a poem beside it is written down', async () => {
    const prose = Array.from({ length: 24 }, (_, i): Placed => [
      'The water comes down here',
      72,
      720 - i * 24,
    ])
    const pdf = placedPdf([[...prose, ...columns(TEXT.slice(0, 30), 15)]])
    const docx = await convertPdfToDocx(pdf, { pdfium: await loadPdfium() })
    expect(docx.pageResults).toMatchObject([{ page: 1, status: 'ok' }])
    const body = await xmlOf(docx.docx, 'word/document.xml')
    expect(body.match(/here/g)).toHaveLength(24)
  })

  it('do not hide vertical writing that has a date and Latin words in it', async () => {
    const mixed = `${TEXT}2026年8月ABC${TEXT}CD12`
    const page = await lettersOf(placedPdf([columns(mixed)]))
    expect(page.degradedReason).toBe('vertical-text')
  })
})

describe('what only looks like it', () => {
  const rows = ['가나다라마바사', '아자차카타파하', '거너더러머버서', '어저처커터퍼허']
  const cases: [string, Placed[]][] = [
    ['ordinary lines', lines(KOREAN)],
    [
      'one letter in every cell of a table',
      rows.flatMap((row, r) => [...row].map((c, i): Placed => [c, 90 + i * 60, 700 - r * 24])),
    ],
    [
      'squared manuscript paper',
      [...KOREAN].map((c, i) => [c, 72 + (i % 12) * 26, 720 - Math.floor(i / 12) * 26]),
    ],
    [
      'a narrow head written down beside a table',
      [
        ...[...'신청인인적사항'].map((c, i): Placed => [c, 60, 700 - i * 14]),
        ...lines(KOREAN).map(([t, , y]): Placed => [t, 100, y - 20]),
      ],
    ],
    [
      'a few signs under each other and nothing else',
      [...'주의접근금지'].map((c, i) => [c, 300, 700 - i * 14]),
    ],
  ]
  it.each(cases)('stays text: %s', async (_name, placed) => {
    const page = await lettersOf(placedPdf([placed], 'korea'))
    expect(page.chars.filter((c) => !c.isGenerated).length).toBeGreaterThan(5)
    expect(page.degraded).toBe(false)
  })

  const letters = (place: (i: number) => [x: number, y: number]) =>
    [...KOREAN].map((c, i) => {
      const [x, y] = place(i)
      return mkChar(c, x, { y })
    })

  it('needs the letters one step apart, straight below each other', () => {
    expect(isWrittenDown(letters((i) => [300, 700 - i * 13]))).toBe(true)
    // set on a slope
    expect(isWrittenDown(letters((i) => [100 + i * 10, 700 - i * 13]))).toBe(false)
    // drawn three times on the same spot, as a poor man's bold
    expect(isWrittenDown(letters((i) => [72 + Math.floor(i / 3) * 10, 700]))).toBe(false)
    // one letter a line, lines far apart
    expect(isWrittenDown(letters((i) => [72, 3000 - i * 60]))).toBe(false)
  })
})
