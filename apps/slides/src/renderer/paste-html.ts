/**
 * What another program copied as HTML, read as the objects PowerPoint makes of it (measured on
 * PowerPoint for Windows): text goes into one box in the look of the deck, keeping bold, italics,
 * links and lists; a table keeps its own look, its column widths included.
 */
import type { EditParagraph, PasteCell, PasteTable } from '../shared/ipc'

export interface PastedHtml {
  tables: PasteTable[]
  paragraphs: EditParagraph[]
  /** the last paragraph came with its end, and is not a piece from inside of one */
  whole: boolean
}

type Style = Record<string, string>
interface Rule {
  selector: string
  weight: number
  style: Style
}

/** The properties read here; the rest of a declaration is not looked at */
const PROPS = [
  'font-weight',
  'font-style',
  'text-decoration',
  'text-decoration-line',
  'vertical-align',
  'color',
  'font-size',
  'font-family',
  'text-align',
  'background-color',
  'white-space',
  'display',
  'width',
  'height',
  'padding-left',
  'padding-right',
  'padding-top',
  'padding-bottom',
  ...['left', 'right', 'top', 'bottom'].flatMap((side) =>
    ['width', 'style', 'color'].map((what) => `border-${side}-${what}`),
  ),
] as const
/** What text takes from the elements around it */
const INHERITED = [
  'font-weight',
  'font-style',
  'color',
  'font-size',
  'font-family',
  'text-align',
  'white-space',
] as const

const BLOCK =
  /^(P|DIV|H[1-6]|LI|UL|OL|DL|DT|DD|BLOCKQUOTE|PRE|SECTION|ARTICLE|HEADER|FOOTER|MAIN|ASIDE|NAV|FIGURE|FIGCAPTION|ADDRESS|FORM|FIELDSET|HR|TABLE|TBODY|THEAD|TFOOT|TR|TD|TH|CAPTION|CENTER)$/
const SKIP =
  /^(SCRIPT|STYLE|HEAD|TITLE|META|LINK|TEMPLATE|NOSCRIPT|SVG|IFRAME|OBJECT|SELECT|TEXTAREA|BUTTON)$/i
const LINK = /^(https?:|mailto:|tel:|ftp:)/i

/** One declaration block, its shorthands opened by the browser's own parser */
function readStyle(css: string, into: Style = {}): Style {
  const probe = document.createElement('i')
  // names of the system's colours, and the shorthand the parser below does not open into one colour
  probe.style.cssText = css.replace(/\bwindowtext\b/gi, 'black').replace(/\bwindow\b/gi, 'white')
  for (const name of PROPS) {
    const value = probe.style.getPropertyValue(name)
    if (value) into[name] = value
  }
  return into
}

/** The rules of the copied style sheets that name an element, a class, or both */
function readRules(doc: Document): Rule[] {
  const css = [...doc.querySelectorAll('style')]
    .map((el) => el.textContent ?? '')
    .join('\n')
    .replace(/<!--|-->|\/\*[\s\S]*?\*\//g, '')
  const rules: Rule[] = []
  for (const [, names, body] of css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    const style = readStyle(body!)
    if (!Object.keys(style).length) continue
    for (const selector of names!.split(',').map((name) => name.trim()))
      if (/^[a-z0-9]*(\.[\w-]+)?$/i.test(selector) && selector)
        rules.push({ selector, weight: selector.includes('.') ? 1 : 0, style })
  }
  return rules.sort((a, b) => a.weight - b.weight)
}

const POINTS: Record<string, number> = {
  pt: 1,
  px: 0.75,
  in: 72,
  cm: 72 / 2.54,
  mm: 72 / 25.4,
  pc: 12,
}
const NAMED_WIDTH: Record<string, number> = { thin: 0.75, medium: 2.25, thick: 3.75 }
const NAMED_COLOR: Record<string, string> = {
  black: '#000000',
  white: '#FFFFFF',
  red: '#FF0000',
  green: '#008000',
  blue: '#0000FF',
  yellow: '#FFFF00',
  gray: '#808080',
  grey: '#808080',
  silver: '#C0C0C0',
  maroon: '#800000',
  olive: '#808000',
  lime: '#00FF00',
  aqua: '#00FFFF',
  teal: '#008080',
  navy: '#000080',
  fuchsia: '#FF00FF',
  purple: '#800080',
  orange: '#FFA500',
}

const toPt = (value: string | undefined, around = 12): number | null => {
  const m = /^(-?[\d.]+)(pt|px|in|cm|mm|pc|em|rem|%)?$/.exec((value ?? '').trim())
  if (!m) return null
  const n = parseFloat(m[1]!)
  if (!Number.isFinite(n)) return null
  if (m[2] === 'em') return n * around
  if (m[2] === 'rem') return n * 12
  if (m[2] === '%') return (n / 100) * around
  return n * (POINTS[m[2] ?? 'px'] ?? 0.75)
}

/** #RRGGBB, or null for none and for what is seen through */
function toHex(value: string | undefined): string | null {
  const color = (value ?? '').trim().toLowerCase()
  if (NAMED_COLOR[color]) return NAMED_COLOR[color]
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(color)?.[1]
  if (hex) return `#${hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex}`.toUpperCase()
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/.exec(
    color,
  )
  if (!rgb) return null
  const alpha = rgb[4] ? parseFloat(rgb[4]) / (rgb[4].endsWith('%') ? 100 : 1) : 1
  if (alpha < 0.05) return null
  return `#${[1, 2, 3]
    .map((i) =>
      Math.min(255, Math.round(parseFloat(rgb[i]!)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`.toUpperCase()
}

/** Words of CSS and stand-ins for the font of the system: no font has such a name */
const NOT_A_FACE =
  /^(?:-apple-system|blinkmacsystemfont|system-ui|ui-[a-z-]+|serif|sans-serif|monospace|cursive|fantasy|math|emoji|fangsong|inherit|initial|unset|revert|revert-layer|.*[()].*)$/i

const face = (value: string | undefined): string | undefined =>
  value
    ?.split(',')
    .map((name) => name.trim().replace(/^["']|["']$/g, ''))
    .find((name) => name && !NOT_A_FACE.test(name))

interface Look {
  /** what the element and those around it say */
  style: Style
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  baseline: number
  link?: string
}
const PLAIN: Look = {
  style: {},
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  baseline: 0,
}

interface Piece {
  text: string
  look: Look
}
interface Line {
  pieces: Piece[]
  level: number
  list?: 'char' | 'number'
  align?: string
  /** the block it is was copied with its end */
  whole?: boolean
}

/** A list item of Word is a paragraph that says so in a declaration of its own */
const wordList = (el: Element): { level: number } | null => {
  const said = /mso-list:\s*l\d+\s+level(\d+)/i.exec(el.getAttribute('style') ?? '')
  return said ? { level: Number(said[1]) - 1 } : null
}
const isWordMarker = (el: Element) => /mso-list:\s*ignore/i.test(el.getAttribute('style') ?? '')
const isNumber = (mark: string) =>
  /^\(?([\d]+|[a-z]{1,4}|[가-힣]|[①-⑳])[.)]?\s*$/i.test(mark.trim()) && /[\d.)①-⑳]/.test(mark)

class Reader {
  readonly tables: PasteTable[] = []
  readonly lines: Line[] = []
  private open: Line | null = null

  constructor(private readonly rules: Rule[]) {}

  styleOf(el: Element): Style {
    const style: Style = {}
    const attr = (name: string) => el.getAttribute(name) ?? undefined
    if (attr('align')) style['text-align'] = attr('align')!.toLowerCase()
    if (attr('valign')) style['vertical-align'] = attr('valign')!.toLowerCase()
    if (attr('bgcolor')) style['background-color'] = attr('bgcolor')!
    if (el.tagName === 'FONT') {
      if (attr('color')) style.color = attr('color')!
      if (attr('face')) style['font-family'] = attr('face')!
    }
    for (const { selector, style: said } of this.rules)
      if (el.matches(selector)) Object.assign(style, said)
    const own = attr('style')
    return own ? readStyle(own, style) : style
  }

  lookOf(el: Element, around: Look): Look {
    const own = this.styleOf(el)
    const style: Style = {}
    for (const name of INHERITED) {
      const value = own[name] ?? around.style[name]
      if (value) style[name] = value
    }
    const size = toPt(own['font-size'], toPt(around.style['font-size']) ?? 12)
    if (size) style['font-size'] = `${size}pt`
    const tag = el.tagName
    const weight = own['font-weight']
    const lines = `${own['text-decoration'] ?? ''} ${own['text-decoration-line'] ?? ''}`
    const link = tag === 'A' ? (el.getAttribute('href') ?? '') : ''
    const raised = own['vertical-align']
    return {
      style,
      bold: weight
        ? weight === 'bold' || weight === 'bolder' || Number(weight) >= 600
        : around.bold || /^(B|STRONG|TH|H[1-6])$/.test(tag),
      italic: own['font-style']
        ? own['font-style'] !== 'normal'
        : around.italic || /^(I|EM|CITE|VAR|DFN)$/.test(tag),
      // a link is underlined by what it is
      underline: !link && (around.underline || /^(U|INS)$/.test(tag) || /underline/.test(lines)),
      strike: around.strike || /^(S|STRIKE|DEL)$/.test(tag) || /line-through/.test(lines),
      baseline:
        tag === 'SUP' || raised === 'super'
          ? 30
          : tag === 'SUB' || raised === 'sub'
            ? -25
            : around.baseline,
      ...(LINK.test(link) ? { link } : around.link ? { link: around.link } : {}),
    }
  }

  private line(): Line {
    if (!this.open) this.lines.push((this.open = { pieces: [], level: 0 }))
    return this.open
  }
  /** Ends the line written to; `at` says what the next one is */
  private next(at?: Omit<Line, 'pieces'>): void {
    this.open = null
    if (at) this.lines.push((this.open = { pieces: [], whole: true, ...at }))
  }
  private hasText(): boolean {
    return !!this.open?.pieces.some((p) => p.text)
  }

  text(raw: string, look: Look): void {
    const kept = /^pre/.test(look.style['white-space'] ?? '')
    let text = raw.replace(/\r\n?/g, '\n')
    if (kept) text = text.replace(/\t/g, '    ')
    else {
      text = text.replace(/[ \t\n\f]+/g, ' ')
      const last = this.open?.pieces.at(-1)?.text
      if ((!this.hasText() || /[ \n]$/.test(last ?? '')) && text.startsWith(' '))
        text = text.slice(1)
    }
    if (text) this.line().pieces.push({ text: text.replace(/\u00a0/g, ' '), look })
  }

  walk(node: Node, look: Look, list: { level: number; kind: 'char' | 'number' } | null): void {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent ?? ''
      // white space between blocks is no text
      if (/[^ \t\r\n\f]/.test(text) || this.hasText()) this.text(text, look)
      return
    }
    if (
      node.nodeType === Node.COMMENT_NODE &&
      this.open &&
      /EndFragment/.test(node.nodeValue ?? '')
    )
      delete this.open.whole
    if (!(node instanceof Element) || SKIP.test(node.tagName) || isWordMarker(node)) return
    const el = node
    const tag = el.tagName
    if (tag === 'BR') return void this.line().pieces.push({ text: '\n', look })
    if (tag === 'TABLE') {
      const table = this.table(el as HTMLTableElement, look)
      if (table) {
        this.next()
        this.tables.push(table)
        return
      }
    }
    const inner = this.lookOf(el, look)
    if (tag === 'PRE' && !inner.style['white-space']) inner.style['white-space'] = 'pre'
    if (tag === 'UL' || tag === 'OL') {
      this.next()
      const at = {
        level: list ? list.level + 1 : 0,
        kind: tag === 'OL' ? 'number' : 'char',
      } as const
      for (const child of el.childNodes) this.walk(child, inner, at)
      return this.next()
    }
    const display = this.styleOf(el).display
    if (display === 'none') return
    if (!BLOCK.test(tag) && display !== 'block') {
      for (const child of el.childNodes) this.walk(child, inner, list)
      return
    }
    const align = inner.style['text-align']
    const word = wordList(el)
    const mark = word && el.querySelector('[style*="Ignore" i]')?.textContent
    // the blocks around one line are that line
    if (this.hasText() || tag === 'LI' || word || !this.open) {
      this.next({
        level: word?.level ?? list?.level ?? 0,
        ...(word ? { list: isNumber(mark ?? '') ? 'number' : 'char' } : {}),
        ...(tag === 'LI' && list ? { list: list.kind } : {}),
        ...(align ? { align } : {}),
      })
    } else if (align) this.open.align = align
    const at = this.open
    for (const child of el.childNodes) this.walk(child, inner, list)
    // a block with nothing in it is a blank line where it says so (&nbsp; or a break)
    if (this.open === at && at && !at.pieces.length) this.lines.splice(this.lines.indexOf(at), 1)
    this.next()
  }

  /** A table of data; null for one that only places what is in it */
  private table(el: HTMLTableElement, around: Look): PasteTable | null {
    const rows = [...el.rows].filter((row) => row.closest('table') === el)
    const wide = Math.max(0, ...rows.map((row) => row.cells.length))
    if (el.querySelector('table') || rows.length * wide < 2) return null
    const outer = this.lookOf(el, around)
    const grid: Array<Array<PasteCell | undefined>> = rows.map(() => [])
    const heights: Array<number | null> = []
    const widths: Array<number | null> = []
    const ruled = Number(el.getAttribute('border') ?? 0) > 0
    rows.forEach((row, r) => {
      const inRow = this.lookOf(row, outer)
      const rowStyle = this.styleOf(row)
      heights[r] = toPt(rowStyle.height ?? row.getAttribute('height') ?? undefined)
      let c = 0
      for (const cell of row.cells) {
        while (grid[r]![c]) c++
        const across = Math.min(Math.max(1, cell.colSpan || 1), 1000)
        const down = Math.min(Math.max(1, cell.rowSpan || 1), rows.length - r)
        const made = this.cell(cell, inRow, rowStyle, ruled)
        const said = this.styleOf(cell)
        if (across === 1 && widths[c] == null)
          widths[c] = toPt(said.width ?? cell.getAttribute('width') ?? undefined)
        if (down === 1) heights[r] ??= toPt(said.height ?? cell.getAttribute('height') ?? undefined)
        for (let y = 0; y < down; y++)
          for (let x = 0; x < across; x++)
            grid[r + y]![c + x] =
              x || y
                ? {
                    paragraphs: [],
                    lines: made.lines,
                    ...(made.fillColor ? { fillColor: made.fillColor } : {}),
                    ...(x ? { hMerge: true } : {}),
                    ...(y ? { vMerge: true } : {}),
                    ...(x && !y && down > 1 ? { rowSpan: down } : {}),
                    ...(y && !x && across > 1 ? { gridSpan: across } : {}),
                  }
                : {
                    ...made,
                    ...(across > 1 ? { gridSpan: across } : {}),
                    ...(down > 1 ? { rowSpan: down } : {}),
                  }
        c += across
      }
    })
    const cols = Math.max(...grid.map((row) => row.length))
    const said = [...el.querySelectorAll('col')].flatMap((col) => {
      const width = toPt(this.styleOf(col).width ?? col.getAttribute('width') ?? undefined)
      return Array<number | null>(Math.max(1, col.span || 1)).fill(width)
    })
    const blank = (): PasteCell => ({
      paragraphs: [],
      lines: { l: null, r: null, t: null, b: null },
    })
    const cells = grid.map((row) => Array.from({ length: cols }, (_, c) => row[c] ?? blank()))
    shareEdges(cells)
    return {
      colWidthsPt: Array.from({ length: cols }, (_, c) => said[c] || widths[c] || null),
      rowHeightsPt: rows.map((_, r) => heights[r] || null),
      cells,
    }
  }

  private cell(el: HTMLTableCellElement, row: Look, rowStyle: Style, ruled: boolean): PasteCell {
    const look = this.lookOf(el, row)
    const style = this.styleOf(el)
    const inside = new Reader(this.rules)
    for (const child of el.childNodes) inside.walk(child, look, null)
    const fill = toHex(style['background-color'] ?? rowStyle['background-color'])
    const edge = (side: string) => {
      const kind = style[`border-${side}-style`]
      if (!kind) return ruled ? { color: '#000000', widthEmu: 9525 } : null
      if (kind === 'none' || kind === 'hidden') return null
      const said = style[`border-${side}-width`]
      const pt = NAMED_WIDTH[said ?? 'medium'] ?? toPt(said) ?? 0.75
      if (pt <= 0) return null
      return {
        color: toHex(style[`border-${side}-color`]) ?? '#000000',
        widthEmu: Math.round(pt * 12700),
      }
    }
    const pads = (['left', 'top', 'right', 'bottom'] as const).map((side) =>
      toPt(style[`padding-${side}`]),
    )
    const middle = style['vertical-align'] ?? rowStyle['vertical-align']
    const paragraphs = tidy(inside.lines).map((line) => {
      const align = /^(left|center|right|justify)$/.exec(
        line.align ?? look.style['text-align'] ?? '',
      )
      return {
        runs: line.pieces.map(({ text, look: at }) => {
          const size = toPt(at.style['font-size'])
          const color = toHex(at.style.color)
          const family = face(at.style['font-family'])
          return {
            text,
            ...(at.bold ? { bold: true } : {}),
            ...(at.italic ? { italic: true } : {}),
            ...(at.underline ? { underline: true } : {}),
            ...(at.strike ? { strike: true } : {}),
            ...(at.baseline ? { baseline: at.baseline } : {}),
            ...(size ? { fontSize: Math.round(size * 10) / 10 } : {}),
            ...(family ? { fontFamily: family } : {}),
            ...(color ? { color } : {}),
          }
        }),
        ...(align ? { align: align[1] as 'left' } : {}),
      }
    })
    return {
      paragraphs,
      ...(fill ? { fillColor: fill } : {}),
      ...(middle === 'middle' || middle === 'center'
        ? { anchor: 'ctr' as const }
        : middle === 'bottom'
          ? { anchor: 'b' as const }
          : {}),
      ...(pads.some((p) => p !== null)
        ? {
            marginsEmu: {
              l: Math.round((pads[0] ?? 0) * 12700),
              t: Math.round((pads[1] ?? 0) * 12700),
              r: Math.round((pads[2] ?? 0) * 12700),
              b: Math.round((pads[3] ?? 0) * 12700),
            },
          }
        : {}),
      lines: { l: edge('left'), r: edge('right'), t: edge('top'), b: edge('bottom') },
    }
  }
}

/** Two cells share the line between them: a sheet states it on one of the two */
function shareEdges(cells: PasteCell[][]): void {
  const own = cells.map((row) => row.map((cell) => ({ ...cell, lines: { ...cell.lines } })))
  own.forEach((row, r) =>
    row.forEach((cell, c) => {
      const right = row[c + 1]
      const below = own[r + 1]?.[c]
      if (right) cell.lines.r = right.lines.l = cell.lines.r ?? right.lines.l
      if (below) cell.lines.b = below.lines.t = cell.lines.b ?? below.lines.t
      cells[r]![c] = cell
    }),
  )
}

/** The lines without the space at their ends, and without the blank ones around them all */
function tidy(lines: Line[]): Line[] {
  const out = lines.map((line) => {
    const pieces = line.pieces.map((p) => ({ ...p }))
    // a break at the end of a block only ends it
    if (pieces.length > 1 && pieces.at(-1)!.text === '\n') pieces.pop()
    if (pieces.length === 1 && pieces[0]!.text === '\n') pieces[0]!.text = ''
    const last = pieces.at(-1)
    if (last && last.text !== '\n') last.text = last.text.replace(/ +$/, '')
    return { ...line, pieces: pieces.filter((p) => p.text) }
  })
  const blank = (line: Line | undefined) => !!line && !line.pieces.length
  while (blank(out[0])) out.shift()
  while (blank(out.at(-1))) out.pop()
  return out
}

/** Null when there is nothing in it to put on a slide: a copied picture is an address alone */
export function readPastedHtml(source: string): PastedHtml | null {
  // Windows puts lines of its own before the page
  const page = /^Version:\d/.test(source) ? source.slice(Math.max(0, source.indexOf('<'))) : source
  const doc = new DOMParser().parseFromString(page, 'text/html')
  const reader = new Reader(readRules(doc))
  for (const child of [...doc.body.childNodes]) reader.walk(child, PLAIN, null)
  const lines = tidy(reader.lines)
  const paragraphs = lines.map((line): EditParagraph => ({
    runs: line.pieces.length
      ? line.pieces.flatMap(({ text, look }) =>
          text
            .split(/(\n)/)
            .filter(Boolean)
            .map((part) => ({
              text: part,
              bold: look.bold,
              italic: look.italic,
              underline: look.underline,
              strike: look.strike,
              baseline: look.baseline,
              ...(look.link && part !== '\n'
                ? { link: { kind: 'url' as const, url: look.link } }
                : {}),
            })),
        )
      : [{ text: '' }],
    level: Math.min(line.level, 8),
    ...(line.list ? { bullet: line.list } : {}),
  }))
  return reader.tables.length || paragraphs.length
    ? { tables: reader.tables, paragraphs, whole: !!lines.at(-1)?.whole }
    : null
}
