/**
 * Copied cells for another tab of the editor.
 *
 * The engine's clipboard belongs to one document, so a paste into this document takes the cells
 * whole, and a paste into another one had only the HTML, which leaves out the space around
 * paragraphs, the width of letters, equations and notes. The copy therefore carries its cells as a
 * small HWP document too, with nothing else of the document they come from
 * (`exportClipboardDocument`), in a comment of its HTML, which other programs pass over.
 */

const COMMENT = /<!--ieum-cells:([A-Za-z0-9+/=]+)-->/

/** Cells with more in them (large pictures) go as HTML alone. */
const MOST_BYTES = 3 * 1024 * 1024

/** The paragraph of the small document that holds the table; the first one belongs to its section. */
const TABLE_AT = 1

/** `String.fromCharCode` takes only so many arguments at once. */
const PIECE = 0x8000

function toBase64(bytes) {
  let text = ''
  for (let i = 0; i < bytes.length; i += PIECE) {
    text += String.fromCharCode(...bytes.subarray(i, i + PIECE))
  }
  return btoa(text)
}

/**
 * The HTML of copied cells with the cells themselves, as the engine's clipboard of `doc` holds
 * them. The HTML alone when the engine cannot carry them (a form control in a cell) or they are
 * too large.
 */
export function withCells(doc, html) {
  try {
    const bytes = doc.exportClipboardDocument()
    return bytes.length > MOST_BYTES ? html : `${html}<!--ieum-cells:${toBase64(bytes)}-->`
  } catch {
    return html
  }
}

/** The cells pasted HTML carries, for `layCells`, or null. */
export function cellsIn(html) {
  const text = COMMENT.exec(html)?.[1]
  if (!text) return null
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

/** Puts carried cells into the body of `doc`, as a table in a paragraph of its own before `para`. */
export function layCells(doc, sec, para, cells) {
  const source = new doc.constructor(cells)
  try {
    doc.importParagraphBlock(
      source,
      JSON.stringify({
        request: {
          sourceSection: 0,
          sourceStart: TABLE_AT,
          sourceEnd: TABLE_AT + 1,
          targetSection: sec,
          insertBefore: para,
          count: 1,
        },
      }),
    )
  } finally {
    source.free()
  }
}

/**
 * The same at the caret of a body paragraph, as the engine's `pasteControl` does it: an empty
 * paragraph becomes the table's, text is divided around it, and an empty paragraph follows.
 */
export function layCellsAt(doc, sec, para, offset, cells) {
  let at = para
  if (doc.getLogicalLength(sec, para) > 0) {
    if (offset > 0) {
      doc.splitParagraph(sec, para, offset)
      at += 1
    }
    doc.insertParagraph(sec, at)
  }
  layCells(doc, sec, at, cells)
  return { ok: true, paraIdx: at, controlIdx: 0 }
}
