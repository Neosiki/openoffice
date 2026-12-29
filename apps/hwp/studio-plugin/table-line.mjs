/**
 * The lines of a paragraph a table treated as a character stands in with text or another table. The
 * engine takes the line of a table along when that gets taller (rhwp patch 0112), but breaks no line
 * anew when it gets wider or narrower. Hangul does: a table that has no more room beside the rest
 * goes to the next line, and one that fits again comes up beside it.
 */
import { INNER_TABLE, tablePropsAt } from './table-read.mjs'
import { NEAR } from './table-structure.mjs'

/** How wide the table is: the cells of its first row, which come first. */
function widthOf(wasm, { sec, ppi, ci }) {
  const { cellCount } = wasm.getTableDimensions(sec, ppi, ci)
  let width = 0
  for (let i = 0; i < cellCount && wasm.getCellInfo(sec, ppi, ci, i).row === 0; i += 1) {
    width += wasm.getCellProperties(sec, ppi, ci, i).width
  }
  return width
}

/** The paragraph the table stands in, of the body or of a cell: its first line, its length. */
function hostOf(wasm, { sec, ppi }) {
  const { path } = wasm[INNER_TABLE] ?? {}
  if (path?.length > 1) {
    const cell = JSON.stringify(path.slice(0, -1))
    return {
      line: wasm.getLineInfoInCellByPath(sec, ppi, cell, 0),
      length: wasm.getCellParagraphLengthByPath(sec, ppi, cell),
      wrap: () => wasm.insertTextInCellByPath(sec, ppi, cell, 0, ''),
    }
  }
  return {
    line: wasm.getLineInfo(sec, ppi, 0),
    length: wasm.getParagraphLength(sec, ppi),
    // writing nothing is an edit like typing
    wrap: () => wasm.insertText(sec, ppi, 0, ''),
  }
}

/**
 * Runs an edit of a table, and breaks the lines of its paragraph anew where the table came out wider
 * or narrower beside something. Hands on what `edit` says; nothing when nothing changed after all.
 * Not in a batch.
 */
export function keepInLine(wasm, at, edit) {
  if (!tablePropsAt(wasm, at)?.treatAsChar) return edit()
  const before = widthOf(wasm, at)
  const result = edit()
  // of a table that is gone there is nothing to ask
  if (!result || !tablePropsAt(wasm, at)?.treatAsChar) return result
  if (Math.abs(widthOf(wasm, at) - before) < NEAR) return result
  const { line, length, wrap } = hostOf(wasm, at)
  const isAlone = line.lineCount === 1 && line.charEnd <= 1 && length === 0
  if (!isAlone) wrap()
  return result
}
