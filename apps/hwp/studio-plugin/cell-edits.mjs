/**
 * What the engine leaves undone when it pastes into a cell or takes something out of one.
 *
 * The layout goes by the heights the paragraphs of a cell are stored at, and these edits leave them.
 * What the engine's own clipboard brings lies where it did in the cell it comes from, so a table came
 * out lower than Hangul has it, and what is below deleted paragraphs stays down, with the empty room
 * above it, even in the file opened again.
 *
 * What comes as HTML is put in place. But a table treated as a character gets the heights it draws
 * at then for its cells' own, and the pages are divided as if it had not grown.
 */

import { tablePropsAt } from './table-read.mjs'

// the studio's delete commands take these from the same module (studio-emptied-look)
export { keepLook, keepingLastLook, lookBeforeEmptying } from './emptied-look.mjs'

/** Module specifier the studio-cell-edits patch imports; build-studio.mjs aliases it. */
export const CELL_EDITS_MODULE = '@ieum/cell-edits'

/**
 * Writes nothing into a paragraph of the cell at the end of a path. That is an edit like typing: the
 * engine takes note of the table before it, and puts the paragraph and those below in their places.
 */
function touch(wasm, sec, parentPara, path, cellParaIndex) {
  const at = JSON.stringify([...path.slice(0, -1), { ...path[path.length - 1], cellParaIndex }])
  wasm.doc.insertTextInCellByPath(sec, parentPara, at, 0, '')
}

/**
 * Pastes the engine's clipboard into a cell, into the paragraph at the end of a path. `paste` is the
 * engine's call, whose answer is handed on.
 */
export function pasteIntoCell(wasm, sec, parentPara, path, paste) {
  const { cellParaIndex: first } = path[path.length - 1]
  return wasm.runInBatch(() => {
    const answer = paste()
    const { ok, cellParaIdx: last } = JSON.parse(answer)
    const count = wasm.doc.getCellParagraphCountByPath(sec, parentPara, JSON.stringify(path))
    if (!ok || first === count - 1) return answer
    // It goes down to a paragraph that lies higher than the one before it, which it takes for the top
    // of the cell's next page. Each pasted one can lie so, and the first one below them.
    const until = Math.min(last > first ? last + 1 : first, count - 1)
    for (let para = first; para <= until; para += 1) touch(wasm, sec, parentPara, path, para)
    return answer
  })
}

/**
 * Pastes HTML into a cell. A table treated as a character is not while that goes on: the engine
 * would give every cell of it the height it draws at for its own, and the row would stay as tall
 * once what was pasted is gone again.
 */
export function pasteHtmlIntoCell(wasm, sec, parentPara, path, paste) {
  const ci = path[0].controlIndex
  const table = tablePropsAt(wasm, { sec, ppi: parentPara, ci })
  // a text box
  if (!table) return paste()
  const treat = (treatAsChar) => {
    if (table.treatAsChar) wasm.setTableProperties(sec, parentPara, ci, { treatAsChar })
  }
  return wasm.runInBatch(() => {
    treat(false)
    let answer
    try {
      answer = paste()
    } finally {
      treat(true)
    }
    noteHeight(wasm, sec, parentPara, path)
    return answer
  })
}

/**
 * Has the engine take note, in a batch, of what a table of the body grew by, as after typing: the
 * letters at the start of a paragraph in it (`path`) get the look they have. After a paste it goes by
 * the height it stores for the table otherwise: it draws the rows lower than what is in them, and
 * leaves the line the table stands in.
 */
function noteHeight(wasm, sec, ppi, path) {
  const { doc } = wasm
  const at = JSON.stringify(path)
  const { charShapeId } = JSON.parse(doc.getCellCharPropertiesAtByPath(sec, ppi, at, 0))
  doc.setCharShapeIdInCellByPath(sec, ppi, at, 0, 0, charShapeId)
}

/**
 * Takes something out of a cell from the paragraph at the end of a path on: `take` is the engine's
 * call, whose answer is handed on.
 */
export function takeFromCell(wasm, sec, parentPara, path, take) {
  return wasm.runInBatch(() => {
    const answer = take()
    touch(wasm, sec, parentPara, path, path[path.length - 1].cellParaIndex)
    return answer
  })
}

const asJson = (arg) => (arg !== null && typeof arg === 'object' ? JSON.stringify(arg) : arg)

/**
 * The engine's document as the studio's bridge hands it on, for edits that do not go through that:
 * objects go in as JSON, and answers in JSON come out read.
 */
export function directly(doc) {
  let isInBatch = false
  const runInBatch = (run) => {
    if (isInBatch) return run()
    doc.beginBatch()
    isInBatch = true
    try {
      return run()
    } finally {
      isInBatch = false
      doc.endBatch()
    }
  }
  return new Proxy(doc, {
    get(_, name) {
      if (name === 'doc') return doc
      if (name === 'isInBatch') return isInBatch
      if (name === 'runInBatch') return runInBatch
      const call = doc[name]
      if (typeof call !== 'function') return call
      return (...args) => {
        const answer = call.apply(doc, args.map(asJson))
        return typeof answer === 'string' && /^[[{]/.test(answer) ? JSON.parse(answer) : answer
      }
    },
  })
}
