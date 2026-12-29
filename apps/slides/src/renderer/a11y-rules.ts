/**
 * What in a deck keeps people from it who listen to it, or see it badly. Which objects count, and
 * when the order they are read in is questioned, is what PowerPoint for Windows was measured to do;
 * the contrast is that of WCAG 2 (4.5:1, large text 3:1), which PowerPoint names but did not report.
 */
import type { ObjectFacts, SlideFacts } from '@genoffice/pptx-engine'
import type { RenderFill, RenderNode, RenderSlide, ShapeRenderNode } from '@genoffice/pptx-render'
import type { SectionInfo } from '../shared/ipc'

/** In the order they are listed */
export const A11Y_RULES = [
  'contrast',
  'altMissing',
  'tableHeader',
  'titleMissing',
  'titleDuplicate',
  'readingOrder',
  'sectionName',
  'sectionDuplicate',
] as const
export type A11yRule = (typeof A11Y_RULES)[number]

export interface A11yIssue {
  rule: A11yRule
  slideIndex: number
  /** the object it is about, if it is about one */
  sourceId?: string
  name?: string
  sectionId?: string
  /** contrast: what it is, what it is to be, and a shade of the same colour that has it */
  ratio?: number
  /** the one colour of its text, when it can be set for all of it */
  readable?: string
}

// ── Contrast ─────────────────────────────────────────────────────────────

type Rgb = [number, number, number]

/** An opaque colour, or null */
function rgbOf(color: string | undefined): Rgb | null {
  const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color ?? '')
  if (hex) {
    if (hex[2] && parseInt(hex[2], 16) < 230) return null
    return [0, 2, 4].map((i) => parseInt(hex[1]!.slice(i, i + 2), 16)) as Rgb
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(color ?? '')
  const parts = rgb?.[1]!
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number)
  if (!parts || parts.length < 3 || parts.some(Number.isNaN)) return null
  return (parts[3] ?? 1) < 0.9 ? null : (parts.slice(0, 3) as Rgb)
}

const luminance = (rgb: Rgb): number => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** The colour itself made darker or lighter until it can be read on `behind` */
export function readableShade(color: Rgb, behind: Rgb, wanted: number): string {
  const ends: Rgb[] = [
    [0, 0, 0],
    [255, 255, 255],
  ]
  const end =
    contrastRatio(ends[0]!, behind) >= contrastRatio(ends[1]!, behind) ? ends[0]! : ends[1]!
  for (let k = 1; k <= 20; k++) {
    const shade = color.map((v, i) => Math.round(v + ((end[i]! - v) * k) / 20)) as Rgb
    if (contrastRatio(shade, behind) >= wanted) return toHex(shade)
  }
  return toHex(end)
}
const toHex = (rgb: Rgb): string =>
  `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase()

interface Rect {
  x: number
  y: number
  w: number
  h: number
}
const meets = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const holds = (a: Rect, b: Rect): boolean =>
  a.x <= b.x + 1 && a.y <= b.y + 1 && a.x + a.w >= b.x + b.w - 1 && a.y + a.h >= b.y + b.h - 1

const solid = (fill: RenderFill | undefined): Rgb | null =>
  fill?.kind === 'solid' ? rgbOf(fill.color) : null
const shows = (fill: RenderFill | undefined): boolean => !!fill && fill.kind !== 'none'

/** Where the lines of a text box are on the slide */
function inkOf(node: ShapeRenderNode): Rect | null {
  const { box, text } = node
  if (!text?.lines.length) return null
  if (box.rotationDeg || text.vert) return box
  const runs = text.lines.flatMap((l) => l.runs.filter((r) => r.text.trim()))
  if (!runs.length) return null
  const left = Math.min(...runs.map((r) => r.x))
  const right = Math.max(...runs.map((r) => r.x + r.widthPx))
  const top = Math.min(...text.lines.map((l) => l.top))
  const bottom = Math.max(...text.lines.map((l) => l.top + l.height))
  return {
    x: box.x + text.insets.l + left,
    y: box.y + text.insets.t + top,
    w: right - left,
    h: bottom - top,
  }
}

/** The one colour behind `ink`, or null when it is a picture, a gradient, or more than one */
function behind(ink: Rect, below: RenderNode[], slide: RenderSlide): Rgb | null {
  for (const node of [...below].reverse()) {
    if (!meets(node.box, ink)) continue
    const fill =
      node.type === 'shape' || node.type === 'text' ? (node as ShapeRenderNode).fill : null
    if (fill && !shows(fill)) continue
    const color = fill && !node.box.rotationDeg && holds(node.box, ink) ? solid(fill) : null
    return color
  }
  return solid(slide.background)
}

function lowContrast(
  slide: RenderSlide,
): Array<Pick<A11yIssue, 'sourceId' | 'ratio' | 'readable'>> {
  return slide.nodes.flatMap((node, i) => {
    if (node.decoration || (node.type !== 'shape' && node.type !== 'text')) return []
    const shape = node as ShapeRenderNode
    const ink = inkOf(shape)
    if (!ink) return []
    const back = shows(shape.fill) ? solid(shape.fill) : behind(ink, slide.nodes.slice(0, i), slide)
    if (!back) return []
    let worst: { ratio: number; color: Rgb; wanted: number } | null = null
    const colors = new Set<string>()
    for (const run of shape.text!.lines.flatMap((l) => l.runs)) {
      if (run.isBullet || !run.text.trim() || run.equation) continue
      colors.add(run.color)
      const color = rgbOf(run.color)
      if (!color || run.highlight) continue
      const pt = (run.fontSizePx / slide.scale) * 0.75
      const wanted = pt >= 18 || (pt >= 14 && run.bold) ? 3 : 4.5
      const ratio = contrastRatio(color, back)
      if (ratio < wanted && (!worst || ratio < worst.ratio)) worst = { ratio, color, wanted }
    }
    if (!worst) return []
    return [
      {
        sourceId: node.sourceId,
        ratio: Math.floor(worst.ratio * 10) / 10,
        ...(colors.size === 1 ? { readable: readableShade(worst.color, back, worst.wanted) } : {}),
      },
    ]
  })
}

// ── Reading order ────────────────────────────────────────────────────────

const FOOTERS = new Set(['sldNum', 'dt', 'ftr'])

/**
 * Whether the objects are read in an order nobody would: one comes after another that it stands
 * before both when the slide is read line by line and when it is read column by column. Two
 * that are only one above the other are let be, as PowerPoint does.
 */
export function oddOrder(boxes: Array<Rect & { title?: boolean }>): boolean {
  let above = 0
  for (let j = 1; j < boxes.length; j++)
    for (let i = 0; i < j; i++) {
      const [a, b] = [boxes[i]!, boxes[j]!]
      const isAbove = b.y + b.h <= a.y
      const isLeft = b.x + b.w <= a.x
      const sameRow = b.y < a.y + a.h && a.y < b.y + b.h
      const sameColumn = b.x < a.x + a.w && a.x < b.x + b.w
      if (!((isAbove || (sameRow && isLeft)) && (isLeft || (sameColumn && isAbove)))) continue
      if (isLeft || b.title || ++above > 1) return true
    }
  return false
}

function readBoxes(facts: SlideFacts, slide: RenderSlide): Array<Rect & { title?: boolean }> {
  const boxes = new Map(slide.nodes.map((n) => [n.sourceId, n]))
  return facts.objects.flatMap((o) => {
    const node = boxes.get(o.id)
    if (!node || o.hidden || o.decorative || FOOTERS.has(o.placeholder ?? '')) return []
    return [{ ...node.box, title: o.id === facts.titleId }]
  })
}

// ── Sections ─────────────────────────────────────────────────────────────

/** What programs name a section by themselves; `own` are the names this app gives one */
const isDefaultName = (name: string, own: readonly string[]): boolean =>
  own.includes(name) ||
  /^(?:default section|untitled section|기본 구역|제목 없는 구역|既定のセクション|タイトルなしのセクション|默认节|无标题节|預設章節|未命名的章節)$/i.test(
    name,
  ) ||
  /^(?:section|구역|섹션|セクション|节|節)\s*\d+$/i.test(name)

// ── All of it ────────────────────────────────────────────────────────────

const issueOf = (rule: A11yRule, slideIndex: number, o: ObjectFacts): A11yIssue => ({
  rule,
  slideIndex,
  sourceId: o.id,
  ...(o.name ? { name: o.name } : {}),
})

export function checkDeck(
  facts: readonly SlideFacts[],
  slides: readonly (RenderSlide | undefined)[],
  sections: readonly SectionInfo[],
  ownSectionNames: readonly string[] = [],
): A11yIssue[] {
  const issues: A11yIssue[] = []
  const titles = new Set<string>()
  facts.forEach((page, slideIndex) => {
    const slide = slides[slideIndex]
    const byId = new Map(page.objects.map((o) => [o.id, o]))
    for (const o of page.objects) {
      if (o.altMissing) issues.push(issueOf('altMissing', slideIndex, o))
      if (o.header === false && !o.hidden) issues.push(issueOf('tableHeader', slideIndex, o))
    }
    if (!page.title)
      issues.push({
        rule: 'titleMissing',
        slideIndex,
        ...(page.titleId ? { sourceId: page.titleId } : {}),
      })
    else if (titles.has(page.title))
      issues.push({ rule: 'titleDuplicate', slideIndex, sourceId: page.titleId!, name: page.title })
    else titles.add(page.title)
    if (!slide) return
    for (const low of lowContrast(slide)) {
      const o = byId.get(low.sourceId!)
      if (o) issues.push({ ...issueOf('contrast', slideIndex, o), ...low })
    }
    if (oddOrder(readBoxes(page, slide))) issues.push({ rule: 'readingOrder', slideIndex })
  })
  const names = new Set<string>()
  for (const section of sections) {
    const slideIndex = section.slideIndices[0] ?? 0
    const at = { slideIndex, sectionId: section.id, name: section.name }
    if (isDefaultName(section.name.trim(), ownSectionNames))
      issues.push({ rule: 'sectionName', ...at })
    else if (names.has(section.name)) issues.push({ rule: 'sectionDuplicate', ...at })
    names.add(section.name)
  }
  return issues.sort((a, b) => A11Y_RULES.indexOf(a.rule) - A11Y_RULES.indexOf(b.rule))
}
