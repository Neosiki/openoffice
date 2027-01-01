/**
 * What a slide infographic or an AI-written chart value may be checked
 * against (decision 0241, PPTX side): the conversation's material and the
 * deck's text as it stood when the conversation's first run started.
 *
 * The deck part reads the text the model was shown (withheld runs become a
 * mark that matches nothing) as paragraphs in the order the model reads the
 * elements, table cells one by one, with a wall between slides. Only the
 * paragraphs of that starting deck that the deck still holds in the same
 * order back anything (`survivingEvidence`), so text the AI wrote, changed,
 * moved or copied in this conversation backs nothing. A group or chart that
 * carried an example-data notice at the start backs nothing either.
 */
import {
  hasInfographicSampleNotice,
  survivingEvidence,
  WITHHELD_MARK,
  type InfographicSourceText,
} from '@genoffice/pipelines/infographics'
import type {
  GroupRenderNode,
  RenderNode,
  RenderSlide,
  ShapeRenderNode,
  TextLine,
} from '@genoffice/pptx-render'

/** A group that showed an example-data notice when the conversation started. */
export interface SampleNoticeGroup {
  /** the group's ids (durable and source), any of which finds it */
  ids: string[]
  /** ids of the shapes inside it that hold the notice */
  noticeIds: string[]
}

/** The deck as the conversation's first run found it. */
export interface DeckStart {
  /** paragraphs per slide as the model read them; null where content is withheld */
  pieces: Array<Array<string | null>>
  /** groups that carried an example-data notice */
  sampleGroups: SampleNoticeGroup[]
  /** ids of the charts whose title carried an example-data notice */
  sampleCharts: Set<string>
  /** the tables, by every id that finds them, as lines of tab-separated cells */
  tables: Map<string, string>
}

/** Ids an element answers to: its durable id and its source id. */
export function nodeIds(node: RenderNode): string[] {
  return [...new Set([node.durableId, node.sourceId].filter((id): id is string => !!id))]
}

const MARK = ` ${WITHHELD_MARK} `

/** The text of one laid-out line as the model reads it, a withheld run as a mark; bullets left out. */
function lineText(line: TextLine): string {
  return line.runs
    .filter((run) => !run.isBullet)
    .map((run) => (run.redact ? MARK : run.text))
    .join('')
}

/** The paragraphs of laid-out lines: a line that starts a paragraph opens one, the rest continue it. */
export function paragraphsOf(lines: readonly TextLine[]): string[] {
  const out: string[] = []
  let open = false
  let previous: TextLine | null = null
  for (const line of lines) {
    const text = lineText(line)
    if (!open || line.paraStart === true) {
      out.push(text)
      open = true
    } else {
      const joint =
        previous?.softBreakAfter !== undefined
          ? ' '
          : (previous?.trailingText ?? (previous?.trailingSpace ? ' ' : ''))
      out[out.length - 1] += joint + text
    }
    previous = line
  }
  return out
}

/** A paragraph whose every character is withheld reads as nothing but a wall. */
function piece(text: string): string | null {
  return text.split(WITHHELD_MARK).every((part) => part.trim() === '') &&
    text.includes(WITHHELD_MARK)
    ? null
    : text
}

/** Every leaf text of a node, depth first, as the model's element list reads it. */
function nodeTexts(node: RenderNode): string[] {
  if (node.type === 'shape' || node.type === 'text')
    return paragraphsOf((node as ShapeRenderNode).text?.lines ?? [])
  if (node.type === 'table') {
    const cells = [...node.cells].sort((a, b) => a.y - b.y || a.x - b.x)
    return cells.flatMap((cell) => paragraphsOf(cell.text?.lines ?? []))
  }
  return []
}

/** Whether any text inside a group shows an example-data notice; the shapes that do. */
function groupNotices(group: GroupRenderNode): string[] {
  const out: string[] = []
  const walk = (nodes: readonly RenderNode[]) => {
    for (const node of nodes) {
      if (node.type === 'group') walk(node.children)
      else if (nodeTexts(node).some((text) => hasInfographicSampleNotice(text)))
        out.push(...nodeIds(node))
    }
  }
  walk(group.children)
  return out
}

/**
 * The paragraphs of each slide in the model's reading order: elements in
 * the order of the outline (a group, then its children), each text paragraph
 * one piece, table cells row by row. `skip` holds ids of groups whose text
 * backs nothing: they stand as one withheld piece, a wall.
 */
export function deckPieces(
  slides: readonly RenderSlide[],
  skip: ReadonlySet<string> = new Set(),
): Array<Array<string | null>> {
  return slides.map((slide) => {
    const out: Array<string | null> = []
    const walk = (nodes: readonly RenderNode[]) => {
      for (const node of nodes) {
        if (nodeIds(node).some((id) => skip.has(id))) {
          out.push(null)
          continue
        }
        if (node.type === 'group') walk(node.children)
        else for (const text of nodeTexts(node)) if (text.trim()) out.push(piece(text))
      }
    }
    walk(slide.nodes)
    return out
  })
}

/** The groups of a deck that show an example-data notice, at any depth. */
export function sampleNoticeGroups(slides: readonly RenderSlide[]): SampleNoticeGroup[] {
  const out: SampleNoticeGroup[] = []
  const walk = (nodes: readonly RenderNode[]) => {
    for (const node of nodes) {
      if (node.type !== 'group') continue
      const notices = groupNotices(node)
      if (notices.length > 0) out.push({ ids: nodeIds(node), noticeIds: notices })
      else walk(node.children)
    }
  }
  for (const slide of slides) walk(slide.nodes)
  return out
}

/** Charts of a deck at the top level of their slides, with the slide index the app reads their data by. */
export function deckCharts(
  slides: readonly RenderSlide[],
): Array<{ slideIndex: number; sourceId: string; ids: string[] }> {
  const out: Array<{ slideIndex: number; sourceId: string; ids: string[] }> = []
  slides.forEach((slide, slideIndex) => {
    for (const node of slide.nodes)
      if (node.type === 'chart')
        out.push({ slideIndex, sourceId: node.sourceId, ids: nodeIds(node) })
  })
  return out
}

type ChartReader = (slideIndex: number, sourceId: string) => Promise<{ title: string } | null>

/**
 * The tables of a deck the way the model reads them, so a value can be found by
 * its row and column. A line with withheld content is left out, and so is a
 * table whose first line has some; `skip` holds groups whose text backs nothing.
 */
function deckTables(
  slides: readonly RenderSlide[],
  skip: ReadonlySet<string> = new Set(),
): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (nodes: readonly RenderNode[]) => {
    for (const node of nodes) {
      if (nodeIds(node).some((id) => skip.has(id))) continue
      if (node.type === 'group') walk(node.children)
      if (node.type !== 'table') continue
      const rows: string[][] = []
      for (const cell of node.cells)
        (rows[cell.row] ??= [])[cell.col] = paragraphsOf(cell.text?.lines ?? [])
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
      const lines = Array.from(rows, (row) =>
        Array.from(row ?? [], (text) => text ?? '').join('\t'),
      )
      if (lines[0]?.includes(WITHHELD_MARK) !== false) continue
      const text = lines.filter((line) => !line.includes(WITHHELD_MARK)).join('\n')
      for (const id of nodeIds(node)) out.set(id, text)
    }
  }
  for (const slide of slides) walk(slide.nodes)
  return out
}

/**
 * Reads the deck the conversation starts on: its pieces, the groups that
 * show an example notice, its tables, and the charts whose title shows the notice.
 */
export async function captureDeckStart(
  slides: readonly RenderSlide[],
  readChart?: ChartReader,
): Promise<DeckStart> {
  const sampleGroups = sampleNoticeGroups(slides)
  const skip = new Set(sampleGroups.flatMap((group) => group.ids))
  const sampleCharts = new Set<string>()
  if (readChart) {
    for (const chart of deckCharts(slides)) {
      const data = await readChart(chart.slideIndex, chart.sourceId).catch(() => null)
      if (hasInfographicSampleNotice(data?.title ?? ''))
        for (const id of chart.ids) sampleCharts.add(id)
    }
  }
  return {
    pieces: deckPieces(slides, skip),
    sampleGroups,
    sampleCharts,
    tables: deckTables(slides, skip),
  }
}

/**
 * The deck as evidence now: the passages of the starting deck that the deck
 * still holds in the same order, each split at withheld marks so no quote
 * reaches across one. Nothing when the two decks are too far apart to align.
 */
export function deckInfographicSources(
  start: DeckStart | null,
  slides: readonly RenderSlide[],
): InfographicSourceText[] {
  const startPieces =
    start?.pieces ??
    deckPieces(slides, new Set(sampleNoticeGroups(slides).flatMap((group) => group.ids)))
  const passages = survivingEvidence(startPieces, deckPieces(slides))
  if (!passages) return []
  // a table that stands as it did then, whole: its values are found by row and column
  const now = deckTables(slides, new Set(sampleNoticeGroups(slides).flatMap((group) => group.ids)))
  const tables = new Set(
    [...(start?.tables ?? now)]
      .filter(([id, text]) => now.get(id) === text)
      .map(([, text]) => text),
  )
  return passages
    .flatMap((passage) => passage.split(WITHHELD_MARK))
    .filter((text) => text.trim() !== '')
    .map((text) => ({ name: '', text: text.replace(/\s+/g, ' ').trim() }))
    .concat([...tables].map((text) => ({ name: '', text })))
}
