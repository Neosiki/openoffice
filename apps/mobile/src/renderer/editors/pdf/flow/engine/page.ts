/**
 * One analyzed page → FlowPage. Structure comes from pdf2docx's analysis
 * (columns, lists, tables, footnotes) and pdf-structure's passes over it
 * (drawings, captions, headings); this only lays the result out as blocks
 * with their places.
 */
import { markCutWords } from '../../../../../../../../packages/pdf2docx/src/analyze/wordwrap'
import type { ExtractedPage } from '../../../../../../../../packages/pdf2docx/src/extract'
import { overlapRatio, type Rect } from '../../../../../../../../packages/pdf2docx/src/geometry'
import type {
  ImageBlock,
  IrPage,
  Line,
  PageBlock,
  TableBlock,
  TextBlock,
} from '../../../../../../../../packages/pdf2docx/src/ir'
import { guessLanguageFromText } from '../../../../../../../../packages/pdf-structure/src/epub/language'
import { bindCaptions } from '../../../../../../../../packages/pdf-structure/src/tree/captions'
import {
  allLines,
  textStyle,
  type Draft,
  type TextDraft,
} from '../../../../../../../../packages/pdf-structure/src/tree/draft'
import type { FigurePlan } from '../../../../../../../../packages/pdf-structure/src/tree/figures'
import { assignHeadingLevels } from '../../../../../../../../packages/pdf-structure/src/tree/headings'
import { linesToRuns } from '../../../../../../../../packages/pdf-structure/src/tree/inline'
import type { RawBookmark } from '../../../../../../../../packages/pdf-structure/src/tree/pdfium-doc'
import { tableFromIr } from '../../../../../../../../packages/pdf-structure/src/tree/tables'
import type { InlineRun } from '../../../../../../../../packages/pdf-structure/src/tree/types'
import type { PageFrame } from '../../../../../../../../packages/pdf-structure/src/writeback/pdfium'
import type { FlowBlock, FlowCell, FlowPage, FlowTable, FlowText } from '../types'
import { flowText, joinTexts, PageLetters, toUserBox, type LinePlaces } from './lines'
import { raisedNotes } from './raisedNotes'
import { captionAndRest, wholeParagraphs } from './wholeParagraphs'

/** Letters of a page's text by size, for telling a heading on a page with little text */
export type SizeCounts = ReadonlyMap<number, number>

export interface PageFlowInput {
  pageIndex: number
  page: IrPage
  extracted: ExtractedPage
  frame: PageFrame
  figures: readonly FigurePlan[]
  bookmarks: RawBookmark[]
  /** body text sizes of the pages around this one */
  sizesAround: SizeCounts
}

/** a page with fewer letters than this does not show by itself what its body size is */
const OWN_BODY_CHARS = 300
/** size against the body from which a heading is level 1, 2, 3: halfway between a web page's own */
const LEVEL_BY_RATIO = [1.75, 1.33, 1.08]
/** a picture behind the text over this share of the page is its background */
const BACKDROP_SHARE = 0.6
/** text over this share of a picture lies on it, so the picture is a backdrop */
const TEXT_ON_PICTURE = 0.3
/** smaller than this both ways (points) is an ornament */
const MIN_PICTURE_PT = 24

const area = (r: Rect): number => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0)

/**
 * A picture that belongs to what is read. The analysis lays every picture of a
 * landscape page behind the text (slides have no text flow), and the document
 * tree leaves those out; here a slide keeps the ones no text lies on.
 */
function isShown(image: ImageBlock, page: IrPage): boolean {
  if (image.synthetic) return false
  if (image.float?.wrap !== 'behind') return true
  const { box } = image
  if (box.x1 - box.x0 < MIN_PICTURE_PT || box.y1 - box.y0 < MIN_PICTURE_PT) return false
  if (area(box) > BACKDROP_SHARE * page.widthPt * page.heightPt) return false
  let covered = 0
  for (const b of page.blocks) {
    if (b.kind === 'table' && overlapRatio(box, b.box) > 0.5) return false
    if (b.kind !== 'text') continue
    for (const line of b.lines) covered += overlapRatio(box, line.box)
  }
  return covered < TEXT_ON_PICTURE
}

/** the page's blocks as pdf-structure drafts, drawings in the place of the labels they take in */
function draftsOf(input: PageFlowInput): Draft[] {
  const { page, figures } = input
  const drafts: Draft[] = []
  const placed = new Set<FigurePlan>()
  const picture = (figure: FigurePlan): Draft => ({
    kind: 'image',
    pageIndex: 0,
    source: 'pdf',
    ir: {
      kind: 'image',
      box: figure.box,
      data: figure.png,
      mime: 'image/png',
      pixelWidth: figure.pixelWidth,
      pixelHeight: figure.pixelHeight,
    },
  })
  const add = (block: PageBlock) => {
    if (block.kind === 'text') {
      if (block.lines.length === 0) return
      const draft: TextDraft = {
        kind: 'text',
        pageIndex: 0,
        source: 'pdf',
        ir: block,
        segments: [{ pageIndex: 0, lines: block.lines, box: block.box }],
        role: block.list ? 'listItem' : 'paragraph',
      }
      if (block.tocEntry) draft.tocLabel = block.tocEntry.pageNumber
      drafts.push(draft)
    } else if (block.kind === 'table') {
      drafts.push({ kind: 'table', pageIndex: 0, source: 'pdf', ir: block })
    } else if (isShown(block, page)) {
      drafts.push({ kind: 'image', pageIndex: 0, source: 'pdf', ir: block })
    }
  }
  for (const block of page.blocks) {
    const figure = figures.find((f) => f.blocks.has(block))
    if (!figure) add(block)
    else if (!placed.has(figure)) {
      placed.add(figure)
      drafts.push(picture(figure))
    }
  }
  // a drawing without labels took no block's place: it goes above the first text below it
  for (const figure of figures) {
    if (placed.has(figure)) continue
    const at = drafts.findIndex(
      (d) =>
        d.kind !== 'pageImage' &&
        d.ir.box.y1 < figure.box.y1 &&
        d.ir.box.x0 < figure.box.x1 &&
        d.ir.box.x1 > figure.box.x0,
    )
    drafts.splice(at < 0 ? drafts.length : at, 0, picture(figure))
  }
  return drafts
}

/** letters of the sizes `sizes` as one list item, which the heading rules count but never pick */
function contextDraft(sizes: SizeCounts): TextDraft {
  const box: Rect = { x0: 0, y0: 0, x1: 0, y1: 0 }
  const lines: Line[] = [...sizes].map(([fontSize, letters]) => ({
    spans: [
      {
        text: 'x'.repeat(letters),
        box,
        fontSize,
        fontFamily: '',
        bold: false,
        italic: false,
        color: '000000',
        dir: 'ltr',
        script: 'latin',
      },
    ],
    box,
    baseline: 0,
    endsWithHyphen: false,
  }))
  const ir: TextBlock = {
    kind: 'text',
    lines,
    box,
    align: 'left',
    firstLineIndentPt: 0,
    dir: 'ltr',
  }
  return {
    kind: 'text',
    pageIndex: 0,
    source: 'pdf',
    ir,
    segments: [{ pageIndex: 0, lines, box }],
    role: 'listItem',
  }
}

/** marks the headings; returns the body size they were judged against */
function findHeadings(texts: TextDraft[], input: PageFlowInput): number {
  const own = texts.reduce((n, d) => n + textStyle(allLines(d)).chars, 0)
  const context = own < OWN_BODY_CHARS && input.sizesAround.size > 0
  const judged = context ? [...texts, contextDraft(input.sizesAround)] : texts
  assignHeadingLevels(judged, {
    bookmarks: input.bookmarks,
    tocEntries: [],
    analyzedIndexOf: (source) => (source === input.pageIndex ? 0 : undefined),
    pageNumberOf: () => input.pageIndex + 1,
  })
  const bySize = new Map<number, number>()
  for (const d of judged) {
    if (d.role === 'heading' || d.role === 'caption') continue
    const { size, chars } = textStyle(allLines(d))
    bySize.set(size, (bySize.get(size) ?? 0) + chars)
  }
  return [...bySize].reduce((best, next) => (next[1] > best[1] ? next : best), [0, 0])[0]
}

/**
 * A level that is the same on every page. The heading rules rank the sizes of
 * the pages they are given, which here is one page at a time: the only heading
 * of a page would always come out as level 1.
 */
function headingLevel(draft: TextDraft, bodySize: number): 1 | 2 | 3 | 4 | 5 | 6 {
  if (draft.levelSource === 'bookmark') return draft.headingLevel as 1 | 2 | 3 | 4 | 5 | 6
  const ratio = bodySize > 0 ? textStyle(allLines(draft)).size / bodySize : 1
  const at = LEVEL_BY_RATIO.findIndex((over) => ratio >= over)
  return (at < 0 ? LEVEL_BY_RATIO.length + 1 : at + 1) as 1 | 2 | 3 | 4
}

function flowTable(ir: TableBlock, frame: PageFrame, places: LinePlaces): FlowTable {
  const linesOf = new Map<InlineRun[], Line[]>()
  const table = tableFromIr(
    ir,
    (blocks) =>
      blocks.flatMap((b) => {
        const runs = linesToRuns(b.lines, { pageNumberOf: () => undefined })
        if (runs.length === 0) return []
        linesOf.set(runs, b.lines)
        return [{ runs, box: b.box }]
      }),
    1,
  )
  const rows: FlowCell[][] = Array.from({ length: table.rowCount }, () => [])
  for (const cell of table.cells) {
    rows[cell.row]!.push({
      ...joinTexts(cell.paragraphs.map((runs) => flowText(linesOf.get(runs)!, places))),
      col: cell.col,
      colSpan: cell.colSpan,
      rowSpan: cell.rowSpan,
      box: toUserBox(frame, cell.region!.box),
    })
  }
  return { kind: 'table', box: toUserBox(frame, ir.box), colCount: table.colCount, rows }
}

/** every text of the page's blocks, for the language guess */
function* textsOf(blocks: readonly FlowBlock[]): Generator<string> {
  for (const b of blocks) {
    if (b.kind === 'table') for (const c of b.rows.flat()) yield c.text
    else if (b.kind !== 'image') yield b.text
    if ((b.kind === 'table' || b.kind === 'image') && b.caption) yield b.caption.text
  }
}

export function flowPageOf(given: PageFlowInput): FlowPage {
  const inFigure = (block: PageBlock) => given.figures.some((f) => f.blocks.has(block))
  const noted = raisedNotes(wholeParagraphs(given.page.blocks, inFigure), inFigure)
  const input: PageFlowInput = { ...given, page: { ...given.page, blocks: noted.blocks } }
  const { page, frame, pageIndex } = input
  // of the paragraphs as they are read, which the analysis had in pieces
  markCutWords(page)
  const places: LinePlaces = {
    frame,
    letters: new PageLetters(input.extracted.chars),
    noteMarker: (id) => noted.markers.get(id) ?? page.footnotes?.find((f) => f.id === id)?.marker,
  }
  const read = (block: TextBlock): FlowText => {
    const text = flowText(block.lines, places)
    return block.dir === 'rtl' ? { ...text, dir: 'rtl' } : text
  }

  const drafts = bindCaptions(draftsOf(input))
  const texts = drafts.filter((d): d is TextDraft => d.kind === 'text')
  const bodySize = findHeadings(texts, input)

  const blocks: FlowBlock[] = []
  for (const d of drafts) {
    if (d.kind === 'pageImage') continue
    if (d.kind !== 'text') {
      const [caption, rest] = d.caption ? captionAndRest(read(d.caption.draft.ir)) : []
      const block: FlowBlock =
        d.kind === 'table'
          ? flowTable(d.ir, frame, places)
          : { kind: 'image', box: toUserBox(frame, d.ir.box) }
      blocks.push(caption ? { ...block, caption } : block)
      if (rest) blocks.push(rest)
      continue
    }
    const text = read(d.ir)
    if (text.text.trim() === '') continue
    if (d.role === 'heading') {
      blocks.push({ kind: 'heading', level: headingLevel(d, bodySize), ...text })
    } else if (d.ir.list) {
      const { marker, kind, level } = d.ir.list
      blocks.push({
        kind: 'listItem',
        marker: marker.trim(),
        ordered: kind === 'ordered',
        level,
        ...text,
      })
    } else if (d.tocLabel) {
      blocks.push({ kind: 'paragraph', role: 'toc', ...text, text: `${text.text} ${d.tocLabel}` })
    } else blocks.push({ kind: 'paragraph', ...text })
  }
  for (const note of page.footnotes ?? []) {
    for (const [i, b] of note.blocks.entries()) {
      const text = read(b)
      if (text.text.trim() === '') continue
      blocks.push({
        kind: 'paragraph',
        role: 'note',
        ...(note.marker && i === 0 ? { marker: note.marker } : {}),
        ...text,
      })
    }
  }

  const lang = guessLanguageFromText([...textsOf(blocks)].join('\n'))
  return {
    pageIndex,
    status: blocks.length > 0 ? 'text' : 'empty',
    ...(lang ? { lang } : {}),
    blocks,
  }
}
