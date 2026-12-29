/**
 * The text of a PDF page as it reads (spec "글만 보기", "읽어 주기"): blocks in
 * reading order, each line with its place on the page. Plain data: the engine
 * worker makes it and hands it to the screen.
 *
 * Places are PDF user space of the page as stored, the space saved annotations
 * use: y up, before /Rotate, the page box's own origin.
 */

/** [x1, y1, x2, y2], x1 <= x2 and y1 <= y2 */
export type FlowBox = [number, number, number, number]

/** One printed line of a text: `text.slice(start, end)` */
export interface FlowLine {
  start: number
  end: number
  /** The band the line's letters take up */
  box: FlowBox
  /** The user-space axis the line runs along: 'y' on a page stored turned a quarter */
  axis: 'x' | 'y'
  /**
   * Where each UTF-16 unit of the line begins along `axis`, and after them where the last one
   * ends: `end - start + 1` numbers, falling when the line runs towards smaller ones. Absent when
   * the letters could not be placed one by one (mixed directions, turned text): the line is then
   * marked as a whole.
   */
  stops?: number[]
}

/** Letters set apart in a text */
export interface FlowMark {
  start: number
  end: number
  bold?: true
  italic?: true
}

export interface FlowText {
  /** Lines joined as they read; '\n' where the author broke the line or a cell starts a paragraph */
  text: string
  lines: FlowLine[]
  marks?: FlowMark[]
  /** Footnote numbers taken out of the text, by the offset they stood at */
  notes?: { at: number; marker: string }[]
  dir?: 'rtl'
}

export interface FlowHeading extends FlowText {
  kind: 'heading'
  level: 1 | 2 | 3 | 4 | 5 | 6
}

export interface FlowParagraph extends FlowText {
  kind: 'paragraph'
  /** 'note': a footnote, after the page's body. 'toc': a line of a printed table of contents */
  role?: 'note' | 'toc'
  /** note: its number as printed */
  marker?: string
}

export interface FlowListItem extends FlowText {
  kind: 'listItem'
  /** as printed ("•", "3."), not part of `text` */
  marker: string
  ordered: boolean
  /** 0-based */
  level: number
}

export interface FlowCell extends FlowText {
  /** 0-based grid column the cell starts in */
  col: number
  colSpan: number
  rowSpan: number
  box: FlowBox
}

export interface FlowTable {
  kind: 'table'
  box: FlowBox
  colCount: number
  /** the cells that start in each row; places a merged cell covers have none */
  rows: FlowCell[][]
  caption?: FlowText
}

/** A picture or a drawing. It carries no pixels: the screen draws `box` from the page itself */
export interface FlowImage {
  kind: 'image'
  box: FlowBox
  caption?: FlowText
}

export type FlowTextBlock = FlowHeading | FlowParagraph | FlowListItem
export type FlowBlock = FlowTextBlock | FlowTable | FlowImage

/**
 * text: `blocks` hold the page. scanned: a picture of a page, no text to read.
 * degraded: the text cannot be trusted (`reason`); blocks are empty, or there
 * but in doubtful order when only the layout was unclear ('low-confidence').
 * empty: nothing on the page.
 */
export type FlowStatus = 'text' | 'scanned' | 'degraded' | 'empty'

export interface FlowPage {
  /** 0-based, in the order of the stored file */
  pageIndex: number
  status: FlowStatus
  /** degraded: pdf2docx's name for what is wrong ('bad-tounicode', 'vertical-text', …) */
  reason?: string
  /** The language the page's letters suggest ('ko', 'en', 'ja', …); absent when there are too few */
  lang?: string
  blocks: FlowBlock[]
}
