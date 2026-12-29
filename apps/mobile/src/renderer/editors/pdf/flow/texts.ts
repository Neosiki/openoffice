/**
 * The texts of a page in reading order, each with a name that lasts as long as the page: what the
 * search marks, what is read aloud and what the screen draws point at the same one by it.
 */
import type { FlowPage, FlowText } from './types'

export interface NamedText {
  /** `3` the block itself, `3.c` its caption, `3.0.2` a cell: row, then place in the row */
  readonly key: string
  readonly source: FlowText
  /** A footnote: shown, not read aloud */
  readonly note: boolean
}

export const blockKey = (block: number): string => `${block}`
export const captionKey = (block: number): string => `${block}.c`
export const cellKey = (block: number, row: number, at: number): string => `${block}.${row}.${at}`

export function flowTexts(page: FlowPage): NamedText[] {
  const out: NamedText[] = []
  const add = (key: string, source: FlowText, note = false) => out.push({ key, source, note })
  page.blocks.forEach((block, i) => {
    if (block.kind === 'table') {
      if (block.caption) add(captionKey(i), block.caption)
      block.rows.forEach((row, r) => row.forEach((cell, c) => add(cellKey(i, r, c), cell)))
    } else if (block.kind === 'image') {
      if (block.caption) add(captionKey(i), block.caption)
    } else add(blockKey(i), block, block.kind === 'paragraph' && block.role === 'note')
  })
  return out
}
