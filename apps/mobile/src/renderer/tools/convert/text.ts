/**
 * PDF pages → plain text, as the text without the pages reads it: whole
 * paragraphs, lists with their bullets and numbers, tables a row to a line,
 * footnotes after the page they stand on. A page that way of reading cannot
 * take (`flow/engine`) keeps the text PDFium has of it, line by line.
 */
import type { PdfiumModule } from '../../../../../../packages/pdf2docx/src/extract/pdfium'
import type { FlowBlock, FlowPage, FlowTable, FlowText } from '../../editors/pdf/flow'
import { FlowDocument } from '../../editors/pdf/flow/engine/document'

const RAISED: Record<string, string> = Object.fromEntries(
  [...'0123456789'].map((digit, i) => [digit, '⁰¹²³⁴⁵⁶⁷⁸⁹'[i]!]),
)
/** "1" as "¹": beside the sentence, not in it */
const raised = (marker: string) => marker.replace(/\d/g, (digit) => RAISED[digit]!)

/** The words with the numbers of footnotes in their places */
function wordsOf({ text, notes = [] }: FlowText): string {
  let out = ''
  let from = 0
  for (const { at, marker } of [...notes].sort((a, b) => a.at - b.at)) {
    out += text.slice(from, at) + raised(marker)
    from = at
  }
  return out + text.slice(from)
}

function rowsOf({ rows, colCount }: FlowTable): string[] {
  return rows.map((row) => {
    const cells = new Array<string>(colCount).fill('')
    // a tab or a line end inside a cell would begin another one
    for (const cell of row) cells[cell.col] = wordsOf(cell).replace(/\s+/g, ' ').trim()
    return cells.join('\t')
  })
}

function linesOf(block: FlowBlock): string[] {
  const caption =
    (block.kind === 'table' || block.kind === 'image') && block.caption
      ? [wordsOf(block.caption)]
      : []
  switch (block.kind) {
    case 'image':
      return caption
    case 'table':
      return [...caption, ...rowsOf(block)]
    case 'listItem':
      return [`${'  '.repeat(block.level)}${block.marker} ${wordsOf(block)}`]
    case 'paragraph':
      return [`${block.marker ? `${raised(block.marker)} ` : ''}${wordsOf(block)}`]
    default:
      return [wordsOf(block)]
  }
}

/** One page: a line for each paragraph, the footnotes last */
export function pageAsText({ blocks }: Pick<FlowPage, 'blocks'>): string {
  const isNote = (block: FlowBlock) => block.kind === 'paragraph' && block.role === 'note'
  return [...blocks.filter((b) => !isNote(b)), ...blocks.filter(isNote)].flatMap(linesOf).join('\n')
}

export interface PageText {
  page: number
  /** Empty for a page that has none. */
  text: string
}

/**
 * `pages`: 1-based, all in the document. `plain` gives PDFium's own text of the pages that
 * cannot be read this way.
 */
export async function pagesAsText(
  m: PdfiumModule,
  pdf: Uint8Array,
  pages: readonly number[],
  password: string | null,
  plain: (pages: number[]) => Promise<readonly PageText[]>,
  onProgress?: (done: number, total: number) => void,
): Promise<PageText[]> {
  const texts = new Map<number, string>()
  const flow = FlowDocument.open(m, pdf, password ?? undefined)
  try {
    pages.forEach((page, i) => {
      const read = flow.page(page - 1)
      if (read.status === 'text') texts.set(page, pageAsText(read))
      onProgress?.(i + 1, pages.length)
    })
  } finally {
    flow.close()
  }
  const others = pages.filter((page) => !texts.get(page)?.trim())
  if (others.length > 0) for (const { page, text } of await plain(others)) texts.set(page, text)
  return pages.map((page) => ({ page, text: texts.get(page) ?? '' }))
}
