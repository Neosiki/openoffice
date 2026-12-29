/**
 * XML as the comparison of two decks reads it: a small tree, and a text of it that is the same for
 * two pieces that say the same. What a program writes anew whenever it saves (proofing marks, ids
 * of its own, an empty list of extensions, one run written as two) is not a difference.
 */

import { unescapeXml } from './xml-utils'

export interface XmlEl {
  name: string
  attrs: Array<[name: string, value: string]>
  children: Array<XmlEl | string>
}

const TAG =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<(\/)?([^\s/>]+)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/)?>/g
const ATTR = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

/** The elements of a piece of XML in order; one that is not closed ends with the piece. */
export function readXml(xml: string): XmlEl[] {
  const root: XmlEl = { name: '', attrs: [], children: [] }
  const open = [root]
  let at = 0
  for (const m of xml.matchAll(TAG)) {
    const parent = open[open.length - 1]!
    const text = xml.slice(at, m.index)
    if (text) parent.children.push(text)
    at = m.index + m[0].length
    if (m[1] !== undefined) parent.children.push(m[1])
    if (!m[3]) continue
    if (m[2]) {
      if (open.length > 1) open.pop()
      continue
    }
    const el: XmlEl = {
      name: m[3],
      attrs: [...m[4]!.matchAll(ATTR)].map((a) => [a[1]!, a[2] ?? a[3] ?? '']),
      children: [],
    }
    parent.children.push(el)
    if (!m[5]) open.push(el)
  }
  return elementsOf(root)
}

export const elementsOf = (el: XmlEl): XmlEl[] =>
  el.children.filter((c): c is XmlEl => typeof c !== 'string')

export const childNamed = (el: XmlEl | undefined, ...names: string[]): XmlEl | undefined =>
  el && elementsOf(el).find((c) => names.includes(c.name))

export const attrOf = (el: XmlEl | undefined, name: string): string | undefined =>
  el?.attrs.find(([n]) => n === name)?.[1]

/** The first element of that name anywhere inside */
export function descendant(el: XmlEl | undefined, name: string): XmlEl | undefined {
  if (!el) return undefined
  for (const child of elementsOf(el)) {
    const hit = child.name === name ? child : descendant(child, name)
    if (hit) return hit
  }
  return undefined
}

/** How the ids in a piece of XML are named, so that the same thing has one name in both decks */
export interface XmlNames {
  /** the part or the address a relationship id stands for */
  rel: (id: string) => string
  /** the object a shape id stands for */
  shape: (id: string) => string
}

/** Written anew by whoever opens the text, and not seen */
const NOT_SAID = new Set([
  'dirty',
  'err',
  'smtClean',
  'smtId',
  'lang',
  'altLang',
  'noProof',
  'bmk',
  // every placeholder has it once PowerPoint has saved it
  'noGrp',
])
/** Ids and marks of the program that wrote them */
const NOT_MEANT = new Set([
  'a16:creationId',
  'a16:rowId',
  'a16:colId',
  'p14:modId',
  'p14:creationId',
  'p188:commentRel',
  'a14:useLocalDpi',
])
/** Say nothing when there is nothing in them */
const EMPTY = new Set([
  'a:extLst',
  'p:extLst',
  'a:ext',
  'p:ext',
  'a:lstStyle',
  'a:pPr',
  'a:rPr',
  'a:srcRect',
  'a:tileRect',
  'a:spLocks',
  'a:picLocks',
  'a:graphicFrameLocks',
  'a:endParaRPr',
  'p:custDataLst',
])
/** What an attribute says when it is not there (ECMA-376): some programs write it out */
const UNSAID: Record<string, Record<string, string>> = {
  'a:xfrm': { rot: '0', flipH: '0', flipV: '0' },
  'p:xfrm': { rot: '0', flipH: '0', flipV: '0' },
  'a:srcRect': { l: '0', t: '0', r: '0', b: '0' },
  'a:fillRect': { l: '0', t: '0', r: '0', b: '0' },
  'a:tileRect': { l: '0', t: '0', r: '0', b: '0' },
  'a:outerShdw': {
    blurRad: '0',
    dist: '0',
    dir: '0',
    sx: '100000',
    sy: '100000',
    kx: '0',
    ky: '0',
    algn: 'b',
    rotWithShape: '1',
  },
  'a:innerShdw': { blurRad: '0', dist: '0', dir: '0' },
  'a:gradFill': { rotWithShape: '1', flip: 'none' },
  'a:blip': { cstate: 'none' },
  'a:pPr': { lvl: '0' },
  'p:cNvPr': { descr: '', title: '', hidden: '0' },
  'p:cNvSpPr': { txBox: '0' },
  'p:cNvPicPr': { preferRelativeResize: '1' },
  'p:nvPr': { isPhoto: '0', userDrawn: '0' },
  'p:ph': { type: 'obj', orient: 'horz', sz: 'full', idx: '0', hasCustomPrompt: '0' },
  'p:bgPr': { shadeToTitle: '0' },
}
const plainValue = (value: string): string =>
  value === 'true' ? '1' : value === 'false' ? '0' : value

/** Attributes that name an object of the slide */
const SHAPE_ID: Record<string, string> = {
  'a:stCxn': 'id',
  'a:endCxn': 'id',
  'p:spTgt': 'spid',
  'p:bldP': 'spid',
  'p:bldGraphic': 'spid',
  'p:bldDgm': 'spid',
  'p:bldOleChart': 'spid',
  'p:inkTgt': 'spid',
}

const isText = (name: string): boolean => name === 'a:t' || name === 'm:t' || name === 'c:v'

const counted = (el: XmlEl): boolean =>
  el.name === 'a:fld' && /^(slidenum|datetime)/.test(attrOf(el, 'type') ?? '')

/**
 * Runs that follow each other and look the same are one run. One without text is none: in a line
 * that has nothing else it stands for the mark at its end.
 */
function joinRuns(children: Array<XmlEl | string>, names: XmlNames): Array<XmlEl | string> {
  const out: Array<XmlEl | string> = []
  let last: { look: string; text: XmlEl } | undefined
  let empty: XmlEl | undefined
  for (const child of children) {
    if (typeof child === 'string') continue
    if (child.name !== 'a:r') {
      last = undefined
      out.push(child)
      continue
    }
    const look = saidBy(childNamed(child, 'a:rPr'), names)
    const text = childNamed(child, 'a:t')
    if (!text?.children.length) {
      empty ??= childNamed(child, 'a:rPr')
      continue
    }
    if (last && text && last.look === look) {
      last.text.children = [...last.text.children, ...text.children]
      continue
    }
    const copy: XmlEl | undefined = text && { ...text, children: [...text.children] }
    out.push({ ...child, children: child.children.map((c) => (c === text ? copy! : c)) })
    last = copy && { look, text: copy }
  }
  const has = (re: RegExp): boolean => out.some((c) => typeof c !== 'string' && re.test(c.name))
  if (empty && !has(/^a:(r|br|fld|endParaRPr)$/)) out.push({ ...empty, name: 'a:endParaRPr' })
  return out
}

/** What an element says, as one text; '' when it says nothing. */
export function saidBy(el: XmlEl | undefined, names: XmlNames): string {
  if (!el || NOT_MEANT.has(el.name)) return ''
  let children = el.children
  if (el.name === 'a:p') {
    children = joinRuns(children, names)
    // the mark at the end is seen only where the line has nothing else
    if (children.some((c) => typeof c !== 'string' && /^a:(r|br|fld)$/.test(c.name)))
      children = children.filter((c) => typeof c === 'string' || c.name !== 'a:endParaRPr')
  }
  // the picture a drawing falls back to is written or not as the program likes
  const drawn = el.name === 'a:blip' && !!descendant(el, 'asvg:svgBlip')
  if (el.name === 'p:bgPr')
    children = children.filter(
      (c) => typeof c === 'string' || c.name !== 'a:effectLst' || c.children.length > 0,
    )
  // the number of a slide and the date of today are not written, they are counted
  if (counted(el)) children = children.filter((c) => typeof c === 'string' || c.name !== 'a:t')
  const inner = children
    .map((c) => (typeof c !== 'string' ? saidBy(c, names) : isText(el.name) ? c : c.trim()))
    .join('')
  const shapeId = SHAPE_ID[el.name]
  const attrs = el.attrs
    .map(([name, value]): [string, string] => [name, plainValue(value)])
    .filter(
      ([name, value]) =>
        UNSAID[el.name]?.[name] !== value &&
        !(drawn && (name === 'r:embed' || name === 'cstate')) &&
        !NOT_SAID.has(name) &&
        !name.startsWith('xmlns') &&
        !(el.name === 'p:cTn' && name === 'id') &&
        // an object has the name and the number it was given
        !(el.name === 'p:cNvPr' && (name === 'id' || name === 'name')) &&
        // what an extension is called says nothing once nothing is in it
        !(name === 'uri' && !inner && /^[ap]:ext$/.test(el.name)),
    )
    .map(([name, value]) => [
      name,
      name.startsWith('r:') && value
        ? names.rel(value)
        : name === shapeId
          ? names.shape(value)
          : value,
    ])
    .sort(([a], [b]) => (a! < b! ? -1 : a! > b! ? 1 : 0))
  if (!inner && !attrs.length && EMPTY.has(el.name)) return ''
  return `<${el.name}${attrs.map(([n, v]) => ` ${n}="${v}"`).join('')}>${inner}</>`
}

export const allSaid = (els: readonly (XmlEl | undefined)[], names: XmlNames): string =>
  els.map((el) => saidBy(el, names)).join('')

/** The text of the paragraphs in an element, a line to each */
export function plainText(el: XmlEl | undefined): string {
  if (!el) return ''
  const lines: string[] = []
  const line = (p: XmlEl): string =>
    elementsOf(p)
      .map((c) =>
        c.name === 'a:br'
          ? '\v'
          : counted(c)
            ? '‹#›'
            : c.name === 'a:t' || c.name === 'm:t'
              ? c.children.filter((t) => typeof t === 'string').join('')
              : c.name === 'a:pPr'
                ? ''
                : line(c),
      )
      .join('')
  const walk = (e: XmlEl): void => {
    for (const c of elementsOf(e)) {
      if (c.name === 'a:p') lines.push(line(c))
      else walk(c)
    }
  }
  walk(el)
  return unescapeXml(lines.join('\n'))
}

/** Where the children of the outermost element are in its bytes */
export interface ChildSpan {
  name: string
  start: number
  end: number
}

/** The children of the outermost element of `xml`, by their places in it; null when it has no end tag. */
export function childSpans(
  xml: string,
): { inner: number; close: number; children: ChildSpan[] } | null {
  let depth = 0
  let inner = 0
  const children: ChildSpan[] = []
  for (const m of xml.matchAll(TAG)) {
    if (!m[3]) continue
    const end = m.index + m[0].length
    if (m[2]) {
      depth--
      if (depth === 0) return { inner, close: m.index, children }
      if (depth === 1) children[children.length - 1]!.end = end
      continue
    }
    if (depth === 0) {
      if (m[5]) return null
      inner = end
    } else if (depth === 1) children.push({ name: m[3], start: m.index, end })
    if (!m[5]) depth++
  }
  return null
}
