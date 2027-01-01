/**
 * Plain text of a chapter in reading order, for attachments and the MCP
 * `read` tool. Headings are prefixed with `#` by level, blocks are separated
 * by a blank line, `br` is a line break and table cells are tab-separated.
 * A chapter that is not well-formed XML is read with an HTML parser instead.
 */
import { parse } from 'parse5'
import { parseXml, type XmlElement, type XmlNode } from './xml-positions'

type TextNode =
  { kind: 'element'; name: string; children: TextNode[] } | { kind: 'text'; value: string }

const SKIP = new Set(['head', 'script', 'style', 'template', 'rt', 'rp', 'svg', 'math', 'noscript'])

const BLOCKS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'caption',
  'dd',
  'details',
  'dialog',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'header',
  'hgroup',
  'hr',
  'legend',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'summary',
  'table',
  'tbody',
  'tfoot',
  'thead',
  'tr',
  'ul',
])

const HEADING = /^h([1-6])$/

function fromXml(node: XmlNode): TextNode | null {
  if (node.type === 'text') return { kind: 'text', value: node.value }
  if (node.type !== 'element') return null
  return { kind: 'element', name: node.local, children: xmlChildren(node) }
}

function xmlChildren(el: XmlElement): TextNode[] {
  return el.children.map(fromXml).filter((n): n is TextNode => n !== null)
}

interface Parse5Node {
  nodeName: string
  value?: string
  childNodes?: Parse5Node[]
  content?: Parse5Node
}

function fromParse5(node: Parse5Node): TextNode | null {
  if (node.nodeName === '#text') return { kind: 'text', value: node.value ?? '' }
  if (node.nodeName.startsWith('#')) return null
  return {
    kind: 'element',
    name: node.nodeName,
    children: (node.childNodes ?? []).map(fromParse5).filter((n): n is TextNode => n !== null),
  }
}

function findBody(nodes: TextNode[]): TextNode[] | null {
  for (const node of nodes) {
    if (node.kind !== 'element') continue
    if (node.name === 'body') return node.children
    const inner = findBody(node.children)
    if (inner) return inner
  }
  return null
}

function isCell(node: TextNode): boolean {
  return node.kind === 'element' && (node.name === 'td' || node.name === 'th')
}

const FRAMED = new Set(['table', 'ul', 'ol', 'dl', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'])

/**
 * Whether a row only lays the page out: it has one cell, or a cell holds a table, a list or a
 * heading. Its cells are then read like any other blocks instead of as one line.
 */
function isFrame(cells: readonly TextNode[]): boolean {
  const framed = (nodes: readonly TextNode[]): boolean =>
    nodes.some((n) => n.kind === 'element' && (FRAMED.has(n.name) || framed(n.children)))
  return cells.length < 2 || framed(cells)
}

class TextCollector {
  readonly blocks: string[] = []
  private current = ''
  private pre = 0

  flush(prefix = ''): void {
    const lines = this.current.split('\n')
    const text = (this.pre > 0 ? lines : lines.map((line) => line.replace(/^ +| +$/g, '')))
      .join('\n')
      .replace(/^\n+|\n+$/g, '')
    this.current = ''
    if (text.trim()) this.blocks.push(prefix + text)
  }

  /** A cell's text on one line: its paragraphs, line breaks and tabs would end the cell. */
  private oneLine(cell: TextNode): string {
    const inner = new TextCollector()
    inner.walk(cell.kind === 'element' ? cell.children : [])
    inner.flush()
    return inner.blocks.join(' ').replace(/\s+/g, ' ').trim()
  }

  walk(nodes: readonly TextNode[]): void {
    for (const node of nodes) {
      if (node.kind === 'text') {
        this.current += this.pre > 0 ? node.value : node.value.replace(/[ \t\n\r\f]+/g, ' ')
        continue
      }
      const { name } = node
      if (SKIP.has(name)) continue
      if (name === 'br') {
        this.current += '\n'
        continue
      }
      const cells = name === 'tr' ? node.children.filter(isCell) : []
      if (name === 'tr' && !isFrame(cells)) {
        this.flush()
        const texts = cells.map((cell) => this.oneLine(cell))
        if (texts.some((text) => text !== '')) this.blocks.push(texts.join('\t').trimEnd())
        continue
      }
      if (isCell(node)) {
        this.flush()
        this.walk(node.children)
        this.flush()
        continue
      }
      const heading = HEADING.exec(name)
      if (heading) {
        this.flush()
        this.walk(node.children)
        this.flush(`${'#'.repeat(Number(heading[1]))} `)
        continue
      }
      if (!BLOCKS.has(name)) {
        this.walk(node.children)
        continue
      }
      this.flush()
      if (name === 'pre') this.pre++
      this.walk(node.children)
      this.flush()
      if (name === 'pre') this.pre--
    }
  }
}

/** The chapter's text in reading order, headings as `#` lines. */
export function extractChapterText(source: string): string {
  const parsed = parseXml(source)
  let roots: TextNode[]
  if (parsed.ok) {
    const root = fromXml(parsed.doc.root)
    roots = root ? [root] : []
  } else {
    const doc = parse(source) as unknown as Parse5Node
    roots = (doc.childNodes ?? []).map(fromParse5).filter((n): n is TextNode => n !== null)
  }
  const collector = new TextCollector()
  collector.walk(findBody(roots) ?? roots)
  collector.flush()
  return collector.blocks.join('\n\n')
}
