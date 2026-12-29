/**
 * A laid-out part of a page as one SVG that needs no style sheet, to be drawn
 * on a canvas: boxes as rectangles, pictures as data, every character where the
 * web view put it (a chart of a sheet, a page of a Word file).
 *
 * An SVG with the HTML inside (`foreignObject`) would be shorter, but WebKit
 * does not let a canvas it was drawn on be read. So the painting is repeated
 * here: the order of layers, clips and turns, borders and backgrounds, the
 * decoration of text, formulas. What cannot be repeated is counted (`lost`), so
 * it can be told.
 *
 * Text outside its clip is not written at all. What else cannot be seen (white
 * letters, covered ones) is found by drawing the SVG twice (textLayer.ts).
 */
import { clusters, READ_AT, SPACED } from './textLayer'

const SVG = 'http://www.w3.org/2000/svg'
const MATH = 'http://www.w3.org/1998/Math/MathML'

/** Picture pixels kept per px of a picture's box. */
const PICTURE_DOTS = 2

export interface DomSvg {
  readonly svg: string
  /** Font families the text asks for, lower case. */
  readonly families: ReadonlySet<string>
  /** Elements that are not, or not wholly, in the SVG. */
  readonly lost: number
}

interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

type Numbers = readonly number[]

/** What everything inside an element is cut to, turned by or seen through. */
interface Frame {
  readonly parent: Frame | null
  readonly attributes: Readonly<Record<string, string>>
  /** The visible part in the coordinates used inside; null: not known (turned). */
  readonly shown: Rect | null
}

interface Decoration {
  readonly line: string
  readonly style: string
  readonly color: string
  readonly thickness: number
}

/** Painting jobs of one box that lies in the flow: boxes first, floats, then what is inline. */
interface Flow {
  readonly boxes: (() => void)[]
  readonly floats: (() => void)[]
  readonly inline: (() => void)[]
}

/** A CSS stacking context: layers under the flow, in its order, and over it. */
interface Layers {
  readonly under: { readonly z: number; readonly run: () => void }[]
  readonly among: (() => void)[]
  readonly over: { readonly z: number; readonly run: () => void }[]
}

interface Place {
  readonly frame: Frame | null
  /** The frame of what is positioned against the nearest positioned ancestor. */
  readonly holder: Frame | null
  readonly decorations: readonly Decoration[]
}

/** What a style sheet can say about a drawn SVG element, and what goes without saying. */
const PRESENTATION: Readonly<Record<string, string>> = {
  fill: 'rgb(0, 0, 0)',
  'fill-opacity': '1',
  'fill-rule': 'nonzero',
  stroke: 'none',
  'stroke-width': '1px',
  'stroke-opacity': '1',
  'stroke-dasharray': 'none',
  'stroke-dashoffset': '0px',
  'stroke-linecap': 'butt',
  'stroke-linejoin': 'miter',
  'stroke-miterlimit': '4',
  'paint-order': 'normal',
  'vector-effect': 'none',
  'stop-color': 'rgb(0, 0, 0)',
  'stop-opacity': '1',
  opacity: '1',
  visibility: 'visible',
}
/** These come down from the parent: said everywhere, or a child would show its parent's. */
const INHERITED = new Set([
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'paint-order',
  'visibility',
])
const SAID_IN_WORDS = new Set(['title', 'desc', 'style', 'script', 'metadata'])
const NOT_PAINTED = new Set(['STYLE', 'SCRIPT', 'TEMPLATE', 'NOSCRIPT', 'BR', 'WBR'])
const FOREIGN = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'IFRAME', 'OBJECT', 'EMBED', 'VIDEO'])

/** Scripts whose letters join or stack: a word of them is drawn whole. */
const JOINING = /[\u0590-\u08ff\u0900-\u0fff\u1000-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufeff]/
/** Characters that stand upright in vertical writing. */
const UPRIGHT =
  /[\u1100-\u11ff\u2e80-\ua4cf\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60]/

interface Color {
  readonly hex: string
  readonly alpha: number
}

/** A computed color; null for one that paints nothing or is no plain color. */
function colorOf(value: string): Color | null {
  const parts = /^rgba?\(([^)]*)\)$/
    .exec(value.trim())?.[1]
    ?.split(/[\s,/]+/)
    .filter(Boolean)
  if (!parts || parts.length < 3) return null
  const channels = parts.slice(0, 3).map((part) => Math.round(Number(part)))
  const alpha = parts[3] === undefined ? 1 : Number(parts[3])
  if (channels.some((channel) => !(channel >= 0 && channel <= 255)) || !(alpha > 0)) return null
  return {
    hex: `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`,
    alpha,
  }
}

const px = (value: string) => parseFloat(value) || 0

/** A CSS list split at the commas outside parentheses. */
function listOf(value: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let at = 0; at < value.length; at += 1) {
    const char = value[at]
    if (char === '(') depth += 1
    else if (char === ')') depth -= 1
    else if (char === ',' && depth === 0) {
      parts.push(value.slice(start, at))
      start = at + 1
    }
  }
  parts.push(value.slice(start))
  return parts.map((part) => part.trim()).filter(Boolean)
}

function crossed(one: Rect, other: Rect): Rect | null {
  const x = Math.max(one.x, other.x)
  const y = Math.max(one.y, other.y)
  const width = Math.min(one.x + one.width, other.x + other.width) - x
  const height = Math.min(one.y + one.height, other.y + other.height) - y
  return width > 0 && height > 0 ? { x, y, width, height } : null
}

const NOWHERE: Rect = { x: 0, y: 0, width: 0, height: 0 }

interface Look {
  readonly color: Color
  readonly size: number
  readonly family: string
  readonly weight: string
  readonly italic: boolean
  readonly more?: Readonly<Record<string, string>>
}

/** `top`, laid out in a page, as one SVG of `width` x `height` px. */
export async function svgOf(top: HTMLElement, width: number, height: number): Promise<DomSvg> {
  const painter = new Painter(top, width, height)
  try {
    painter.paint()
  } finally {
    painter.restore()
  }
  return painter.finish()
}

class Painter {
  private readonly view: Window & typeof globalThis
  private readonly out = document.implementation.createDocument(SVG, 'svg', null)
  private readonly root = this.out.documentElement
  private readonly origin: DOMRect
  private readonly range: Range
  private readonly measure = document.createElement('canvas').getContext('2d')
  private readonly metrics = new Map<string, { ascent: number; content: number }>()
  private readonly groups = new WeakMap<Element, Frame>()
  private readonly lostElements = new Set<Element>()
  private readonly families = new Set<string>()
  /** The CSS turns below `top`, taken off while everything is measured. */
  private readonly turns = new Map<Element, { matrix: Numbers; origin: Numbers; own: string }>()
  private readonly waiting: Promise<void>[] = []
  /** Borders drawn between cells that share them. */
  private readonly edges = new Map<string, { side: Side; drawn: readonly Element[] }>()
  private ids = 0
  /** The place of each text and drawing in the document; layers are painted out of its order. */
  private readonly places = new Map<Node, number>()
  /** Which text is being written, and where its last character ended. */
  private readAt = 0
  private pen: { readonly x: number; readonly y: number } | null = null

  constructor(
    private readonly top: HTMLElement,
    private readonly width: number,
    private readonly height: number,
  ) {
    this.view = top.ownerDocument.defaultView as Window & typeof globalThis
    this.range = top.ownerDocument.createRange()
    this.root.setAttribute('width', String(width))
    this.root.setAttribute('height', String(height))
    this.root.setAttribute('viewBox', `0 0 ${width} ${height}`)
    for (const element of top.querySelectorAll<HTMLElement>('*')) {
      // Inside an SVG a turn is an attribute, which goes along with the element.
      if (element.closest('svg') && element.localName !== 'svg') continue
      const style = this.view.getComputedStyle(element)
      if (style.transform === 'none' || style.transform === '' || style.display === 'inline')
        continue
      const { a, b, c, d, e, f } = new this.view.DOMMatrix(style.transform)
      this.turns.set(element, {
        matrix: [a, b, c, d, e, f],
        origin: style.transformOrigin.split(' ').map(parseFloat),
        own: element.style.cssText,
      })
    }
    for (const element of this.turns.keys()) {
      ;(element as HTMLElement).style.setProperty('transform', 'none', 'important')
    }
    this.origin = top.getBoundingClientRect()
    const walker = top.ownerDocument.createTreeWalker(
      top,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    )
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE || node.nodeName === 'svg') {
        this.places.set(node, this.places.size + 1)
      }
    }
  }

  restore(): void {
    for (const [element, { own }] of this.turns) (element as HTMLElement).style.cssText = own
  }

  paint(): void {
    const all: Rect = { x: 0, y: 0, width: this.width, height: this.height }
    const frame: Frame = { parent: null, attributes: {}, shown: all }
    this.paintContext(this.top, { frame, holder: frame, decorations: [] })
  }

  async finish(): Promise<DomSvg> {
    await Promise.all(this.waiting)
    return {
      svg: new XMLSerializer().serializeToString(this.out),
      families: this.families,
      lost: this.lostElements.size,
    }
  }

  // Order ------------------------------------------------------------------

  private paintContext(element: Element, place: Place): void {
    const layers: Layers = { under: [], among: [], over: [] }
    const flow: Flow = { boxes: [], floats: [], inline: [] }
    const own: Flow = { boxes: [], floats: [], inline: [] }
    this.walk(element, place, layers, flow, own)
    runFlow(own)
    layers.under.sort((one, other) => one.z - other.z).forEach(({ run }) => run())
    runFlow(flow)
    layers.among.forEach((run) => run())
    layers.over.sort((one, other) => one.z - other.z).forEach(({ run }) => run())
  }

  /** Files `element` and what is in it; its own box goes to `box` when that is another flow. */
  private walk(element: Element, from: Place, layers: Layers, flow: Flow, box = flow): void {
    const style = this.view.getComputedStyle(element)
    if (style.display === 'none' || NOT_PAINTED.has(element.tagName)) return
    let { frame, holder, decorations } = from
    const contents = style.display === 'contents'
    const inline = style.display === 'inline'
    const turn = this.turns.get(element)
    const rect = this.boxOf(element.getBoundingClientRect())
    const positioned = style.position !== 'static'
    if (turn) {
      const [x = 0, y = 0] = turn.origin
      const matrix = turned(turn.matrix, rect.x + x, rect.y + y)
      frame = {
        parent: frame,
        attributes: { transform: `matrix(${matrix.join(' ')})` },
        shown: null,
      }
    }
    const opacity = Number(style.opacity)
    if (opacity === 0) return
    if (opacity < 1) {
      frame = {
        parent: frame,
        attributes: { opacity: style.opacity },
        shown: frame ? frame.shown : null,
      }
    }
    const visible = style.visibility === 'visible'
    if (style.clipPath && style.clipPath !== 'none') {
      frame = this.insetFrame(element, style.clipPath, rect, frame)
    }
    if (style.filter !== 'none' && element.tagName !== 'IMG') this.lose(element)
    if (style.mixBlendMode !== 'normal' || (style.maskImage && style.maskImage !== 'none')) {
      this.lose(element)
    }
    if (visible && !contents) this.fileBox(element, style, rect, frame, inline, box)

    if (element.localName === 'svg') {
      if (visible) {
        flow.inline.push(() => {
          this.readAt = this.places.get(element) ?? 0
          this.writeSvg(element as SVGSVGElement, frame)
        })
      }
      return
    }
    if (element.tagName === 'IMG') {
      const image = element as HTMLImageElement
      if (visible) flow.inline.push(() => this.writeImage(image, style, rect, frame))
      return
    }
    if (element.tagName === 'CANVAS') {
      const canvas = element as HTMLCanvasElement
      if (visible) flow.inline.push(() => this.put(frame, rect, canvas.toDataURL('image/png')))
      return
    }
    if (FOREIGN.has(element.tagName)) {
      if (visible && this.shows(rect, frame)) this.lose(element)
      return
    }

    if (style.overflowX !== 'visible' && !inline && !contents) {
      frame = this.clipFrame(rect, style, frame)
    }
    if (positioned || turn) holder = frame
    if (!inline && !contents && style.display !== 'block') decorations = []
    else if (style.float !== 'none' || style.position === 'absolute') decorations = []
    if (style.textDecorationLine !== 'none' && style.textDecorationLine !== '') {
      decorations = [
        ...decorations,
        ...style.textDecorationLine.split(' ').map((line) => ({
          line,
          style: style.textDecorationStyle,
          color: style.textDecorationColor,
          thickness: px(style.textDecorationThickness) || Math.max(1, px(style.fontSize) / 16),
        })),
      ]
    }
    const place: Place = { frame, holder, decorations }
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child as Text
        if (visible && text.data.trim() !== '') {
          flow.inline.push(() => {
            this.readAt = this.places.get(text) ?? 0
            this.writeText(text, element, style, place)
          })
        }
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        this.file(child as Element, place, layers, flow)
      }
    }
    if (element.namespaceURI === MATH && visible) {
      flow.inline.push(() => this.writeMathLines(element, style, frame))
    }
  }

  /** Puts a child where CSS paints it: in the flow, or as a layer of its own. */
  private file(child: Element, place: Place, layers: Layers, flow: Flow): void {
    const style = this.view.getComputedStyle(child)
    if (style.display === 'none') return
    const positioned = style.position !== 'static'
    const from: Place =
      style.position === 'absolute' || style.position === 'fixed'
        ? { ...place, frame: place.holder }
        : place
    const z = positioned && style.zIndex !== 'auto' ? Number(style.zIndex) : null
    const context =
      z !== null ||
      this.turns.has(child) ||
      Number(style.opacity) < 1 ||
      style.isolation === 'isolate'
    if (context) {
      const run = () => this.paintContext(child, from)
      if (z !== null && z < 0) layers.under.push({ z, run })
      else if (z !== null && z > 0) layers.over.push({ z, run })
      else layers.among.push(run)
      return
    }
    if (positioned) {
      // No context of its own: layers inside it belong to the same one as itself.
      const own: Flow = { boxes: [], floats: [], inline: [] }
      layers.among.push(() => runFlow(own))
      this.walk(child, from, layers, own)
      return
    }
    if (style.float !== 'none') {
      const own: Flow = { boxes: [], floats: [], inline: [] }
      flow.floats.push(() => runFlow(own))
      this.walk(child, from, layers, own)
      return
    }
    this.walk(child, from, layers, flow)
  }

  // Frames -----------------------------------------------------------------

  /** The group everything in `frame` goes to: the last one, or a new one over what came since. */
  private groupOf(frame: Frame | null): Element {
    if (!frame || (!frame.parent && Object.keys(frame.attributes).length === 0)) return this.root
    const parent = this.groupOf(frame.parent)
    const last = parent.lastElementChild
    if (last && this.groups.get(last) === frame) return last
    const group = this.make('g', frame.attributes, parent)
    this.groups.set(group, frame)
    return group
  }

  private clipFrame(rect: Rect, style: CSSStyleDeclaration, parent: Frame | null): Frame {
    const left = px(style.borderLeftWidth)
    const up = px(style.borderTopWidth)
    const inner: Rect = {
      x: rect.x + left,
      y: rect.y + up,
      width: Math.max(0, rect.width - left - px(style.borderRightWidth)),
      height: Math.max(0, rect.height - up - px(style.borderBottomWidth)),
    }
    return this.cutFrame(inner, parent, px(style.borderTopLeftRadius))
  }

  private cutFrame(cut: Rect, parent: Frame | null, radius = 0): Frame {
    const id = this.id('cut')
    const clip = this.make('clipPath', { id }, this.make('defs', {}, this.root))
    this.make('rect', { ...cut, ...(radius > 0 ? { rx: radius } : {}) }, clip)
    const shown = parent && !parent.shown ? null : (parent?.shown ?? cut)
    return {
      parent,
      attributes: { 'clip-path': `url(#${id})` },
      shown: shown && (crossed(shown, cut) ?? NOWHERE),
    }
  }

  private insetFrame(
    element: Element,
    value: string,
    rect: Rect,
    parent: Frame | null,
  ): Frame | null {
    const parts = /^inset\(([^)]*)\)$/
      .exec(value)?.[1]
      ?.split(/\s+round\s+/)[0]
      ?.split(/\s+/)
    if (!parts || parts.some((part) => !/^-?[\d.]+(px|%)?$/.test(part))) {
      this.lose(element)
      return parent
    }
    const side = (part: string | undefined, whole: number) =>
      part?.endsWith('%') ? (parseFloat(part) / 100) * whole : px(part ?? '0')
    const [up, right = up, down = up, left = right] = parts
    const [t, r] = [side(up, rect.height), side(right, rect.width)]
    const [b, l] = [side(down, rect.height), side(left, rect.width)]
    return this.cutFrame(
      {
        x: rect.x + l,
        y: rect.y + t,
        width: Math.max(0, rect.width - l - r),
        height: Math.max(0, rect.height - t - b),
      },
      parent,
    )
  }

  /** Whether any of `rect` is inside what can be seen; yes when that is not known. */
  private shows(rect: Rect, frame: Frame | null): boolean {
    const shown = frame ? frame.shown : null
    return !shown || crossed(shown, rect) !== null
  }

  // Boxes ------------------------------------------------------------------

  private fileBox(
    element: Element,
    style: CSSStyleDeclaration,
    rect: Rect,
    frame: Frame | null,
    inline: boolean,
    flow: Flow,
  ): void {
    const paints =
      style.backgroundImage !== 'none' ||
      style.boxShadow !== 'none' ||
      colorOf(style.backgroundColor) !== null ||
      SIDES.some((side) => px(style.getPropertyValue(`border-${side}-width`)) > 0)
    if (!paints) return
    if (!inline) {
      flow.boxes.push(() => this.paintBox(element, style, rect, frame))
      return
    }
    // A run of text over several lines has a box on each.
    const rects = [...element.getClientRects()].map((one) => this.boxOf(one))
    flow.inline.push(() => rects.forEach((one) => this.paintBox(element, style, one, frame)))
  }

  private paintBox(
    element: Element,
    style: CSSStyleDeclaration,
    rect: Rect,
    frame: Frame | null,
  ): void {
    // Borders and shadows reach a little out of the box.
    const near = { x: rect.x - 8, y: rect.y - 8, width: rect.width + 16, height: rect.height + 16 }
    if (!this.shows(near, frame)) return
    const parent = this.groupOf(frame)
    const radius = Math.min(px(style.borderTopLeftRadius), rect.width / 2, rect.height / 2)
    const round: Record<string, number> = radius > 0 ? { rx: radius } : {}
    const inner = this.paintShadows(element, style, rect, parent, round)
    const background = colorOf(style.backgroundColor)
    if (background && rect.width > 0 && rect.height > 0) {
      this.make('rect', { ...rect, ...round, ...fillOf(background) }, parent)
    }
    if (style.backgroundImage !== 'none') this.paintBackgrounds(element, style, rect, parent)
    inner()
    this.paintBorders(style, rect, parent, radius)
  }

  /** Outer shadows now; the inner ones, over the background, when the result is called. */
  private paintShadows(
    element: Element,
    style: CSSStyleDeclaration,
    rect: Rect,
    parent: Element,
    round: Record<string, number>,
  ): () => void {
    if (style.boxShadow === 'none') return () => undefined
    const inner: (() => void)[] = []
    for (const shadow of listOf(style.boxShadow).reverse()) {
      const color = colorOf(/rgba?\([^)]*\)/.exec(shadow)?.[0] ?? '')
      const [x = 0, y = 0, blur = 0, spread = 0] = [
        ...shadow.replace(/rgba?\([^)]*\)/, '').matchAll(/-?[\d.]+/g),
      ].map(([value]) => Number(value))
      if (!color) continue
      if (blur > 0) this.lose(element)
      else if (/\binset\b/.test(shadow)) {
        inner.push(() => {
          const line = (box: Rect) => {
            if (box.width > 0 && box.height > 0)
              this.make('rect', { ...box, ...fillOf(color) }, parent)
          }
          const { width, height } = rect
          line({ ...rect, height: Math.min(height, spread + y) })
          line({ ...rect, width: Math.min(width, spread + x) })
          const low = Math.min(height, spread - y)
          line({ ...rect, y: rect.y + height - low, height: low })
          const far = Math.min(width, spread - x)
          line({ ...rect, x: rect.x + width - far, width: far })
        })
      } else {
        const box = {
          x: rect.x + x - spread,
          y: rect.y + y - spread,
          width: rect.width + 2 * spread,
          height: rect.height + 2 * spread,
        }
        if (box.width > 0 && box.height > 0) {
          this.make('rect', { ...box, ...round, ...fillOf(color) }, parent)
        }
      }
    }
    return () => inner.forEach((run) => run())
  }

  private paintBackgrounds(
    element: Element,
    style: CSSStyleDeclaration,
    rect: Rect,
    parent: Element,
  ): void {
    const layers = listOf(style.backgroundImage)
    const sizes = listOf(style.backgroundSize)
    const repeats = listOf(style.backgroundRepeat)
    // The first one listed lies on top.
    for (let at = layers.length - 1; at >= 0; at -= 1) {
      const layer = layers[at] as string
      if (layer === 'none') continue
      if (/^linear-gradient\(/.test(layer)) {
        if (!this.paintGradient(layer, rect, parent)) this.lose(element)
        continue
      }
      const address = /^url\((["']?)(.*)\1\)$/s.exec(layer)?.[2]
      const size = sizes[at % sizes.length] ?? 'auto'
      const fits = size === '100% 100%' || size === 'contain' || size === 'cover'
      const once = (repeats[at % repeats.length] ?? 'repeat').startsWith('no-repeat')
      if (!address || !/^(data:|blob:)/.test(address) || (!fits && !once)) {
        this.lose(element)
        continue
      }
      const image = this.make('image', { ...rect }, parent)
      image.setAttribute(
        'preserveAspectRatio',
        size === '100% 100%' ? 'none' : size === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet',
      )
      this.fetchInto(image, address)
    }
  }

  private paintGradient(value: string, rect: Rect, parent: Element): boolean {
    const parts = listOf(value.slice(value.indexOf('(') + 1, -1))
    const first = parts[0] ?? ''
    let angle = 180
    if (/^-?[\d.]+deg$/.test(first)) angle = parseFloat(first)
    else if (first.startsWith('to ')) {
      const { width, height } = rect
      const corner = (Math.atan2(height, width) * 180) / Math.PI
      const named: Record<string, number> = {
        'to top': 0,
        'to right': 90,
        'to bottom': 180,
        'to left': 270,
        // Toward a corner the lines of one color run through the other two corners.
        'to right top': 90 - (90 - corner),
        'to top right': 90 - (90 - corner),
        'to right bottom': 90 + (90 - corner),
        'to bottom right': 90 + (90 - corner),
        'to left bottom': 270 - (90 - corner),
        'to bottom left': 270 - (90 - corner),
        'to left top': 270 + (90 - corner),
        'to top left': 270 + (90 - corner),
      }
      const known = named[first]
      if (known === undefined) return false
      angle = known
    }
    const stops = parts.filter((part) => /^rgba?\(/.test(part))
    if (stops.length < 2) return false
    const radians = (angle * Math.PI) / 180
    const [dx, dy] = [Math.sin(radians), -Math.cos(radians)]
    const length = Math.abs(rect.width * dx) + Math.abs(rect.height * dy)
    const [cx, cy] = [rect.x + rect.width / 2, rect.y + rect.height / 2]
    const id = this.id('blend')
    const gradient = this.make(
      'linearGradient',
      {
        id,
        gradientUnits: 'userSpaceOnUse',
        x1: cx - (dx * length) / 2,
        y1: cy - (dy * length) / 2,
        x2: cx + (dx * length) / 2,
        y2: cy + (dy * length) / 2,
      },
      this.make('defs', {}, this.root),
    )
    stops.forEach((stop, index) => {
      const place = stop.slice(stop.indexOf(')') + 1).trim()
      const color = colorOf(stop.slice(0, stop.indexOf(')') + 1))
      const places = place === '' ? [`${(index / (stops.length - 1)) * 100}%`] : place.split(/\s+/)
      for (const one of places) {
        const offset = one.endsWith('%') ? parseFloat(one) / 100 : px(one) / (length || 1)
        this.make(
          'stop',
          {
            offset,
            'stop-color': color?.hex ?? '#000000',
            'stop-opacity': color?.alpha ?? 0,
          },
          gradient,
        )
      }
    })
    this.make('rect', { ...rect, fill: `url(#${id})` }, parent)
    return true
  }

  private paintBorders(
    style: CSSStyleDeclaration,
    rect: Rect,
    parent: Element,
    radius: number,
  ): void {
    const sides = SIDES.map((side) => ({
      width: px(style.getPropertyValue(`border-${side}-width`)),
      kind: style.getPropertyValue(`border-${side}-style`),
      color: colorOf(style.getPropertyValue(`border-${side}-color`)),
    }))
    const [up, right, down, left] = sides as [Side, Side, Side, Side]
    const same = sides.every(
      ({ width, kind, color }) =>
        width === up.width && kind === up.kind && color?.hex === up.color?.hex,
    )
    if (same && radius > 0 && up.width > 0 && up.color) {
      this.make(
        'rect',
        {
          x: rect.x + up.width / 2,
          y: rect.y + up.width / 2,
          width: Math.max(0, rect.width - up.width),
          height: Math.max(0, rect.height - up.width),
          rx: Math.max(0, radius - up.width / 2),
          fill: 'none',
          ...strokeOf(up),
        },
        parent,
      )
      return
    }
    // Cells that share their borders have them centered on the edge.
    const shared = style.display === 'table-cell' && style.borderCollapse === 'collapse'
    const line = (side: Side, across: boolean, edge: number, inward: 1 | -1) => {
      const { width, color } = side
      if (!color || width <= 0 || side.kind === 'none' || side.kind === 'hidden') return
      const middle = shared ? edge : edge + (inward * width) / 2
      const over = shared ? width / 2 : 0
      if (shared && !this.winsEdge(rect, across, edge, side)) return
      const [from, to] = across
        ? [rect.x - over, rect.x + rect.width + over]
        : [rect.y - over, rect.y + rect.height + over]
      const drawn: Element[] = []
      const draw = (at: number, thick: number) => {
        const element = this.make(
          'line',
          {
            ...(across
              ? { x1: from, y1: at, x2: to, y2: at }
              : { x1: at, y1: from, x2: at, y2: to }),
            ...strokeOf({ ...side, width: thick }),
          },
          parent,
        )
        drawn.push(element)
      }
      if (side.kind === 'double' && width >= 3) {
        draw(middle - width / 3, width / 3)
        draw(middle + width / 3, width / 3)
      } else draw(middle, width)
      if (shared) this.edges.set(edgeKey(rect, across, edge), { side, drawn })
    }
    line(up, true, rect.y, 1)
    line(down, true, rect.y + rect.height, -1)
    line(left, false, rect.x, 1)
    line(right, false, rect.x + rect.width, -1)
  }

  /** Cells that share a border both say how it looks: the wider one counts, then the fuller. */
  private winsEdge(rect: Rect, across: boolean, edge: number, side: Side): boolean {
    const before = this.edges.get(edgeKey(rect, across, edge))
    if (!before) return true
    const rank = (one: Side) => one.width * 10 + (EDGE_RANK[one.kind] ?? 0)
    if (rank(side) <= rank(before.side)) return false
    for (const element of before.drawn) element.remove()
    return true
  }

  // Text -------------------------------------------------------------------

  private lookOf(style: CSSStyleDeclaration, color: Color): Look {
    this.note(style.fontFamily)
    const stroke = colorOf(style.getPropertyValue('-webkit-text-stroke-color'))
    const outline = px(style.getPropertyValue('-webkit-text-stroke-width'))
    return {
      color,
      size: px(style.fontSize) || 16,
      family: style.fontFamily,
      weight: style.fontWeight,
      // A letter that stands alone in a formula is slanted without saying so.
      italic: style.fontStyle !== 'normal' || style.textTransform === 'math-auto',
      more: {
        ...(style.fontVariantCaps && style.fontVariantCaps !== 'normal'
          ? { 'font-variant': style.fontVariantCaps }
          : {}),
        ...(outline > 0 && stroke ? { stroke: stroke.hex, 'stroke-width': String(outline) } : {}),
      },
    }
  }

  private note(families: string): void {
    for (const family of families.split(',')) {
      this.families.add(
        family
          .trim()
          .replace(/^["']|["']$/g, '')
          .toLowerCase(),
      )
    }
  }

  /** The height of a line's text box and of the part over the baseline, px. */
  private metricsOf(look: Look): { ascent: number; content: number } {
    const font = `${look.italic ? 'italic ' : ''}${look.weight} ${look.size}px ${look.family}`
    let known = this.metrics.get(font)
    if (!known) {
      known = { ascent: look.size * 0.9, content: look.size * 1.15 }
      if (this.measure) {
        this.measure.font = font
        const { fontBoundingBoxAscent: above, fontBoundingBoxDescent: below } =
          this.measure.measureText('x')
        if (above > 0) known = { ascent: above, content: above + below }
      }
      this.metrics.set(font, known)
    }
    return known
  }

  private writeText(
    node: Text,
    holder: Element,
    style: CSSStyleDeclaration,
    { frame, decorations }: Place,
  ): void {
    this.range.selectNodeContents(node)
    if (!this.shows(this.boxOf(this.range.getBoundingClientRect()), frame)) return
    // The letters' own fill: outlined text has none, or another than its color.
    const fill = colorOf(style.getPropertyValue('-webkit-text-fill-color') || style.color)
    const outline =
      px(style.getPropertyValue('-webkit-text-stroke-width')) > 0
        ? colorOf(style.getPropertyValue('-webkit-text-stroke-color'))
        : null
    const color = fill ?? (outline && { hex: outline.hex, alpha: 0 })
    const shadows = style.textShadow === 'none' ? [] : listOf(style.textShadow).reverse()
    if (!color && shadows.length === 0) return
    if (style.getPropertyValue('text-emphasis-style').replace('none', '') !== '') this.lose(holder)
    const parent = this.groupOf(frame)
    const look = this.lookOf(style, color ?? { hex: '#000000', alpha: 0 })
    const { ascent, content } = this.metricsOf(look)
    const vertical = /^(vertical|sideways)/.test(style.writingMode)
    const cut = cutEnd(holder, style, look.size)
    const lines: { y: number; left: number; right: number }[] = []
    // Known by where it stands: a word can be made of several texts.
    let spaced: boolean | null = null
    for (const piece of piecesOf(node.data)) {
      const blank = piece.text.trim() === ''
      if (blank) spaced = true
      if (blank && decorations.length === 0) continue
      this.range.setStart(node, piece.at)
      this.range.setEnd(node, piece.at + piece.text.length)
      const drawn = this.range.getBoundingClientRect()
      const rect = this.boxOf(drawn)
      if (rect.width === 0 || rect.height === 0) continue
      const shown = this.shows(rect, frame)
      const baseline = rect.y + (rect.height - content) / 2 + ascent
      if (!blank) {
        if (drawn.right > cut) {
          if (color) this.letter('…', rect.x, baseline, look, false, parent)
          break
        }
        if (!shown) {
          spaced = true
          continue
        }
        spaced ??= !this.follows(rect.x, baseline, look.size)
        const text = cased(piece.text, style.textTransform)
        const at = vertical
          ? standing(text, rect, look.size, style)
          : (this.stretched(text, holder, look, content) ?? { x: rect.x, y: baseline })
        for (const shadow of shadows) {
          const [x = 0, y = 0, blur = 0] = [
            ...shadow.replace(/rgba?\([^)]*\)/, '').matchAll(/-?[\d.]+/g),
          ].map(([value]) => Number(value))
          const ink = colorOf(/rgba?\([^)]*\)/.exec(shadow)?.[0] ?? '')
          if (blur > 0) this.lose(holder)
          else if (ink) {
            this.letter(text, at.x + x, at.y + y, { ...look, color: ink }, spaced, parent, at.turn)
          }
        }
        if (color) this.letter(text, at.x, at.y, look, spaced, parent, at.turn)
        spaced = false
        this.pen = { x: rect.x + rect.width, y: baseline }
      }
      if (decorations.length === 0 || vertical) continue
      const last = lines[lines.length - 1]
      if (last && Math.abs(last.y - baseline) < 1 && rect.x >= last.left) {
        last.right = Math.max(last.right, rect.x + rect.width)
      } else lines.push({ y: baseline, left: rect.x, right: rect.x + rect.width })
    }
    if (vertical && decorations.length > 0) this.lose(holder)
    for (const line of lines) {
      for (const decoration of decorations) this.decorate(line, decoration, look.size, parent)
    }
  }

  private decorate(
    { y, left, right }: { y: number; left: number; right: number },
    { line, style, color, thickness }: Decoration,
    size: number,
    parent: Element,
  ): void {
    const ink = colorOf(color)
    if (!ink) return
    const at =
      line === 'line-through'
        ? y - size * 0.3
        : line === 'overline'
          ? y - size * 0.9
          : y + size * 0.08 + thickness / 2
    const stroke = {
      fill: 'none',
      stroke: ink.hex,
      'stroke-width': thickness,
      ...(ink.alpha < 1 ? { 'stroke-opacity': ink.alpha } : {}),
    }
    if (style === 'wavy') {
      const step = Math.max(2, thickness * 2)
      let d = `M ${left} ${at}`
      for (let x = left, up = true; x < right; x += step, up = !up) {
        d += ` Q ${x + step / 2} ${at + (up ? -step : step) * 0.8} ${x + step} ${at}`
      }
      this.make('path', { d, ...stroke }, parent)
      return
    }
    const draw = (height: number, more: Record<string, string> = {}) =>
      this.make('line', { x1: left, y1: height, x2: right, y2: height, ...stroke, ...more }, parent)
    if (style === 'double') {
      draw(at)
      draw(at + thickness * 2)
    } else if (style === 'dotted') draw(at, { 'stroke-dasharray': `${thickness} ${thickness}` })
    else if (style === 'dashed') {
      draw(at, { 'stroke-dasharray': `${thickness * 3} ${thickness * 2}` })
    } else draw(at)
  }

  private letter(
    text: string,
    x: number,
    y: number,
    look: Look,
    spaced: boolean,
    parent: Element,
    turn?: string,
    more: Readonly<Record<string, string>> = {},
  ): void {
    const element = this.make(
      'text',
      {
        x,
        y,
        fill: look.color.hex,
        'font-size': look.size,
        'font-family': look.family,
        ...(look.color.alpha < 1 ? { 'fill-opacity': look.color.alpha } : {}),
        ...(look.weight === '400' ? {} : { 'font-weight': look.weight }),
        ...(look.italic ? { 'font-style': 'italic' } : {}),
        ...(spaced ? { [SPACED]: '1' } : {}),
        [READ_AT]: String(this.readAt),
        ...(turn ? { transform: turn } : {}),
        ...look.more,
        ...more,
      },
      parent,
    )
    element.textContent = text
  }

  // Formulas ---------------------------------------------------------------

  /** Where a grown sign goes, as tall as it is on the page; null for every other character. */
  private stretched(text: string, holder: Element, look: Look, content: number): Standing | null {
    if (holder.localName !== 'mo' || holder.namespaceURI !== MATH || !GROWING.test(text))
      return null
    const box = this.boxOf(holder.getBoundingClientRect())
    // Its own height is the line's; a grown one is as high as its ink.
    if (!this.measure || Math.abs(box.height - content) < 1) return null
    this.measure.font = `${look.weight} ${look.size}px ${look.family}`
    const ink = this.measure.measureText(text)
    const tall = ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent
    if (!(tall > 0)) return null
    const factor = box.height / tall
    return {
      x: box.x + Math.max(0, (box.width - ink.width) / 2),
      y: ink.actualBoundingBoxAscent,
      turn: `translate(0 ${box.y.toFixed(2)}) scale(1 ${factor.toFixed(3)})`,
    }
  }

  /** The lines a formula has besides its characters: a fraction's bar, a root's sign. */
  private writeMathLines(element: Element, style: CSSStyleDeclaration, frame: Frame | null): void {
    const color = colorOf(style.color)
    const rect = this.boxOf(element.getBoundingClientRect())
    if (!color || !this.shows(rect, frame)) return
    const size = px(style.fontSize) || 16
    const thin = Math.max(1, size * 0.06)
    const stroke = { fill: 'none', stroke: color.hex, 'stroke-width': thin }
    const [first, second] = [...element.children].map((child) =>
      this.boxOf(child.getBoundingClientRect()),
    )
    if (element.localName === 'mfrac') {
      if (!first || !second || /^0/.test(element.getAttribute('linethickness') ?? '')) return
      const y = (first.y + first.height + second.y) / 2
      this.make(
        'line',
        { x1: rect.x, y1: y, x2: rect.x + rect.width, y2: y, ...stroke },
        this.groupOf(frame),
      )
    } else if (element.localName === 'msqrt' || element.localName === 'mroot') {
      if (!first) return
      const last = this.boxOf(
        (element.localName === 'mroot'
          ? (element.children[0] as Element)
          : (element.lastElementChild as Element)
        ).getBoundingClientRect(),
      )
      const [left, bottom] = [first.x, rect.y + rect.height]
      const sign = Math.min(size * 0.6, Math.max(size * 0.3, left - rect.x))
      const over = rect.y + thin
      this.make(
        'path',
        {
          d:
            `M ${left - sign} ${bottom - size * 0.45} L ${left - sign * 0.75} ${bottom - size * 0.55}` +
            ` L ${left - sign * 0.45} ${bottom - thin} L ${left - thin} ${over} L ${last.x + last.width} ${over}`,
          ...stroke,
        },
        this.groupOf(frame),
      )
    } else if (element.localName === 'menclose') this.lose(element)
  }

  // Pictures ---------------------------------------------------------------

  private writeImage(
    image: HTMLImageElement,
    style: CSSStyleDeclaration,
    rect: Rect,
    frame: Frame | null,
  ): void {
    if (!this.shows(rect, frame)) return
    if (!image.currentSrc || !image.complete || image.naturalWidth === 0) {
      this.lose(image)
      return
    }
    const inner: Rect = {
      x: rect.x + px(style.borderLeftWidth) + px(style.paddingLeft),
      y: rect.y + px(style.borderTopWidth) + px(style.paddingTop),
      width:
        rect.width -
        px(style.borderLeftWidth) -
        px(style.borderRightWidth) -
        px(style.paddingLeft) -
        px(style.paddingRight),
      height:
        rect.height -
        px(style.borderTopWidth) -
        px(style.borderBottomWidth) -
        px(style.paddingTop) -
        px(style.paddingBottom),
    }
    if (inner.width <= 0 || inner.height <= 0) return
    const { naturalWidth, naturalHeight } = image
    const [scaleX, scaleY] = [inner.width / naturalWidth, inner.height / naturalHeight]
    let [across, down] = [scaleX, scaleY]
    if (style.objectFit === 'contain' || style.objectFit === 'scale-down') {
      across = down = Math.min(scaleX, scaleY, style.objectFit === 'contain' ? Infinity : 1)
    } else if (style.objectFit === 'cover') across = down = Math.max(scaleX, scaleY)
    else if (style.objectFit === 'none') across = down = 1
    const [wide, tall] = [naturalWidth * across, naturalHeight * down]
    const box: Rect = {
      x: inner.x + (inner.width - wide) / 2,
      y: inner.y + (inner.height - tall) / 2,
      width: wide,
      height: tall,
    }
    const data = this.pictureData(image, style, box)
    if (!data) return
    const spills = wide > inner.width + 0.5 || tall > inner.height + 0.5
    this.put(spills ? this.cutFrame(inner, frame) : frame, box, data)
  }

  /** The picture at the size it is seen, as an address. */
  private pictureData(
    image: HTMLImageElement,
    style: CSSStyleDeclaration,
    box: Rect,
  ): string | null {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(
      1,
      Math.min(image.naturalWidth || 1, Math.ceil(box.width * PICTURE_DOTS)),
    )
    canvas.height = Math.max(
      1,
      Math.min(image.naturalHeight || 1, Math.ceil(box.height * PICTURE_DOTS)),
    )
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    if (style.filter !== 'none') {
      if ('filter' in ctx) ctx.filter = style.filter
      else this.lose(image)
    }
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    let solid = true
    for (let at = 3; at < data.length && solid; at += 4) solid = data[at] === 255
    const address = solid ? canvas.toDataURL('image/jpeg', 0.92) : canvas.toDataURL('image/png')
    canvas.width = canvas.height = 0
    return address
  }

  private put(frame: Frame | null, box: Rect, address: string): void {
    const image = this.make('image', { ...box, preserveAspectRatio: 'none' }, this.groupOf(frame))
    image.setAttribute('href', address)
  }

  /** Sets an address once its bytes are in the SVG itself: one it points to is not loaded. */
  private fetchInto(image: Element, address: string): void {
    if (address.startsWith('data:')) {
      image.setAttribute('href', address)
      return
    }
    this.waiting.push(
      (async () => {
        const blob = await (await fetch(address)).blob()
        image.setAttribute('href', await dataAddress(blob))
      })().catch(() => {
        image.remove()
      }),
    )
  }

  // Drawings ---------------------------------------------------------------

  private writeSvg(source: SVGSVGElement, frame: Frame | null): void {
    const rect = this.boxOf(source.getBoundingClientRect())
    const spills = this.view.getComputedStyle(source).overflowX === 'visible'
    if (!spills && !this.shows(rect, frame)) return
    const copy = this.out.importNode(source, true)
    this.groupOf(frame).appendChild(copy)
    const sources = [source, ...source.querySelectorAll<SVGElement>('*')]
    const copies = [copy, ...copy.querySelectorAll<SVGElement>('*')]
    sources.forEach((element, index) => {
      const twin = copies[index] as SVGElement
      const style = this.view.getComputedStyle(element)
      if (element.localName === 'foreignObject') this.lose(element)
      if (
        SAID_IN_WORDS.has(element.localName) ||
        element.localName === 'foreignObject' ||
        style.display === 'none'
      ) {
        twin.remove()
        return
      }
      for (const { name } of [...twin.attributes]) {
        if (/^(class|style|role|tabindex|data-.*|aria-.*|on.*)$/.test(name)) {
          twin.removeAttribute(name)
        }
      }
      for (const [name, usual] of Object.entries(PRESENTATION)) {
        const value = style.getPropertyValue(name)
        if (value === '') continue
        if (value === usual && !INHERITED.has(name)) twin.removeAttribute(name)
        else twin.setAttribute(name, value)
      }
      if (element.localName === 'image') {
        const address = element.getAttribute('href') ?? element.getAttribute('xlink:href') ?? ''
        twin.removeAttribute('xlink:href')
        twin.removeAttribute('href')
        if (/^(data:|blob:)/.test(address)) this.fetchInto(twin, address)
        else this.lose(element)
      }
    })
    sources.forEach((element, index) => {
      const twin = copies[index]
      if (element.localName !== 'text' || !twin?.parentNode) return
      if (this.splitSvgText(element as SVGTextElement, twin)) return
      const style = this.view.getComputedStyle(element)
      this.note(style.fontFamily)
      for (const name of ['font-size', 'font-family', 'font-weight', 'font-style', 'text-anchor']) {
        twin.setAttribute(name, style.getPropertyValue(name))
      }
      const color = colorOf(style.fill)
      if (color) twin.setAttribute('fill', color.hex)
      twin.setAttribute(SPACED, '1')
      twin.setAttribute(READ_AT, String(this.readAt))
    })
    copy.setAttribute('x', String(rect.x))
    copy.setAttribute('y', String(rect.y))
    copy.setAttribute('width', String(rect.width))
    copy.setAttribute('height', String(rect.height))
    if (spills) copy.setAttribute('overflow', 'visible')
  }

  /** Characters of an SVG text where the web view put them; false when they cannot be told. */
  private splitSvgText(source: SVGTextElement, copy: Element): boolean {
    const style = this.view.getComputedStyle(source)
    const color = colorOf(style.fill)
    const kept = source.getAttribute('xml:space') === 'preserve' || style.whiteSpace === 'pre'
    const text = kept
      ? (source.textContent ?? '')
      : (source.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (source.getNumberOfChars() !== text.length) return false
    const look = color && {
      ...this.lookOf(style, {
        hex: color.hex,
        alpha: color.alpha * (Number(style.fillOpacity) || 0),
      }),
      more: {},
    }
    const parent = copy.parentNode as Element
    const more: Record<string, string> = { 'text-anchor': 'start' }
    for (const name of ['opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'paint-order']) {
      const value = copy.getAttribute(name)
      if (value !== null) more[name] = value
    }
    const turn = copy.getAttribute('transform') ?? undefined
    const group = this.out.createElementNS(SVG, 'g')
    if (look && look.color.alpha > 0 && style.visibility === 'visible') {
      let spaced = true
      let line: number | null = null
      for (const piece of piecesOf(text)) {
        if (piece.text.trim() === '') {
          spaced = true
          continue
        }
        const { x, y } = source.getStartPositionOfChar(piece.at)
        this.letter(piece.text, x, y, look, spaced || y !== line, group, turn, more)
        spaced = false
        line = y
      }
    }
    parent.replaceChild(group, copy)
    return true
  }

  // Small things -----------------------------------------------------------

  /** Whether a character at this place goes on right after the last one. */
  private follows(x: number, y: number, size: number): boolean {
    const { pen } = this
    return pen !== null && Math.abs(pen.y - y) < size * 0.5 && Math.abs(x - pen.x) < size * 0.12
  }

  private lose(element: Element): void {
    this.lostElements.add(element)
  }

  private id(name: string): string {
    this.ids += 1
    return `${name}${this.ids}`
  }

  private boxOf(rect: DOMRect): Rect {
    return {
      x: rect.left - this.origin.left,
      y: rect.top - this.origin.top,
      width: rect.width,
      height: rect.height,
    }
  }

  private make(
    name: string,
    attributes: Readonly<Record<string, string | number>>,
    parent: Element,
  ): Element {
    const element = this.out.createElementNS(SVG, name)
    for (const [key, value] of Object.entries(attributes)) {
      element.setAttribute(
        key,
        typeof value === 'number' ? String(Math.round(value * 1000) / 1000) : value,
      )
    }
    parent.appendChild(element)
    return element
  }
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const
const EDGE_RANK: Readonly<Record<string, number>> = { double: 4, solid: 3, dashed: 2, dotted: 1 }

const edgeKey = ({ x, y, width, height }: Rect, across: boolean, edge: number) =>
  (across ? ['h', edge, x, x + width] : ['v', edge, y, y + height])
    .map((part) => (typeof part === 'number' ? Math.round(part) : part))
    .join('|')

interface Side {
  readonly width: number
  readonly kind: string
  readonly color: Color | null
}

function runFlow({ boxes, floats, inline }: Flow): void {
  for (const run of boxes) run()
  for (const run of floats) run()
  for (const run of inline) run()
}

const fillOf = ({ hex, alpha }: Color): Record<string, string | number> => ({
  fill: hex,
  ...(alpha < 1 ? { 'fill-opacity': alpha } : {}),
})

function strokeOf({ width, kind, color }: Side): Record<string, string | number> {
  return {
    stroke: color?.hex ?? 'none',
    'stroke-width': width,
    ...(color && color.alpha < 1 ? { 'stroke-opacity': color.alpha } : {}),
    ...(kind === 'dashed' ? { 'stroke-dasharray': `${width * 3} ${width * 2}` } : {}),
    ...(kind === 'dotted' ? { 'stroke-dasharray': `${width} ${width}` } : {}),
  }
}

/** A CSS turn about a point, as one matrix. */
function turned([a = 1, b = 0, c = 0, d = 1, e = 0, f = 0]: Numbers, x: number, y: number) {
  return [a, b, c, d, x - a * x - c * y + e, y - b * x - d * y + f].map(
    (part) => Math.round(part * 1e6) / 1e6,
  )
}

/** The pieces a text is drawn in: characters, or words of a joining script. */
function piecesOf(text: string): { text: string; at: number }[] {
  const parts = JOINING.test(text) ? (text.match(/\s+|\S+/g) ?? []) : clusters(text)
  let at = 0
  return parts.map((part) => {
    const piece = { text: part, at }
    at += part.length
    return piece
  })
}

/** Where (screen px) a text cut short with an ellipsis ends; the document has all of it. */
function cutEnd(holder: Element, style: CSSStyleDeclaration, size: number): number {
  if (style.textOverflow !== 'ellipsis' || holder.scrollWidth <= holder.clientWidth) return Infinity
  return holder.getBoundingClientRect().right - px(style.paddingRight) - size * 0.8
}

function cased(text: string, transform: string): string {
  if (transform === 'uppercase') return text.toUpperCase()
  return transform === 'lowercase' ? text.toLowerCase() : text
}

interface Standing {
  readonly x: number
  readonly y: number
  readonly turn?: string
}

/** A character of vertical writing: upright, or on its side with its line. */
function standing(text: string, rect: Rect, size: number, style: CSSStyleDeclaration): Standing {
  const middle = rect.x + rect.width / 2
  if (style.writingMode === 'sideways-lr') {
    // The line runs up the page.
    const [x, y] = [middle + size * 0.35, rect.y + rect.height]
    return { x, y, turn: `rotate(-90 ${x.toFixed(2)} ${y.toFixed(2)})` }
  }
  const onSide = style.writingMode === 'sideways-rl' || style.textOrientation === 'sideways'
  if (!onSide && (UPRIGHT.test(text) || style.textOrientation === 'upright')) {
    return { x: middle - size / 2, y: rect.y + size * 0.88 }
  }
  const x = middle - size * 0.35
  return { x, y: rect.y, turn: `rotate(90 ${x.toFixed(2)} ${rect.y.toFixed(2)})` }
}

/** Signs of a formula that grow with what they stand beside. */
const GROWING = /^[()[\]{}|\u2016\u2211\u220f\u222b-\u2230\u2308-\u230b\u27e8\u27e9]$/

function dataAddress(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read a picture'))
    reader.readAsDataURL(blob)
  })
}
