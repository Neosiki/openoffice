/**
 * Which cell the caret is in, or the cell block from corner to corner, in the editor's status bar:
 * "셀: B3", "셀: A1:C4". Hangul shows it there, and a formula of a table is written with it.
 */
const ID = 'ieum-sb-cell'

/** A column's letters: A, B … Z, AA, AB … */
export function columnName(col) {
  let name = ''
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name
  }
  return name
}

/** The address of a cell by its row and column, counted from 0. */
export const cellAddress = (row, col) => `${columnName(col)}${row + 1}`

/** The address to show for the editor's caret or cell block; null outside a table. */
export function addressAt(ih) {
  const cursor = ih?.cursor
  const pos = ih?.getCursorPosition?.()
  if (!pos || pos.parentParaIndex === undefined) return null
  if (cursor?.isInHeaderFooter?.() || cursor?.isInFootnote?.()) return null
  const range = cursor?.isInCellSelectionMode?.() ? cursor.getSelectedCellRange?.() : null
  if (range) {
    const [from, to] = [
      cellAddress(range.startRow, range.startCol),
      cellAddress(range.endRow, range.endCol),
    ]
    return from === to ? from : `${from}:${to}`
  }
  // the text of a box is a cell of no table
  if (pos.isTextBox) return null
  try {
    const { row, col } =
      (pos.cellPath?.length ?? 0) > 1
        ? ih.wasm.getCellInfoByPath(
            pos.sectionIndex,
            pos.parentParaIndex,
            JSON.stringify(pos.cellPath),
          )
        : ih.wasm.getCellInfo(
            pos.sectionIndex,
            pos.parentParaIndex,
            pos.controlIndex,
            pos.cellIndex,
          )
    return cellAddress(row, col)
  } catch {
    return null
  }
}

/** The item with the line that parts it from the one before, both out of sight. */
function itemIn(page) {
  const bar = page.getElementById('status-bar')
  if (!bar) return null
  const divider = page.createElement('span')
  divider.className = 'stb-divider'
  divider.style.display = 'none'
  const item = page.createElement('span')
  item.id = ID
  item.className = 'stb-item'
  item.hidden = true
  const mode = page.getElementById('sb-mode')
  if (mode?.parentNode === bar) mode.after(divider, item)
  else bar.append(divider, item)
  return { item, divider }
}

/** Puts the item into the status bar and keeps it with the caret of `getInputHandler()`. */
export function installCellAddress(page, events, getInputHandler, locale) {
  const { item, divider } = itemIn(page) ?? {}
  if (!item) return
  const korean = locale === 'ko'
  item.title = korean ? '커서가 있는 셀의 주소' : 'The address of the cell the caret is in'
  let waiting = false
  const show = () => {
    waiting = false
    const address = addressAt(getInputHandler())
    item.hidden = address === null
    divider.style.display = address === null ? 'none' : ''
    const text = address === null ? '' : `${korean ? '셀' : 'Cell'}: ${address}`
    if (item.textContent !== text) item.textContent = text
  }
  // several of these come for one key; the page is drawn once
  const later = () => {
    if (waiting) return
    waiting = true
    globalThis.requestAnimationFrame(show)
  }
  for (const name of ['cursor-rect-updated', 'cell-selection-phase-changed', 'document-changed']) {
    events.on(name, later)
  }
}
