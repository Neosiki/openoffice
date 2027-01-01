/**
 * The characters of an XML part, with where they stand in it.
 *
 * No tree is built: a part is walked once from end to end, the readers keep the positions
 * they need, and a change is a splice of the text between two tags. What is not changed is
 * never decoded and written again, so entities, spaces, CDATA and every tag stay as they
 * came. The walk and the character functions take time in proportion to the length.
 */

const NAMESPACES: Readonly<Record<string, string>> = {
  'http://www.w3.org/XML/1998/namespace': 'xml',
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main': 'w',
  'http://purl.oclc.org/ooxml/wordprocessingml/main': 'w',
  'http://schemas.microsoft.com/office/word/2012/wordml': 'w15',
  'http://schemas.openxmlformats.org/presentationml/2006/main': 'p',
  'http://purl.oclc.org/ooxml/presentationml/main': 'p',
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main': 's',
  'http://purl.oclc.org/ooxml/spreadsheetml/main': 's',
  'http://schemas.microsoft.com/office/excel/2006/main': 'xm',
  'http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments': 'tc',
  'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing': 'xdr',
  'http://purl.oclc.org/ooxml/drawingml/spreadsheetDrawing': 'xdr',
  'http://schemas.openxmlformats.org/drawingml/2006/main': 'a',
  'http://purl.oclc.org/ooxml/drawingml/main': 'a',
  'http://schemas.openxmlformats.org/drawingml/2006/chart': 'c',
  'http://purl.oclc.org/ooxml/drawingml/chart': 'c',
  'http://schemas.microsoft.com/office/drawing/2012/chart': 'c15',
  'http://schemas.microsoft.com/office/drawing/2014/chartex': 'cx',
  'http://schemas.microsoft.com/office/drawing/2008/diagram': 'dsp',
  'http://schemas.openxmlformats.org/officeDocument/2006/math': 'm',
  'http://purl.oclc.org/ooxml/officeDocument/math': 'm',
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships': 'r',
  'http://purl.oclc.org/ooxml/officeDocument/relationships': 'r',
  'http://schemas.openxmlformats.org/package/2006/relationships': 'rel',
  'http://schemas.openxmlformats.org/package/2006/content-types': 'ct',
  'http://schemas.openxmlformats.org/markup-compatibility/2006': 'mc',
  'urn:schemas-microsoft-com:vml': 'v',
}

export interface Tag {
  /** the element with the prefix this code knows its namespace by: `w:p`, whatever the file writes */
  readonly name: string
  /** the element around it, '' for the root */
  readonly parent: string
  /** where `<` stands, and just past `>`; both are the end of the tag when `<a/>` closes */
  readonly start: number
  readonly end: number
  /** spaces at the edges of its text are kept (`xml:space`, its own or inherited) */
  readonly keepsSpace: boolean
  /** a decoded attribute of a start tag; the name with the known prefix, or none when it has none */
  attr(name: string): string | undefined
}

export interface ElementHandler {
  open?(tag: Tag): void
  /** also called for `<a/>` */
  close?(tag: Tag): void
}

export interface XmlHandlers {
  elements: Readonly<Record<string, ElementHandler>>
  /** for the elements that are not named in `elements` */
  others?: ElementHandler
  /** character data inside the root; a handler knows from `open` and `close` which element it is in */
  text?(start: number, end: number, cdata: boolean): void
}

const malformed = (what: string) => new Error(`xml: ${what}`)

const TAB = 9
const LINE_FEED = 10
const RETURN = 13
const SPACE = 32
const BANG = 33
const QUOTE = 34
const APOSTROPHE = 39
const SLASH = 47
const EQUALS = 61
const GREATER = 62
const QUESTION = 63

const isSpace = (code: number) =>
  code === SPACE || code === LINE_FEED || code === RETURN || code === TAB

/** Elements that declare namespaces, one inside the other; office files go a few levels deep */
const MAX_SCOPES = 256

/** The names of one scope of namespace declarations */
class Names {
  private readonly elements = new Map<string, { name: string; handler?: ElementHandler }>()

  constructor(
    private readonly handlers: Pick<XmlHandlers, 'elements' | 'others'>,
    /** prefix → known prefix; null when names count without their prefix */
    private readonly prefixes: ReadonlyMap<string, string> | null,
    private readonly outer?: Names,
  ) {}

  element(raw: string): { name: string; handler?: ElementHandler } {
    let known = this.elements.get(raw)
    if (!known) {
      const name = this.resolve(raw, true)
      const { elements, others } = this.handlers
      known = { name, handler: Object.hasOwn(elements, name) ? elements[name] : others }
      this.elements.set(raw, known)
    }
    return known
  }

  resolve(raw: string, isElement: boolean): string {
    const colon = raw.indexOf(':')
    if (!this.prefixes) return raw.slice(colon + 1)
    if (colon < 0 && !isElement) return raw
    const prefix = raw.slice(0, Math.max(0, colon))
    const known = prefix === 'xml' ? 'xml' : (this.declared(prefix) ?? prefix)
    return known ? `${known}:${raw.slice(colon + 1)}` : raw
  }

  /** the scope inside an element that declares these */
  with(declared: ReadonlyMap<string, string>): Names {
    return new Names(this.handlers, declared, this)
  }

  private declared(prefix: string): string | undefined {
    return this.prefixes?.get(prefix) ?? this.outer?.declared(prefix)
  }
}

/** The tag a handler is given: one object, filled anew for each */
class CurrentTag implements Tag {
  name = ''
  parent = ''
  start = 0
  end = 0
  keepsSpace = false
  names!: Names
  private from = 0
  private to = 0
  private read: Map<string, string> | null = null

  constructor(private readonly xml: string) {}

  /** the attributes lie between these two positions */
  attributesAt(from: number, to: number): void {
    this.from = from
    this.to = to
    this.read = null
  }

  attr(name: string): string | undefined {
    if (!this.read) {
      this.read = new Map()
      for (const [raw, value] of attributesOf(this.xml, this.from, this.to)) {
        const known = this.names.resolve(raw, false)
        if (!this.read.has(known)) this.read.set(known, value)
      }
    }
    const value = this.read.get(name)
    return value === undefined ? undefined : readChars(value)
  }
}

/** The attributes written between two positions, names and values as they stand there */
export function attributesOf(xml: string, from: number, to: number): [string, string][] {
  const out: [string, string][] = []
  let at = from
  for (;;) {
    while (at < to && isSpace(xml.charCodeAt(at))) at++
    if (at >= to) return out
    const nameAt = at
    while (at < to && xml.charCodeAt(at) !== EQUALS && !isSpace(xml.charCodeAt(at))) at++
    const name = xml.slice(nameAt, at)
    while (at < to && isSpace(xml.charCodeAt(at))) at++
    if (at >= to || xml.charCodeAt(at) !== EQUALS || !name) throw malformed('broken attribute')
    at++
    while (at < to && isSpace(xml.charCodeAt(at))) at++
    const quote = xml.charCodeAt(at)
    if (at >= to || (quote !== QUOTE && quote !== APOSTROPHE)) throw malformed('broken attribute')
    const close = xml.indexOf(quote === QUOTE ? '"' : "'", at + 1)
    if (close < 0 || close >= to) throw malformed('broken attribute')
    out.push([name, xml.slice(at + 1, close)])
    at = close + 1
  }
}

/** Where the `>` of the start tag is, past any in its attributes */
function tagEndAt(xml: string, from: number): number {
  for (let at = from; at < xml.length; at++) {
    const code = xml.charCodeAt(at)
    if (code === GREATER) return at
    if (code === QUOTE || code === APOSTROPHE) {
      at = xml.indexOf(code === QUOTE ? '"' : "'", at + 1)
      if (at < 0) break
    }
  }
  throw malformed('unfinished tag')
}

function past(xml: string, terminator: string, from: number): number {
  const at = xml.indexOf(terminator, from)
  if (at < 0) throw malformed(`no ${terminator}`)
  return at + terminator.length
}

const CDATA = '<![CDATA['

/**
 * Walks a part and calls the handlers of the elements they name. `local`: names count
 * without their prefix, for a format whose writers do not agree on prefix and namespace.
 * Throws for markup that does not balance and for a document type, which office files
 * must not have.
 */
export function scanXml(xml: string, handlers: XmlHandlers, style?: 'local'): void {
  const tag = new CurrentTag(xml)
  const raws: string[] = []
  const opened: { name: string; handler?: ElementHandler }[] = []
  /** what held outside an element that declares namespaces or `xml:space` */
  const outer: { depth: number; names: Names; keepsSpace: boolean }[] = []
  let names = new Names(handlers, style === 'local' ? null : new Map())
  let keepsSpace = false
  let at = 0
  let root = false

  const close = (start: number, end: number) => {
    const element = opened.pop()!
    raws.pop()
    tag.name = element.name
    tag.parent = opened.at(-1)?.name ?? ''
    tag.start = start
    tag.end = end
    tag.attributesAt(end, end)
    element.handler?.close?.(tag)
    if (outer.at(-1)?.depth === opened.length) ({ names, keepsSpace } = outer.pop()!)
  }

  for (;;) {
    const start = xml.indexOf('<', at)
    if (start < 0) break
    if (start > at && opened.length > 0) handlers.text?.(at, start, false)
    const next = xml.charCodeAt(start + 1)
    if (next === SLASH) {
      const end = past(xml, '>', start)
      const raw = raws.at(-1)
      if (raw === undefined || xml.slice(start + 2, end - 1).trimEnd() !== raw) {
        throw malformed('tags do not balance')
      }
      close(start, end)
      at = end
    } else if (next === BANG) {
      if (xml.startsWith('<!--', start)) {
        at = past(xml, '-->', start + 4)
      } else if (xml.startsWith(CDATA, start) && opened.length > 0) {
        at = past(xml, ']]>', start + CDATA.length)
        handlers.text?.(start + CDATA.length, at - 3, true)
      } else {
        throw malformed('document type')
      }
    } else if (next === QUESTION) {
      at = past(xml, '?>', start + 2)
    } else {
      const gt = tagEndAt(xml, start + 1)
      const empty = xml.charCodeAt(gt - 1) === SLASH
      const attributesEnd = empty ? gt - 1 : gt
      let nameEnd = start + 1
      while (nameEnd < attributesEnd && !isSpace(xml.charCodeAt(nameEnd))) nameEnd++
      const raw = xml.slice(start + 1, nameEnd)
      if (!raw) throw malformed('no element name')
      if (!style && xml.slice(nameEnd, attributesEnd).includes('xml')) {
        const declared = new Map<string, string>()
        let keeps: boolean = keepsSpace
        for (const [name, value] of attributesOf(xml, nameEnd, attributesEnd)) {
          if (name === 'xmlns') declared.set('', value && (NAMESPACES[readChars(value)] ?? '?'))
          else if (name.startsWith('xmlns:')) {
            declared.set(name.slice(6), NAMESPACES[readChars(value)] ?? '?')
          } else if (name === 'xml:space') keeps = value === 'preserve'
        }
        if (declared.size > 0 || keeps !== keepsSpace) {
          if (outer.length >= MAX_SCOPES) throw malformed('nested too deeply')
          outer.push({ depth: opened.length, names, keepsSpace })
          if (declared.size > 0) names = names.with(declared)
          keepsSpace = keeps
        }
      }
      const element = names.element(raw)
      at = gt + 1
      root = true
      if (element.handler?.open) {
        tag.name = element.name
        tag.parent = opened.at(-1)?.name ?? ''
        tag.start = start
        tag.end = at
        tag.keepsSpace = keepsSpace
        tag.names = names
        tag.attributesAt(nameEnd, attributesEnd)
        element.handler.open(tag)
      }
      opened.push(element)
      raws.push(raw)
      if (empty) close(at, at)
    }
  }
  if (!root || opened.length > 0) throw malformed('tags do not balance')
}

/**
 * How characters are written where they stand: plain XML text, a CDATA section, the text
 * of a sheet cell (`_x000D_` for a character XML cannot hold) or of a sheet's header
 * (`&&` for one `&`).
 */
export type CharStyle = 'text' | 'cdata' | 'cell' | 'sheet-header'

const NAMED: Readonly<Record<string, string>> = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
  apos: "'",
}
const ENTITY = /&(?:#x([0-9a-fA-F]{1,6})|#(\d{1,7})|(lt|gt|amp|quot|apos));/y
const CELL_ESCAPE = /_x([0-9a-fA-F]{4})_/y

/** The one character written at a position, and how many characters writing it takes */
function charAt(raw: string, at: number, style: CharStyle): { length: number; text: string } {
  const plain = raw[at]!
  if (plain === '&' && style !== 'cdata') {
    ENTITY.lastIndex = at
    const entity = ENTITY.exec(raw)
    if (!entity) return { length: 1, text: plain }
    const [written, hex, decimal, named] = entity
    if (named) {
      const doubled = style === 'sheet-header' && named === 'amp' && raw.startsWith('&amp;', at + 5)
      return { length: doubled ? 10 : written.length, text: NAMED[named]! }
    }
    const code = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16)
    if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
      return { length: 1, text: plain }
    }
    return { length: written.length, text: String.fromCodePoint(code) }
  }
  if (plain === '\r') return { length: raw[at + 1] === '\n' ? 2 : 1, text: '\n' }
  if (plain === '_' && style === 'cell') {
    CELL_ESCAPE.lastIndex = at
    const escaped = CELL_ESCAPE.exec(raw)
    if (escaped) {
      return { length: 7, text: String.fromCharCode(Number.parseInt(escaped[1]!, 16)) }
    }
  }
  return { length: 1, text: plain }
}

const SPECIAL: Readonly<Record<CharStyle, RegExp>> = {
  text: /[&\r]/g,
  cdata: /\r/g,
  cell: /[&\r_]/g,
  'sheet-header': /[&\r]/g,
}

/** What characters written in a part read as */
export function readChars(raw: string, style: CharStyle = 'text'): string {
  const special = SPECIAL[style]
  special.lastIndex = 0
  let found = special.exec(raw)
  if (!found) return raw
  let out = ''
  let at = 0
  while (found) {
    const char = charAt(raw, found.index, style)
    out += raw.slice(at, found.index) + char.text
    at = found.index + char.length
    special.lastIndex = at
    found = special.exec(raw)
  }
  return out + raw.slice(at)
}

/** Replace the characters `from`..`to` of what a piece of text reads as */
export interface CharChange {
  from: number
  to: number
  text: string
}

// eslint-disable-next-line no-control-regex -- the characters XML 1.0 has no way to write
const UNWRITABLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/

function written(text: string, style: CharStyle): string {
  if (UNWRITABLE.test(text)) throw new Error('xml: a character that cannot be written')
  if (style === 'cdata') return text.replaceAll(']]>', ']]]]><![CDATA[>')
  let out = text
  if (style === 'cell') out = out.replace(/_(?=x[0-9a-fA-F]{4}_)/g, '_x005F_')
  if (style === 'sheet-header') out = out.replaceAll('&', '&&')
  return out
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('\r', '&#13;')
}

/** A walk through characters as they are written, by the positions of what they read as */
class Walk {
  /** where it is in `raw`, and in what that reads as */
  at = 0
  private read = 0
  private nextSpecial: number

  constructor(
    private readonly raw: string,
    private readonly style: CharStyle,
  ) {
    this.nextSpecial = this.specialFrom(0)
  }

  private specialFrom(from: number): number {
    const special = SPECIAL[this.style]
    special.lastIndex = from
    return special.exec(this.raw)?.index ?? this.raw.length
  }

  step(): string {
    const char = charAt(this.raw, this.at, this.style)
    this.at += char.length
    this.read += char.text.length
    if (this.at > this.nextSpecial) this.nextSpecial = this.specialFrom(this.at)
    return char.text
  }

  /**
   * Goes on to a position. When that is inside an entity of two code units it stops
   * before the entity and gives back the unit it stopped short of.
   */
  to(position: number): string {
    while (this.read < position) {
      const plain = Math.min(this.nextSpecial - this.at, position - this.read)
      this.at += plain
      this.read += plain
      if (this.read === position) break
      const { text } = charAt(this.raw, this.at, this.style)
      if (this.read + text.length > position) return text.slice(0, position - this.read)
      this.step()
    }
    return ''
  }
}

/** The piece with some of its characters changed (in order, not overlapping) and the rest as written */
export function writeChars(
  raw: string,
  changes: readonly CharChange[],
  style: CharStyle = 'text',
): string {
  const walk = new Walk(raw, style)
  let out = ''
  for (const change of changes) {
    const copyFrom = walk.at
    const half = walk.to(change.from)
    out += raw.slice(copyFrom, walk.at)
    const cut = walk.to(change.to)
    const rest = cut ? walk.step().slice(cut.length) : ''
    out += written(half + change.text + rest, style)
  }
  out += raw.slice(walk.at)
  if (LONE_SURROGATE.test(out)) throw new Error('xml: half a character')
  return out
}

/** Where the characters at these positions (in order) of a text are written in `raw` */
export function rawOffsets(
  raw: string,
  positions: readonly number[],
  style: CharStyle = 'text',
): number[] {
  const walk = new Walk(raw, style)
  return positions.map((position) => {
    walk.to(position)
    return walk.at
  })
}

/** A part as text, and the way back to bytes in the encoding it came in */
export interface PartText {
  /** with the byte order mark, when there is one */
  xml: string
  encode(xml: string): Uint8Array
}

const DECLARED_ENCODING = /^\ufeff?<\?xml[^>]*?\sencoding\s*=\s*["']([\w.-]+)["']/
const UTF_8 = new Set(['utf-8', 'utf8', 'us-ascii', 'ascii'])

/** Reads the bytes of an XML part; throws when they are not the UTF-8 or UTF-16 they say */
export function decodePart(bytes: Uint8Array): PartText {
  const little = bytes[0] === 0xff && bytes[1] === 0xfe
  const big = bytes[0] === 0xfe && bytes[1] === 0xff
  if (little || big) {
    const xml = new TextDecoder(little ? 'utf-16le' : 'utf-16be', {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes)
    return {
      xml,
      encode: (text) =>
        little ? Buffer.from(text, 'utf16le') : Buffer.from(text, 'utf16le').swap16(),
    }
  }
  const xml = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  const declared = DECLARED_ENCODING.exec(xml.slice(0, 200))?.[1]
  if (declared && !UTF_8.has(declared.toLowerCase())) throw malformed(`encoding ${declared}`)
  return { xml, encode: (text) => Buffer.from(text, 'utf8') }
}

/** Past the markup that begins at `start`; a CDATA section counts without its text */
function markupEnd(xml: string, start: number): number {
  if (xml.startsWith('<!--', start)) return past(xml, '-->', start + 4)
  if (xml.startsWith('<?', start)) return past(xml, '?>', start + 2)
  if (xml.startsWith('</', start)) return past(xml, '>', start)
  return tagEndAt(xml, start + 1) + 1
}

/** The next markup from a position on: its text, and where to go on */
function nextMarkup(xml: string, from: number, without: RegExp | null) {
  let at = from
  for (;;) {
    const start = xml.indexOf('<', at)
    if (start < 0) return null
    if (xml.startsWith(CDATA, start)) return { text: CDATA, end: past(xml, ']]>', start) }
    const end = markupEnd(xml, start)
    const text = xml.slice(start, end)
    const name = without?.exec(text)?.[1]
    if (!name) return { text, end }
    at = text.endsWith('/>') ? end : past(xml, `</${name}>`, end)
  }
}

/**
 * Whether two parts are the same tag by tag, attributes and comments included, and differ
 * at most in the characters between them. `without`: an element (by local name) that counts
 * for nothing in either, as Hangul's stored line positions do not.
 */
export function sameMarkup(before: string, after: string, without?: string): boolean {
  const skipped = without ? new RegExp(`^<((?:[^\\s:/>]+:)?${without})(?=[\\s/>])`) : null
  let was = nextMarkup(before, 0, skipped)
  let now = nextMarkup(after, 0, skipped)
  while (was && now) {
    if (was.text !== now.text) return false
    was = nextMarkup(before, was.end, skipped)
    now = nextMarkup(after, now.end, skipped)
  }
  return !was && !now
}
