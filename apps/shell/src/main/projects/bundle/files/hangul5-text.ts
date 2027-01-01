/**
 * Reading the sections of a binary Hangul file: every paragraph with where it stands, and
 * for each piece of its text the paragraph record it belongs to.
 */
import {
  CTRL_DATA,
  CTRL_HEADER,
  EQUATION,
  FORM_OBJECT,
  LIST_HEADER,
  MEMO_LIST,
  PARA_CHAR_SHAPE,
  PARA_HEADER,
  PARA_RANGE_TAG,
  PARA_TEXT,
  TABLE,
  treeOf,
  WORD_ART,
  type RecordNode,
  type RecordStream,
} from './hangul5-file'
import type { ManualReason, PlaceArea, PlaceWhere } from './types'
import { MAX_OPEN_HOLDS, Paragraph, Rows, type Hold, type UnitList } from './unit-list'
import type { Piece } from './units'

/** The paragraph a piece of text is in */
export interface ParagraphRecord {
  stream: RecordStream
  node: RecordNode
}

/** A cell of a table, by the records it is made of */
export interface CellRecord {
  stream: RecordStream
  /** the control of its table */
  table: RecordNode
  head: RecordNode
  paragraphs: RecordNode[]
  where: PlaceWhere
  /** how many units of the file are read when the cell begins, and when it ends */
  units: { from: number; to: number }
}

/** What is known of the pieces of a file beside the units they are in */
export interface HangulPieces {
  paragraphs: Map<Piece, ParagraphRecord>
  /** the cells of all tables; those of a table inside of a cell come before that cell */
  cells: CellRecord[]
  /** the text of the body with its tables and boxes, in the order it is read */
  shown: Piece[]
}

export const FIELD_BEGIN = 3
export const FIELD_END = 4
export const TAB = 9
export const LINE_BREAK = 10
const HYPHEN = 24
const FIRST_PLAIN = 32
/** Controls of one code unit; every other one takes eight */
const SHORT = new Set([0, LINE_BREAK, 13, HYPHEN, 25, 26, 27, 28, 29, 30, 31])
/** Long controls without a record of their own */
const INLINE = new Set([4, 5, 6, 7, 8, TAB, 19, 20])
/** Controls that stand for one character */
export const CHARACTERS: ReadonlyMap<number, string> = new Map([
  [TAB, '\t'],
  [LINE_BREAK, '\n'],
  [25, ' '],
  [26, ' '],
  [27, ' '],
  [28, ' '],
  [29, ' '],
  [30, '\u00a0'],
  [31, '\u2007'],
])

interface Mark {
  code: number
  /** where it begins and ends in the stream */
  at: number
  end: number
}

/** The controls in the text of a paragraph; what is between them are its plain characters */
export function marksOf(data: Buffer, text: RecordNode): Mark[] {
  const out: Mark[] = []
  for (let at = text.body; at + 1 < text.end; at += 2) {
    const code = data.readUInt16LE(at)
    if (code >= FIRST_PLAIN) continue
    const end = SHORT.has(code) ? at + 2 : Math.min(at + 16, text.end)
    out.push({ code, at, end })
    at = end - 2
  }
  return out
}

/** Four letters written as one number, `tbl ` or `%clk` */
const nameAt = (data: Buffer, at: number, end: number) =>
  at + 4 > end
    ? ''
    : Buffer.from(data.subarray(at, at + 4))
        .reverse()
        .toString('latin1')

/** A text with its length before it, and where it ends; an empty one when it does not fit */
function stringAt(data: Buffer, at: number, end: number): { text: string; end: number } {
  const start = at + 2
  const stop = start <= end ? start + data.readUInt16LE(at) * 2 : Infinity
  if (stop > end) return { text: '', end }
  const text = data.toString('utf16le', start, stop).replace(/\r\n?/g, '\n')
  return { text, end: stop }
}

const childOf = (node: RecordNode, tag: number) => node.children.find((child) => child.tag === tag)

/** Paragraphs that follow one another in one place: a cell, a box, a note */
export interface TextList {
  head: RecordNode | null
  isMemo: boolean
  paragraphs: RecordNode[]
}

/** The paragraphs among sibling records. The header of a list stands before them, not above. */
export function listsOf(nodes: readonly RecordNode[]): TextList[] {
  const out: TextList[] = []
  let isMemo = false
  for (const node of nodes) {
    if (node.tag === MEMO_LIST) isMemo = true
    if (node.tag === LIST_HEADER) {
      out.push({ head: node, isMemo, paragraphs: [] })
      isMemo = false
    }
    if (node.tag !== PARA_HEADER) continue
    if (out.length === 0) out.push({ head: null, isMemo, paragraphs: [] })
    out.at(-1)!.paragraphs.push(node)
  }
  return out
}

/**
 * Fields whose text someone typed, or that repeat text of this same document: they are
 * changed as the text they repeat is, so that both still agree. Any other text is one
 * Hangul works out, and would come back.
 */
const TEXT_FIELDS = new Set([
  '%clk',
  '%hlk',
  '%bmk',
  '%%me',
  '%xrf',
  '%toc',
  '%sig',
  '%spl',
  '%%mr',
])
const DATE_FIELDS = new Set(['%dte', '%ddt'])
const PROOF_MARK = '%%*'
const SUMMARY = '%smr'
const UNKNOWN = '%unk'
/** How the command of a field of unknown kind begins when it is a memo or a proof mark */
const TEXT_COMMAND = /^(?:MEMO\/|\$Revision)/

function fieldReason(kind: string, command: string): ManualReason | undefined {
  if (DATE_FIELDS.has(kind)) return 'auto-date'
  if (kind === SUMMARY) return /date|time/i.test(command) ? 'auto-date' : 'field'
  const isText =
    TEXT_FIELDS.has(kind) ||
    kind.startsWith(PROOF_MARK) ||
    (kind === UNKNOWN && TEXT_COMMAND.test(command))
  return isText ? undefined : 'field'
}

/** A field whose text is being read; fields need not end in the order they began */
interface Field extends Hold {
  at: number
  /** the innermost field around the text that keeps it from being changed */
  holder: Field | null
}

/** Which field begins each field end closes, by their positions; the others hold nothing */
export function pairFields(data: Buffer, paragraphs: readonly RecordNode[]): Map<number, number> {
  const begun: { at: number; kind: number }[] = []
  const pairs = new Map<number, number>()
  // the end repeats three of the four letters of the beginning
  const kindOf = ({ at, end }: Mark) => (at + 6 <= end ? data.readUIntLE(at + 2, 3) : 0)
  for (const paragraph of paragraphs) {
    const text = childOf(paragraph, PARA_TEXT)
    for (const mark of text ? marksOf(data, text) : []) {
      if (mark.code === FIELD_BEGIN) {
        if (begun.length >= MAX_OPEN_HOLDS) throw new Error('too many open fields')
        begun.push({ at: mark.at, kind: kindOf(mark) })
      }
      if (mark.code !== FIELD_END) continue
      const same = begun.map(({ kind }) => kind).lastIndexOf(kindOf(mark))
      const [field] = begun.splice(same < 0 ? begun.length - 1 : same, 1)
      if (field) pairs.set(field.at, mark.at)
    }
  }
  return pairs
}

/** Text of a story keeps the story's name: a table in a header is still "header" */
const NAMED_BY_OBJECT: ReadonlySet<PlaceArea> = new Set(['body', 'table', 'textbox'])

const STORIES: Readonly<Record<string, PlaceArea>> = {
  head: 'header',
  foot: 'footer',
  'fn  ': 'footnote',
  'en  ': 'endnote',
  tcmt: 'comment',
  // the master pages of a section
  secd: 'master',
}

/** Where a cell says its row and its name, and where word art and an equation say their text */
export const CELL_ROW = 10
const CELL_NAME = 49
const WORD_ART_TEXT = 32
const EQUATION_TEXT = 4
/** Where the control data of a field or bookmark has its name, and a form object its words */
const GIVEN_NAME = 10
const FORM_WORDS = 12

/** Words of a form object that are not shown: `Name:wstring:4:Edit` */
const FORM_NAMES = new Set(['Name', 'GroupName', 'Command'])
const FORM_WORD = /(\w+):wstring:(\d+):/g

/** One section with the paragraphs, objects and notes in it */
export class SectionText {
  private readonly data: Buffer
  private readonly rows = new Rows()
  private where: PlaceWhere = { area: 'body' }
  private fields: Field[] = []
  /** the ends of the fields that begin in the list being read */
  private ends = new Map<number, number>()

  constructor(
    private readonly stream: RecordStream,
    private readonly list: UnitList,
    private readonly found: HangulPieces,
  ) {
    this.data = stream.data
  }

  read(): void {
    for (const { paragraphs } of listsOf(treeOf(this.stream.records))) {
      this.readParagraphs(paragraphs)
    }
  }

  /** The fields around an object do not reach into the paragraphs it has */
  private readParagraphs(paragraphs: readonly RecordNode[]): void {
    const { fields, ends } = this
    this.fields = []
    this.ends = pairFields(this.data, paragraphs)
    for (const paragraph of paragraphs) this.readParagraph(paragraph)
    this.fields = fields
    this.ends = ends
  }

  private readParagraph(node: RecordNode): void {
    const paragraph = new Paragraph()
    const text = childOf(node, PARA_TEXT)
    const controls = node.children.filter(({ tag }) => tag === CTRL_HEADER)
    let nth = 0
    if (text) {
      const cuts = this.cutsIn(node, text)
      let at = text.body
      for (const mark of marksOf(this.data, text)) {
        this.putPlain(paragraph, node, cuts, at, mark.at)
        at = mark.end
        const stands = CHARACTERS.get(mark.code)
        if (stands) paragraph.put({ fixed: stands }, this.fields.at(-1)?.holder ?? null)
        if (mark.code === FIELD_END) this.endField(mark)
        if (SHORT.has(mark.code) || INLINE.has(mark.code)) continue
        const control = controls[nth++]
        if (!control) continue
        if (mark.code === FIELD_BEGIN) this.beginField(mark, control)
        else this.readControl(control)
      }
      this.putPlain(paragraph, node, cuts, at, text.end - ((text.end - text.body) % 2))
    }
    for (const control of controls.slice(nth)) this.readControl(control)
    this.rows.read(paragraph.finish(this.list, this.where, this.rows.label))
    // after the last paragraph of a section: its other master pages, and the memos
    for (const { isMemo, paragraphs } of listsOf(node.children)) {
      this.inside(isMemo ? 'comment' : 'master', true, () => this.readParagraphs(paragraphs))
    }
  }

  /** Where another character shape or a marked range begins or ends inside of a paragraph */
  private cutsIn(node: RecordNode, text: RecordNode): number[] {
    const cuts = new Set<number>()
    const add = (at: number) => cuts.add(text.body + this.data.readUInt32LE(at) * 2)
    const shapes = childOf(node, PARA_CHAR_SHAPE)
    if (shapes) for (let at = shapes.body; at + 8 <= shapes.end; at += 8) add(at)
    const ranges = childOf(node, PARA_RANGE_TAG)
    if (ranges) {
      for (let at = ranges.body; at + 12 <= ranges.end; at += 12) {
        add(at)
        add(at + 4)
      }
    }
    return [...cuts].sort((a, b) => a - b)
  }

  /** Plain characters, a piece for each look they have */
  private putPlain(
    paragraph: Paragraph,
    node: RecordNode,
    cuts: number[],
    from: number,
    to: number,
  ): void {
    let start = from
    while (start < to) {
      while (cuts.length > 0 && cuts[0]! <= start) cuts.shift()
      let end = Math.min(cuts[0] ?? to, to)
      // not between the two halves of one character
      if (end < to && (this.data.readUInt16LE(end) & 0xfc00) === 0xdc00) end += 2
      const text = this.data.toString('utf16le', start, end)
      const piece: Piece = { part: this.stream.path, start, end, text }
      this.found.paragraphs.set(piece, { stream: this.stream, node })
      if (NAMED_BY_OBJECT.has(this.where.area)) this.found.shown.push(piece)
      paragraph.put(piece, this.fields.at(-1)?.holder ?? null)
      start = end
    }
  }

  private beginField(mark: Mark, control: RecordNode): void {
    const { data } = this
    this.addName(this.givenName(control))
    if (!this.ends.has(mark.at)) return
    const written = nameAt(data, control.body, control.end)
    // the character that opens a field can say its kind where the record does not
    const kind = written === UNKNOWN ? nameAt(data, mark.at + 2, mark.end) : written
    const command = stringAt(data, control.body + 9, control.end).text
    const manual = fieldReason(kind, command)
    this.fields.push({ at: mark.at, manual, holder: null })
    this.settle(this.fields.length - 1)
  }

  private endField(mark: Mark): void {
    const at = this.fields.map((field) => this.ends.get(field.at)).lastIndexOf(mark.at)
    if (at < 0) return
    this.fields.splice(at, 1)
    this.settle(at)
  }

  /** What holds the text in the fields from this one on, given what they stand in */
  private settle(from: number): void {
    for (let at = from; at < this.fields.length; at++) {
      const field = this.fields[at]!
      field.holder = field.manual ? field : (this.fields[at - 1]?.holder ?? null)
    }
  }

  private readControl(control: RecordNode): void {
    const { data } = this
    const name = nameAt(data, control.body, control.end)
    const words = control.body + 4
    const story = STORIES[name]
    if (story) {
      for (const { paragraphs } of listsOf(control.children)) {
        this.inside(story, true, () => this.readParagraphs(paragraphs))
      }
    } else if (name === 'tbl ') this.readTable(control)
    else if (name === 'gso ') this.readShape(control)
    else if (name === 'eqed') {
      const equation = childOf(control, EQUATION)
      if (equation) {
        const { text } = stringAt(data, equation.body + EQUATION_TEXT, equation.end)
        this.addNote(text, this.where, 'formula')
      }
      this.readCaption(control.children)
    } else if (name === 'form') this.readForm(control)
    else if (name === 'bokm') {
      this.addName(this.givenName(control) || stringAt(data, words, control.end).text)
    } else if (name === 'tcps') this.addName(stringAt(data, words, control.end).text)
    else if (name === 'tdut' || name === 'idxm') {
      // a word with a small one over it, or the two words of an index entry
      const first = stringAt(data, words, control.end)
      this.addName(first.text)
      this.addName(stringAt(data, first.end, control.end).text)
    }
  }

  private readTable(control: RecordNode): void {
    const { data } = this
    const at = control.children.findIndex(({ tag }) => tag === TABLE)
    this.inside('table', false, () => {
      this.readCaption(control.children.slice(0, Math.max(0, at)))
      let row = -1
      for (const { head, paragraphs } of listsOf(control.children.slice(at + 1))) {
        const own =
          head && head.body + CELL_ROW + 2 <= head.end ? data.readUInt16LE(head.body + CELL_ROW) : 0
        if (own !== row) {
          if (row >= 0) this.rows.closeRow()
          this.rows.openRow()
          row = own
        }
        this.rows.openCell()
        const from = this.list.size
        if (head) {
          const { text } = stringAt(data, head.body + CELL_NAME, head.end)
          const { start, end } = head
          this.list.addCellName(text, { part: this.stream.path, start, end })
        }
        this.readParagraphs(paragraphs)
        this.rows.closeCell()
        if (head) {
          const { stream, where } = this
          const units = { from, to: this.list.size }
          this.found.cells.push({ stream, table: control, head, paragraphs, where, units })
        }
      }
      if (row >= 0) this.rows.closeRow()
    })
  }

  /** A picture, a drawing with a text box, or a group of them */
  private readShape(control: RecordNode): void {
    this.readCaption(control.children)
    const inBoxes = (nodes: readonly RecordNode[]) => {
      for (const node of nodes) {
        if (node.tag === PARA_HEADER) continue
        if (node.tag === WORD_ART) {
          const { text } = stringAt(this.data, node.body + WORD_ART_TEXT, node.end)
          this.addNote(text, this.areaOf('textbox'), 'field')
        }
        for (const { paragraphs } of listsOf(node.children)) {
          this.inside('textbox', true, () => this.readParagraphs(paragraphs))
        }
        inBoxes(node.children)
      }
    }
    inBoxes(control.children)
  }

  private readCaption(nodes: readonly RecordNode[]): void {
    for (const { paragraphs } of listsOf(nodes)) {
      this.inside(null, true, () => this.readParagraphs(paragraphs))
    }
  }

  private readForm(control: RecordNode): void {
    const form = childOf(control, FORM_OBJECT)
    if (!form) return
    const { text } = stringAt(this.data, form.body + FORM_WORDS, form.end)
    FORM_WORD.lastIndex = 0
    for (let word = FORM_WORD.exec(text); word; word = FORM_WORD.exec(text)) {
      const start = FORM_WORD.lastIndex
      FORM_WORD.lastIndex = start + Number(word[2])
      if (!FORM_NAMES.has(word[1]!)) this.addName(text.slice(start, FORM_WORD.lastIndex))
    }
  }

  private givenName(control: RecordNode): string {
    const given = childOf(control, CTRL_DATA)
    return given ? stringAt(this.data, given.body + GIVEN_NAME, given.end).text : ''
  }

  private areaOf(area: PlaceArea): PlaceWhere {
    const keeps = NAMED_BY_OBJECT.has(area) && !NAMED_BY_OBJECT.has(this.where.area)
    return keeps ? this.where : { area }
  }

  /** `apart`: what is read stands in no row of the table around it */
  private inside(area: PlaceArea | null, apart: boolean, read: () => void): void {
    const { where } = this
    const back = apart ? this.rows.leaveTable() : undefined
    if (area) this.where = this.areaOf(area)
    read()
    this.where = where
    back?.()
  }

  private addNote(text: string, where: PlaceWhere, manual: ManualReason): void {
    this.list.addNote(text, where, manual)
  }

  /** Words that belong to an object and are not in the text itself */
  private addName(text: string): void {
    this.addNote(text, { area: 'field' }, 'field')
  }
}
