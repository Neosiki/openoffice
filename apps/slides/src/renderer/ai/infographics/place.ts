/**
 * Places one verified infographic in a box on a slide. Nine kinds become text
 * boxes and shapes for one group, bar, line and donut become a native chart
 * with a caption text box under it. Nothing is inserted here: the result is
 * op bodies for `apply_ops`, and the caller inserts, groups and names them.
 *
 * No text is set below 14pt (decision 0222) and no text or item is cut: the
 * sizes step down from presentation sizes to 14pt, and when the content still
 * does not fit the box the result says so with the size it needs and how many
 * rows would have to go, for the model to propose a change to the user.
 */
import {
  findInfographicKind,
  formatInfographicProblems,
  INFOGRAPHIC_PHRASES,
  parseInfographicRequest,
  type InfographicPhraseLang,
  type InfographicRequest,
} from '@genoffice/pipelines/infographics'
import {
  layoutChart,
  planChart,
  type ChartInfographicKind,
  type InfographicChartBody,
  type InfographicChartStyle,
} from './chart'
import { normalizeHex, paletteOn, readableOn, usablePalette } from './color'
import { valueFormatter } from './format'
import { KIND_LAYOUTS, type KindContext } from './kinds'
import {
  NoRoom,
  paras,
  textShape,
  toElementBody,
  TYPE_TIERS,
  type Block,
  type InfographicElementBody,
  type Kit,
  type Shape,
  type TypeTier,
} from './model'
import { infographicGroupName, type GroupInfographicKind } from './names'
import { estimateSlideTextWidth, type MeasureSlideText } from './text'

/** A box on the slide canvas, in px. */
export interface SlideBox {
  x: number
  y: number
  w: number
  h: number
}

export interface SlideInfographicDeck {
  /** Accent colors (#RRGGBB), from the deck theme or the chosen template; cycled over items. */
  palette: readonly string[]
  titleFont: string
  bodyFont: string
  /** The deck's text language; the in-figure words and number format follow it. */
  lang: InfographicPhraseLang
  /** EMU per canvas px of this deck (9525 on a 1280px-wide 16:9 canvas). */
  emuPerPx: number
  /** Width in pt of a text at a size; defaults to `estimateSlideTextWidth`. */
  measureText?: MeasureSlideText
  /** The deck's text color; default a near-black. */
  textColor?: string
  /** The slide background under the box; default white. */
  background?: string
}

/** What `verifyInfographicRequest` returns on success. */
export interface VerifiedSlideInfographic {
  request: InfographicRequest
  /** Names of the material that backs the rows, for the source line. */
  sources: readonly string[]
}

export interface PlaceSlideInfographicInput {
  verified: VerifiedSlideInfographic
  box: SlideBox
  deck: SlideInfographicDeck
}

export interface SlideInfographicGroup {
  ok: true
  type: 'group'
  /** The readable name for the group, in the deck's language. */
  groupName: string
  /** `addElement` op bodies, back to front; group them all under `groupName`. */
  elements: InfographicElementBody[]
}

export interface SlideInfographicChart {
  ok: true
  type: 'chart'
  /** `addChart` op body. */
  chart: InfographicChartBody
  /** `setChart` patch to apply to the new chart. */
  chartStyle: InfographicChartStyle
  /** `addElement` body of the text box under the chart; not grouped with it. Null when it has nothing to say. */
  caption: InfographicElementBody | null
}

export interface SlideInfographicFailure {
  ok: false
  /** An English sentence for the model, naming the ways out. */
  reason: string
  /** Size in canvas px the content needs with every text at 14pt; null when the request itself is invalid. */
  needed: { w: number; h: number } | null
  /** Rows to remove so it fits the given box at 14pt; null when removing rows does not help. */
  rowsToCut: number | null
}

export type SlideInfographicResult =
  SlideInfographicGroup | SlideInfographicChart | SlideInfographicFailure

const CHART_KINDS: ReadonlySet<string> = new Set(['bar', 'line', 'donut'])
const RTL_LANGS: ReadonlySet<string> = new Set(['ar', 'he'])
const DEFAULT_TEXT = '#1F2937'
const GAP_PT = 10
/** Fit slack in px for rounding. */
const EPSILON = 0.5

interface Setup {
  request: InfographicRequest
  sources: string[]
  box: SlideBox
  lang: InfographicPhraseLang
  rtl: boolean
  emuPerPx: number
  base: Omit<Kit, 'tier'>
}

function invalid(reason: string): SlideInfographicFailure {
  return { ok: false, reason, needed: null, rowsToCut: null }
}

function finite(...values: number[]): boolean {
  return values.every((value) => typeof value === 'number' && Number.isFinite(value))
}

function setup(input: PlaceSlideInfographicInput): Setup | SlideInfographicFailure {
  const parsed = parseInfographicRequest(input.verified.request)
  if (!parsed.ok)
    return invalid(
      `The infographic request is not valid; check it with the request rules first:\n${formatInfographicProblems(parsed.problems)}`,
    )
  const { box, deck } = input
  if (!box || !finite(box.x, box.y, box.w, box.h) || box.w <= 0 || box.h <= 0)
    return invalid('The infographic box must have a finite position and a positive size in px.')
  if (!finite(deck.emuPerPx) || deck.emuPerPx <= 0)
    return invalid('The deck must give a positive EMU-per-px factor.')
  const lang: InfographicPhraseLang = deck.lang in INFOGRAPHIC_PHRASES ? deck.lang : 'en'
  const background = normalizeHex(deck.background) ?? '#FFFFFF'
  const textColor = normalizeHex(deck.textColor) ?? DEFAULT_TEXT
  return {
    request: parsed.request,
    sources: input.verified.sources.map((name) => name.trim()).filter(Boolean),
    box,
    lang,
    rtl: RTL_LANGS.has(lang),
    emuPerPx: deck.emuPerPx,
    base: {
      pt: 12700 / deck.emuPerPx,
      measure: deck.measureText ?? estimateSlideTextWidth,
      titleFont: deck.titleFont || deck.bodyFont,
      bodyFont: deck.bodyFont || deck.titleFont,
      dark: readableOn(background, textColor, textColor),
      background,
      palette: paletteOn(usablePalette(deck.palette), background),
    },
  }
}

function context(s: Setup, tier: TypeTier, request = s.request): KindContext {
  return {
    kit: { ...s.base, tier },
    request,
    fmt: valueFormatter(s.lang),
    words: INFOGRAPHIC_PHRASES[s.lang],
  }
}

/** Title, example notice, the kind's drawing and the source line, stacked in the box. */
function frame(s: Setup, ctx: KindContext, box: SlideBox): Block {
  const { kit, request, words } = ctx
  const gap = GAP_PT * kit.pt
  const shapes: Shape[] = []
  let y = box.y
  const title = textShape(
    kit,
    box.x,
    y,
    box.w,
    paras(kit, request.title, {
      size: kit.tier.title,
      bold: true,
      color: kit.dark,
      font: kit.titleFont,
    }),
  )
  shapes.push(title)
  y += title.h + gap
  if (request.sample) {
    const notice = textShape(
      kit,
      box.x,
      y,
      box.w,
      paras(kit, words.sample, { size: kit.tier.note, bold: true, color: kit.dark }),
      { stroke: { color: kit.dark, widthPt: 1 }, inset: 4 * kit.pt },
    )
    shapes.push(notice)
    y += notice.h + gap
  }
  const source = s.sources.length
    ? textShape(
        kit,
        box.x,
        0,
        box.w,
        paras(kit, `${words.source}: ${s.sources.join('; ')}`, {
          size: kit.tier.note,
          color: kit.dark,
        }),
      )
    : null
  const maxBody = box.y + box.h - y - (source ? source.h + gap : 0)
  const body = KIND_LAYOUTS[request.kind as GroupInfographicKind](ctx, box.x, y, box.w, maxBody)
  shapes.push(...body.shapes)
  y += body.height
  if (source) {
    shapes.push({ ...source, y: y + gap })
    y += gap + source.h
  }
  return { height: y - box.y, shapes }
}

function tryLayout<T>(build: () => T): T | null {
  try {
    return build()
  } catch (error) {
    if (error instanceof NoRoom) return null
    throw error
  }
}

const FLOOR = TYPE_TIERS[TYPE_TIERS.length - 1]!
const WIDTH_STEPS = [1, 1.25, 1.5, 2, 3, 4]

/** Height (and width, when the box is too narrow) the content needs at 14pt. */
function neededSize(
  s: Setup,
  measure: (box: SlideBox) => number | null,
): { w: number; h: number } | null {
  for (const step of WIDTH_STEPS) {
    const w = s.box.w * step
    const h = measure({ ...s.box, w, h: 0 })
    if (h !== null) return { w: Math.ceil(w), h: Math.ceil(h) }
  }
  return null
}

function rowsToCut(s: Setup, fits: (request: InfographicRequest) => boolean): number | null {
  const spec = findInfographicKind(s.request.kind)!
  const step = s.request.kind === 'compare' ? 2 : 1
  const n = s.request.rows.length
  for (let cut = step; n - cut >= spec.minRows; cut += step)
    if (fits({ ...s.request, rows: s.request.rows.slice(0, n - cut) })) return cut
  return null
}

function failure(
  s: Setup,
  needed: { w: number; h: number } | null,
  cut: number | null,
): SlideInfographicFailure {
  const { request, box } = s
  const size = `${Math.round(box.w)}x${Math.round(box.h)}px`
  const need = needed
    ? needed.w > box.w + EPSILON
      ? ` It needs a box of about ${needed.w}x${needed.h}px.`
      : ` It needs about ${needed.h}px of height.`
    : ''
  const ways = [
    cut !== null
      ? `show fewer items (${cut} row${cut === 1 ? '' : 's'} fewer would fit)`
      : 'show fewer items',
    'split it across slides',
    'give it a larger box',
  ]
  return {
    ok: false,
    reason:
      `The ${request.kind} infographic "${request.title}" does not fit the ${size} box with every text at 14pt or larger.${need} ` +
      `Text is never shrunk below 14pt and no item is dropped. Ask the user whether to ${ways.join(', ')}, and change nothing until they answer.`,
    needed,
    rowsToCut: cut,
  }
}

function placeGroup(s: Setup): SlideInfographicResult {
  for (const tier of TYPE_TIERS) {
    const block = tryLayout(() => frame(s, context(s, tier), s.box))
    if (block && block.height <= s.box.h + EPSILON)
      return {
        ok: true,
        type: 'group',
        groupName: infographicGroupName(s.request.kind as GroupInfographicKind, s.lang),
        elements: block.shapes.map((shape) => toElementBody(shape, s.emuPerPx, s.rtl)),
      }
  }
  const floorHeight = (box: SlideBox, request = s.request) =>
    tryLayout(() => frame(s, context(s, FLOOR, request), box).height)
  const needed = neededSize(s, (box) => floorHeight(box))
  const cut = rowsToCut(s, (request) => {
    const h = floorHeight(s.box, request)
    return h !== null && h <= s.box.h + EPSILON
  })
  return failure(s, needed, cut)
}

function placeChart(s: Setup): SlideInfographicResult {
  const ctx = context(s, FLOOR)
  const heightFor = (box: SlideBox, request = s.request) =>
    tryLayout(() => {
      const plan = planChart({ ...ctx, request }, request.rows, s.sources, box.w)
      return layoutChart(ctx.kit, plan, box, s.emuPerPx).height
    })
  const plan = tryLayout(() => planChart(ctx, s.request.rows, s.sources, s.box.w))
  const placed = plan ? tryLayout(() => layoutChart(ctx.kit, plan, s.box, s.emuPerPx)) : null
  if (placed && placed.height <= s.box.h + EPSILON)
    return {
      ok: true,
      type: 'chart',
      chart: placed.chart,
      chartStyle: placed.style,
      caption: placed.caption ? toElementBody(placed.caption, s.emuPerPx, s.rtl) : null,
    }
  const needed = neededSize(s, (box) => heightFor(box))
  const cut = rowsToCut(s, (request) => {
    const h = heightFor(s.box, request)
    return h !== null && h <= s.box.h + EPSILON
  })
  return failure(s, needed, cut)
}

/**
 * Lays out one verified infographic request in `box`. The request is parsed
 * again, so one that skipped verification is refused rather than placed.
 */
export function placeSlideInfographic(input: PlaceSlideInfographicInput): SlideInfographicResult {
  const s = setup(input)
  if ('ok' in s) return s
  return CHART_KINDS.has(s.request.kind as ChartInfographicKind) ? placeChart(s) : placeGroup(s)
}
