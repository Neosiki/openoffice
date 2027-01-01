/**
 * New paragraphs and rows put between the records of a section of a binary Hangul file
 * (.hwp), and others taken out: the lists the paragraphs are in follow, and every record
 * that is not named stays as it is.
 */
import {
  CTRL_HEADER,
  LIST_HEADER,
  packedRecord,
  PARA_CHAR_SHAPE,
  PARA_HEADER,
  PARA_LINE_SEG,
  PARA_RANGE_TAG,
  PARA_TEXT,
  treeOf,
  type RecordNode,
  type RecordStream,
} from '../hangul5-file'
import {
  CHARACTERS,
  FIELD_BEGIN,
  FIELD_END,
  LINE_BREAK,
  listsOf,
  marksOf,
  pairFields,
  TAB,
} from '../hangul5-text'
import {
  childOf,
  COUNT_FLAG,
  COUNTS_END,
  LINES_AT,
  RANGES_AT,
  SHAPES_AT,
  UNWRITABLE,
  type RecordContents,
} from '../hangul5-write'

const CONTROLS_AT = 4
const BREAKS_AT = 11
/** The breaks that are nothing but a break; one of a section or of columns has its settings */
const PAGE_AND_COLUMN = 4 | 8
/** Hangul gives a number to the paragraphs something refers to, and 0 to the others */
const NUMBER_AT = 18
const NUMBER_END = 22

const PARA_END = 13
/** Hangul works out how wide a tab is; the rest is what it writes for one that was typed */
const TAB_RECORD = String.fromCharCode(TAB, 4000, 0, 0x0100, 32, 32, 32, TAB)

/** What belongs to a paragraph itself: after the last of a section other lists follow it */
const OWN: ReadonlySet<number> = new Set([
  PARA_TEXT,
  PARA_CHAR_SHAPE,
  PARA_LINE_SEG,
  PARA_RANGE_TAG,
  CTRL_HEADER,
])

interface ParagraphList {
  head: RecordNode | null
  paragraphs: RecordNode[]
}

/** What happens to a paragraph; `removedBy` is the index of the line edit that takes it out */
interface ParagraphChange {
  removedBy?: number
  filled?: string
  added: string[]
}

/** Records put in at one place: those of what lies deepest come first, a row after the rest */
interface Insertion {
  level: number
  isRow: boolean
  bytes: Buffer
}

/** The order of what is put in at one place */
export const byDepth = (
  a: Pick<Insertion, 'level' | 'isRow'>,
  b: Pick<Insertion, 'level' | 'isRow'>,
) => b.level - a.level || Number(a.isRow) - Number(b.isRow)

const u32 = (...values: number[]) => {
  const out = Buffer.alloc(values.length * 4)
  values.forEach((value, n) => out.writeUInt32LE(value, n * 4))
  return out
}

/** Whether a paragraph holds more than characters: an object, a note, a field, settings */
export function holdsObjects({ data }: RecordStream, node: RecordNode): boolean {
  const text = childOf(node, PARA_TEXT)
  return (
    node.children.some(({ tag }) => tag === CTRL_HEADER) ||
    (text !== undefined &&
      marksOf(data, text).some(({ code }) => code !== PARA_END && !CHARACTERS.has(code)))
  )
}

/** Where the first character of a text is that is in no field; of any, when all are in one */
function firstCharacter(data: Buffer, text: RecordNode): number {
  let at = text.body
  let fields = 0
  let first: number | undefined
  for (const mark of marksOf(data, text)) {
    if (mark.at > at && fields <= 0) return at
    if (mark.at > at) first ??= at
    if (mark.code === FIELD_BEGIN) fields++
    if (mark.code === FIELD_END) fields--
    at = mark.end
  }
  return first ?? text.body
}

/** The character shape a paragraph begins with, apart from a link or another field in it */
function firstShape({ data }: RecordStream, node: RecordNode): number | null {
  const shapes = childOf(node, PARA_CHAR_SHAPE)
  if (!shapes || shapes.end - shapes.body < 8) return null
  const text = childOf(node, PARA_TEXT)
  const first = text ? (firstCharacter(data, text) - text.body) / 2 : 0
  let shape = data.readUInt32LE(shapes.body + 4)
  for (let at = shapes.body; at + 8 <= shapes.end; at += 8) {
    if (data.readUInt32LE(at) <= first) shape = data.readUInt32LE(at + 4)
  }
  return shape
}

/** A section with what is to go, to change and to come */
export class SectionEdit {
  /** the list each paragraph is in, by the number of its record */
  private readonly lists = new Map<number, ParagraphList>()
  private readonly parents = new Map<number, RecordNode>()
  private readonly ends: number[] = []
  private readonly gone = new Set<number>()
  private readonly insertions = new Map<number, Insertion[]>()
  private readonly changes = new Map<number, ParagraphChange>()
  /** where the fields of a list begin and end, once they have been asked for */
  private readonly fields = new Map<ParagraphList, [number, number][]>()

  private contents: RecordContents = new Map()

  constructor(readonly stream: RecordStream) {
    this.outline(treeOf(stream.records), null)
  }

  private outline(nodes: readonly RecordNode[], parent: RecordNode | null): void {
    for (const list of listsOf(nodes)) {
      for (const { index } of list.paragraphs) this.lists.set(index, list)
    }
    nodes.forEach((node, n) => {
      if (parent) this.parents.set(node.index, parent)
      this.ends[node.index] =
        nodes[n + 1]?.index ?? (parent ? this.ends[parent.index]! : this.stream.records.length)
      this.outline(node.children, node)
    })
  }

  /** Begins with what the changed text makes of the records, before anything else changes */
  startWith(contents: RecordContents): void {
    this.contents = new Map(contents)
  }

  /** The number of the first record after this one and all that is below it */
  endOf({ index }: RecordNode): number {
    return this.ends[index]!
  }

  isGone({ index }: RecordNode): boolean {
    return this.gone.has(index)
  }

  /** Takes the records from one number up to another out */
  drop(from: number, to: number): void {
    for (let index = from; index < to; index++) this.gone.add(index)
  }

  insert(at: number, level: number, isRow: boolean, bytes: Buffer): void {
    const there = this.insertions.get(at)
    if (there) there.push({ level, isRow, bytes })
    else this.insertions.set(at, [{ level, isRow, bytes }])
  }

  /** The content of a record as it is to be written, for the caller to write into */
  content({ index, body, end }: RecordNode): Buffer {
    const known = this.contents.get(index)
    if (known) return known
    const own = Buffer.from(this.stream.data.subarray(body, end))
    this.contents.set(index, own)
    return own
  }

  replace({ index }: RecordNode, content: Buffer): void {
    this.contents.set(index, content)
  }

  changeOf(paragraph: RecordNode): ParagraphChange {
    const known = this.changes.get(paragraph.index) ?? { added: [] }
    this.changes.set(paragraph.index, known)
    return known
  }

  /** Whether a field that began in or before this paragraph goes on after it */
  isInField(paragraph: RecordNode): boolean {
    const { data } = this.stream
    const list = this.lists.get(paragraph.index)!
    const fields = this.fields.get(list) ?? [...pairFields(data, list.paragraphs)]
    this.fields.set(list, fields)
    const at = childOf(paragraph, PARA_TEXT)?.end ?? paragraph.end
    return fields.some(([begin, end]) => begin < at && at < end)
  }

  /**
   * The table around a list of paragraphs, or around a table, is as high as they are: the
   * stored lines of the paragraph that holds it say so, and are worked out anew.
   */
  forgetLinesAround(node: RecordNode): void {
    let table = this.parents.get(node.index)
    while (table && this.isTable(table)) {
      const holder = this.parents.get(table.index)
      if (!holder) return
      const lines = childOf(holder, PARA_LINE_SEG)
      if (lines) this.contents.set(lines.index, null)
      this.content(holder).writeUInt16LE(0, LINES_AT)
      table = this.parents.get(holder.index)
    }
  }

  private isTable({ body, end }: RecordNode): boolean {
    return end - body >= 4 && this.stream.data.toString('latin1', body, body + 4) === ' lbt'
  }

  /** Where what belongs to the paragraph itself ends */
  private ownEnd(node: RecordNode): number {
    return node.children.find(({ tag }) => !OWN.has(tag))?.index ?? this.endOf(node)
  }

  /**
   * The records of a paragraph that is like another one: its paragraph shape, its style and
   * the character shape it begins with. `fills`: it takes the place of that one.
   */
  paragraphLike(
    like: RecordNode,
    text: string,
    { isLast, breaks = 0, fills = false }: { isLast: boolean; breaks?: number; fills?: boolean },
  ): Buffer {
    const { data } = this.stream
    if (UNWRITABLE.test(text.replace(/[\t\r\n]/g, ''))) {
      throw new Error('a character that cannot be written')
    }
    const plain = text.replace(/\r\n?/g, '\n')
    const written = plain.replaceAll('\t', TAB_RECORD)
    const controls = [TAB, LINE_BREAK].filter((code) => plain.includes(String.fromCharCode(code)))
    const head = Buffer.from(data.subarray(like.body, like.end))
    if (head.length < COUNTS_END) throw new Error('a paragraph without its counts')
    const shape = firstShape(this.stream, like)
    const flag = isLast ? COUNT_FLAG : 0
    head.writeUInt32LE(((written.length + 1) | flag) >>> 0, 0)
    head.writeUInt32LE(
      controls.reduce((mask, code) => mask | (1 << code), 0),
      CONTROLS_AT,
    )
    head.writeUInt8((fills ? head.readUInt8(BREAKS_AT) : 0) | breaks, BREAKS_AT)
    head.writeUInt16LE(shape === null ? 0 : 1, SHAPES_AT)
    head.writeUInt16LE(0, RANGES_AT)
    head.writeUInt16LE(0, LINES_AT)
    if (!fills) head.fill(0, NUMBER_AT, Math.min(NUMBER_END, head.length))
    const below = like.level + 1
    const record = (tag: number, level: number, content: Buffer) =>
      packedRecord({ tag, level, start: 0, body: 0, end: 0 }, content)
    const end = String.fromCharCode(PARA_END)
    return Buffer.concat([
      record(PARA_HEADER, like.level, head),
      ...(written ? [record(PARA_TEXT, below, Buffer.from(written + end, 'utf16le'))] : []),
      ...(shape === null ? [] : [record(PARA_CHAR_SHAPE, below, u32(0, shape))]),
    ])
  }

  /** Makes the changes of the paragraphs. Gives back a line edit that leaves a list without any */
  finishParagraphs(): number | null {
    const changed = new Set<ParagraphList>()
    for (const index of this.changes.keys()) {
      // in a row that has been taken out there is nothing left to change
      if (!this.gone.has(index)) changed.add(this.lists.get(index)!)
    }
    for (const list of changed) {
      const emptiedBy = this.finishList(list)
      if (emptiedBy !== null) return emptiedBy
    }
    return null
  }

  private finishList({ head, paragraphs }: ParagraphList): number | null {
    const { data } = this.stream
    const count = paragraphs.reduce((sum, { index }) => {
      const change = this.changes.get(index)
      return sum + (change ? change.added.length + (change.removedBy === undefined ? 1 : 0) : 1)
    }, 0)
    if (count === 0) {
      return Math.max(...paragraphs.map(({ index }) => this.changes.get(index)!.removedBy!))
    }
    const flagOf = (node: RecordNode) => (data.readUInt32LE(node.body) & COUNT_FLAG) !== 0
    const last = paragraphs.at(-1)!
    const isMarked = flagOf(last)
    let nth = 0
    let breaks = 0
    /** the place of the next paragraph; a page that began with one taken out begins with it */
    const next = () => {
      const place = { isLast: isMarked && ++nth === count, breaks }
      breaks = 0
      return place
    }
    for (const node of paragraphs) {
      const { removedBy, filled, added } = this.changes.get(node.index) ?? { added: [] }
      const end = this.ownEnd(node)
      if (removedBy !== undefined) {
        breaks |= data.readUInt8(node.body + BREAKS_AT) & PAGE_AND_COLUMN
        this.drop(node.index, end)
      } else if (filled !== undefined) {
        this.drop(node.index, end)
        this.insert(
          end,
          node.level,
          false,
          this.paragraphLike(node, filled, { ...next(), fills: true }),
        )
      } else {
        const place = next()
        if (place.isLast ? !flagOf(node) : isMarked && node === last) {
          const own = this.content(node)
          own.writeUInt32LE((own.readUInt32LE(0) ^ COUNT_FLAG) >>> 0, 0)
        }
        if (place.breaks) {
          const own = this.content(node)
          own.writeUInt8(own.readUInt8(BREAKS_AT) | place.breaks, BREAKS_AT)
        }
      }
      for (const text of added) {
        this.insert(end, node.level, false, this.paragraphLike(node, text, next()))
      }
    }
    if (head?.tag === LIST_HEADER && count !== paragraphs.length) {
      const own = this.content(head)
      own.writeUInt16LE(own.readUInt16LE(0) + count - paragraphs.length, 0)
    }
    this.forgetLinesAround(paragraphs[0]!)
    return null
  }

  /** The section as it is to be */
  written(): Buffer {
    const { data, records } = this.stream
    const chunks: Buffer[] = []
    for (let index = 0; index <= records.length; index++) {
      const there = this.insertions.get(index)?.sort(byDepth) ?? []
      for (const { bytes } of there) chunks.push(bytes)
      const record = records[index]
      if (!record || this.gone.has(index)) continue
      const content = this.contents.get(index)
      if (content === undefined) chunks.push(data.subarray(record.start, record.end))
      else if (content !== null) chunks.push(packedRecord(record, content))
    }
    return Buffer.concat(chunks)
  }
}
