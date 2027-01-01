// @vitest-environment node
import {
  INFOGRAPHIC_KINDS,
  INFOGRAPHIC_PHRASE_LANGS,
  INFOGRAPHIC_PHRASES,
  type InfographicKind,
  type InfographicPhraseLang,
  type InfographicRequest,
  type InfographicRow,
} from '@genoffice/pipelines/infographics'
import { describe, expect, it } from 'vitest'
import {
  placeSlideInfographic,
  type InfographicElementBody,
  type SlideBox,
  type SlideInfographicDeck,
  type SlideInfographicResult,
} from '../src/renderer/ai/infographics'
import { dataLabelFormatFor } from '../src/renderer/ai/infographics/chart'
import { contrastRatio } from '../src/renderer/ai/infographics/color'
import { estimateSlideTextWidth } from '../src/renderer/ai/infographics/text'
import { GROUP_NAME_LANGS } from '../src/renderer/ai/infographics/names'

const EMU_PER_PT = 12700

function row(partial: Partial<InfographicRow>): InfographicRow {
  return { label: '', text: '', value: null, unit: '', period: '', evidence: '', ...partial }
}

function req(
  kind: InfographicKind,
  rows: InfographicRow[],
  title = '시험 제목',
  sample = false,
): InfographicRequest {
  return { kind, title, sample, rows }
}

const FIXTURES: Record<InfographicKind, InfographicRequest> = {
  kpi: req('kpi', [
    row({ label: '매출', value: 1234, unit: '억 원', period: '2024년', text: '전년보다 늘었다' }),
    row({ label: '영업이익률', value: 56.5, unit: '%', period: '2024년' }),
    row({ label: '고객 수', value: 3200, unit: '명', period: '2024년' }),
  ]),
  steps: req('steps', [
    row({ label: '신청', text: '온라인으로 신청서를 낸다' }),
    row({ label: '심사', text: '서류를 검토한다' }),
    row({ label: '선정', text: '결과를 알린다' }),
  ]),
  compare: req('compare', [
    row({ label: 'A안', text: '비용: 낮음' }),
    row({ label: 'B안', text: '비용: 높음' }),
    row({ label: 'A안', text: '기간: 짧다', value: 3, unit: '개월' }),
    row({ label: 'B안', text: '기간: 길다', value: 6, unit: '개월' }),
  ]),
  timeline: req('timeline', [
    row({ period: '2019년', text: '사업 시작', label: '출범' }),
    row({ period: '2021년', text: '전국 확대' }),
    row({ period: '2024년', text: '해외 진출' }),
  ]),
  pyramid: req('pyramid', [
    row({ label: '자아실현' }),
    row({ label: '존중', text: '인정받고 싶은 마음' }),
    row({ label: '생리적 욕구' }),
  ]),
  cycle: req('cycle', [
    row({ label: '계획' }),
    row({ label: '실행' }),
    row({ label: '점검' }),
    row({ label: '개선' }),
  ]),
  radial: req('radial', [
    row({ label: '학생 중심', text: '모든 활동의 중심' }),
    row({ label: '교사' }),
    row({ label: '학부모' }),
    row({ label: '지역사회' }),
    row({ label: '교육청' }),
  ]),
  matrix: req('matrix', [
    row({ label: '쉬움', text: '어려움' }),
    row({ label: '덜 중요', text: '중요' }),
    row({ label: '먼저 할 일', text: '계획 세우기' }),
    row({ label: '나중에 할 일' }),
    row({ label: '맡길 일' }),
    row({ label: '버릴 일', text: '회의 줄이기' }),
  ]),
  bar: req('bar', [
    row({ label: '서울', value: 12, unit: '억 원', period: '2024년' }),
    row({ label: '부산', value: -3, unit: '억 원', period: '2024년' }),
    row({ label: '대구', value: 0, unit: '억 원', period: '2024년' }),
  ]),
  line: req('line', [
    row({ label: '방문자', period: '2021', value: 10, unit: '만 명' }),
    row({ label: '방문자', period: '2022', value: 12, unit: '만 명' }),
    row({ label: '방문자', period: '2023', value: 14, unit: '만 명' }),
    row({ label: '방문자', period: '2024', value: 18, unit: '만 명' }),
  ]),
  donut: req('donut', [
    row({ label: '서울', value: 30, unit: '명', period: '2024년' }),
    row({ label: '부산', value: 90, unit: '명', period: '2024년' }),
  ]),
  target: req('target', [
    row({ label: '목표', value: 100, unit: '억 원', period: '2024년' }),
    row({ label: '실적', value: 104, unit: '억 원', period: '2024년' }),
  ]),
}

/** The texts every kind must show, as the formatter writes them. */
const EXPECTED_TEXT: Record<InfographicKind, string[]> = {
  kpi: [
    '1,234억 원',
    '56.5%',
    '3,200명',
    '매출',
    '영업이익률',
    '고객 수',
    '2024년',
    '전년보다 늘었다',
  ],
  steps: ['신청', '심사', '선정', '온라인으로 신청서를 낸다', '서류를 검토한다', '결과를 알린다'],
  compare: ['A안', 'B안', '비용', '낮음', '높음', '기간', '3개월', '6개월', '짧다', '길다'],
  timeline: ['2019년', '2021년', '2024년', '사업 시작', '출범', '전국 확대', '해외 진출'],
  pyramid: [
    '자아실현',
    '존중',
    '인정받고 싶은 마음',
    '생리적 욕구',
    INFOGRAPHIC_PHRASES.ko.pyramidNote,
  ],
  cycle: ['계획', '실행', '점검', '개선', INFOGRAPHIC_PHRASES.ko.cycleBack],
  radial: ['학생 중심', '모든 활동의 중심', '교사', '학부모', '지역사회', '교육청'],
  matrix: [
    '쉬움',
    '어려움',
    '덜 중요',
    '중요',
    '먼저 할 일',
    '계획 세우기',
    '나중에 할 일',
    '맡길 일',
    '버릴 일',
    '회의 줄이기',
  ],
  bar: ['서울', '부산', '대구', '2024년', '억 원'],
  line: ['2021', '2022', '2023', '2024', '방문자', '만 명'],
  donut: ['서울: 30명 (25%)', '부산: 90명 (75%)', '합계: 120명', '2024년'],
  target: [
    '목표: 100억 원 (2024년)',
    '실적: 104억 원 (2024년)',
    '달성률: 104%',
    '목표 초과: +4억 원',
  ],
}

const BOX: SlideBox = { x: 60, y: 110, w: 1160, h: 570 }

function deck(over: Partial<SlideInfographicDeck> = {}): SlideInfographicDeck {
  return {
    palette: ['#1F4E79', '#C55A11', '#548235', '#7030A0'],
    titleFont: 'Pretendard',
    bodyFont: 'Pretendard',
    lang: 'ko',
    emuPerPx: 9525,
    ...over,
  }
}

function place(
  request: InfographicRequest,
  over: Partial<SlideInfographicDeck> = {},
  box: SlideBox = BOX,
  sources: string[] = ['통계청 보고서'],
): SlideInfographicResult {
  return placeSlideInfographic({ verified: { request, sources }, box, deck: deck(over) })
}

function elementsOf(result: SlideInfographicResult): InfographicElementBody[] {
  if (!result.ok) throw new Error(`expected a placement, got: ${result.reason}`)
  if (result.type === 'group') return result.elements
  return result.caption ? [result.caption] : []
}

function paragraphText(element: InfographicElementBody): string[] {
  return (element.paragraphs ?? []).map((p) => p.runs.map((run) => run.text).join(''))
}

function allText(result: SlideInfographicResult): string {
  if (!result.ok) return ''
  const parts = elementsOf(result).flatMap(paragraphText)
  if (result.type === 'chart') {
    const { chart, chartStyle } = result
    parts.push(chart.title, ...chart.categories, ...chart.series.map((s) => s.name))
    if (chartStyle.valAxisTitle) parts.push(chartStyle.valAxisTitle)
    if (chartStyle.catAxisTitle) parts.push(chartStyle.catAxisTitle)
  }
  return parts.join('\n')
}

function boxEmu(box: SlideBox, emuPerPx: number) {
  return {
    x: box.x * emuPerPx,
    y: box.y * emuPerPx,
    r: (box.x + box.w) * emuPerPx,
    b: (box.y + box.h) * emuPerPx,
  }
}

function expectInside(result: SlideInfographicResult, box: SlideBox, emuPerPx = 9525): void {
  const limit = boxEmu(box, emuPerPx)
  const rects = elementsOf(result).map((e) => e.offset)
  if (result.ok && result.type === 'chart') rects.push(result.chart.offset)
  for (const o of rects) {
    expect(o.x).toBeGreaterThanOrEqual(limit.x - 2)
    expect(o.y).toBeGreaterThanOrEqual(limit.y - 2)
    expect(o.x + o.cx).toBeLessThanOrEqual(limit.r + 2)
    expect(o.y + o.cy).toBeLessThanOrEqual(limit.b + 2)
  }
}

function overlaps(a: InfographicElementBody['offset'], b: InfographicElementBody['offset']) {
  const w = Math.min(a.x + a.cx, b.x + b.cx) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.cy, b.y + b.cy) - Math.max(a.y, b.y)
  return w > 2 && h > 2
}

function expectNoTextOverlap(result: SlideInfographicResult): void {
  const texts = elementsOf(result).filter((e) => e.paragraphs?.length)
  for (let i = 0; i < texts.length; i++)
    for (let j = i + 1; j < texts.length; j++)
      expect(
        overlaps(texts[i]!.offset, texts[j]!.offset),
        `${paragraphText(texts[i]!)[0]} / ${paragraphText(texts[j]!)[0]}`,
      ).toBe(false)
  if (result.ok && result.type === 'chart' && result.caption)
    expect(overlaps(result.chart.offset, result.caption.offset)).toBe(false)
}

function fontSizes(result: SlideInfographicResult): number[] {
  return elementsOf(result).flatMap((e) =>
    (e.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.fontSize)),
  )
}

const GROUP_KINDS = INFOGRAPHIC_KINDS.filter((k) => !['bar', 'line', 'donut'].includes(k))
const CHART_KINDS = ['bar', 'line', 'donut'] as const

describe('placeSlideInfographic: every kind', () => {
  it.each(GROUP_KINDS)('%s becomes a named group of shapes', (kind) => {
    const result = place(FIXTURES[kind])
    expect(result.ok).toBe(true)
    if (!result.ok || result.type !== 'group') throw new Error('expected a group')
    expect(result.groupName.startsWith('인포그래픽 - ')).toBe(true)
    expect(result.elements.length).toBeGreaterThan(1)
    for (const element of result.elements) {
      expect(element).not.toHaveProperty('op')
      expect(typeof element.kind).toBe('string')
      expect(Object.keys(element.offset).sort()).toEqual(['cx', 'cy', 'x', 'y'])
    }
  })

  it.each(CHART_KINDS)('%s becomes a chart with a caption under it', (kind) => {
    const result = place(FIXTURES[kind])
    if (!result.ok || result.type !== 'chart') throw new Error('expected a chart')
    expect(result.chart.kind).toBe(kind === 'donut' ? 'doughnut' : kind)
    expect(result.chart.title).toBe('시험 제목')
    expect(result.chart.series).toHaveLength(1)
    expect(result.caption).not.toBeNull()
    const caption = result.caption!.offset
    expect(caption.y).toBeGreaterThanOrEqual(result.chart.offset.y + result.chart.offset.cy)
    expect(paragraphText(result.caption!).join('\n')).toContain('출처: 통계청 보고서')
  })

  it.each(INFOGRAPHIC_KINDS)(
    '%s shows every label, value, unit, period and source verbatim',
    (kind) => {
      const result = place(FIXTURES[kind])
      const text = allText(result)
      for (const expected of EXPECTED_TEXT[kind]) expect(text).toContain(expected)
      expect(text).toContain('통계청 보고서')
      if (result.ok && result.type === 'group') expect(text).toContain('시험 제목')
    },
  )

  it.each(INFOGRAPHIC_KINDS)('%s sets no text below 14pt and stays inside the box', (kind) => {
    const result = place(FIXTURES[kind])
    const sizes = fontSizes(result)
    expect(sizes.length).toBeGreaterThan(0)
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(14)
    expectInside(result, BOX)
  })

  it.each(INFOGRAPHIC_KINDS)('%s has no overlapping text', (kind) => {
    expectNoTextOverlap(place(FIXTURES[kind]))
  })

  it.each(GROUP_KINDS)('%s keeps text readable on its fills', (kind) => {
    for (const palette of [
      ['#0B1F3A', '#3A0B1F'],
      ['#FFE066', '#B2F2BB'],
    ]) {
      const result = place(FIXTURES[kind], { palette })
      for (const element of elementsOf(result))
        for (const p of element.paragraphs ?? [])
          for (const run of p.runs)
            expect(contrastRatio(run.color, element.fill ?? '#FFFFFF')).toBeGreaterThanOrEqual(4.5)
    }
  })

  it.each(GROUP_KINDS)('%s draws no thin stripes and no emoji', (kind) => {
    const result = place(FIXTURES[kind])
    for (const element of elementsOf(result)) {
      if (element.kind === 'rect' || element.kind === 'roundRect')
        expect(Math.min(element.offset.cx, element.offset.cy)).toBeGreaterThanOrEqual(
          8 * EMU_PER_PT,
        )
    }
    expect(/\p{Extended_Pictographic}/u.test(allText(result))).toBe(false)
  })
})

describe('dataLabelFormatFor', () => {
  it('separates thousands and keeps the decimals the values have, at most three', () => {
    expect(dataLabelFormatFor([18200, 9400])).toBe('#,##0')
    expect(dataLabelFormatFor([1.5, 2, null])).toBe('#,##0.0')
    expect(dataLabelFormatFor([0.125, 3.25])).toBe('#,##0.000')
    expect(dataLabelFormatFor([0.12345])).toBe('#,##0.000')
    expect(dataLabelFormatFor([])).toBe('#,##0')
  })

  it('goes into the style of every chart kind', () => {
    for (const kind of ['bar', 'line', 'donut'] as const) {
      const result = place(FIXTURES[kind])
      if (!result.ok || result.type !== 'chart') throw new Error('expected a chart')
      expect(result.chartStyle.dataLabelFormat).toMatch(/^#,##0/)
    }
  })
})

describe('placeSlideInfographic: content rules', () => {
  it('keeps negative and zero bars', () => {
    const result = place(FIXTURES.bar)
    if (!result.ok || result.type !== 'chart') throw new Error('expected a chart')
    expect(result.chart.categories).toEqual(['서울', '부산', '대구'])
    expect(result.chart.series[0]!.values).toEqual([12, -3, 0])
    expect(result.chartStyle.valAxisTitle).toBe('억 원')
    expect(result.chartStyle.catAxisTitle).toBe('2024년')
    expect(result.chartStyle.dataLabels).toBe(true)
  })

  it('writes both heads of a comparison in one color that reads on both', () => {
    const heads = (palette: string[]) => {
      const result = placeSlideInfographic({
        verified: { request: FIXTURES.compare, sources: [] },
        box: BOX,
        deck: deck({ palette }),
      })
      if (!result.ok || result.type !== 'group') throw new Error('expected a group')
      return result.elements
        .filter((e) => e.kind === 'roundRect' && palette.includes(e.fill ?? ''))
        .map((e) => ({ fill: e.fill!, ink: e.paragraphs![0]!.runs[0]!.color! }))
    }
    // white reads better on the red, black on the blue
    const [blue, red] = heads(['#4F81BD', '#C0504D'])
    expect(blue!.ink).toBe(red!.ink)
    for (const head of [blue!, red!])
      expect(contrastRatio(head.ink, head.fill)).toBeGreaterThanOrEqual(3)
    // nothing reads on both of these: each keeps its own
    const [navy, yellow] = heads(['#0B1F3A', '#FFD500'])
    expect(navy!.ink).not.toBe(yellow!.ink)
    for (const head of [navy!, yellow!])
      expect(contrastRatio(head.ink, head.fill)).toBeGreaterThanOrEqual(3)
  })

  it('draws no gridlines: every value is written on the chart', () => {
    for (const kind of ['bar', 'line'] as const) {
      const result = place(FIXTURES[kind])
      if (!result.ok || result.type !== 'chart') throw new Error('expected a chart')
      expect(result.chartStyle).not.toHaveProperty('gridlines')
      expect(result.chartStyle.dataLabels).toBe(true)
    }
  })

  it('draws a line with a missing time as a gap, never as 0', () => {
    const rows = FIXTURES.line.rows.map((r) =>
      r.period === '2022' ? { ...r, value: null, unit: '' } : r,
    )
    const result = place({ ...FIXTURES.line, rows })
    if (!result.ok || result.type !== 'chart') throw new Error('expected a chart')
    const at = rows.findIndex((r) => r.period === '2022')
    expect(result.chart.categories).toHaveLength(rows.length)
    expect(result.chart.series[0]!.values).toEqual(rows.map((r) => r.value))
    expect(result.chart.series[0]!.values[at]).toBeNull()
  })

  it('writes donut shares computed from the values', () => {
    const result = place(FIXTURES.donut)
    if (!result.ok || result.type !== 'chart') throw new Error('expected a chart')
    expect(result.chart.series[0]!.values).toEqual([30, 90])
    const caption = paragraphText(result.caption!).join('\n')
    expect(caption).toContain('서울: 30명 (25%) · 부산: 90명 (75%)')
    expect(caption).toContain(INFOGRAPHIC_PHRASES.ko.shareNote)
    expect(result.chartStyle.pointColors?.[0]).toEqual({ 0: '#1F4E79', 1: '#C55A11' })
    expect(result.chart.colorScheme).toBeUndefined()
  })

  it('does not repeat shares for a donut already in percent', () => {
    const result = place(
      req('donut', [
        row({ label: '찬성', value: 62.5, unit: '%' }),
        row({ label: '반대', value: 37.5, unit: '%' }),
      ]),
    )
    const text = allText(result)
    expect(text).toContain('찬성: 62.5% · 반대: 37.5%')
    expect(text).not.toContain(INFOGRAPHIC_PHRASES.ko.shareNote)
  })

  it('shows the part above the target', () => {
    const result = place(FIXTURES.target)
    if (!result.ok || result.type !== 'group') throw new Error('expected a group')
    const text = allText(result)
    expect(text).toContain('목표 초과: +4억 원')
    // the excess bar starts at the target marker, in the second palette color
    const marker = result.elements.find((e) => e.kind === 'line' && e.offset.cx === 0)!
    const excess = result.elements.find(
      (e) => e.kind === 'rect' && e.fill === '#C55A11' && e.offset.x === marker.offset.x,
    )
    expect(excess).toBeDefined()
    expect(excess!.offset.cx).toBeGreaterThan(0)
  })

  it('shows the part still missing when the target is not reached', () => {
    const text = allText(
      place(
        req('target', [
          row({ label: '목표', value: 80, unit: '건' }),
          row({ label: '실적', value: 60, unit: '건' }),
        ]),
      ),
    )
    expect(text).toContain('목표까지 남음: 20건')
    expect(text).toContain('달성률: 75%')
  })

  it('cycles a custom palette over the items', () => {
    const result = place(FIXTURES.kpi, { palette: ['#112233', '#445566'] })
    const cards = elementsOf(result).filter((e) => e.kind === 'roundRect')
    expect(cards.map((c) => c.stroke?.color)).toEqual(['#112233', '#445566', '#112233'])
  })

  it('uses the deck fonts', () => {
    const result = place(FIXTURES.steps, { titleFont: 'Title Face', bodyFont: 'Body Face' })
    const [title, ...rest] = elementsOf(result).filter((e) => e.paragraphs?.length)
    expect(title!.paragraphs![0]!.runs[0]!.fontFamily).toBe('Title Face')
    for (const element of rest)
      for (const p of element.paragraphs!)
        for (const r of p.runs) expect(r.fontFamily).toBe('Body Face')
  })

  it('marks example data in the group and at the end of a chart title', () => {
    const steps = place({ ...FIXTURES.steps, sample: true }, {}, BOX, [])
    expect(allText(steps)).toContain(INFOGRAPHIC_PHRASES.ko.sample)
    const bar = place({ ...FIXTURES.bar, sample: true }, {}, BOX, [])
    if (!bar.ok || bar.type !== 'chart') throw new Error('expected a chart')
    expect(bar.chart.title).toBe(`시험 제목 (${INFOGRAPHIC_PHRASES.ko.sample})`)
    expect(bar.caption).toBeNull()
  })

  it('wraps long Korean and English labels instead of cutting them', () => {
    const longKo =
      '학생들이 스스로 질문을 만들고 자료를 찾아 서로 설명하는 탐구 활동을 이어 가는 단계'
    const longEn =
      'Students write their own questions, look for material and explain their findings to each other'
    for (const label of [longKo, longEn]) {
      const box = { x: 40, y: 40, w: 520, h: 600 }
      const result = place(
        req('steps', [row({ label }), row({ label: '정리' }), row({ label: 'Review' })]),
        {},
        box,
      )
      expect(result.ok).toBe(true)
      const card = elementsOf(result).find((e) => paragraphText(e).some((t) => t.includes(label)))!
      expect(paragraphText(card)[0]).toBe(`1. ${label}`)
      const size = card.paragraphs![0]!.runs[0]!.fontSize
      // at least two lines tall
      expect(card.offset.cy).toBeGreaterThan(2 * size * EMU_PER_PT)
      expectInside(result, box)
      expectNoTextOverlap(result)
    }
  })

  it('never breaks a number or its unit over two lines: it steps down a size instead', () => {
    // two headline numbers beside the text of a page: the cards are narrow
    const box = { x: 640, y: 150, w: 560, h: 500 }
    const result = place(
      req('kpi', [
        row({ label: '연간 방문자', value: 128400, unit: '명' }),
        row({ label: '신규 회원', value: 3250, unit: '명' }),
      ]),
      {},
      box,
    )
    expect(result.ok).toBe(true)
    for (const element of elementsOf(result)) {
      const insetPt = (element.bodyPr?.insetsEmu.l ?? 0) / EMU_PER_PT
      const widthPt = element.offset.cx / EMU_PER_PT - 2 * insetPt
      for (const para of element.paragraphs ?? [])
        for (const run of para.runs)
          for (const word of run.text.split(/\s+/).filter((w) => /\d/.test(w)))
            expect(
              estimateSlideTextWidth(word, run.fontSize, '', run.bold),
              `"${word}" at ${run.fontSize}pt in ${Math.round(widthPt)}pt`,
            ).toBeLessThanOrEqual(widthPt)
    }
    expectInside(result, box)
  })

  it('refuses a number too wide for its column at 14pt rather than breaking it', () => {
    const result = place(
      req('kpi', [row({ label: '예산', value: 123456789012, unit: '원' })]),
      {},
      { x: 0, y: 0, w: 120, h: 400 },
    )
    expect(result.ok).toBe(false)
  })

  it('refuses content that does not fit at 14pt and says how much room it needs', () => {
    const rows = Array.from({ length: 40 }, (_, i) =>
      row({ label: `지표 ${i + 1}`, value: i + 1, unit: '건', text: '설명이 붙은 지표' }),
    )
    const box = { x: 0, y: 0, w: 600, h: 300 }
    const result = place(req('kpi', rows), {}, box)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reason).toContain('14pt')
    expect(result.needed!.h).toBeGreaterThan(box.h)
    expect(result.rowsToCut).toBeGreaterThan(0)
    expect(result.rowsToCut).toBeLessThan(40)
    // cutting that many rows makes it fit
    const fewer = place(req('kpi', rows.slice(0, 40 - result.rowsToCut!)), {}, box)
    expect(fewer.ok).toBe(true)
    expect(Math.min(...fontSizes(fewer))).toBeGreaterThanOrEqual(14)
  })

  it('steps down to 14pt before refusing', () => {
    const rows = Array.from({ length: 8 }, (_, i) => row({ label: `단계 ${i + 1}` }))
    const result = place(req('steps', rows), {}, { x: 0, y: 0, w: 900, h: 260 })
    expect(result.ok).toBe(true)
    expect(Math.min(...fontSizes(result))).toBeGreaterThanOrEqual(14)
  })

  it('refuses a chart in a box too small for it', () => {
    const result = place(FIXTURES.donut, {}, { x: 0, y: 0, w: 300, h: 90 })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.needed!.h).toBeGreaterThan(90)
  })

  it('reports no row count when removing rows cannot help', () => {
    const result = place(FIXTURES.matrix, {}, { x: 0, y: 0, w: 900, h: 120 })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.rowsToCut).toBeNull()
  })

  it('refuses a request that is not valid', () => {
    const result = place(req('target', [row({ label: '목표', value: 100 })]))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.needed).toBeNull()
  })
})

describe('placeSlideInfographic: deck language', () => {
  const cases: Array<[InfographicPhraseLang, string]> = [
    ['ko', '인포그래픽 - 단계'],
    ['en', 'Infographic - Steps'],
    ['ar', 'رسم معلوماتي - خطوات'],
  ]
  it.each(cases)('%s picks its phrases and group name', (lang, groupName) => {
    const result = place({ ...FIXTURES.steps, sample: true }, { lang })
    if (!result.ok || result.type !== 'group') throw new Error('expected a group')
    expect(result.groupName).toBe(groupName)
    const text = allText(result)
    expect(text).toContain(INFOGRAPHIC_PHRASES[lang].sample)
    expect(text).toContain(`${INFOGRAPHIC_PHRASES[lang].source}: 통계청 보고서`)
    for (const other of cases.filter(([l]) => l !== lang))
      expect(text).not.toContain(INFOGRAPHIC_PHRASES[other[0]].sample)
    const paragraphs = result.elements.flatMap((e) => e.paragraphs ?? [])
    if (lang === 'ar') {
      expect(paragraphs.every((p) => p.rtl === true)).toBe(true)
      expect(paragraphs.some((p) => p.align === 'right')).toBe(true)
    } else expect(paragraphs.some((p) => p.rtl)).toBe(false)
  })

  it('names groups in all 22 languages', () => {
    expect([...GROUP_NAME_LANGS].sort()).toEqual([...INFOGRAPHIC_PHRASE_LANGS].sort())
  })
})

describe('placeSlideInfographic: page size', () => {
  it('keeps the same physical layout on a canvas of another scale', () => {
    // A4 landscape drawn 1280px wide: 7739.0625 EMU per px instead of 9525.
    const a4 = 9906000 / 1280
    const scale = 9525 / a4
    const box = { x: 60 * scale, y: 110 * scale, w: 1160 * scale, h: 570 * scale }
    for (const kind of INFOGRAPHIC_KINDS) {
      const standard = place(FIXTURES[kind])
      const other = place(FIXTURES[kind], { emuPerPx: a4 }, box)
      expect(other.ok, kind).toBe(true)
      expectInside(other, box, a4)
      expect(fontSizes(other)).toEqual(fontSizes(standard))
      const a = elementsOf(standard).map((e) => e.offset)
      const b = elementsOf(other).map((e) => e.offset)
      expect(b).toHaveLength(a.length)
      b.forEach((offset, i) => {
        for (const key of ['x', 'y', 'cx', 'cy'] as const)
          expect(Math.abs(offset[key] - a[i]![key])).toBeLessThanOrEqual(2)
      })
    }
  })

  it('lays out in a narrow 4:3 box', () => {
    const box = { x: 48, y: 96, w: 864, h: 600 }
    for (const kind of INFOGRAPHIC_KINDS) {
      const result = place(FIXTURES[kind], { emuPerPx: 9144000 / 960 }, box)
      expect(result.ok, kind).toBe(true)
      expectInside(result, box, 9144000 / 960)
      expectNoTextOverlap(result)
    }
  })
})

// A dark template whose palette starts with its own background color (seen with
// the "Grove" template on a real Antigravity run, 2026-12-17): the deck text is
// light, the tints of the palette are light, and palette[0] is the background.
describe('placeSlideInfographic: dark deck', () => {
  const DARK = {
    background: '#192B1B',
    textColor: '#D4CFBF',
    palette: ['#192B1B', '#1E3221', '#E8E4D6', '#DEDAD0'],
  }

  it.each(GROUP_KINDS)('%s keeps text readable on its fills and on the background', (kind) => {
    const result = place(FIXTURES[kind], DARK)
    for (const element of elementsOf(result))
      for (const p of element.paragraphs ?? [])
        for (const run of p.runs)
          expect(
            contrastRatio(run.color, element.fill ?? DARK.background),
            `${run.text} ${run.color} on ${element.fill ?? DARK.background}`,
          ).toBeGreaterThanOrEqual(4.5)
  })

  it.each(['bar', 'line'] as const)(
    '%s draws its series in a color that shows on the background',
    (kind) => {
      const result = place(FIXTURES[kind], DARK)
      if (!result.ok || result.type !== 'chart') throw new Error('expected a chart')
      expect(contrastRatio(result.chart.colorScheme![0]!, DARK.background)).toBeGreaterThanOrEqual(
        3,
      )
    },
  )

  it.each(['bar', 'line', 'donut'] as const)(
    '%s writes its chart text in a color that reads on the background',
    (kind) => {
      const result = place(FIXTURES[kind], DARK)
      if (!result.ok || result.type !== 'chart') throw new Error('expected a chart')
      expect(contrastRatio(result.chartStyle.textColor!, DARK.background)).toBeGreaterThanOrEqual(
        4.5,
      )
    },
  )

  it('keeps the palette order on a light deck', () => {
    const result = place(FIXTURES.kpi, { palette: ['#112233', '#445566'] })
    const cards = elementsOf(result).filter((e) => e.kind === 'roundRect')
    expect(cards.map((c) => c.stroke?.color)).toEqual(['#112233', '#445566', '#112233'])
  })
})

describe('placeSlideInfographic: dark deck ink', () => {
  it('writes on a light card in the dark background color, not in black', () => {
    const result = place(FIXTURES.kpi, {
      background: '#192B1B',
      textColor: '#D4CFBF',
      palette: ['#192B1B', '#1E3221', '#E8E4D6', '#DEDAD0'],
    })
    const colors = elementsOf(result)
      .filter((e) => e.fill && contrastRatio(e.fill, '#FFFFFF') < 1.5)
      .flatMap((e) => (e.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.color)))
    expect(colors.length).toBeGreaterThan(0)
    expect(colors).not.toContain('#000000')
    expect(colors).not.toContain('#FFFFFF')
  })
})
