/**
 * HTML files: the text between block elements as units, and new bytes with only the named
 * characters changed. The source is parsed to find where the text stands and never written
 * out again from the tree, so every tag, comment, indent and mistake in it stays.
 */
import {
  defaultTreeAdapter,
  Parser,
  type DefaultTreeAdapterMap,
  type DefaultTreeAdapterTypes,
  type Token,
} from 'parse5'
import { changesIn, locate } from './html-chars'
import { checkTexts, type FileText } from './parts'
import { changeUnits, decodeText, notWritable, readWith, spliced } from './text-file'
import type {
  DocumentText,
  ManualReason,
  OpenRefusal,
  PlaceWhere,
  TextEdit,
  TypedEdit,
} from './types'
import { Rows, UnitList, unitSource } from './unit-list'
import { textOf, type Run } from './units'

type Node = DefaultTreeAdapterTypes.ChildNode
type Element = DefaultTreeAdapterTypes.Element
type TextNode = DefaultTreeAdapterTypes.TextNode

const words = (text: string): ReadonlySet<string> => new Set(text.split(' '))

/** Elements a line of text does not go on over */
const BLOCKS = words(
  'address article aside audio blockquote body button canvas caption center col colgroup dd details dialog dir div dl dt fieldset figcaption figure footer form frameset h1 h2 h3 h4 h5 h6 head header hgroup hr html legend li main menu nav object ol optgroup option p pre search section select summary svg table tbody td text textarea tfoot th thead title tr ul video',
)
/** Elements whose content is no text of the page, or not as it is written */
const CODE = words('script style template iframe noembed noframes xmp plaintext')
/** Elements that keep spaces and line breaks as they are */
const PRESERVED = words('pre textarea listing')
/** Text set small beside a word, which is no part of the line */
const BESIDE = words('rt rp')
/** Attributes that hold addresses, which are not looked at */
const ADDRESSES = words(
  'href src srcset action formaction poster cite data background longdesc usemap manifest ping xlink:href',
)

/** A stretch of the source with characters of the page */
interface Stretch {
  start: number
  end: number
  chars: string
}

/** The parser, telling which characters it is putting into the tree */
class CharacterParser extends Parser<DefaultTreeAdapterMap> {
  inserted: Token.CharacterToken | null = null

  override _insertCharacters(token: Token.CharacterToken): void {
    this.inserted = token
    super._insertCharacters(token)
    this.inserted = null
  }
}

/** The tree of a page, and for each text in it the stretches of the source that made it */
function parsePage(source: string): { nodes: Node[]; stretches: Map<TextNode, Stretch[]> } {
  const stretches = new Map<TextNode, Stretch[]>()
  const keep = (node: Node | undefined) => {
    const token = parser.inserted
    if (!token?.location || !node || !defaultTreeAdapter.isTextNode(node)) return
    const { startOffset: start, endOffset: end } = token.location
    const own = stretches.get(node)
    const last = own?.at(-1)
    if (last?.end === start) {
      last.end = end
      last.chars += token.chars
    } else if (own) own.push({ start, end, chars: token.chars })
    else stretches.set(node, [{ start, end, chars: token.chars }])
  }
  const parser: CharacterParser = new CharacterParser({
    sourceCodeLocationInfo: true,
    // what `noscript` holds is text for a page that runs no script
    scriptingEnabled: false,
    treeAdapter: {
      ...defaultTreeAdapter,
      insertText: (parent, text) => {
        defaultTreeAdapter.insertText(parent, text)
        keep(parent.childNodes.at(-1))
      },
      insertTextBefore: (parent, text, next) => {
        defaultTreeAdapter.insertTextBefore(parent, text, next)
        keep(parent.childNodes[parent.childNodes.indexOf(next) - 1])
      },
    },
  })
  parser.tokenizer.write(source, true)
  return { nodes: parser.document.childNodes, stretches }
}

/** Spaces a page shows as one, and a line break that it shows as a space */
const SPACES = /[ \t\n\f\r]{2,}|[\t\n\f\r]/g

export interface PageOptions {
  /** where text outside of tables, titles and code stands */
  where?: PlaceWhere
  /** a line break ends a unit, as in a text that is kept beside this one line by line */
  byLine?: boolean
}

class HtmlText {
  readonly list = new UnitList()
  /** every tag in the order they open and close: what must be the same after a change */
  readonly tags: string[] = []
  private runs: Run[] = []
  private where: PlaceWhere
  private manual: ManualReason | undefined
  private keepsSpaces = false
  private readonly rows = new Rows()

  constructor(
    private readonly source: string,
    private readonly stretches: ReadonlyMap<TextNode, Stretch[]>,
    private readonly options: PageOptions,
  ) {
    this.where = options.where ?? { area: 'body' }
  }

  visit(nodes: readonly Node[]): void {
    for (const node of nodes) {
      if (defaultTreeAdapter.isTextNode(node)) this.readText(node)
      else if (defaultTreeAdapter.isCommentNode(node)) {
        this.list.addNote(node.data, { area: 'code' }, 'code')
      } else if (defaultTreeAdapter.isElementNode(node)) this.readElement(node)
    }
  }

  /** The end of a line: what was read since the last one is a unit */
  finish(): void {
    const { runs, where, manual, rows } = this
    this.runs = []
    const isSpace = (run: Run | undefined) => run && 'fixed' in run && run.fixed === ' '
    while (isSpace(runs[0])) runs.shift()
    while (isSpace(runs.at(-1))) runs.pop()
    if (runs.length === 0) return
    this.list.add(unitSource(runs, { where, rowLabel: rows.label, manual }))
    if (!manual) rows.read(textOf(runs))
  }

  private readText(node: TextNode): void {
    for (const { start, end, chars } of this.stretches.get(node) ?? []) {
      const { text, at } = locate(this.source.slice(start, end))
      // the parser leaves out a line break right after `<pre>`
      const skipped = text !== chars && text === `\n${chars}` ? 1 : 0
      if (this.manual || (text !== chars && skipped === 0)) {
        this.runs.push({ fixed: chars })
        continue
      }
      const put = (from: number, to: number) => {
        if (from === to) return
        this.runs.push({
          part: '',
          start: start + at(from),
          end: start + at(to),
          text: text.slice(from, to),
        })
      }
      let from = skipped
      for (const space of this.keepsSpaces ? [] : text.matchAll(SPACES)) {
        put(from, space.index)
        this.runs.push({ fixed: ' ' })
        from = space.index + space[0].length
      }
      put(from, text.length)
    }
  }

  private readElement(node: Element): void {
    const { tagName } = node
    this.tags.push(JSON.stringify([tagName, node.attrs]))
    for (const { prefix, name, value } of node.attrs) {
      if (ADDRESSES.has(prefix ? `${prefix}:${name}` : name)) continue
      this.list.addNote(value, { area: 'code' }, 'code')
    }
    if (tagName === 'br') {
      if (this.options.byLine) this.finish()
      else this.runs.push({ fixed: '\n' })
    }
    const { runs, where, manual, keepsSpaces } = this
    const isBeside = BESIDE.has(tagName)
    const isBlock = BLOCKS.has(tagName) || CODE.has(tagName)
    if (isBeside) this.runs = []
    else if (isBlock) this.finish()
    if (CODE.has(tagName)) {
      this.manual = 'code'
      this.where = { area: 'code' }
    }
    if (PRESERVED.has(tagName)) this.keepsSpaces = true
    if (tagName === 'title') this.where = { area: 'other' }
    if (tagName === 'table') this.where = { area: 'table' }
    if (tagName === 'tr') this.rows.openRow()
    if (tagName === 'td' || tagName === 'th') this.rows.openCell()

    this.visit(
      'content' in node
        ? (node as DefaultTreeAdapterTypes.Template).content.childNodes
        : node.childNodes,
    )

    if (isBeside || isBlock) this.finish()
    if (isBeside) this.runs = runs
    if (tagName === 'td' || tagName === 'th') this.rows.closeCell()
    if (tagName === 'tr') this.rows.closeRow()
    this.where = where
    this.manual = manual
    this.keepsSpaces = keepsSpaces
    this.tags.push('/')
  }
}

/** What a page says of its own encoding, where browsers look for it */
const DECLARED = /<meta\s[^>]{0,200}charset\s{0,5}=\s{0,5}["']?\s{0,5}([\w-]{1,40})/i
const DECLARED_WITHIN = 1024
const IS_UTF8 = /^(?:utf-?8|unicode-1-1-utf-8|us-ascii|ascii)$/i

export interface HtmlSource extends FileText {
  source: string
  tags: string[]
}

interface HtmlFile extends HtmlSource {
  encode?(text: string): Uint8Array
}

export function readSource(source: string, options: PageOptions = {}): HtmlSource {
  const { nodes, stretches } = parsePage(source)
  const html = new HtmlText(source, stretches, options)
  html.visit(nodes)
  html.finish()
  return { source, tags: html.tags, sources: html.list.done(), tracked: false }
}

function readPage(bytes: Uint8Array): HtmlFile {
  const { text, encode } = decodeText(bytes)
  const page = readSource(text)
  const declared = DECLARED.exec(text.slice(0, DECLARED_WITHIN))?.[1]
  // plain ASCII is UTF-8 as well, but not what is put into a page of another encoding
  if (!encode || (declared && !IS_UTF8.test(declared))) {
    notWritable(page.sources)
    return page
  }
  return { ...page, encode }
}

export function readHtml(bytes: Uint8Array): DocumentText | { refused: OpenRefusal } {
  return readWith(bytes, readPage)
}

/** Throws when an edit cannot be made or the new source does not pass the checks */
export function editHtml(
  bytes: Uint8Array,
  edits: readonly TextEdit[],
  typed: readonly TypedEdit[],
): Uint8Array {
  if (typed.length > 0) throw new Error('a page has no typed cells')
  const { source, tags, sources, encode } = readPage(bytes)
  const { changes, wanted } = changeUnits(sources, edits)
  const text = spliced(
    source,
    [...changes].flatMap(([{ start, end }, own]) => changesIn(source, start, end, own)),
  )
  if (text === source || !encode) return bytes
  const now = readSource(text)
  if (now.tags.length !== tags.length || now.tags.some((tag, n) => tag !== tags[n])) {
    throw new Error('more than text changed')
  }
  checkTexts({ was: sources, now: now.sources, wanted })
  return encode(text)
}
