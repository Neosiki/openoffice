/**
 * The two decks were put to the accessibility checker of PowerPoint for Windows; what is expected of
 * them here is what it named (accessibility-order: the slides whose reading order it questioned).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { accessibilityFacts, getSections, openPptx, type OpenedPptx } from '@genoffice/pptx-engine'
import { buildRenderSlide } from '@genoffice/pptx-render'
import {
  checkDeck,
  contrastRatio,
  oddOrder,
  readableShade,
  type A11yRule,
} from '../src/renderer/a11y-rules'

const open = (name: string) => openPptx(readFileSync(join(__dirname, 'fixtures', name)))
const check = (opened: OpenedPptx) =>
  checkDeck(
    opened.deck.slides.map(accessibilityFacts),
    opened.deck.slides.map((slide) =>
      buildRenderSlide(slide, opened.deck.size, { fitWidthPx: 960 }),
    ),
    getSections(opened),
  )

describe('what PowerPoint finds in a deck', () => {
  let found: (rule: A11yRule) => string[]
  beforeAll(async () => {
    const issues = check(await open('accessibility-objects.pptx'))
    found = (rule) =>
      issues
        .filter((i) => i.rule === rule)
        .map((i) => (i.name ? `${i.slideIndex + 1}:${i.name}` : String(i.slideIndex + 1)))
  })

  it('objects that show something and are not described', () => {
    // not: text in a shape or a box, tables, what is decorative, what is inside of a group
    expect(found('altMissing')).toEqual([
      '1:그림없음',
      '1:그림빈글',
      '1:그림파일이름',
      '1:그림파일이름2',
      '1:도형글없음',
      '1:선',
      '1:빈글상자',
      '1:묶음없음',
      '1:글묶음',
      '1:차트없음',
    ])
  })

  it('tables without a header, but none for its merged cells', () => {
    expect(found('tableHeader')).toEqual(['2:표머리없음'])
  })

  it('slides without a title, with an empty one, or with that of an earlier one', () => {
    expect(found('titleMissing')).toEqual(['3', '4'])
    expect(found('titleDuplicate')).toEqual(['6:같은 제목'])
  })

  it('an odd reading order', async () => {
    expect(found('readingOrder')).toEqual(['7', '9'])
    const issues = check(await open('accessibility-order.pptx'))
    expect(issues.filter((i) => i.rule === 'readingOrder').map((i) => i.slideIndex + 1)).toEqual([
      2, 4, 10, 11,
    ])
  })
})

describe('contrast', () => {
  it('goes by the size of the text and by what is behind it', async () => {
    const issues = check(await open('accessibility-objects.pptx')).filter(
      (i) => i.rule === 'contrast',
    )
    // 4.5:1 for 14pt, 3:1 for 28pt, on white
    expect(issues.filter((i) => i.slideIndex === 6).map((i) => i.name)).toEqual([
      '작은959595',
      '큰959595',
      '작은8A8A8A',
      '작은777777',
      '도형노랑',
      '도형어둠',
      '흰글흰바탕',
    ])
    // text laid over a dark shape: the white can be read, the black cannot
    expect(issues.filter((i) => i.slideIndex === 7).map((i) => i.name)).toEqual(['얹은검은글'])
  })

  it('offers a shade of the same colour that can be read', () => {
    const white = [255, 255, 255] as [number, number, number]
    const grey = readableShade([0x95, 0x95, 0x95], white, 4.5)
    const rgb = [1, 3, 5].map((i) => parseInt(grey.slice(i, i + 2), 16)) as typeof white
    expect(contrastRatio(rgb, white)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(rgb, white)).toBeLessThan(6)
    expect(readableShade([0x1f, 0x38, 0x64], [0, 0, 0], 4.5)).not.toBe('#000000')
  })
})

describe('sections', () => {
  const page = { title: 'a', titleId: 'x', objects: [] }
  const section = (name: string, i: number) => ({ id: `{${i}}`, name, slideIndices: [i] })
  it('with the name a program gave them, or that of an earlier one', () => {
    const names = ['Default Section', '구역 3', '내 구역', '본론', '본론']
    const issues = checkDeck(
      names.map((_n, i) => ({ ...page, title: `t${i}` })),
      [],
      names.map(section),
      ['내 구역'],
    )
    expect(issues.map((i) => [i.rule, i.slideIndex])).toEqual([
      ['sectionName', 0],
      ['sectionName', 1],
      ['sectionName', 2],
      ['sectionDuplicate', 4],
    ])
  })
})

describe('oddOrder', () => {
  const box = (x: number, y: number) => ({ x, y, w: 5, h: 2 })
  it('lets rows and columns be, and two that are one above the other', () => {
    expect(oddOrder([box(0, 0), box(10, 0), box(0, 5), box(10, 5)])).toBe(false)
    expect(oddOrder([box(0, 0), box(0, 5), box(10, 0), box(10, 5)])).toBe(false)
    expect(oddOrder([box(0, 5), box(0, 0)])).toBe(false)
    expect(oddOrder([box(0, 10), box(0, 0), box(0, 5)])).toBe(true)
    expect(oddOrder([box(0, 5), { ...box(0, 0), title: true }])).toBe(true)
  })
})
