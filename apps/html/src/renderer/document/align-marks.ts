import { parseFragment, type DefaultTreeAdapterTypes as T } from 'parse5'
import { locateAlignMarks, type AlignMark } from '@genoffice/project-store/align-marks'
import type { ElementEntry, ParseMap } from './parse-map'

/** Elements a line of text does not go on over */
const BLOCKS = new Set(
  'address article aside blockquote body button caption col colgroup dd details dialog dir div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html legend li main menu nav ol optgroup option p pre search section select summary table tbody td textarea tfoot th thead title tr ul'.split(
    ' ',
  ),
)
/** What these hold is not the text of the page */
const CODE = new Set(['script', 'style', 'template', 'iframe', 'noembed', 'noframes', 'xmp'])
const ENTITY = /&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/gi

/** A stretch of the source and the text it shows: one entity, or characters as they are */
interface Piece {
  text: string
  from: number
  to: number
}

const decoded = new Map<string, string>()
function decode(entity: string): string {
  let text = decoded.get(entity)
  if (text === undefined) {
    text = (parseFragment(entity).childNodes[0] as T.TextNode | undefined)?.value ?? entity
    decoded.set(entity, text)
  }
  return text
}

function piecesOf(source: string, [from, to]: readonly [number, number], out: Piece[]): void {
  const raw = source.slice(from, to)
  let at = 0
  const literal = (end: number) => {
    if (end > at) out.push({ text: raw.slice(at, end), from: from + at, to: from + end })
  }
  for (const { 0: entity, index } of raw.matchAll(ENTITY)) {
    literal(index)
    at = index + entity.length
    out.push({ text: decode(entity), from: from + index, to: from + at })
  }
  literal(raw.length)
}

/** The source of the character at `offset` of the pieces' text */
function sourceAt(pieces: readonly Piece[], offset: number): readonly [number, number] {
  let passed = 0
  for (const { text, from, to } of pieces) {
    const at = offset - passed
    if (at < text.length) {
      return text.length === to - from ? [from + at, from + at + 1] : [from, to]
    }
    passed += text.length
  }
  throw new RangeError('past the end of the text')
}

/** The text of the page line by line: tags inside a line are not in it, and entities are read */
function linesOf(map: ParseMap, source: string): Piece[][] {
  const stretches: { range: [number, number]; block: ElementEntry | null }[] = []
  for (const element of map.elements) {
    if (element.textNodes.length === 0 || CODE.has(element.tag)) continue
    let block: ElementEntry | null = element
    while (block && !BLOCKS.has(block.tag)) {
      block = block.parentSid === null ? null : (map.bySid.get(block.parentSid) ?? null)
    }
    for (const range of element.textNodes) stretches.push({ range, block })
  }
  stretches.sort((a, b) => a.range[0] - b.range[0])
  const lines: Piece[][] = []
  stretches.forEach(({ range, block }, i) => {
    if (i === 0 || stretches[i - 1]!.block !== block) lines.push([])
    piecesOf(source, range, lines.at(-1)!)
  })
  return lines
}

/** The source ranges of the places an alignment changed (`useAlignMarks` of @genoffice/ui) */
export function alignedSourceRanges(
  map: ParseMap,
  source: string,
  marks: readonly AlignMark[],
): Array<[number, number]> {
  if (marks.length === 0) return []
  const lines = linesOf(map, source)
  const texts = lines.map((pieces) => pieces.map(({ text }) => text).join(''))
  return locateAlignMarks(texts, marks).map(({ index, start, end }) => [
    sourceAt(lines[index]!, start)[0],
    sourceAt(lines[index]!, end - 1)[1],
  ])
}
