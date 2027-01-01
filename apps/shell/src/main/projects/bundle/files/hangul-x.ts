/**
 * Hangul files in the zipped form (.hwpx): every paragraph with text in it, and new bytes
 * with only the named characters changed. The Hangul engine is not involved.
 *
 * The programs that write these files do not agree on namespaces and prefixes, so names
 * count without them.
 */
import { readChart, shownPoints } from './chart'
import { changedPreview } from './hangul-preview'
import { byNumber, editFile, Parts, readFile, type FileText, type TextFormat } from './parts'
import type {
  DocumentText,
  ManualReason,
  OpenRefusal,
  PlaceArea,
  PlaceWhere,
  TextEdit,
  TypedEdit,
} from './types'
import { MAX_OPEN_HOLDS, Paragraph, Rows, UnitList, unitSource, type Hold } from './unit-list'
import { Characters, textOf, type Run } from './units'
import { sameMarkup, scanXml, type ElementHandler, type XmlHandlers } from './xml-text'
import { FileRefusal, isOleFile } from './zip'

/**
 * Fields whose text someone typed, or that repeat text of this same document: they are
 * changed as the text they repeat is, so that both still agree. Any other text is one
 * Hangul works out, and would come back.
 */
const TEXT_FIELDS = new Set([
  'CLICK_HERE',
  'HYPERLINK',
  'BOOKMARK',
  'MEMO',
  'CROSSREF',
  'TABLEOFCONTENTS',
  'METADATA',
])
const DATE_FIELDS = new Set(['DATE', 'DOC_DATE'])

/** `parameters`: for a summary field which one it shows, `$modifiedtime` or `$title` */
function fieldReason(type: string, parameters: string): ManualReason | undefined {
  if (DATE_FIELDS.has(type)) return 'auto-date'
  // the type is spelled this way in the format
  if (type === 'SUMMERY') return /date|time/i.test(parameters) ? 'auto-date' : 'field'
  return TEXT_FIELDS.has(type) || type.startsWith('PROOFREADING') ? undefined : 'field'
}

/** A field whose text is being read; fields need not end in the order they began */
interface Field extends Hold {
  id: string
  /** the innermost field around the text that keeps it from being changed */
  holder: Field | null
}

/** Text of a story keeps the story's name: a table in a header is still "header" */
const NAMED_BY_OBJECT: ReadonlySet<PlaceArea> = new Set(['body', 'table', 'textbox'])

/** Elements between the characters of a text that stand for one character */
const CHARACTERS: Readonly<Record<string, string>> = {
  tab: '\t',
  lineBreak: '\n',
  columnBreak: '\n',
  nbSpace: '\u00a0',
  fwSpace: '\u2007',
}

/** One section or master page */
class HangulText implements XmlHandlers {
  /** a tracked change is left in it */
  tracked = false
  readonly elements: Record<string, ElementHandler>

  private readonly paragraphs: Paragraph[] = []
  private readonly rows = new Rows()
  private readonly alternates: (Paragraph | undefined)[] = []
  private readonly leaving: (() => void)[] = []
  private fields: Field[] = []
  private deleted = 0
  private readonly characters: Characters

  constructor(
    private readonly part: string,
    xml: string,
    private where: PlaceWhere,
    private readonly list: UnitList,
  ) {
    this.characters = new Characters(part, xml)
    const flow = this.characters.flow((piece) => this.put(piece))
    const branch: ElementHandler = {
      open: () => this.list.openBranch(),
      close: () => this.alternates.at(-1)?.closeBranch(),
    }
    this.elements = {
      ...this.fieldElements(xml),
      p: {
        open: (tag) => {
          this.paragraphs.push(new Paragraph())
          if ((tag.attr('paraTcId') || '0') !== '0') this.tracked = true
        },
        close: () => {
          const text = this.paragraphs.pop()!.finish(this.list, this.where, this.rows.label)
          this.rows.read(text)
        },
      },
      t: flow,
      // the word that has a small text over it is part of the line, the small text is not
      mainText: flow,
      subText: this.apartFromLine(),
      insertBegin: { open: () => (this.tracked = true) },
      deleteBegin: {
        open: () => {
          this.tracked = true
          this.deleted++
        },
      },
      deleteEnd: { open: () => (this.deleted = Math.max(0, this.deleted - 1)) },
      // characters set on one another, such as a number in a circle
      compose: { open: (tag) => this.addName(tag.attr('composeText')) },
      linesegarray: this.storedLines(),
      tbl: this.inside('table'),
      tr: { open: () => this.rows.openRow(), close: () => this.rows.closeRow() },
      tc: {
        open: (tag) => {
          this.rows.openCell()
          const name = tag.attr('name')
          const { start, end } = tag
          if (name && this.deleted === 0) this.list.addCellName(name, { part, start, end })
        },
        close: () => this.rows.closeCell(),
      },
      drawText: this.inside('textbox', true),
      caption: this.inside(null, true),
      header: this.inside('header', true),
      footer: this.inside('footer', true),
      footNote: this.inside('footnote', true),
      endNote: this.inside('endnote', true),
      hiddenComment: this.inside('comment', true),
      bookmark: { open: (tag) => this.addName(tag.attr('name')) },
      firstKey: this.characters.element((pieces) => this.addName(textOf(pieces))),
      secondKey: this.characters.element((pieces) => this.addName(textOf(pieces))),
      textart: {
        open: (tag) => this.addNote(tag.attr('text'), this.areaOf('textbox'), 'field'),
      },
      script: this.characters.element((pieces) =>
        this.addNote(textOf(pieces), this.where, 'formula'),
      ),
      btn: { open: (tag) => this.addName(tag.attr('caption')) },
      checkBtn: { open: (tag) => this.addName(tag.attr('caption')) },
      radioBtn: { open: (tag) => this.addName(tag.attr('caption')) },
      listItem: { open: (tag) => this.addName(tag.attr('displayText') || tag.attr('value')) },
      text: this.apartFromLine(),
      // a drawing for newer programs and one for older ones
      switch: {
        open: () => {
          this.list.openAlternates()
          this.alternates.push(this.paragraphs.at(-1))
          this.alternates.at(-1)?.openAlternates()
        },
        close: () => {
          this.list.closeAlternates()
          this.alternates.pop()?.closeAlternates()
        },
      },
      case: branch,
      default: branch,
    }
    for (const [name, text] of Object.entries(CHARACTERS)) {
      this.elements[name] = { open: () => this.put({ fixed: text }) }
    }
  }

  get text(): Characters['text'] {
    return this.characters.text
  }

  private put(run: Run): void {
    if (this.deleted > 0) return
    this.paragraphs.at(-1)?.put(run, this.fields.at(-1)?.holder ?? null)
  }

  private areaOf(area: PlaceArea): PlaceWhere {
    const keeps = NAMED_BY_OBJECT.has(area) && !NAMED_BY_OBJECT.has(this.where.area)
    return keeps ? this.where : { area }
  }

  /**
   * An object with paragraphs of its own. The fields around the object do not reach into
   * them, and a deletion that begins inside ends there. `apart`: they stand in no row of
   * the table around them either.
   */
  private inside(area: PlaceArea | null, apart = false): ElementHandler {
    return {
      open: () => {
        const { where, fields, deleted } = this
        const back = apart ? this.rows.leaveTable() : undefined
        this.leaving.push(() => {
          back?.()
          this.where = where
          this.fields = fields
          this.deleted = deleted
        })
        if (area) this.where = this.areaOf(area)
        this.fields = []
      },
      close: () => this.leaving.pop()?.(),
    }
  }

  /** Text that can change but is no part of the line it stands in */
  private apartFromLine(): ElementHandler {
    return this.characters.element((pieces) => {
      if (this.deleted > 0) return
      const { where } = this
      const stale = this.paragraphs.at(-1)?.stale
      this.list.add(unitSource(pieces, { where, rowLabel: this.rows.label, stale }))
    })
  }

  private storedLines(): ElementHandler {
    let start = 0
    return {
      open: (tag) => (start = tag.start),
      close: (tag) => this.paragraphs.at(-1)?.stale.push({ part: this.part, start, end: tag.end }),
    }
  }

  private fieldElements(xml: string): Record<string, ElementHandler> {
    const memo = this.inside('comment', true)
    const begun: { id: string; type: string; parameters: string }[] = []
    // a field left without its end holds nothing, or it would hold the rest of the section
    const ended = new Set(
      Array.from(xml.matchAll(/\bbeginIDRef\s*=\s*["']([^"']*)["']/g), ([, id]) => id),
    )
    return {
      // what is written inside of it is a memo; the text of the field comes after it
      fieldBegin: {
        open: (tag) => {
          begun.push({ id: tag.attr('id') ?? '', type: tag.attr('type') ?? '', parameters: '' })
          this.addName(tag.attr('name'))
          memo.open!(tag)
        },
        close: (tag) => {
          memo.close!(tag)
          const { id, type, parameters } = begun.pop()!
          if (!ended.has(id)) return
          if (this.fields.length >= MAX_OPEN_HOLDS) throw new Error('too many open fields')
          this.fields.push({ id, manual: fieldReason(type, parameters), holder: null })
          this.settle(this.fields.length - 1)
        },
      },
      stringParam: this.characters.element((pieces) => {
        const field = begun.at(-1)
        if (field) field.parameters += `${textOf(pieces)}\n`
      }),
      fieldEnd: {
        open: (tag) => {
          const id = tag.attr('beginIDRef')
          const at = this.fields.map((field) => field.id).lastIndexOf(id ?? '')
          if (at < 0) return
          this.fields.splice(at, 1)
          this.settle(at)
        },
      },
    }
  }

  /** What holds the text in the fields from this one on, given what they stand in */
  private settle(from: number): void {
    for (let at = from; at < this.fields.length; at++) {
      const field = this.fields[at]!
      field.holder = field.manual ? field : (this.fields[at - 1]?.holder ?? null)
    }
  }

  private addNote(text: string | undefined, where: PlaceWhere, manual: ManualReason): void {
    if (text && this.deleted === 0) this.list.addNote(text, where, manual)
  }

  /** Words that belong to an object and are not in the text itself */
  private addName(text: string | undefined): void {
    this.addNote(text, { area: 'field' }, 'field')
  }
}

const ENCRYPTED = /<(?:[\w.-]+:)?encryption-data[\s/>]/
const DISTRIBUTED = /<(?:[\w.-]+:)?docdistribute[\s/>]/i
const SIGNATURE = /^META-INF\/.*signatures?.*\.xml$/i

/** The properties in the header of a binary Hangul file, and how far they are from its mark */
const BINARY_MARK = 'HWP Document File'
const PROPERTIES_AT = 36
const HAS_PASSWORD = 0x2
const IS_DISTRIBUTED = 0x4

/** Why a binary Hangul file with this name is not read */
function binaryReason(bytes: Uint8Array): OpenRefusal {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const mark = file.indexOf(BINARY_MARK, 0, 'latin1')
  if (mark < 0 || mark + PROPERTIES_AT + 4 > file.length) return 'unsupported'
  const properties = file.readUInt32LE(mark + PROPERTIES_AT)
  if (properties & HAS_PASSWORD) return 'password'
  return properties & IS_DISTRIBUTED ? 'distribution' : 'unsupported'
}

function open(bytes: Uint8Array): Parts {
  if (isOleFile(bytes)) throw new FileRefusal(binaryReason(bytes), 'a binary Hangul file')
  const file = new Parts(bytes)
  const says = (name: string, what: RegExp) => file.has(name) && what.test(file.xml(name))
  if (says('META-INF/manifest.xml', ENCRYPTED)) throw new FileRefusal('password', 'encrypted')
  if (says('settings.xml', DISTRIBUTED)) throw new FileRefusal('distribution', 'distributed')
  if (file.names.some((name) => SIGNATURE.test(name))) throw new FileRefusal('signed', 'signed')
  return file
}

const rootOf = (xml: string) => /<(?:[^\s<>/:!?]+:)?([^\s<>/:!?]+)/.exec(xml)?.[1]

/** the flag of a document that records what is changed in it */
const RECORDS_CHANGES = 1

/** Whether the header of a document says that changes are recorded, or keeps a record of one */
function tracksChanges(xml: string): boolean {
  let tracks = false
  scanXml(
    xml,
    {
      elements: {
        trackChange: { open: () => (tracks = true) },
        // spelled this way in the format
        trackchageConfig: {
          open: (tag) => {
            if (Number(tag.attr('flags') ?? 0) & RECORDS_CHANGES) tracks = true
          },
        },
      },
    },
    'local',
  )
  return tracks
}

/** The parts of the document itself, with the name of the element around each */
export const contentsOf = (file: Parts) =>
  file.names
    .filter((name) => /^Contents\/.+\.xml$/i.test(name))
    .sort(byNumber)
    .map((name) => ({ name, xml: file.xml(name), root: rootOf(file.xml(name)) }))

function readDocument(file: Parts): FileText {
  const list = new UnitList()
  let tracked = false
  const contents = contentsOf(file)
  const readAll = (root: string, area: PlaceArea) => {
    const own = contents.filter((part) => part.root === root)
    for (const { name, xml } of own) {
      const text = new HangulText(name, xml, { area }, list)
      scanXml(xml, text, 'local')
      tracked ||= text.tracked
    }
    return own.length
  }
  if (readAll('sec', 'body') === 0) throw new FileRefusal('damaged', 'no section in it')
  readAll('masterPage', 'master')
  const chart: PlaceWhere = { area: 'chart' }
  for (const name of file.names.filter((part) => /^Chart\/.+\.xml$/i.test(part)).sort(byNumber)) {
    list.addAll(readChart(name, file.xml(name), chart, shownPoints(chart)))
  }
  tracked ||= contents.some(({ xml, root }) => root === 'head' && tracksChanges(xml))
  return { sources: list.done(), tracked }
}

export const HANGUL_X: TextFormat<Parts> = {
  open,
  read: readDocument,
  follow: changedPreview,
  sameButText: (_name, was, now) => sameMarkup(was, now, 'linesegarray'),
}

export function readHangulX(bytes: Uint8Array): DocumentText | { refused: OpenRefusal } {
  return readFile(bytes, HANGUL_X)
}

/** Throws when an edit cannot be made or the new bytes do not pass the checks */
export function editHangulX(
  bytes: Uint8Array,
  edits: readonly TextEdit[],
  typed: readonly TypedEdit[],
): Uint8Array {
  if (typed.length > 0) throw new Error('a Hangul document has no typed cells')
  return editFile(bytes, edits, HANGUL_X)
}
