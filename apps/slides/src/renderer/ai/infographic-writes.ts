/**
 * Writing slide infographics (decision 0241, PPTX side). Every path that puts an infographic on a slide goes
 * through here: the page writer of generate_deck and regenerate_slide,
 * write_slides, and insert_infographic. A request is verified against the
 * conversation's material, laid out (`./infographics`) and inserted with
 * the ordinary `apply_ops` transactions; a failure part way removes what
 * was inserted, so the deck ends as it was. Nothing but standard shapes,
 * text boxes, groups and charts reaches the deck.
 */
import {
  formatInfographicProblems,
  hasInfographicSampleNotice,
  INFOGRAPHIC_PHRASE_LANGS,
  verifyInfographicRequest,
  WITHHELD_MARK,
  type InfographicPhraseLang,
  type InfographicSourceText,
} from '@genoffice/pipelines/infographics'
import type { GroupRenderNode, RenderNode, RenderSlide } from '@genoffice/pptx-render'
import type { ApplyTxnOp, ApplyTxnResult } from '../../shared/ipc'
import type { SampleNoticeGroup } from './infographic-evidence'
import { CONFIRM_FIGURES } from './infographic-confirm'
import { INFOGRAPHIC_ELEMENT_TYPE } from './infographic-guide'
import {
  MIN_TEXT_PT,
  placeSlideInfographic,
  type InfographicChartStyle,
  type InfographicElementBody,
  type MeasureSlideText,
  type SlideBox,
  type SlideInfographicChart,
  type SlideInfographicGroup,
} from './infographics'

/**
 * What the infographic paths need from the panel: the material, the deck's
 * look, the conversation's starting deck, and the person's confirmation.
 * Absent on a surface that does not offer infographics.
 */
export interface InfographicKit {
  /**
   * The conversation's material and the deck text that still stands since
   * the conversation started. `deck` is the deck to align with: the one a
   * tool call started on, so pages it lands do not take evidence away from
   * its later pages; absent, the deck as it is now.
   */
  sources(deck?: readonly RenderSlide[]): InfographicSourceText[]
  /** ids of the charts that were example figures when the conversation started; edits keep it up to date */
  sampleCharts(): Set<string>
  /** groups that showed an example-data notice when the conversation started */
  sampleGroups(): readonly SampleNoticeGroup[]
  /** accent colors and fonts the figures take: the chosen template's, else the deck's */
  look(): Promise<{ palette: readonly string[]; titleFont: string; bodyFont: string }>
  /** the screen language, for figure phrases when the deck's language cannot be told */
  uiLang(): string
  measureText?: MeasureSlideText
  /** asks the person whether example figures may go in; false when declined or closed */
  confirmSamples?(count: number, signal?: AbortSignal): Promise<boolean>
}

export type TxnRunner = (op: ApplyTxnOp) => Promise<ApplyTxnResult | null | undefined>

/** One infographic ready to insert: laid out, checked, and whether it holds example figures. */
export interface PreparedInfographic {
  placed: SlideInfographicGroup | SlideInfographicChart
  sample: boolean
  title: string
}

export type PrepareResult = { ok: true; item: PreparedInfographic } | { ok: false; reason: string }

/** EMU per canvas px of the page writer's 1280px-wide canvas on a 16:9 page. */
export const SPEC_EMU_WIDTH = 12192000

// ── The deck's language, by script ───────────────────────────────────

const LATIN_LANGS: ReadonlySet<string> = new Set([
  'en',
  'fr',
  'de',
  'es',
  'id',
  'pt',
  'it',
  'pl',
  'cs',
  'nl',
  'ms',
  'vi',
  'tr',
])

const isPhraseLang = (lang: string): lang is InfographicPhraseLang =>
  (INFOGRAPHIC_PHRASE_LANGS as readonly string[]).includes(lang)

/**
 * The language a figure's fixed words take. The render tree carries no
 * language tags, so the deck's text is read by script: the script most of
 * its letters are in picks the language; Latin and Han text take the screen
 * language when it writes that script, else English or Simplified Chinese.
 */
export function deckLanguage(text: string, uiLang: string): InfographicPhraseLang {
  const counts: Record<string, number> = {}
  const add = (key: string) => (counts[key] = (counts[key] ?? 0) + 1)
  for (const ch of text) {
    const c = ch.codePointAt(0)!
    if (
      (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0x1100 && c <= 0x11ff) ||
      (c >= 0x3130 && c <= 0x318f)
    )
      add('ko')
    else if (c >= 0x3040 && c <= 0x30ff) add('kana')
    else if (c >= 0x4e00 && c <= 0x9fff) add('han')
    else if (c >= 0x0e00 && c <= 0x0e7f) add('th')
    else if (c >= 0x0600 && c <= 0x06ff) add('ar')
    else if (c >= 0x0590 && c <= 0x05ff) add('he')
    else if (c >= 0x0900 && c <= 0x097f) add('hi')
    else if (c >= 0x0400 && c <= 0x04ff) add('ru')
    else if (/\p{Script=Latin}/u.test(ch)) add('latin')
  }
  const kana = counts.kana ?? 0
  const scores: Array<[string, number]> = [
    ['ko', counts.ko ?? 0],
    ['ja', kana > 0 ? kana + (counts.han ?? 0) : 0],
    ['han', kana > 0 ? 0 : (counts.han ?? 0)],
    ['th', counts.th ?? 0],
    ['ar', counts.ar ?? 0],
    ['he', counts.he ?? 0],
    ['hi', counts.hi ?? 0],
    ['ru', counts.ru ?? 0],
    ['latin', counts.latin ?? 0],
  ]
  const [best, score] = scores.reduce((a, b) => (b[1] > a[1] ? b : a))
  const ui = isPhraseLang(uiLang) ? uiLang : 'en'
  if (score === 0) return ui
  if (best === 'han') return ui === 'zh' || ui === 'zh-TW' ? ui : 'zh'
  if (best === 'latin') return LATIN_LANGS.has(ui) ? ui : 'en'
  return best as InfographicPhraseLang
}

/** Every text of a deck, for telling its language. */
export function deckText(slides: readonly RenderSlide[]): string {
  const out: string[] = []
  const walk = (nodes: readonly RenderNode[]) => {
    for (const node of nodes) {
      if (node.type === 'group') walk(node.children)
      else if (node.type === 'shape' || node.type === 'text')
        for (const line of node.text?.lines ?? [])
          for (const run of line.runs) if (!run.redact) out.push(run.text)
    }
  }
  for (const slide of slides) walk(slide.nodes)
  return out.join(' ')
}

/** The deck's own fonts when nothing else names them: the largest text's font and the most used one. */
export function dominantDeckFonts(slides: readonly RenderSlide[]): {
  titleFont: string
  bodyFont: string
} {
  const chars = new Map<string, number>()
  let largest = { font: '', size: 0 }
  const walk = (nodes: readonly RenderNode[]) => {
    for (const node of nodes) {
      if (node.type === 'group') walk(node.children)
      else if (node.type === 'shape' || node.type === 'text')
        for (const line of node.text?.lines ?? [])
          for (const run of line.runs) {
            if (run.isBullet || !run.fontFamily || !run.text.trim()) continue
            chars.set(run.fontFamily, (chars.get(run.fontFamily) ?? 0) + run.text.length)
            if (run.fontSizePx > largest.size)
              largest = { font: run.fontFamily, size: run.fontSizePx }
          }
    }
  }
  for (const slide of slides) walk(slide.nodes)
  const body = [...chars.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
  return { titleFont: largest.font || body, bodyFont: body || largest.font }
}

/** The color most of the slides' text is written in (bullets aside), if any. */
export function deckTextColor(slides: readonly RenderSlide[]): string | undefined {
  const chars = new Map<string, number>()
  const walk = (nodes: readonly RenderNode[]) => {
    for (const node of nodes) {
      if (node.type === 'group') walk(node.children)
      else if (node.type === 'shape' || node.type === 'text')
        for (const line of node.text?.lines ?? [])
          for (const run of line.runs) {
            if (run.isBullet || !run.text.trim() || !/^#[0-9a-f]{6}/i.test(run.color ?? ''))
              continue
            const color = run.color.slice(0, 7).toUpperCase()
            chars.set(color, (chars.get(color) ?? 0) + run.text.trim().length)
          }
    }
  }
  for (const slide of slides) walk(slide.nodes)
  return [...chars.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
}

/** The color most of a page spec's run text is written in, if any. */
export function specTextColor(spec: unknown): string | undefined {
  const chars = new Map<string, number>()
  const walk = (value: unknown, depth: number) => {
    if (depth > 8 || value === null || typeof value !== 'object') return
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1)
      return
    }
    const rec = value as Record<string, unknown>
    if (
      typeof rec.text === 'string' &&
      rec.text.trim() &&
      typeof rec.color === 'string' &&
      /^#[0-9a-f]{6}$/i.test(rec.color)
    ) {
      const color = rec.color.toUpperCase()
      chars.set(color, (chars.get(color) ?? 0) + rec.text.trim().length)
    }
    for (const item of Object.values(rec)) walk(item, depth + 1)
  }
  walk(spec, 0)
  return [...chars.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
}

/** A slide's background when it is one solid color. */
export function solidBackground(slide: RenderSlide | undefined): string | undefined {
  const bg = slide?.background
  return bg && bg.kind === 'solid' && /^#[0-9a-f]{6}/i.test(bg.color)
    ? bg.color.slice(0, 7)
    : undefined
}

// ── Verify and lay out ────────────────────────────────────────────────

/** The material split at withheld marks, so no quote reaches across one. */
export function splitSources(sources: readonly InfographicSourceText[]): InfographicSourceText[] {
  return sources.flatMap((source) =>
    source.text
      .split(WITHHELD_MARK)
      .filter((part) => part.trim() !== '')
      .map((text) => ({ name: source.name, text })),
  )
}

const NOT_FOUND_PROBE = 'not found in any material'

const CHECK_ADVICE =
  "Quote each row's evidence word for word from the material of this conversation (the user's messages and answers, attachments, read_url and web_search results, and text that was already in this deck when the conversation started), with the label, value, unit and period as that passage states them; from a table, quote its whole line and name the value's column in the title, text or period."

const NOT_FOUND_ADVICE =
  'Text you wrote or changed in the deck during this conversation, anything a model wrote (replies, briefs, plans, context) and the numbers of charts in the deck are not evidence. Do not quote the same passage again.'

export interface PlacementInput {
  request: unknown
  box: SlideBox
  /** EMU per px of the box's coordinates */
  emuPerPx: number
  /** text of the deck or page the figure joins, for its language */
  langText: string
  background?: string
  /** the color the page's own text is written in */
  textColor?: string
  /** the deck the tool call started on (see `InfographicKit.sources`) */
  deck?: readonly RenderSlide[]
}

/**
 * Checks one request against the material and lays it out in its box.
 * Example figures pass here; the caller asks the person before inserting
 * them (`PreparedInfographic.sample`).
 */
export async function prepareInfographic(
  kit: InfographicKit,
  input: PlacementInput,
  sources: readonly InfographicSourceText[] = splitSources(kit.sources(input.deck)),
): Promise<PrepareResult> {
  const verified = verifyInfographicRequest(input.request, sources, { sampleAllowed: true })
  if (!verified.ok) {
    const notFound = verified.problems.some((p) => p.reason.includes(NOT_FOUND_PROBE))
    return {
      ok: false,
      reason: `${formatInfographicProblems(verified.problems)}\n${CHECK_ADVICE}${notFound ? `\n${NOT_FOUND_ADVICE}` : ''}\n${CONFIRM_FIGURES}`,
    }
  }
  const { request } = verified
  const look = await kit.look()
  const words = [request.title, ...request.rows.flatMap((r) => [r.label, r.text])].join(' ')
  const placed = placeSlideInfographic({
    verified: { request, sources: verified.sources },
    box: input.box,
    deck: {
      palette: look.palette,
      titleFont: look.titleFont,
      bodyFont: look.bodyFont,
      lang: deckLanguage(`${input.langText} ${words}`, kit.uiLang()),
      emuPerPx: input.emuPerPx,
      ...(kit.measureText ? { measureText: kit.measureText } : {}),
      ...(input.background ? { background: input.background } : {}),
      ...(input.textColor ? { textColor: input.textColor } : {}),
    },
  })
  if (!placed.ok) return { ok: false, reason: placed.reason }
  return { ok: true, item: { placed, sample: request.sample, title: request.title } }
}

/** How many of the prepared figures hold example data. */
export const sampleCount = (items: readonly PreparedInfographic[]): number =>
  items.filter((item) => item.sample).length

// ── Infographic elements of a page spec ───────────────────────────────

export interface DetachedInfographic {
  /** position among the spec's elements, for messages */
  index: number
  box: SlideBox
  request: unknown
}

export type DetachResult =
  | { ok: true; specJson: string; spec: unknown; items: DetachedInfographic[] }
  | { ok: false; error: string }

/** The end of the JSON object that starts at `start`, strings respected; -1 when unbalanced. */
function matchingBrace(text: string, start: number): number {
  let depth = 0
  let inString = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (ch === '\\') i++
      else if (ch === '"') inString = false
    } else if (ch === '"') inString = true
    else if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) return i
  }
  return -1
}

function parseSpecText(text: string): unknown {
  const start = text.indexOf('{')
  if (start < 0) return undefined
  const matched = matchingBrace(text, start)
  const end = matched >= 0 ? matched : text.lastIndexOf('}')
  if (end <= start) return undefined
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return undefined
  }
}

const finiteBox = (el: Record<string, unknown>) =>
  ['x', 'y', 'w', 'h'].every((k) => typeof el[k] === 'number' && Number.isFinite(el[k]))

/**
 * Takes the infographic elements out of a page spec (text or object): the
 * page is built without them and they are inserted after it lands. A spec
 * without any comes back as it was; one that cannot be read is passed on for
 * the page builder to refuse with its own reason.
 */
export function detachInfographics(spec: unknown): DetachResult {
  const asText = typeof spec === 'string'
  if (asText && !spec.includes(INFOGRAPHIC_ELEMENT_TYPE))
    return { ok: true, specJson: spec, spec, items: [] }
  const root = asText ? parseSpecText(spec) : spec
  const passThrough = (): DetachResult => ({
    ok: true,
    specJson: asText ? spec : JSON.stringify(spec ?? null),
    spec,
    items: [],
  })
  if (!root || typeof root !== 'object' || Array.isArray(root)) return passThrough()
  const elements = (root as { elements?: unknown }).elements
  if (!Array.isArray(elements)) return passThrough()
  const items: DetachedInfographic[] = []
  const rest: unknown[] = []
  elements.forEach((el, index) => {
    const record = el && typeof el === 'object' ? (el as Record<string, unknown>) : null
    if (record?.type !== INFOGRAPHIC_ELEMENT_TYPE) {
      rest.push(el)
      return
    }
    items.push({
      index,
      box: finiteBox(record)
        ? {
            x: record.x as number,
            y: record.y as number,
            w: record.w as number,
            h: record.h as number,
          }
        : { x: NaN, y: NaN, w: NaN, h: NaN },
      request: record.request,
    })
  })
  if (items.length === 0) return passThrough()
  const bad = items.find((item) => !finiteBox(item.box as unknown as Record<string, unknown>))
  if (bad)
    return {
      ok: false,
      error: `elements[${bad.index}] (infographic) needs a finite x, y, w and h in px.`,
    }
  if (rest.length === 0)
    return {
      ok: false,
      error:
        'The page holds nothing but infographics; it needs its other elements too (at least the page heading, outside the infographic box).',
    }
  const detached = { ...(root as Record<string, unknown>), elements: rest }
  return { ok: true, specJson: JSON.stringify(detached), spec: detached, items }
}

/** Every infographic of a page checked and laid out; the reasons of all that fail. */
export async function preparePageInfographics(
  kit: InfographicKit,
  items: readonly DetachedInfographic[],
  page: {
    emuPerPx: number
    langText: string
    background?: string
    textColor?: string
    /** the deck the tool call started on (see `InfographicKit.sources`) */
    deck?: readonly RenderSlide[]
  },
): Promise<{ ok: true; items: PreparedInfographic[] } | { ok: false; reason: string }> {
  const sources = splitSources(kit.sources(page.deck))
  const prepared: PreparedInfographic[] = []
  const failures: string[] = []
  for (const [n, item] of items.entries()) {
    const r = await prepareInfographic(
      kit,
      {
        request: item.request,
        box: item.box,
        emuPerPx: page.emuPerPx,
        langText: page.langText,
        ...(page.background ? { background: page.background } : {}),
        ...(page.textColor ? { textColor: page.textColor } : {}),
      },
      sources,
    )
    if (r.ok) prepared.push(r.item)
    else
      failures.push(
        `Infographic ${n + 1} of ${items.length} (elements[${item.index}]):\n${r.reason}`,
      )
  }
  if (failures.length > 0)
    return {
      ok: false,
      reason: `The page's infographics were refused, so the page was not built.\n${failures.join('\n\n')}`,
    }
  return { ok: true, items: prepared }
}

/** A page spec's background when it is one color. */
export function specBackground(spec: unknown): string | undefined {
  const bg = (spec as { background?: unknown } | null)?.background
  return typeof bg === 'string' && /^#[0-9a-f]{6}$/i.test(bg) ? bg : undefined
}

// ── Inserting ─────────────────────────────────────────────────────────

/** Ops one apply_ops transaction takes at most. */
export const TXN_MAX_OPS = 50

class InsertFailure extends Error {}

function chunks<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

/** The chart style as `addChart` fields; per-point colors as series → point arrays. */
export function chartStyleFields(style: InfographicChartStyle): Record<string, unknown> {
  const out: Record<string, unknown> = { legendPos: style.legendPos, dataLabels: style.dataLabels }
  if (style.valAxisTitle) out.valAxisTitle = style.valAxisTitle
  if (style.catAxisTitle) out.catAxisTitle = style.catAxisTitle
  if (style.textColor) out.textColor = style.textColor
  if (style.dataLabelFormat && style.dataLabels) out.dataLabelFormat = style.dataLabelFormat
  if (style.pointColors) {
    const rows: Array<Array<string | null> | null> = []
    for (const [series, points] of Object.entries(style.pointColors)) {
      const row: Array<string | null> = []
      for (const [point, color] of Object.entries(points)) row[Number(point)] = color
      rows[Number(series)] = Array.from(row, (c) => c ?? null)
    }
    out.pointColors = Array.from(rows, (r) => r ?? null)
  }
  return out
}

/** An `addElement` op for a laid-out shape; a run without a font takes the theme's. */
function elementOp(
  target: { slide: number },
  body: InfographicElementBody,
): Record<string, unknown> {
  const paragraphs = body.paragraphs?.map((p) => ({
    ...p,
    runs: p.runs.map(({ fontFamily, ...run }) => (fontFamily ? { ...run, fontFamily } : run)),
  }))
  return { op: 'addElement', target, ...body, ...(paragraphs ? { paragraphs } : {}) }
}

/** Text compared without white space: a laid-out line drops the space it wrapped at. */
const squash = (text: string) => text.replace(/\s+/g, '')

/** The text of a laid-out element. */
function bodyText(body: InfographicElementBody): string {
  return squash((body.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')).join(''))
}

/** The durable id of the last top-level text element on a slide with this text, skipping `taken`. */
function textNodeId(
  slide: RenderSlide | undefined,
  text: string,
  taken: ReadonlySet<string>,
): string | null {
  const nodes = slide?.nodes ?? []
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i]!
    if (node.type !== 'shape' && node.type !== 'text') continue
    const id = node.durableId ?? node.sourceId
    if (taken.has(id)) continue
    const own = (node.text?.lines ?? []).map((line) => line.runs.map((r) => r.text).join(''))
    if (squash(own.join('')) === text) return id
  }
  return null
}

export type InsertResult =
  | { ok: true; created: string[]; slides: RenderSlide[] | null }
  | {
      ok: false
      error: string
      /** the compensation removed everything inserted: the deck is as it was */
      restored: boolean
    }

/** The durable id of the element an id names among these nodes; null when none has one. */
function durableIdIn(nodes: readonly RenderNode[], id: string): string | null {
  for (const node of nodes) {
    if (node.sourceId === id || node.durableId === id) return node.durableId ?? null
    if (node.type === 'group') {
      const hit = durableIdIn(node.children, id)
      if (hit) return hit
    }
  }
  return null
}

/**
 * The ids to hold an element by across transactions: its durable id where it
 * has one. A parse-time id changes whenever the page is parsed again (a chart
 * insert does that), so the ids of elements inserted or named earlier would
 * no longer find them.
 */
export function durableIds(slide: RenderSlide | undefined, ids: readonly string[]): string[] {
  return ids.map((id) => (slide ? durableIdIn(slide.nodes, id) : null) ?? id)
}

/**
 * Inserts prepared infographics on one slide: a group's shapes (batches of
 * at most 50 ops), then the group of the returned ids, then its name; a
 * chart with its style and the caption under it. With `replace`, those
 * elements are deleted last; name them by durable id (`durableIds`). When a
 * step fails, everything inserted so far is deleted again, so the deck is
 * left as it was. Elements are held by durable id between transactions.
 */
export async function insertInfographics(args: {
  slideIndex: number
  items: readonly PreparedInfographic[]
  replace?: readonly string[]
  applyTxn: TxnRunner
  onDeck?: (slides: RenderSlide[]) => void
}): Promise<InsertResult> {
  const { slideIndex, applyTxn } = args
  const target = { slide: slideIndex }
  let created: string[] = []
  let slides: RenderSlide[] | null = null
  const run = async (ops: unknown[]) => {
    const r = await applyTxn({ ops })
    if (!r || !r.applied)
      throw new InsertFailure(r?.failures?.[0]?.error ?? 'the transaction could not be applied')
    if (r.slides) {
      slides = r.slides
      args.onDeck?.(r.slides)
    }
    const page = r.slides?.[slideIndex]
    return (r.records ?? []).map((rec) =>
      rec.created ? { ...rec, created: durableIds(page, rec.created) } : rec,
    )
  }
  try {
    for (const item of args.items) {
      const placed = item.placed
      if (placed.type === 'group') {
        const ids: string[] = []
        for (const batch of chunks(placed.elements, TXN_MAX_OPS)) {
          const records = await run(batch.map((body) => elementOp(target, body)))
          const minted = records.flatMap((rec) => rec.created ?? [])
          ids.push(...minted)
          created.push(...minted)
        }
        if (ids.length !== placed.elements.length)
          throw new InsertFailure('the infographic shapes did not all come back with an id')
        let top = ids[0]!
        if (ids.length >= 2) {
          const records = await run([{ op: 'groupElements', target, els: ids }])
          const group = records.flatMap((rec) => rec.created ?? [])[0]
          if (!group) throw new InsertFailure('the infographic shapes could not be grouped')
          created = [...created.filter((id) => !ids.includes(id)), group]
          top = group
        }
        await run([{ op: 'renameElement', target: { ...target, el: top }, name: placed.groupName }])
      } else {
        // The caption goes in before the chart: inserting the chart parses the page
        // again, and only a parsed text box carries the insets it was written with
        // (a fresh one is laid out with the default insets until then, which the
        // layout check reads as overflow). The parse renumbers the caption, so it is
        // found again by its text.
        const caption = placed.caption
        const ops: unknown[] = [
          ...(caption ? [elementOp(target, caption)] : []),
          {
            op: 'addChart',
            target,
            ...placed.chart,
            ...chartStyleFields(placed.chartStyle),
            textSizePt: MIN_TEXT_PT,
          },
        ]
        const records = await run(ops)
        const chartIds = records.at(-1)?.created ?? []
        created.push(...chartIds)
        if (caption) {
          const found = slides
            ? textNodeId(
                (slides as RenderSlide[])[slideIndex],
                bodyText(caption),
                new Set([...created, ...chartIds]),
              )
            : null
          created.push(...(found ? [found] : (records[0]?.created ?? [])))
        }
      }
    }
    if (args.replace?.length)
      await run(args.replace.map((id) => ({ op: 'deleteElement', target: { ...target, el: id } })))
    return { ok: true, created, slides }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    let restored = true
    for (const batch of chunks(created, TXN_MAX_OPS)) {
      const r = await applyTxn({
        ops: batch.map((id) => ({ op: 'deleteElement', target: { ...target, el: id } })),
      }).catch(() => null)
      if (!r || !r.applied) restored = false
      else if (r.slides) args.onDeck?.(r.slides)
    }
    return { ok: false, error, restored }
  }
}

/**
 * Removes a page that landed but whose infographics could not go in. When it
 * is the deck's only page, a blank page takes its place, so a deck is never
 * empty.
 */
export async function removeLandedPage(
  slideIndex: number,
  pageCount: number,
  applyTxn: TxnRunner,
  onDeck?: (slides: RenderSlide[]) => void,
): Promise<boolean> {
  const ops =
    pageCount <= 1
      ? [
          { op: 'addBlankSlide', target: { slide: slideIndex } },
          { op: 'deleteSlide', target: { slide: slideIndex } },
        ]
      : [{ op: 'deleteSlide', target: { slide: slideIndex } }]
  const r = await applyTxn({ ops }).catch(() => null)
  if (!r || !r.applied) return false
  if (r.slides) onDeck?.(r.slides)
  return true
}

// ── Example-data notices that were there when the conversation started ──

interface ProtectedGroup {
  slideIndex: number
  group: GroupRenderNode
  noticeIds: ReadonlySet<string>
}

const idsOf = (node: RenderNode) => [node.durableId, node.sourceId].filter(Boolean) as string[]

/** The start-of-conversation notice groups still in the deck, where they are now. */
function protectedGroups(
  slides: readonly RenderSlide[],
  groups: readonly SampleNoticeGroup[],
): ProtectedGroup[] {
  const out: ProtectedGroup[] = []
  slides.forEach((slide, slideIndex) => {
    const walk = (nodes: readonly RenderNode[]) => {
      for (const node of nodes) {
        if (node.type !== 'group') continue
        const hit = groups.find((g) => idsOf(node).some((id) => g.ids.includes(id)))
        if (hit) out.push({ slideIndex, group: node, noticeIds: new Set(hit.noticeIds) })
        else walk(node.children)
      }
    }
    walk(slide.nodes)
  })
  return out
}

function subtreeHas(node: RenderNode, id: string): RenderNode | null {
  if (idsOf(node).includes(id)) return node
  if (node.type === 'group')
    for (const child of node.children) {
      const hit = subtreeHas(child, id)
      if (hit) return hit
    }
  return null
}

const NOTICE_PROBLEM =
  'it would remove or change the example-data notice of a figure that was in the deck when this conversation started, while the figure stays. The notice tells readers its numbers are not real; it stays as long as the figure does. Delete the whole figure if it should go, or leave the notice as it is.'

/** The notice node an id names inside a protected group on the given slides; null when none. */
function noticeNodeAt(
  slideIndex: number | null,
  id: string,
  slides: readonly RenderSlide[],
  groups: readonly SampleNoticeGroup[],
): { group: ProtectedGroup; isGroup: boolean } | null {
  for (const g of protectedGroups(slides, groups)) {
    if (slideIndex !== null && g.slideIndex !== slideIndex) continue
    if (idsOf(g.group).includes(id)) return { group: g, isGroup: true }
    const hit = subtreeHas(g.group, id)
    if (hit && idsOf(hit).some((x) => g.noticeIds.has(x))) return { group: g, isGroup: false }
  }
  return null
}

/**
 * Whether one `apply_ops` op would take away or change the example-data
 * notice of a figure that showed one when the conversation started: an edit
 * of the notice's shape, ungrouping the figure, a replacement inside the
 * notice, or a chart title without the notice. Deleting the whole figure is
 * fine. Null when the op may run.
 */
export function noticeOpProblem(
  op: Record<string, unknown>,
  slides: readonly RenderSlide[],
  groups: readonly SampleNoticeGroup[],
  sampleChart: (ids: readonly string[]) => boolean,
): string | null {
  const name = String(op.op ?? '')
  if (name === 'findReplace') {
    const find = typeof op.find === 'string' ? op.find : ''
    if (!find) return null
    const needle = op.matchCase === true ? find : find.toLowerCase()
    for (const g of protectedGroups(slides, groups)) {
      const walk = (node: RenderNode): boolean => {
        if (node.type === 'group') return node.children.some(walk)
        if (!idsOf(node).some((id) => g.noticeIds.has(id))) return false
        if (node.type !== 'shape' && node.type !== 'text') return false
        const text = (node.text?.lines ?? [])
          .map((l) => l.runs.map((r) => r.text).join(''))
          .join('\n')
        return (op.matchCase === true ? text : text.toLowerCase()).includes(needle)
      }
      if (walk(g.group)) return NOTICE_PROBLEM
    }
    return null
  }
  const target = (op.target ?? {}) as { slide?: unknown; el?: unknown }
  const el = typeof target.el === 'string' ? target.el : null
  if (!el) return null
  const slideIndex = typeof target.slide === 'number' ? target.slide : null
  const hit = noticeNodeAt(slideIndex, el, slides, groups)
  if (hit) {
    if (!hit.isGroup) return NOTICE_PROBLEM
    if (name === 'ungroupElement' || name === 'setText') return NOTICE_PROBLEM
  }
  if (name === 'setChart') {
    // new data makes it another chart; the notice was about the old figures
    const patch = (op.patch ?? {}) as { title?: unknown; series?: unknown }
    if (patch.series === undefined && noticeChartTitleProblem(patch.title))
      if (chartIdsAt(slideIndex, el, slides).some((ids) => sampleChart(ids))) return NOTICE_PROBLEM
  }
  return null
}

/** The ids of the charts an id names, on one slide or any. */
function chartIdsAt(
  slideIndex: number | null,
  id: string,
  slides: readonly RenderSlide[],
): string[][] {
  const out: string[][] = []
  slides.forEach((slide, i) => {
    if (slideIndex !== null && i !== slideIndex) return
    for (const node of slide.nodes)
      if (node.type === 'chart' && idsOf(node).includes(id)) out.push(idsOf(node))
  })
  return out
}

/** Whether an edit script touches the notice of a start-of-conversation example figure. */
export function noticeScriptProblem(
  slideIndex: number,
  ids: readonly string[],
  slides: readonly RenderSlide[],
  groups: readonly SampleNoticeGroup[],
): string | null {
  for (const id of ids) {
    const hit = noticeNodeAt(slideIndex, id, slides, groups)
    if (hit && !hit.isGroup) return NOTICE_PROBLEM
  }
  return null
}

/** Why a new title of a chart that was an example when the conversation started may not go in; null when it may. */
export function noticeChartTitleProblem(title: unknown): string | null {
  return title === undefined || title === null || hasInfographicSampleNotice(String(title))
    ? null
    : NOTICE_PROBLEM
}
