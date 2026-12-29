/**
 * Mind maps (.xmind): the titles, notes, labels and other words of every sheet, and new
 * bytes with only the named characters changed. Newer programs read `content.json`, older
 * ones `content.xml`; a file that has both keeps saying the same in both.
 */
import { changesIn } from './html-chars'
import { readSource } from './html'
import { changeIn, parseJson, sameJson, type JsonNode, type JsonString } from './json-text'
import { checkParts, checkTexts, Parts, type FileText } from './parts'
import { changeUnits, readWith, spliced, type Splice } from './text-file'
import type { DocumentText, OpenRefusal, PlaceWhere, TextEdit, TypedEdit } from './types'
import { UnitList, unitSource, withCopies } from './unit-list'
import { Characters, type Piece, type Run, type UnitSource } from './units'
import {
  rawOffsets,
  sameMarkup,
  scanXml,
  writeChars,
  type CharChange,
  type ElementHandler,
} from './xml-text'
import { FileRefusal, replaceEntries } from './zip'

const CONTENT = 'content.json'
const OLDER_CONTENT = 'content.xml'
/** Both say which entries are encrypted, in the same word */
const MANIFESTS = ['manifest.json', 'META-INF/manifest.xml']
const ENCRYPTED = /encryption-data/

const TOPIC: PlaceWhere = { area: 'topic' }
const NOTE: PlaceWhere = { area: 'topic-note' }

/** How new characters are written into a piece */
type Write = (changes: readonly CharChange[]) => Splice[]

interface MapText extends FileText {
  file: Parts
  writes: Map<Piece, Write>
}

/** The units of one content file by what they belong to: `topic a1`, `note a1`, `sheet s1` */
class Words {
  private readonly units = new Map<string, UnitSource[]>()

  add(kind: string, owner: unknown, units: readonly UnitSource[]): void {
    const key = `${kind} ${String(owner)}`
    const own = this.units.get(key)
    if (own) own.push(...units)
    else this.units.set(key, [...units])
  }

  /** Takes in the same words written again: what both have becomes a copy, the rest stays apart */
  join(again: Words): this {
    for (const [key, units] of again.units) {
      this.units.set(key, withCopies(this.units.get(key) ?? [], units))
    }
    return this
  }

  all(): UnitSource[] {
    return [...this.units.values()].flat()
  }
}

const LINES = /[^\r\n]+/g

/** The words of `content.json` */
class JsonMap {
  readonly words = new Words()

  constructor(
    private readonly source: string,
    private readonly writes: Map<Piece, Write>,
  ) {}

  readSheets(sheets: JsonNode): void {
    for (const sheet of itemsOf(sheets)) {
      this.readTitle('sheet', sheet)
      const topic = memberOf(sheet, 'rootTopic')
      if (topic) this.readTopic(topic)
      for (const relationship of itemsOf(memberOf(sheet, 'relationships'))) {
        this.readTitle('relationship', relationship)
      }
    }
  }

  private readTopic(topic: JsonNode): void {
    this.readTitle('topic', topic)
    for (const label of itemsOf(memberOf(topic, 'labels'))) {
      this.words.add('label', idOf(topic), this.joined([label], TOPIC))
    }
    const notes = memberOf(topic, 'notes')
    if (notes) this.words.add('note', idOf(topic), this.notes(notes))
    for (const boundary of itemsOf(memberOf(topic, 'boundaries'))) {
      this.readTitle('boundary', boundary)
    }
    // branches, floating topics, the topics of summaries and callouts, by their kind
    const children = memberOf(topic, 'children')
    if (children?.kind !== 'object') return
    for (const topics of children.members.values()) {
      for (const child of itemsOf(topics)) this.readTopic(child)
    }
  }

  /** A title, and the same one cut into parts of a look of their own */
  private readTitle(kind: string, owner: JsonNode): void {
    const title = this.joined([memberOf(owner, 'title')], TOPIC)
    const parts = itemsOf(memberOf(owner, 'attributedTitle')).map((part) => memberOf(part, 'text'))
    this.words.add(kind, idOf(owner), withCopies(title, this.joined(parts, TOPIC)))
  }

  /** A note is written up to four times: plain, and in the ways of several programs */
  private notes(notes: JsonNode): UnitSource[] {
    const [first = [], ...others] = [
      this.readLines(memberOf(memberOf(notes, 'plain'), 'content')),
      this.readRich(memberOf(memberOf(notes, 'realHTML'), 'content')),
      this.readParagraphs(memberOf(memberOf(notes, 'html'), 'content')),
      this.readInserts(memberOf(memberOf(notes, 'ops'), 'ops')),
    ].filter((form) => form.length > 0)
    return others.reduce((units, form) => withCopies(units, form), first)
  }

  private readLines(content: JsonNode | undefined): UnitSource[] {
    if (content?.kind !== 'string') return []
    return Array.from(content.value.matchAll(LINES), ({ index, 0: line }) =>
      unitSource([this.piece(content, index, index + line.length)], { where: NOTE }),
    )
  }

  /** A page in a string: what changes in it is written as a page, and that as a string */
  private readRich(content: JsonNode | undefined): UnitSource[] {
    if (content?.kind !== 'string') return []
    const page = content.value
    const { sources } = readSource(page, { where: NOTE, byLine: true })
    const words = sources.filter(({ unit }) => unit.editable)
    for (const { runs } of words) {
      for (const run of runs) {
        if ('fixed' in run) continue
        this.writes.set(run, (changes) =>
          changeIn(
            this.source,
            content,
            changesIn(page, run.start, run.end, changes).map(({ start, end, text }) => ({
              from: start,
              to: end,
              text,
            })),
          ),
        )
      }
    }
    return words
  }

  private readParagraphs(content: JsonNode | undefined): UnitSource[] {
    const spansOf = (node: JsonNode): (JsonNode | undefined)[] =>
      itemsOf(memberOf(node, 'spans')).flatMap((span) => [memberOf(span, 'text'), ...spansOf(span)])
    return itemsOf(memberOf(content, 'paragraphs')).flatMap((paragraph) =>
      this.joined(spansOf(paragraph), NOTE),
    )
  }

  /** Pieces of text put one after the other, with the line breaks among them */
  private readInserts(ops: JsonNode | undefined): UnitSource[] {
    const out: UnitSource[] = []
    let runs: Run[] = []
    const finish = () => {
      if (runs.length > 0) out.push(unitSource(runs, { where: NOTE }))
      runs = []
    }
    for (const op of itemsOf(ops)) {
      const insert = memberOf(op, 'insert')
      if (insert?.kind !== 'string') continue
      let at = 0
      for (const { index, 0: line } of insert.value.matchAll(LINES)) {
        if (index > at) finish()
        at = index + line.length
        runs.push(this.piece(insert, index, at))
      }
      if (at < insert.value.length) finish()
    }
    finish()
    return out
  }

  /** One unit of strings that are read as one text */
  private joined(strings: readonly (JsonNode | undefined)[], where: PlaceWhere): UnitSource[] {
    const runs = strings.flatMap((string) =>
      string?.kind === 'string' ? [this.piece(string, 0, string.value.length)] : [],
    )
    return runs.length > 0 ? [unitSource(runs, { where })] : []
  }

  private piece(string: JsonString, from: number, to: number): Piece {
    const piece = { part: CONTENT, start: from, end: to, text: string.value.slice(from, to) }
    this.writes.set(piece, (changes) =>
      changeIn(
        this.source,
        string,
        changes.map((change) => ({ ...change, from: from + change.from, to: from + change.to })),
      ),
    )
    return piece
  }
}

const memberOf = (node: JsonNode | undefined, name: string): JsonNode | undefined =>
  node?.kind === 'object' ? node.members.get(name) : undefined
const itemsOf = (node: JsonNode | undefined): readonly JsonNode[] =>
  node?.kind === 'array' ? node.items : []
const idOf = (node: JsonNode) => {
  const id = memberOf(node, 'id')
  return id?.kind === 'string' ? id.value : ''
}

/** What a title, a label or a note in `content.xml` can belong to */
const OWNERS = ['sheet', 'topic', 'relationship', 'boundary']

/** The words of `content.xml` */
function readOlder(xml: string, writes: Map<Piece, Write>): Words {
  const words = new Words()
  /** the notes with a look, which stand beside the plain ones */
  const rich = new Words()
  const characters = new Characters(OLDER_CONTENT, xml)
  const owners: { kind: string; id: string | undefined }[] = []
  const add = (to: Words, kind: string | undefined, pieces: Piece[], where: PlaceWhere) => {
    const owner = owners.at(-1)
    if (pieces.length === 0 || !owner) return
    for (const piece of pieces) {
      writes.set(piece, (changes) => {
        const { start, end, style } = piece
        return [{ start, end, text: writeChars(xml.slice(start, end), changes, style) }]
      })
    }
    to.add(kind ?? owner.kind, owner.id ?? '', [unitSource(pieces, { where })])
  }
  const readPlain = (pieces: Piece[]) => {
    for (const piece of pieces) {
      const raw = xml.slice(piece.start, piece.end)
      for (const { index, 0: text } of piece.text.matchAll(LINES)) {
        const [from = 0, to = 0] = rawOffsets(raw, [index, index + text.length], piece.style)
        const line = { ...piece, start: piece.start + from, end: piece.start + to, text }
        add(words, 'note', [line], NOTE)
      }
    }
  }
  let paragraph: Piece[] = []
  const inParagraph = characters.flow((piece) => paragraph.push(piece))
  const finish = () => {
    add(rich, 'note', paragraph, NOTE)
    paragraph = []
  }
  const elements: Record<string, ElementHandler> = {
    title: characters.element((pieces) => add(words, undefined, pieces, TOPIC)),
    label: characters.element((pieces) => add(words, 'label', pieces, TOPIC)),
    plain: characters.element(readPlain),
    p: {
      open: inParagraph.open,
      close: (tag) => {
        finish()
        inParagraph.close!(tag)
      },
    },
    br: { open: finish },
  }
  for (const kind of OWNERS) {
    elements[kind] = {
      open: (tag) => owners.push({ kind, id: tag.attr('id') }),
      close: () => owners.pop(),
    }
  }
  scanXml(xml, { text: characters.text, elements }, 'local')
  return words.join(rich)
}

function readMap(bytes: Uint8Array): MapText {
  const file = new Parts(bytes)
  if (MANIFESTS.some((name) => file.has(name) && ENCRYPTED.test(file.xml(name)))) {
    throw new FileRefusal('password', 'encrypted')
  }
  const writes = new Map<Piece, Write>()
  if (!file.has(CONTENT) && !file.has(OLDER_CONTENT)) {
    throw new FileRefusal('damaged', 'no map in it')
  }
  let words = new Words()
  if (file.has(CONTENT)) {
    const source = file.xml(CONTENT)
    const map = new JsonMap(source, writes)
    map.readSheets(parseJson(source))
    words = map.words
  }
  const older = file.has(OLDER_CONTENT) ? readOlder(file.xml(OLDER_CONTENT), writes) : new Words()
  const list = new UnitList()
  list.addAll(words.join(older).all())
  return { file, writes, sources: list.done(), tracked: false }
}

export function readXmind(bytes: Uint8Array): DocumentText | { refused: OpenRefusal } {
  return readWith(bytes, readMap)
}

/** Throws when an edit cannot be made or the new bytes do not pass the checks */
export function editXmind(
  bytes: Uint8Array,
  edits: readonly TextEdit[],
  typed: readonly TypedEdit[],
): Uint8Array {
  if (typed.length > 0) throw new Error('a mind map has no typed cells')
  const { file, writes, sources } = readMap(bytes)
  const { changes, wanted } = changeUnits(sources, edits)
  const splices = new Map<string, Splice[]>()
  for (const [piece, own] of changes) {
    const part = piece.part || CONTENT
    const known = splices.get(part) ?? []
    splices.set(part, known)
    known.push(...writes.get(piece)!(own))
  }
  if (splices.size === 0) return bytes
  const contents = new Map(
    Array.from(splices, ([name, own]) => {
      const { xml, encode } = file.text(name)
      return [name, encode(spliced(xml, own))]
    }),
  )
  const written = replaceEntries(bytes, contents)
  const after = readMap(written)
  checkParts(file, after.file, new Set(contents.keys()), (name, was, now) => {
    if (name !== CONTENT) return sameMarkup(was, now)
    const own = splices.get(name)!
    const isChanged = ({ start, end }: JsonString) =>
      own.some((splice) => splice.start >= start && splice.end <= end)
    return sameJson(was, parseJson(was), now, parseJson(now), isChanged)
  })
  checkTexts({ was: sources, now: after.sources, wanted })
  return written
}
