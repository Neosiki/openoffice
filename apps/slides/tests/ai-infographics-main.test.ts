/**
 * The twelve infographics through the real main-process handlers: what the AI panel sends goes in,
 * the page renders, the saved file reads back, and one undo of the run's batch takes it all out.
 */
import { tmpdir } from 'node:os'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const handlers = new Map<string, (...args: never[]) => unknown>()

vi.mock('electron', () => ({
  app: {
    getPath: () => tmpdir(),
    getName: () => 'slides-test',
    getVersion: () => '0',
    whenReady: () => Promise.resolve(),
  },
  dialog: {},
  clipboard: { writeBuffer: () => {} },
  ipcMain: {
    handle: (channel: string, fn: (...args: never[]) => unknown) => handlers.set(channel, fn),
    on: () => {},
    removeHandler: () => {},
  },
  BrowserWindow: class {},
  webContents: { getAllWebContents: () => [], fromId: () => null },
  Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
  session: {
    defaultSession: { protocol: { handle: () => {} }, setDisplayMediaRequestHandler: () => {} },
  },
  nativeImage: {},
  shell: {},
  desktopCapturer: { getSources: async () => [] },
  WebContentsView: class {},
}))
vi.mock('../src/main/shaped-metrics', () => ({
  shapedMetricsReady: async () => {},
  refineComplexWidths: async () => {},
  complexScriptOf: () => null,
  initShapedMetrics: () => {},
  gtMeasure: (t: string) => ({ width: t.length * 8 }),
  gtVersion: () => 0,
  shapedFamily: () => null,
  shapedMeasure: () => ({ width: 0 }),
}))

import { INFOGRAPHIC_KINDS, type InfographicKind } from '@genoffice/pipelines/infographics'
import {
  createBlankPptx,
  openPptx,
  savePptx,
  type ChartElement,
  type SlideElement,
} from '@genoffice/pptx-engine'
import type { RenderNode, RenderSlide } from '@genoffice/pptx-render'
import { registerSlidesIpc } from '../src/main/slides-main'
import { sessions, type Session } from '../src/main/session-state'
import type { ApplyTxnResult } from '../src/shared/ipc'
import { captureDeckStart, deckCharts } from '../src/renderer/ai/infographic-evidence'
import { insertInfographics, type PreparedInfographic } from '../src/renderer/ai/infographic-writes'
import { placeSlideInfographic } from '../src/renderer/ai/infographics'

const WC = 1
const event = { sender: { id: WC } } as never

function ipc<T>(channel: string, ...args: unknown[]): Promise<T> {
  const fn = handlers.get(channel)
  if (!fn) throw new Error(`handler not registered: ${channel}`)
  return Promise.resolve((fn as (...a: unknown[]) => unknown)(event, ...args)) as Promise<T>
}

let session: Session

beforeAll(() => {
  registerSlidesIpc()
})

beforeEach(async () => {
  sessions.clear()
  session = {
    path: '',
    fitWidthPx: 1280,
    undoStack: [],
    redoStack: [],
    opened: await openPptx(await createBlankPptx()),
  }
  sessions.set(WC, session)
})

const row = (label: string, value: number | null = null, more = {}) => ({
  label,
  text: '',
  value,
  unit: '',
  period: '',
  evidence: '',
  ...more,
})
const at = (period: string, value: number | null) =>
  row('방문자', value, { period, unit: value === null ? '' : '명' })
const ROWS: Record<InfographicKind, ReturnType<typeof row>[]> = {
  kpi: [row('매출', 1234, { unit: '억 원' }), row('고객', 3200, { unit: '명' })],
  steps: [row('신청'), row('심사'), row('선정')],
  compare: [
    row('A안', null, { text: '비용: 낮음' }),
    row('B안', null, { text: '비용: 높음' }),
    row('A안', null, { text: '기간: 짧다' }),
    row('B안', null, { text: '기간: 길다' }),
  ],
  timeline: [
    row('', null, { period: '2019년', text: '시작' }),
    row('', null, { period: '2021년', text: '확대' }),
    row('', null, { period: '2024년', text: '진출' }),
  ],
  pyramid: [row('자아실현'), row('존중'), row('생리적 욕구')],
  cycle: [row('계획'), row('실행'), row('점검')],
  radial: [row('중심'), row('교육'), row('문화'), row('환경')],
  matrix: [
    row('쉬움', null, { text: '어려움' }),
    row('덜 중요', null, { text: '중요' }),
    row('먼저'),
    row('나중'),
    row('맡기기'),
    row('버리기'),
  ],
  bar: [row('서울', 18200, { unit: '명' }), row('부산', 9400, { unit: '명' })],
  line: [at('2021', 10), at('2022', 12), at('2023', 14), at('2024', 18)],
  donut: [row('서울', 30, { unit: '명' }), row('부산', 90, { unit: '명' })],
  target: [row('목표', 100, { unit: '억 원' }), row('실적', 104, { unit: '억 원' })],
}

function prepared(kind: InfographicKind, sample = false): PreparedInfographic {
  const title = `${kind} 그림`
  const placed = placeSlideInfographic({
    verified: {
      request: { kind, title, sample, rows: ROWS[kind] },
      sources: ['보고서'],
    },
    box: { x: 60, y: 60, w: 1160, h: 600 },
    deck: {
      palette: ['#D4A017', '#4E9F3D'],
      titleFont: 'Arial',
      bodyFont: 'Arial',
      lang: 'ko',
      emuPerPx: 9525,
      background: '#192B1B',
      textColor: '#D4CFBF',
    },
  })
  if (!placed.ok) throw new Error(`${kind}: ${placed.reason}`)
  return { placed, sample, title }
}

const applyTxn = (op: { ops: unknown[] }) => ipc<ApplyTxnResult | null>('slides:apply-txn', op)
const insert = (items: PreparedInfographic[], replace: string[] = []) =>
  insertInfographics({ slideIndex: 0, items, replace, applyTxn })

const saved = async () => (await openPptx(await savePptx(session.opened))).deck.slides[0]!.elements
const chartOf = (elements: SlideElement[]) =>
  (elements.find((el) => el.type === 'chart') as ChartElement | undefined)?.chart
const texts = (nodes: readonly RenderNode[]): string =>
  nodes
    .map((node) =>
      node.type === 'group'
        ? texts(node.children)
        : node.type === 'shape' || node.type === 'text'
          ? (node.text?.lines ?? []).flatMap((line) => line.runs.map((run) => run.text)).join('')
          : '',
    )
    .join(' ')

const CHARTS: readonly InfographicKind[] = ['bar', 'line', 'donut']

describe('infographics in the real deck', () => {
  it.each(INFOGRAPHIC_KINDS.filter((kind) => !CHARTS.includes(kind)))(
    '%s goes in as one named group, saves, and leaves with one undo',
    async (kind) => {
      const before = session.opened.deck.slides[0]!.elements.length
      expect(await ipc('slides:history-batch-begin')).toBe(true)
      const r = await insert([prepared(kind)])
      await ipc('slides:history-batch-end')
      if (!r.ok) throw new Error(r.error)
      expect(r.created).toHaveLength(1)
      const node = r.slides![0]!.nodes.at(-1)!
      expect(node.type).toBe('group')
      expect(texts([node])).toContain(`${kind} 그림`)

      const elements = await saved()
      expect(elements).toHaveLength(before + 1)
      expect(elements.at(-1)!.type).toBe('group')
      expect(elements.at(-1)!.name).toMatch(/^인포그래픽 - /)

      expect(session.undoStack).toHaveLength(1)
      const undone = await ipc<RenderSlide[]>('slides:undo')
      expect(texts(undone[0]!.nodes)).not.toContain(`${kind} 그림`)
      expect(session.opened.deck.slides[0]!.elements).toHaveLength(before)
    },
  )

  it.each([
    ['bar', [18200, 9400], ['서울', '부산']],
    ['line', [10, 12, 14, 18], ['2021', '2022', '2023', '2024']],
    ['donut', [30, 90], ['서울', '부산']],
  ] as const)(
    '%s is a chart that keeps its data and look in the saved file and through an edit',
    async (kind, values, categories) => {
      expect(await ipc('slides:history-batch-begin')).toBe(true)
      const r = await insert([prepared(kind)])
      await ipc('slides:history-batch-end')
      if (!r.ok) throw new Error(r.error)
      const check = (chart: ReturnType<typeof chartOf>) => {
        expect(chart?.categories).toEqual(categories)
        expect(chart?.series.map((s) => s.values.map((v) => v ?? null))).toEqual([values])
        expect(chart?.defaultTextPt).toBe(14)
        expect(chart?.defaultTextColor?.toUpperCase()).toBe('#D4CFBF')
        expect(chart?.dataLabelFmt).toBe('#,##0')
        expect(chart?.title).toBe(`${kind} 그림`)
      }
      const elements = await saved()
      check(chartOf(elements))

      const [chart] = deckCharts(r.slides!)

      // a style edit writes the part again: the text and the labels stay as they were
      expect(
        await ipc('slides:edit-chart', {
          slideIndex: 0,
          sourceId: chart!.sourceId,
          legendPos: 't',
        }),
      ).toBeTruthy()
      check(chartOf(await saved()))
      await ipc('slides:undo')
      const undone = await ipc<RenderSlide[]>('slides:undo')
      expect(deckCharts(undone)).toEqual([])
      expect(texts(undone[0]!.nodes)).not.toContain('보고서')
    },
  )

  it('takes the place of elements that a chart insert renumbers', async () => {
    const table = await applyTxn({
      ops: [
        {
          op: 'addTable',
          target: { slide: 0 },
          rows: 2,
          cols: 2,
          offset: { x: 900000, y: 900000, cx: 4000000, cy: 1000000 },
        },
      ],
    })
    const node = table!.slides![0]!.nodes.find((n) => n.type === 'table')!
    const r = await insert([prepared('bar')], [node.durableId ?? node.sourceId])
    if (!r.ok) throw new Error(r.error)
    const kinds = (await saved()).map((el) => el.type)
    expect(kinds).toContain('chart')
    expect(kinds).not.toContain('table')
  })

  it('a chart of example figures says so in the saved title', async () => {
    const r = await insert([prepared('donut', true)])
    if (!r.ok) throw new Error(r.error)
    expect(chartOf(await saved())?.title).toContain('예시 자료')
    const start = await captureDeckStart(r.slides!, (slide, id) =>
      ipc('slides:get-chart-data', slide, id),
    )
    expect(start.sampleCharts.has(deckCharts(r.slides!)[0]!.ids[0]!)).toBe(true)
  })
})
