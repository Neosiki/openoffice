/**
 * Pages that are read across and have Korean labels written from top to bottom, and a wide table
 * whose lines all run down the page because it is stored on its side. None is vertical writing.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { degrees, PDFDocument, type PDFFont, type PDFPage } from 'pdf-lib'
import { loadFace, pdfLibFontkit } from '../../src/renderer/editors/sheets/pdf/fonts'

async function koreanFont(doc: PDFDocument): Promise<PDFFont> {
  doc.registerFontkit(pdfLibFontkit as unknown as Parameters<PDFDocument['registerFontkit']>[0])
  const file = '../../src/renderer/assets/fonts/GenOfficeSansKR-Regular-subset.woff2'
  const face = loadFace(
    { id: 'korean', families: ['korean'], bold: false, url: '' },
    new Uint8Array(readFileSync(resolve(__dirname, file))),
  )
  return doc.embedFont(face.bytes, { subset: true })
}

async function pageWith(
  size: [number, number],
  fill: (page: PDFPage, font: PDFFont) => void,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await koreanFont(doc)
  fill(doc.addPage(size), font)
  return doc.save()
}

const writeDown = (page: PDFPage, font: PDFFont, text: string, x: number, top: number) =>
  [...text].forEach((letter, i) => page.drawText(letter, { x, y: top - i * 13, size: 12, font }))

const TOP = 704
/** `span`: rows that a cell of the first column stands beside */
function rule(page: PDFPage, widths: number[], heights: number[], span = 1): void {
  const line = (x0: number, y0: number, x1: number, y1: number) =>
    page.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, thickness: 0.6 })
  const upTo = (sizes: number[], n: number) => sizes.slice(0, n).reduce((sum, v) => sum + v, 0)
  const right = 50 + upTo(widths, widths.length)
  const bottom = TOP - upTo(heights, heights.length)
  for (let c = 0; c <= widths.length; c++) {
    line(50 + upTo(widths, c), TOP, 50 + upTo(widths, c), bottom)
  }
  for (let r = 0; r <= heights.length; r++) {
    const y = TOP - upTo(heights, r)
    line(r % span === 0 ? 50 : 50 + widths[0]!, y, right, y)
  }
}

/** Four rows of four figures for each region; the names of the regions are written down. 80 figures. */
export const statisticsPdf = () =>
  pageWith([612, 792], (page, font) => {
    const regions = ['수도권의지역', '충청권의지역', '호남권의지역', '영남권의지역', '강원과제주']
    regions.forEach((name, g) => writeDown(page, font, name, 60, 690 - g * 88))
    for (let r = 0; r < 20; r++) {
      for (let c = 0; c < 4; c++) {
        const figure = `${1000 + r * 37 + c * 211}`
        page.drawText(figure, { x: 100 + c * 90, y: 686 - r * 22, size: 12, font })
      }
    }
    rule(page, [40, 90, 90, 90, 90], Array<number>(20).fill(22), 4)
  })

/** The marks of twenty pupils under subjects whose names are written down. 160 figures. */
export const marksPdf = () =>
  pageWith([612, 792], (page, font) => {
    const subjects = '국어과목 수학과목 영어과목 과학과목 사회과목 음악과목 미술과목'.split(' ')
    subjects.forEach((name, c) => writeDown(page, font, name, 104 + c * 50, 690))
    for (let r = 0; r < 20; r++) {
      page.drawText(`${r + 1}`, { x: 60, y: 626 - r * 20, size: 12, font })
      subjects.forEach((_name, c) => {
        const mark = `${60 + ((r * 7 + c * 3) % 40)}`
        page.drawText(mark, { x: 104 + c * 50, y: 626 - r * 20, size: 12, font })
      })
    }
    rule(page, [40, ...subjects.map(() => 50)], [64, ...Array<number>(20).fill(20)])
  })

/** A wide Korean table on its side: to read it, the page has to be turned. */
export const SIDEWAYS_ROWS = [
  ['지역의이름', '한해에내린비의양', '강으로흘러간물의양', '땅으로스며든물의양'],
  ['바다가까운마을', '아주많이내렸다', '절반쯤흘러갔다', '조금스며들었다'],
  ['산이높은마을', '조금내렸다', '거의흘러가지않았다', '많이스며들었다'],
]
export const sidewaysTablePdf = () =>
  pageWith([400, 700], (page, font) => {
    const line = (x0: number, y0: number, x1: number, y1: number) =>
      page.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, thickness: 0.6 })
    SIDEWAYS_ROWS.forEach((row, r) =>
      row.forEach((words, c) =>
        page.drawText(words, {
          x: 170 - r * 30,
          y: 640 - c * 150,
          size: 12,
          font,
          rotate: degrees(-90),
        }),
      ),
    )
    for (let r = 0; r <= 3; r++) line(100 + r * 30, 50, 100 + r * 30, 650)
    for (let c = 0; c <= 4; c++) line(100, 50 + c * 150, 190, 50 + c * 150)
  })
