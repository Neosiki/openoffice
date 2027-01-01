/**
 * Slide infographics end to end through the slides
 * skill (decision 0241, PPTX side): what counts as evidence, inserting and
 * replacing with compensation, the page writer's one rewrite, the example
 * figure card, charts left to the other tools and the start-of-conversation notice.
 * The deck is a small fake of the op executor; no model or program runs.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  QUESTION_CARD_CATALOG_ID,
  submitAction,
  validateQuestionSurface,
  type AgentMessage,
} from '@genoffice/agent-core'
import { xlsxToText } from '@genoffice/file-parse'
import { INFOGRAPHIC_PHRASES, WITHHELD_MARK } from '@genoffice/pipelines/infographics'
import { chartWorkbookXlsx } from '@genoffice/pptx-engine'
import type { RenderNode, RenderSlide } from '@genoffice/pptx-render'
import type { AgentToolCall, ApplyTxnOp, ApplyTxnResult } from '../src/shared/ipc'
import { createSlidesSkill, type DeckAccess } from '../src/renderer/ai/slides-skill'
import {
  captureDeckStart,
  deckInfographicSources,
  type DeckStart,
} from '../src/renderer/ai/infographic-evidence'
import {
  conversationInfographicSources,
  restoredUserText,
  textCardEvidence,
} from '../src/renderer/ai/infographic-conversation'
import {
  deckTextColor,
  detachInfographics,
  insertInfographics,
  specTextColor,
  prepareInfographic,
  type InfographicKit,
} from '../src/renderer/ai/infographic-writes'
import { writeSlidePage } from '../src/renderer/ai/page-writer'

// ── A fake deck: render nodes, and the ops the infographic paths send ──

const box = (x = 60, y = 60, w = 400, h = 80) => ({
  x,
  y,
  w,
  h,
  rotationDeg: 0,
  flipH: false,
  flipV: false,
  centerX: x + w / 2,
  centerY: y + h / 2,
})

function textNode(
  id: string,
  paragraphs: Array<string | Array<{ text: string; redact?: string }>>,
  y = 60,
): RenderNode {
  return {
    id,
    sourceId: id,
    type: 'shape',
    box: box(60, y, 400, 80),
    fill: { kind: 'none' },
    text: {
      lines: paragraphs.map((p) => ({
        paraStart: true,
        top: 0,
        height: 28,
        runs: (typeof p === 'string' ? [{ text: p }] : p).map((r) => ({
          text: r.text,
          ...(r.redact ? { redact: r.redact } : {}),
          x: 0,
          baselineY: 20,
          fontFamily: 'Arial',
          fontSizePx: 24,
          color: '#000000',
          bold: false,
          italic: false,
          underline: false,
          widthPx: 100,
        })),
      })),
      insets: { l: 0, t: 0, r: 0, b: 0 },
      anchor: 'top',
      fontScale: 1,
      contentHeight: 28,
    },
  } as unknown as RenderNode
}

const groupNode = (id: string, children: RenderNode[]): RenderNode =>
  ({ id, sourceId: id, type: 'group', box: box(), children }) as unknown as RenderNode

const chartNode = (id: string): RenderNode =>
  ({ id, sourceId: id, type: 'chart', box: box() }) as unknown as RenderNode

const slideOf = (nodes: RenderNode[]): RenderSlide =>
  ({
    widthPx: 1280,
    heightPx: 720,
    scale: 1,
    background: { kind: 'solid', color: '#FFFFFF' },
    nodes,
  }) as unknown as RenderSlide

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

interface FakeDeck {
  slides: RenderSlide[]
  sent: unknown[][]
  /** ops (by name) that fail, counted from the first one sent */
  failOn: Set<string>
  names: Map<string, string>
  /**
   * ops after which the page is parsed again, as the engine does after a
   * chart insert: every element of it gets a new parse-time id, while its
   * durable id stays
   */
  reparseOn: Set<string>
}

/** The ids an op may name an element by: the parse-time id or the durable one. */
const matches = (n: RenderNode, id: string) => n.sourceId === id || n.durableId === id

let reparses = 0
/** New parse-time ids for every element of a page, durable ids kept. */
function reparse(nodes: RenderNode[], renamed: Map<string, string>): void {
  reparses++
  const walk = (list: RenderNode[]) => {
    for (const n of list) {
      const next = `${n.sourceId.split('~')[0]}~${reparses}`
      renamed.set(n.sourceId, next)
      n.durableId ??= `e_${n.sourceId.split('~')[0]}`
      n.sourceId = next
      n.id = next
      if (n.type === 'group') walk(n.children)
    }
  }
  walk(nodes)
}

function removeNode(nodes: RenderNode[], id: string): RenderNode | null {
  const at = nodes.findIndex((n) => matches(n, id))
  if (at >= 0) return nodes.splice(at, 1)[0]!
  for (const n of nodes)
    if (n.type === 'group') {
      const hit = removeNode(n.children, id)
      if (hit) return hit
    }
  return null
}

let nextId = 100

/** Applies one op to the fake deck; returns the ids it made. */
function applyOp(deck: FakeDeck, raw: Record<string, unknown>): string[] {
  const target = (raw.target ?? {}) as { slide: number; el?: string }
  const slide = deck.slides[target.slide]
  if (!slide) throw new Error(`no slide ${target.slide}`)
  switch (raw.op) {
    case 'addElement': {
      const id = `n${nextId++}`
      const paragraphs = (
        raw.paragraphs as Array<{ runs: Array<{ text: string }> }> | undefined
      )?.map((p) => p.runs.map((r) => r.text).join(''))
      const node = paragraphs?.length ? textNode(id, paragraphs) : textNode(id, [])
      slide.nodes.push({ ...node, durableId: `e_${id}` } as RenderNode)
      return [id]
    }
    case 'addChart': {
      const id = `c${nextId++}`
      slide.nodes.push({ ...chartNode(id), durableId: `e_${id}` } as RenderNode)
      return [id]
    }
    case 'groupElements': {
      const id = `g${nextId++}`
      const children = (raw.els as string[]).map((el) => removeNode(slide.nodes, el)!)
      slide.nodes.push({ ...groupNode(id, children), durableId: `e_${id}` } as RenderNode)
      return [id]
    }
    case 'setChart':
      return []
    case 'renameElement':
      deck.names.set(target.el!, String(raw.name))
      return []
    case 'deleteElement':
      if (!removeNode(slide.nodes, target.el!)) throw new Error(`no element ${target.el}`)
      return []
    case 'deleteSlide':
      deck.slides.splice(target.slide, 1)
      return []
    case 'addBlankSlide':
      deck.slides.splice(target.slide + 1, 0, slideOf([]))
      return []
    case 'setText':
      return []
    default:
      throw new Error(`fake deck: op ${String(raw.op)}`)
  }
}

function fakeTxn(deck: FakeDeck) {
  return vi.fn(async (req: ApplyTxnOp): Promise<ApplyTxnResult> => {
    deck.sent.push(clone(req.ops))
    const before = clone(deck.slides)
    const records: NonNullable<ApplyTxnResult['records']> = []
    try {
      const renamed = new Map<string, string>()
      for (const raw of req.ops as Array<Record<string, unknown>>) {
        if (deck.failOn.has(String(raw.op))) throw new Error(`op "${String(raw.op)}" failed`)
        const created = applyOp(deck, raw)
        if (deck.reparseOn.has(String(raw.op))) {
          const slide = deck.slides[(raw.target as { slide: number }).slide]!
          reparse(slide.nodes, renamed)
        }
        // the op that parsed the page reports its element's new id; ids reported
        // by earlier ops of the transaction are stale from then on, as in the engine
        records.push({ op: String(raw.op), created: created.map((id) => renamed.get(id) ?? id) })
        renamed.clear()
      }
    } catch (err) {
      deck.slides = before
      return { applied: false, failures: [{ index: 0, error: (err as Error).message }] }
    }
    return { applied: true, records, slides: clone(deck.slides) }
  })
}

// ── The kit, built from the real evidence functions ──

interface Conversation {
  start: DeckStart | null
  userTexts: string[]
  messages: AgentMessage[]
  confirm: ReturnType<typeof vi.fn>
}

function kitFor(deck: FakeDeck, conv: Conversation): InfographicKit {
  return {
    sources: (now) => [
      ...deckInfographicSources(conv.start, now ?? deck.slides),
      ...conversationInfographicSources(conv.userTexts, conv.messages, 'en'),
    ],
    sampleCharts: () => conv.start?.sampleCharts ?? new Set(),
    sampleGroups: () => conv.start?.sampleGroups ?? [],
    look: async () => ({ palette: ['#2563EB', '#F59E0B'], titleFont: 'Arial', bodyFont: 'Arial' }),
    uiLang: () => 'en',
    confirmSamples: conv.confirm as unknown as InfographicKit['confirmSamples'],
  }
}

/** A deck with real content, so the blank-deck guard stays out of the way. */
const richSlide = () =>
  slideOf([
    textNode('t1', ['Quarterly review'], 40),
    textNode('t2', ['Revenue in 2024 was 120', 'Profit in 2024 was 30'], 140),
    textNode('t3', ['Seoul had 40 stores', 'Busan had 25 stores'], 260),
  ])

let deck: FakeDeck
let conv: Conversation
/** pages the skill reported removed, for the post-run layout check */
let removedPages: number[] = []

async function setup(slides: RenderSlide[] = [richSlide()], extra: Partial<DeckAccess> = {}) {
  deck = {
    slides: clone(slides),
    sent: [],
    failOn: new Set(),
    names: new Map(),
    reparseOn: new Set(),
  }
  conv = {
    start: await captureDeckStart(deck.slides),
    userTexts: [],
    messages: [],
    confirm: vi.fn(async () => true),
  }
  ;(window as any).slidesApi = {
    applyTxn: fakeTxn(deck),
    editChart: vi.fn(),
    getChartData: vi.fn(),
  }
  const applyDeck = vi.fn((all: RenderSlide[]) => {
    deck.slides = clone(all)
  })
  const access = {
    getSlides: () => deck.slides,
    getCurrent: () => 0,
    getSelectedIds: () => [],
    applySlide: () => {},
    applyDeck,
    fitWidthPx: 1280,
    retryBackoffMs: 0,
    infographics: kitFor(deck, conv),
    pageRemoved: (index: number) => removedPages.push(index),
    ...extra,
  } as unknown as DeckAccess
  // the fake page writers read the kit from the access they were built in
  if (!('infographics' in extra)) Object.assign(extra, { infographics: access.infographics })
  const skill = createSlidesSkill(access)
  const call = (name: string, input: Record<string, unknown>) =>
    skill.executeTool!({ id: 't', name, input } as AgentToolCall)
  return { access, skill, call }
}

const kpi = (evidence = 'Revenue in 2024 was 120', value = 120, sample = false) => ({
  kind: 'kpi',
  title: 'Revenue',
  sample,
  rows: [
    {
      label: 'Revenue',
      text: '',
      value,
      unit: '',
      period: '2024',
      evidence: sample ? '' : evidence,
    },
  ],
})

const bar = (sample = false) => ({
  kind: 'bar',
  title: 'Stores by city',
  sample,
  rows: [
    {
      label: 'Seoul',
      text: '',
      value: 40,
      unit: '',
      period: '',
      evidence: sample ? '' : 'Seoul had 40',
    },
    {
      label: 'Busan',
      text: '',
      value: 25,
      unit: '',
      period: '',
      evidence: sample ? '' : 'Busan had 25',
    },
  ],
})

const BOX = { x: 80, y: 200, w: 1100, h: 480 }
const allText = (slides: RenderSlide[]) => JSON.stringify(slides)
const opNames = () => deck.sent.flat().map((op) => (op as { op: string }).op)

beforeEach(() => {
  nextId = 100
  removedPages = []
})

// ── Evidence ──

describe('evidence', () => {
  it('reads withheld deck text as a wall: hidden words and quotes across them back nothing', async () => {
    const slide = slideOf([
      textNode('a', ['Intro']),
      textNode('b', [[{ text: 'Revenue in 2024 was ' }, { text: '999', redact: 'secret' }]]),
      textNode('c', ['Profit in 2024 was 30']),
    ])
    const start = await captureDeckStart([slide])
    const text = deckInfographicSources(start, [slide]).map((s) => s.text)
    expect(text.join('|')).not.toContain('999')
    expect(text.join('|')).not.toContain(WITHHELD_MARK)
    const kit = kitFor(
      { slides: [slide], sent: [], failOn: new Set(), names: new Map(), reparseOn: new Set() },
      { start, userTexts: [], messages: [], confirm: vi.fn() },
    )
    const hidden = await prepareInfographic(kit, {
      request: kpi('Revenue in 2024 was 999', 999),
      box: BOX,
      emuPerPx: 9525,
      langText: '',
    })
    expect(hidden.ok).toBe(false)
    const visible = await prepareInfographic(kit, {
      request: {
        ...kpi('Profit in 2024 was 30', 30),
        rows: [
          { ...kpi().rows[0]!, label: 'Profit', value: 30, evidence: 'Profit in 2024 was 30' },
        ],
      },
      box: BOX,
      emuPerPx: 9525,
      langText: '',
    })
    expect(visible.ok).toBe(true)
  })

  it('does not take text the AI added in this conversation as evidence', async () => {
    const { call } = await setup()
    // the AI writes a new sentence into the deck during the conversation
    deck.slides[0]!.nodes.push(textNode('new', ['Revenue in 2024 was 777'], 400))
    const r = await call('insert_infographic', {
      slideIndex: 0,
      box: BOX,
      request: kpi('Revenue in 2024 was 777', 777),
    })
    expect(r.isError).toBe(true)
    expect(r.output).toContain('not found in any material')
    expect(deck.sent).toHaveLength(0)
  })

  it('leaves out an example figure that was in the deck when the conversation started', async () => {
    const notice = INFOGRAPHIC_PHRASES.en.sample
    const sampleGroup = groupNode('g1', [
      textNode('gt', ['Stores']),
      textNode('gn', [notice]),
      textNode('gv', ['Daegu had 18 stores']),
    ])
    const { call } = await setup([slideOf([...richSlide().nodes, sampleGroup])])
    const request = {
      ...bar(),
      rows: [
        bar().rows[0]!,
        { label: 'Daegu', text: '', value: 18, unit: '', period: '', evidence: 'Daegu had 18' },
      ],
    }
    const r = await call('insert_infographic', { slideIndex: 0, box: BOX, request })
    expect(r.isError).toBe(true)
    expect(r.output).toContain('not found in any material')
    expect(deck.sent).toHaveLength(0)
  })

  it('counts what a tool read during this run, but not what the deck tools echoed', async () => {
    const { call } = await setup()
    conv.messages.push(
      { role: 'assistant', text: '', toolCalls: [{ id: 'r1', name: 'read_slide', input: {} }] },
      { role: 'tool', results: [{ id: 'r1', name: 'read_slide', output: 'Daegu had 18 stores' }] },
    )
    const request = {
      ...bar(),
      rows: [
        bar().rows[0]!,
        { label: 'Daegu', text: '', value: 18, unit: '', period: '', evidence: 'Daegu had 18' },
      ],
    }
    expect((await call('insert_infographic', { slideIndex: 0, box: BOX, request })).isError).toBe(
      true,
    )
    conv.messages.push(
      { role: 'assistant', text: '', toolCalls: [{ id: 'u1', name: 'read_url', input: {} }] },
      {
        role: 'tool',
        results: [
          {
            id: 'u1',
            name: 'read_url',
            output:
              'City report — characters 0..40 of 40 (end)\nhttps://example.com\n\nDaegu had 18 stores in total.',
          },
        ],
      },
    )
    const ok = await call('insert_infographic', { slideIndex: 0, box: BOX, request })
    expect(ok.isError).toBeFalsy()
    expect(allText(deck.slides)).toContain('City report')
  })

  it('counts the words of the person, not what the app sent around them', async () => {
    const { call } = await setup()
    // the deck outline and a summary of the conversation travel in the loop's user messages
    conv.messages.push({
      role: 'user',
      text: 'Draw it\n\n<deck outline>\nDaegu had 18 stores\n</deck outline>',
    })
    const request = {
      ...bar(),
      rows: [
        bar().rows[0]!,
        { label: 'Daegu', text: '', value: 18, unit: '', period: '', evidence: 'Daegu had 18' },
      ],
    }
    const refused = await call('insert_infographic', { slideIndex: 0, box: BOX, request })
    expect(refused.isError).toBe(true)
    expect(deck.sent).toHaveLength(0)
    conv.userTexts.push('Daegu had 18 stores')
    const ok = await call('insert_infographic', { slideIndex: 0, box: BOX, request })
    expect(ok.isError).toBeFalsy()
  })
})

// ── insert_infographic ──

describe('insert_infographic', () => {
  it('adds the shapes, groups them under a readable name, and leaves the rest of the page', async () => {
    const { call } = await setup()
    const before = clone(deck.slides[0]!.nodes)
    const r = await call('insert_infographic', { slideIndex: 0, box: BOX, request: kpi() })
    expect(r.isError).toBeFalsy()
    expect(r.mutated).toBe(true)
    const names = opNames()
    expect(names.filter((n) => n === 'groupElements')).toHaveLength(1)
    expect(names.at(-1)).toBe('renameElement')
    expect(deck.slides[0]!.nodes.slice(0, before.length)).toEqual(before)
    const group = deck.slides[0]!.nodes.at(-1)!
    expect(group.type).toBe('group')
    expect([...deck.names.values()][0]).toMatch(/Infographic/)
    // nothing of the request rides along into the deck
    expect(JSON.stringify(deck.sent)).not.toContain('evidence')
    expect(JSON.stringify(deck.sent)).not.toContain('"request"')
    expect(JSON.stringify(deck.sent)).not.toContain('"type":"infographic"')
  })

  it('places a chart with text of 14pt or more and the caption under it, ungrouped', async () => {
    const { call } = await setup()
    conv.userTexts.push('Seoul had 40 stores and Busan had 25 stores')
    const r = await call('insert_infographic', { slideIndex: 0, box: BOX, request: bar() })
    expect(r.isError).toBeFalsy()
    const chart = deck.sent.flat().find((op) => (op as { op: string }).op === 'addChart') as Record<
      string,
      unknown
    >
    expect(chart.textSizePt).toBeGreaterThanOrEqual(14)
    expect(chart.categories).toEqual(['Seoul', 'Busan'])
    expect(chart.textColor).toMatch(/^#[0-9A-Fa-f]{6}$/)
    expect(chart.dataLabelFormat).toBe('#,##0')
    expect(opNames()).not.toContain('groupElements')
  })

  it('writes the chart text in the slide’s own text color on a dark slide', async () => {
    const dark = richSlide()
    dark.background = { kind: 'solid', color: '#192B1B' }
    const paint = (nodes: RenderNode[]) => {
      for (const node of nodes)
        if (node.type === 'shape')
          for (const line of node.text?.lines ?? [])
            for (const run of line.runs) run.color = '#D4CFBF'
    }
    paint(dark.nodes)
    const { call } = await setup([dark])
    conv.userTexts.push('Seoul had 40 stores and Busan had 25 stores')
    const r = await call('insert_infographic', { slideIndex: 0, box: BOX, request: bar() })
    expect(r.isError).toBeFalsy()
    const chart = deck.sent.flat().find((op) => (op as { op: string }).op === 'addChart') as Record<
      string,
      unknown
    >
    expect(chart.textColor).toBe('#D4CFBF')
  })

  it('replaces the elements it converts, deleting them last', async () => {
    const { call } = await setup()
    const r = await call('insert_infographic', {
      slideIndex: 0,
      box: BOX,
      request: bar(),
      replace: ['t3'],
    })
    expect(r.isError).toBeFalsy()
    expect(opNames().at(-1)).toBe('deleteElement')
    expect(deck.slides[0]!.nodes.some((n) => n.sourceId === 't3')).toBe(false)
  })

  it('takes everything out again when a step fails, so the deck is unchanged', async () => {
    const { call } = await setup()
    const before = clone(deck.slides)
    deck.failOn.add('groupElements')
    const r = await call('insert_infographic', {
      slideIndex: 0,
      box: BOX,
      request: kpi(),
      replace: ['t3'],
    })
    expect(r.isError).toBe(true)
    expect(r.output).toContain('unchanged')
    expect(deck.slides).toEqual(before)
  })

  it('keeps the replaced element when its deletion fails', async () => {
    const { call } = await setup()
    const before = clone(deck.slides)
    deck.failOn.add('deleteElement')
    // compensation deletes too: let it through once the replace failed
    const txn = (window as any).slidesApi.applyTxn
    ;(window as any).slidesApi.applyTxn = vi.fn(async (req: ApplyTxnOp) => {
      const ops = req.ops as Array<{ target?: { el?: string } }>
      if (ops.some((op) => op.target?.el === 't3')) return txn(req)
      deck.failOn.delete('deleteElement')
      const r = await txn(req)
      deck.failOn.add('deleteElement')
      return r
    })
    const r = await call('insert_infographic', {
      slideIndex: 0,
      box: BOX,
      request: kpi(),
      replace: ['t3'],
    })
    expect(r.isError).toBe(true)
    expect(deck.slides).toEqual(before)
  })

  it('replaces an element by the id it was named by, after a chart insert renumbered the page', async () => {
    const { call } = await setup()
    conv.userTexts.push('Seoul had 40 stores and Busan had 25 stores')
    // every element read from a file has a durable id beside its parse-time one
    for (const n of deck.slides[0]!.nodes) n.durableId = `e_${n.sourceId}`
    deck.reparseOn.add('addChart')
    const r = await call('insert_infographic', {
      slideIndex: 0,
      box: BOX,
      request: bar(),
      replace: ['t3'],
    })
    expect(r.isError).toBeFalsy()
    expect(deck.slides[0]!.nodes.some((n) => n.durableId === 'e_t3' || n.sourceId === 't3')).toBe(
      false,
    )
    expect(deck.slides[0]!.nodes.some((n) => n.type === 'chart')).toBe(true)
  })

  it('takes out every figure of a page when a later chart insert renumbered the earlier ones', async () => {
    await setup()
    conv.userTexts.push('Seoul had 40 stores and Busan had 25 stores')
    deck.reparseOn.add('addChart')
    const before = clone(deck.slides)
    const kit = kitFor(deck, conv)
    const items = []
    for (const request of [kpi(), bar(), bar()]) {
      const r = await prepareInfographic(kit, { request, box: BOX, emuPerPx: 9525, langText: '' })
      if (!r.ok) throw new Error(r.reason)
      items.push(r.item)
    }
    // the second chart fails after the first one renumbered the page
    let charts = 0
    const txn = (window as any).slidesApi.applyTxn
    const r = await insertInfographics({
      slideIndex: 0,
      items,
      applyTxn: async (req: ApplyTxnOp) => {
        const ops = req.ops as Array<{ op: string }>
        if (ops.some((op) => op.op === 'addChart') && ++charts === 2)
          return { applied: false, failures: [{ index: 0, error: 'chart failed' }] }
        return txn(req)
      },
    })
    expect(r.ok).toBe(false)
    expect(r.ok ? null : r.restored).toBe(true)
    expect(deck.slides[0]!.nodes.map((n) => n.durableId ?? `e_${n.sourceId}`)).toEqual(
      before[0]!.nodes.map((n) => `e_${n.sourceId}`),
    )
  })

  it('sends a chart caption before the chart, so the chart insert parses it with the page', async () => {
    const { call } = await setup()
    conv.userTexts.push('Seoul had 40 stores and Busan had 25 stores')
    // a donut's caption carries the shares
    const r = await call('insert_infographic', {
      slideIndex: 0,
      box: BOX,
      request: { ...bar(), kind: 'donut' },
    })
    expect(r.isError).toBeFalsy()
    const txn = deck.sent.find((ops) => ops.some((op) => (op as { op: string }).op === 'addChart'))!
    expect(txn.map((op) => (op as { op: string }).op)).toEqual(['addElement', 'addChart'])
  })

  it('takes a chart and its caption out again after the chart insert renumbered the page', async () => {
    await setup()
    conv.userTexts.push('Seoul had 40 stores and Busan had 25 stores')
    for (const n of deck.slides[0]!.nodes) n.durableId = `e_${n.sourceId}`
    deck.reparseOn.add('addChart')
    deck.failOn.add('groupElements')
    const before = deck.slides[0]!.nodes.map((n) => n.durableId)
    const kit = kitFor(deck, conv)
    const items = []
    for (const request of [{ ...bar(), kind: 'donut' }, kpi()]) {
      const r = await prepareInfographic(kit, { request, box: BOX, emuPerPx: 9525, langText: '' })
      if (!r.ok) throw new Error(r.reason)
      items.push(r.item)
    }
    const r = await insertInfographics({
      slideIndex: 0,
      items,
      applyTxn: (req) => (window as any).slidesApi.applyTxn(req),
    })
    expect(r.ok ? null : r.restored).toBe(true)
    expect(deck.slides[0]!.nodes.map((n) => n.durableId)).toEqual(before)
  })

  it('is refused on a blank deck like the other inserts', async () => {
    const { call } = await setup([slideOf([])])
    const r = await call('insert_infographic', { slideIndex: 0, box: BOX, request: kpi() })
    expect(r.isError).toBe(true)
    expect(r.output).toContain('generate_deck')
    expect(deck.sent).toHaveLength(0)
  })

  it('refuses a box too small for 14pt text and changes nothing', async () => {
    const { call } = await setup()
    const r = await call('insert_infographic', {
      slideIndex: 0,
      box: { x: 0, y: 0, w: 60, h: 30 },
      request: bar(),
    })
    expect(r.isError).toBe(true)
    expect(r.output).toContain('14pt')
    expect(deck.sent).toHaveLength(0)
  })

  it('asks before example figures go in; declined, nothing changes', async () => {
    const { call } = await setup()
    conv.confirm.mockResolvedValueOnce(false)
    const no = await call('insert_infographic', {
      slideIndex: 0,
      box: BOX,
      request: kpi('', 5, true),
    })
    expect(no.isError).toBe(true)
    expect(deck.sent).toHaveLength(0)
    const yes = await call('insert_infographic', {
      slideIndex: 0,
      box: BOX,
      request: kpi('', 5, true),
    })
    expect(yes.isError).toBeFalsy()
    expect(conv.confirm).toHaveBeenCalledTimes(2)
    expect(allText(deck.slides)).toContain(INFOGRAPHIC_PHRASES.en.sample)
  })

  it('is not offered without the panel’s infographics', async () => {
    const { skill } = await setup(undefined, { infographics: undefined })
    expect(skill.tools.map((tool) => tool.name)).not.toContain('insert_infographic')
  })
})

// ── The page writer ──

const spec = (request: unknown) =>
  JSON.stringify({
    background: '#FFFFFF',
    elements: [
      { type: 'text', x: 80, y: 60, w: 1100, h: 80, paragraphs: [{ runs: [{ text: 'Revenue' }] }] },
      { type: 'infographic', x: 80, y: 180, w: 1100, h: 480, request },
    ],
  })

describe('page writer', () => {
  it('takes infographic elements out of the spec and keeps the rest as written', () => {
    const d = detachInfographics(spec(kpi()))
    expect(d.ok).toBe(true)
    if (!d.ok) return
    expect(d.items).toHaveLength(1)
    expect(d.specJson).not.toContain('infographic')
    expect(detachInfographics('{"elements":[{"type":"text"}]}')).toMatchObject({
      ok: true,
      specJson: '{"elements":[{"type":"text"}]}',
    })
  })

  it('feeds a refusal back once, then gives up with a failure the deck loop does not retry', async () => {
    await setup()
    const calls: string[] = []
    const r = await writeSlidePage({
      userMsg: 'PAGE',
      callModel: async (msg) => {
        calls.push(msg)
        return { ok: true, text: spec(kpi('Revenue in 2024 was 500', 500)) }
      },
      build: async () => ({ ok: true, marker: 'm' }),
      prepare: async () => ({ ok: false, reason: 'REFUSED BECAUSE' }),
      emptyOutput: 'empty',
      unknownError: 'unknown',
    })
    expect(calls).toHaveLength(2)
    expect(calls[1]).toContain('Your previous output was rejected: REFUSED BECAUSE')
    expect(r).toMatchObject({ ok: false, infographicFailure: true })
  })
})

/** generate_deck/regenerate_slide over a fake page writer that answers `answer(pageIndex, attempt)`. */
function pageWriterAccess(
  answer: (page: number, attempt: number) => string,
  counts: Map<number, number>,
) {
  let landedMarkers: string[] = []
  const access: Partial<DeckAccess> = {
    generatePageLocal: async (args) => {
      const kit = access.infographics ?? null
      return writeSlidePage({
        userMsg: `page ${args.pageIndex}`,
        callModel: async () => {
          const n = (counts.get(args.pageIndex) ?? 0) + 1
          counts.set(args.pageIndex, n)
          return { ok: true, text: answer(args.pageIndex, n) }
        },
        build: async () => ({ ok: true, marker: `PAGE${args.pageIndex}` }),
        ...(kit
          ? {
              prepare: async (items) => {
                const { preparePageInfographics } =
                  await import('../src/renderer/ai/infographic-writes')
                return preparePageInfographics(kit, items, {
                  emuPerPx: 9525,
                  langText: '',
                  // as the panel does: the deck the tool call started on
                  ...(args.evidenceDeck ? { deck: args.evidenceDeck } : {}),
                })
              },
            }
          : {}),
        emptyOutput: 'empty',
        unknownError: 'unknown',
      })
    },
    landGeneratedPages: async (markers, mode = 'replace', _name, insertAt) => {
      landedMarkers = [...landedMarkers, ...markers]
      const page = slideOf([textNode(`h${nextId++}`, [markers[0]!])])
      if (mode === 'replace') deck.slides = [page]
      else if (mode === 'insert_at') deck.slides.splice(insertAt!, 0, page)
      else deck.slides.push(page)
      const at = mode === 'insert_at' ? insertAt! : mode === 'replace' ? 0 : deck.slides.length - 1
      return {
        ok: true,
        pages: deck.slides.length,
        appendedFrom: at,
        ...(mode === 'insert_at' ? { insertedIndex: at } : {}),
        slide: deck.slides[at],
      }
    },
    regenerateSlide: vi.fn(async () => ({ ok: true })),
  }
  return { access, landed: () => landedMarkers }
}

describe('generate_deck with infographics', () => {
  it('checks every page against the deck as the call found it, also after a replace landed', async () => {
    const counts = new Map<number, number>()
    const { access } = pageWriterAccess(() => spec(kpi()), counts)
    const { call } = await setup([richSlide()], access)
    const r = await call('generate_deck', {
      core_hook: 'h',
      style: 's',
      pages: [1, 2, 3].map((n) => ({ title: `P${n}`, brief: 'b', layout: 'x' })),
    })
    expect(r.isError).toBeFalsy()
    // page 3 is written after page 1 replaced the deck: the old deck's text still backs it
    expect(counts.get(3)).toBe(1)
    expect(deck.slides).toHaveLength(3)
    expect(deck.slides.every((s) => s.nodes.some((n) => n.type === 'group'))).toBe(true)
  })

  it('reports a removed page so the layout check list follows the shift', async () => {
    const counts = new Map<number, number>()
    const { access } = pageWriterAccess(() => spec(kpi()), counts)
    const { call } = await setup([richSlide()], access)
    deck.failOn.add('groupElements')
    await call('generate_deck', {
      core_hook: 'h',
      style: 's',
      insert_mode: 'append',
      pages: [{ title: 'One', brief: 'b', layout: 'x' }],
    })
    expect(removedPages).toEqual([1])
    expect(deck.slides).toHaveLength(1)
  })

  it('rewrites a refused page once, then leaves that page out without retrying it', async () => {
    const counts = new Map<number, number>()
    const { access } = pageWriterAccess(
      (page) => (page === 2 ? spec(kpi('Revenue in 2024 was 500', 500)) : spec(kpi())),
      counts,
    )
    const { call } = await setup([richSlide()], access)
    const r = await call('generate_deck', {
      core_hook: 'h',
      style: 's',
      pages: [
        { title: 'One', brief: 'b', layout: 'x' },
        { title: 'Two', brief: 'b', layout: 'x' },
      ],
    })
    expect(counts.get(2)).toBe(2)
    expect(counts.get(1)).toBe(1)
    expect(r.output).toContain('page 2 "Two"')
    expect(r.output).toContain('not found in any material')
    expect(deck.slides).toHaveLength(1)
    // page one landed with its figure
    expect(deck.slides[0]!.nodes.some((n) => n.type === 'group')).toBe(true)
  })

  it('removes a page whose figures cannot be inserted, leaving a blank page when it was the only one', async () => {
    const counts = new Map<number, number>()
    const { access } = pageWriterAccess(() => spec(kpi()), counts)
    const { call } = await setup([richSlide()], access)
    deck.failOn.add('groupElements')
    const r = await call('generate_deck', {
      core_hook: 'h',
      style: 's',
      pages: [{ title: 'One', brief: 'b', layout: 'x' }],
    })
    expect(r.isError).toBe(true)
    expect(r.output).toContain('could not be inserted')
    expect(deck.slides).toHaveLength(1)
    expect(deck.slides[0]!.nodes).toHaveLength(0)
    expect(counts.get(1)).toBe(1)
  })

  it('asks one card for every example figure of the run, after every page is written', async () => {
    const counts = new Map<number, number>()
    const order: string[] = []
    const { access } = pageWriterAccess(
      (page) => (page === 1 ? spec(kpi()) : spec(kpi('', 7, true))),
      counts,
    )
    const land = access.landGeneratedPages!
    access.landGeneratedPages = async (...args) => {
      order.push(`land ${args[0][0]}`)
      return land(...args)
    }
    const { call } = await setup([richSlide()], access)
    conv.confirm.mockImplementation(async (n: number) => {
      order.push(`card ${n}`)
      return true
    })
    const r = await call('generate_deck', {
      core_hook: 'h',
      style: 's',
      pages: [1, 2, 3].map((n) => ({ title: `P${n}`, brief: 'b', layout: 'x' })),
    })
    expect(r.isError).toBeFalsy()
    expect(conv.confirm).toHaveBeenCalledOnce()
    expect(order).toEqual(['land PAGE1', 'card 2', 'land PAGE2', 'land PAGE3'])
    expect(deck.slides.map((s) => JSON.stringify(s).includes('PAGE'))).toEqual([true, true, true])
  })

  it('declined, the pages with example figures fail and the rest land', async () => {
    const counts = new Map<number, number>()
    const { access } = pageWriterAccess(
      (page) => (page === 2 ? spec(kpi('', 7, true)) : spec(kpi())),
      counts,
    )
    const { call } = await setup([richSlide()], access)
    conv.confirm.mockResolvedValue(false)
    const r = await call('generate_deck', {
      core_hook: 'h',
      style: 's',
      pages: [1, 2, 3].map((n) => ({ title: `P${n}`, brief: 'b', layout: 'x' })),
    })
    expect(r.output).toContain('declined example figures')
    expect(deck.slides).toHaveLength(2)
    expect(JSON.stringify(deck.slides)).toContain('PAGE3')
    expect(JSON.stringify(deck.slides)).not.toContain('PAGE2')
  })
})

describe('regenerate_slide with infographics', () => {
  it('keeps the original page when the new page’s figures cannot go in', async () => {
    const counts = new Map<number, number>()
    const { access } = pageWriterAccess(() => spec(kpi()), counts)
    const { call } = await setup([richSlide(), richSlide()], access)
    const before = clone(deck.slides)
    deck.failOn.add('renameElement')
    const r = await call('regenerate_slide', { slideIndex: 0, brief: 'Redo it' })
    expect(r.isError).toBe(true)
    expect(r.output).toContain('original page is unchanged')
    expect(deck.slides).toEqual(before)
    expect(removedPages).toEqual([1])
  })

  it('lands the new page after the original, adds its figures, then removes the original', async () => {
    const counts = new Map<number, number>()
    const { access } = pageWriterAccess(() => spec(kpi()), counts)
    const { call } = await setup([richSlide(), richSlide()], access)
    const r = await call('regenerate_slide', { slideIndex: 0, brief: 'Redo it' })
    expect(r.isError).toBeFalsy()
    expect(deck.slides).toHaveLength(2)
    // the original at 0 went: the new page moved from 1 to 0
    expect(removedPages).toEqual([0])
    expect(JSON.stringify(deck.slides[0])).toContain('PAGE1')
    expect(deck.slides[0]!.nodes.some((n) => n.type === 'group')).toBe(true)
  })

  it('stops after the page writer’s one rewrite and does not try again', async () => {
    const counts = new Map<number, number>()
    const { access } = pageWriterAccess(() => spec(kpi('Revenue in 2024 was 500', 500)), counts)
    const { call } = await setup([richSlide()], access)
    const r = await call('regenerate_slide', { slideIndex: 0, brief: 'Redo it' })
    expect(r.isError).toBe(true)
    expect(counts.get(1)).toBe(2)
    expect(r.output).toContain('refused')
  })
})

describe('write_slides with infographics', () => {
  it('returns the refused page with its reason and lands the good one', async () => {
    const built: string[] = []
    const { call } = await setup([richSlide()], {
      modelWritesSlides: () => true,
      buildPageSpec: async ({ specJson }: { specJson: string }) => {
        built.push(specJson)
        return { ok: true, marker: `M${built.length}` }
      },
      landGeneratedPages: async () => {
        deck.slides.push(slideOf([textNode(`h${nextId++}`, ['landed'])]))
        return { ok: true, pages: deck.slides.length, appendedFrom: deck.slides.length - 1 }
      },
    } as Partial<DeckAccess>)
    await call('design_deck', { topic: 'T', style: 's' })
    const r = await call('write_slides', {
      pages: [
        { title: 'Good', spec: JSON.parse(spec(kpi())) },
        { title: 'Bad', spec: JSON.parse(spec(kpi('Revenue in 2024 was 500', 500))) },
      ],
    })
    expect(r.output).toContain('"Good" is page 2')
    expect(r.output).toContain('"Bad" did not build')
    expect(r.output).toContain('not found in any material')
    expect(built).toHaveLength(1)
    expect(built[0]).not.toContain('infographic')
    expect(deck.slides[1]!.nodes.some((n) => n.type === 'group')).toBe(true)
  })

  it('asks one card for the example figures of a call', async () => {
    const { call } = await setup([richSlide()], {
      modelWritesSlides: () => true,
      buildPageSpec: async () => ({ ok: true, marker: 'M' }),
      landGeneratedPages: async () => {
        deck.slides.push(slideOf([textNode(`h${nextId++}`, ['landed'])]))
        return { ok: true, pages: deck.slides.length, appendedFrom: deck.slides.length - 1 }
      },
    } as Partial<DeckAccess>)
    await call('design_deck', { topic: 'T', style: 's' })
    const r = await call('write_slides', {
      pages: [
        { title: 'A', spec: JSON.parse(spec(kpi('', 1, true))) },
        { title: 'B', spec: JSON.parse(spec(kpi('', 2, true))) },
      ],
    })
    expect(r.isError).toBeFalsy()
    expect(conv.confirm).toHaveBeenCalledOnce()
    expect(conv.confirm).toHaveBeenCalledWith(2, undefined)
    expect(r.output).toContain('illustrative')
  })

  it('adds the infographic rules to the design sheet', async () => {
    const { call } = await setup([richSlide()], {
      modelWritesSlides: () => true,
    } as Partial<DeckAccess>)
    const sheet = await call('design_deck', { topic: 'T', style: 's' })
    expect(sheet.output).toMatch(/## Page spec[\s\S]*## Infographics/)
  })
})

// ── Charts the AI adds or changes ──

const addChart = (series: unknown[], extra: Record<string, unknown> = {}) => ({
  ops: [
    {
      op: 'addChart',
      target: { slide: 0 },
      kind: 'bar',
      categories: ['Seoul', 'Busan'],
      series,
      offset: { x: 0, y: 0, cx: 1, cy: 1 },
      dataSource: 'document',
      ...extra,
    },
  ],
})

describe('charts through apply_ops and edit_chart', () => {
  async function chartSetup(title = 'Stores') {
    const env = await setup([slideOf([...richSlide().nodes, chartNode('c1')])])
    conv.start = await captureDeckStart(deck.slides, async () => ({ title }))
    const editChart = vi.fn(async (_op: { title?: string }) => ({
      slide: deck.slides[0],
      sourceId: 'c1',
    }))
    ;(window as any).slidesApi.editChart = editChart
    return { ...env, editChart }
  }

  it('take their figures with dataSource alone: no quotes, no card', async () => {
    const { call, editChart } = await chartSetup()
    const two = [
      { name: 'Sales', values: [120, 80] },
      { name: 'Costs', values: [130, 90] },
    ]
    for (const dataSource of ['user', 'document', 'sample'])
      expect((await call('apply_ops', addChart(two, { dataSource }))).isError).toBeFalsy()
    const data = { slideIndex: 0, sourceId: 'c1', categories: ['Seoul', 'Daegu'], series: two }
    expect((await call('edit_chart', { ...data, dataSource: 'user' })).isError).toBeFalsy()
    expect((await call('edit_chart', { ...data, dataSource: 'sample' })).isError).toBeFalsy()
    expect(editChart).toHaveBeenCalledTimes(2)
    // an empty cell stays empty on its way to the chart
    const gapped = [{ name: 'Sales', values: [41, null] }]
    await call('edit_chart', { ...data, series: gapped, dataSource: 'user' })
    expect(editChart).toHaveBeenLastCalledWith(expect.objectContaining({ series: gapped }))
    const patch = { series: two, categories: ['Seoul', 'Daegu'] }
    const set = await call('apply_ops', {
      ops: [{ op: 'setChart', target: { slide: 0, el: 'c1' }, patch }],
    })
    expect(set.isError).toBeFalsy()
    expect(conv.confirm).not.toHaveBeenCalled()
    // and still need it
    const none = await call('edit_chart', data)
    expect(none.isError).toBe(true)
  })

  it('keep the example-data notice of an infographic chart until real figures replace it', async () => {
    const { call, editChart } = await chartSetup(`Stores (${INFOGRAPHIC_PHRASES.en.sample})`)
    const chart = { slideIndex: 0, sourceId: 'c1', title: 'Stores' }
    expect((await call('edit_chart', chart)).isError).toBe(true)
    expect(editChart).not.toHaveBeenCalled()
    const real = await call('edit_chart', {
      ...chart,
      series: [{ name: 'Stores', values: [41, 26] }],
      dataSource: 'user',
    })
    expect(real.isError).toBeFalsy()
    expect((await call('edit_chart', { ...chart, title: 'Stores 2024' })).isError).toBeFalsy()
  })
})

describe('figures from a table, a picture and a table typed meanwhile', () => {
  const costs = (seoul: string, busan: string) => ({
    kind: 'bar',
    title: '지역별 비용',
    sample: false,
    rows: [
      { label: '서울', text: '', value: 130, unit: '', period: '', evidence: seoul },
      { label: '부산', text: '', value: 90, unit: '', period: '', evidence: busan },
    ],
  })

  it('draws any column of an attached workbook, read the way the app reads it', async () => {
    const { call } = await setup()
    const text = await xlsxToText(
      Buffer.from(
        chartWorkbookXlsx({
          categories: ['서울', '부산'],
          series: [
            { name: '매출', values: [120, 80] },
            { name: '비용', values: [130, 90] },
          ],
        }),
      ),
    )
    const line = (name: string) => text.split('\n').find((l) => l.includes(name))!
    expect(line('서울')).toMatch(/서울 \| 120 \| 130/)
    conv.messages.push(
      {
        role: 'assistant',
        text: '',
        toolCalls: [{ id: 'a1', name: 'read_attachment', input: {} }],
      },
      {
        role: 'tool',
        results: [
          {
            id: 'a1',
            name: 'read_attachment',
            output: `File 실적.xlsx, total characters ${text.length}, this chunk covers 0-${text.length} (end of file)\n---\n${text}`,
          },
        ],
      },
    )
    const request = costs(line('서울'), line('부산'))
    const r = await call('insert_infographic', { slideIndex: 0, box: BOX, request })
    expect(r.output).toContain('Inserted the chart')
    // the sales, passed off as costs
    const wrong = { ...request, rows: request.rows.map((x, i) => ({ ...x, value: [131, 80][i]! })) }
    expect(
      (await call('insert_infographic', { slideIndex: 0, box: BOX, request: wrong })).isError,
    ).toBe(true)
  })

  const TABLE = [
    ['지역', '매출', '비용'],
    ['서울', '120', '130'],
    ['부산', '80', '90'],
  ]
  const tableNode = (rows: Array<Array<string | { redact: string }>> = TABLE) =>
    ({
      ...textNode('tb', []),
      type: 'table',
      cells: rows.flatMap((cells, r) =>
        cells.map((cell, c) => ({
          row: r,
          col: c,
          x: c * 100,
          y: r * 40,
          w: 100,
          h: 40,
          text: (
            textNode('x', [
              typeof cell === 'string' ? cell : [{ text: '비밀', redact: cell.redact }],
            ]) as unknown as { text: unknown }
          ).text,
        })),
      ),
    }) as unknown as RenderNode

  it('draws any column of a table of the deck, but nothing of a line with withheld content', async () => {
    const { call } = await setup([slideOf([...richSlide().nodes, tableNode()])])
    const input = { slideIndex: 0, box: BOX, request: costs('서울\t120\t130', '부산\t80\t90') }
    expect((await call('insert_infographic', input)).output).toContain('Inserted the chart')
    const hidden = await setup([
      slideOf([
        ...richSlide().nodes,
        tableNode([TABLE[0]!, ['서울', { redact: 'x' }, '130'], TABLE[2]!]),
      ]),
    ])
    const r = await hidden.call('insert_infographic', {
      ...input,
      request: costs('서울 130', '부산\t80\t90'),
    })
    expect(r.isError).toBe(true)
  })

  it('goes on through one card when there is no text to compare with', async () => {
    const { call } = await setup()
    // typed by the person after the conversation started; a picture leaves no text either
    deck.slides = [slideOf([...richSlide().nodes, tableNode()])]
    const refused = await call('insert_infographic', {
      slideIndex: 0,
      box: BOX,
      request: costs('서울\t120\t130', '부산\t80\t90'),
    })
    expect(refused.isError).toBe(true)
    expect(refused.output).toContain('call ask_questions with one required longText TextField')

    const values = '서울 130\n부산 90'
    const surface = {
      version: '1.0',
      createSurface: {
        surfaceId: 's',
        catalogId: QUESTION_CARD_CATALOG_ID,
        components: [
          { id: 'root', component: 'Column', children: ['v'] },
          {
            id: 'v',
            component: 'TextField',
            variant: 'longText',
            label: '비용 숫자가 맞나요?',
            value: { '@path': '/v' },
          },
        ],
        dataModel: { v: values },
      },
    }
    const card = validateQuestionSurface(surface)
    if (!card.ok) throw new Error(card.errors.join('; '))
    const output = JSON.stringify(submitAction(card.view, { v: values }, [], 0))
    conv.messages.push(
      {
        role: 'assistant',
        text: '',
        toolCalls: [{ id: 'q', name: 'ask_questions', input: surface }],
      },
      { role: 'tool', results: [{ id: 'q', name: 'ask_questions', output }] },
    )
    const ok = await call('insert_infographic', {
      slideIndex: 0,
      box: BOX,
      request: costs('서울 130', '부산 90'),
    })
    expect(ok.output).toContain('Inserted the chart')
  })
})

describe('the example-data notice of a figure from the conversation start', () => {
  const notice = INFOGRAPHIC_PHRASES.ko.sample
  const withSample = () =>
    slideOf([
      ...richSlide().nodes,
      groupNode('g1', [
        textNode('gt', ['매장 수']),
        textNode('gn', [notice]),
        textNode('gv', ['대구 18']),
      ]),
    ])

  it('may not be edited or ungrouped away while the figure stays', async () => {
    const { call } = await setup([withSample()])
    for (const op of [
      { op: 'setText', target: { slide: 0, el: 'gn' }, paragraphs: [] },
      { op: 'deleteElement', target: { slide: 0, el: 'gn' } },
      { op: 'ungroupElement', target: { slide: 0, el: 'g1' } },
      { op: 'findReplace', find: notice.slice(0, 4), replace: '' },
    ]) {
      const r = await call('apply_ops', { ops: [op] })
      expect(r.isError, JSON.stringify(op)).toBe(true)
    }
    expect(deck.sent).toHaveLength(0)
  })

  it('goes with the whole figure', async () => {
    const { call } = await setup([withSample()])
    const r = await call('apply_ops', {
      ops: [{ op: 'deleteElement', target: { slide: 0, el: 'g1' } }],
    })
    expect(r.isError).toBeFalsy()
  })

  it('is kept from edit scripts too', async () => {
    const { call } = await setup([withSample()])
    ;(window as any).slidesApi.applyEditScript = vi.fn()
    const r = await call('execute_slide_script', { slideIndex: 0, code: "setText('gn', 'real')" })
    expect(r.isError).toBe(true)
    expect((window as any).slidesApi.applyEditScript).not.toHaveBeenCalled()
  })
})

describe('textCardEvidence', () => {
  const view = {
    surfaceId: 's',
    title: 'Chart for 2023',
    inputs: [
      {
        kind: 'CheckBox' as const,
        id: 'q1',
        label: 'Draw sales of 120 billion won for 2023?',
      },
      { kind: 'TextField' as const, id: 'q2', label: 'Anything to add?' },
    ],
  }

  it('keeps the answers and drops the numbers the AI wrote into the questions', () => {
    const text = textCardEvidence('en', view as never, {
      kind: 'submit',
      answers: { q1: true, q2: 'Busan had 25 stores' },
      decideForMe: [],
    })
    expect(text).not.toContain('120')
    expect(text).not.toContain('2023')
    expect(text).toContain('Busan had 25 stores')
  })
})

describe('restoredUserText', () => {
  it('takes the numbers of the AI out of a stored card answer and keeps the answers', () => {
    const text = restoredUserText(
      '[Chart for 2023]\n- Draw sales of 120 billion won: Yes\n- Anything to add?: Busan had 25 stores',
    )
    expect(text).not.toMatch(/2023|120/)
    expect(text).toContain('Busan had 25 stores')
  })

  it('leaves any other message as it was sent', () => {
    const text = 'Sales by city:\n- Seoul: 40 stores\n- Busan: 25 stores'
    expect(restoredUserText(text)).toBe(text)
  })
})

describe('deck text colors', () => {
  it('takes the color most of the text is written in', () => {
    const slide = slideOf([textNode('a', ['A long body line']), textNode('b', ['Hi'])])
    const runs = (slide.nodes[1] as { text: { lines: Array<{ runs: Array<{ color: string }> }> } })
      .text.lines[0]!.runs
    runs[0]!.color = '#FF0000'
    expect(deckTextColor([slide])).toBe('#000000')
    expect(deckTextColor([slideOf([])])).toBeUndefined()
  })

  it('reads a page spec’s run colors', () => {
    expect(
      specTextColor({
        elements: [
          { type: 'text', paragraphs: [{ runs: [{ text: 'Long body text', color: '#d4cfbf' }] }] },
          { type: 'text', paragraphs: [{ runs: [{ text: 'Hi', color: '#FFFFFF' }] }] },
        ],
      }),
    ).toBe('#D4CFBF')
    expect(specTextColor({ elements: [] })).toBeUndefined()
  })
})
