/**
 * The look an emptied paragraph goes on with.
 *
 * Hangul writes on in the look the paragraph ended in when all of its text is taken out, and the
 * engine keeps that look too, at the place of the paragraph's end. But where something without a
 * letter of its own stands before the text (the section and column settings in the first paragraph
 * of every document) the engine reads an empty paragraph's look from its very start: the font and
 * size of the first line went back to the document's default once it was erased (issue 1367).
 *
 * An empty paragraph's look can be set, so these set it to the one the text ended in.
 */

/** The paragraph a position stands in, by the bridge's calls for the body or for a cell. */
function paragraphAt(wasm, pos) {
  const { sectionIndex: sec, parentParaIndex: host } = pos
  if (host === undefined) {
    const para = pos.paragraphIndex
    return {
      length: (atCaret) => wasm.getParagraphLength(sec, para, atCaret),
      look: (offset) => wasm.getCharPropertiesAt(sec, para, offset).charShapeId,
      setLook: (to, id) => wasm.setCharShapeId(sec, para, 0, to, id),
    }
  }
  const { controlIndex, cellIndex, cellParaIndex } = pos
  const path = JSON.stringify(
    pos.cellPath?.length ? pos.cellPath : [{ controlIndex, cellIndex, cellParaIndex }],
  )
  return {
    length: (atCaret) => wasm.getCellParagraphLengthByPath(sec, host, path, atCaret),
    look: (offset) => wasm.getCellCharPropertiesAtByPath(sec, host, path, offset).charShapeId,
    setLook: (to, id) => wasm.setCharShapeIdInCellByPath(sec, host, path, 0, to, id),
  }
}

/**
 * What `read` finds, or null where the engine does not tell: a look that cannot be read must not
 * stop the typing or the deletion it is read for.
 */
function lookOrNull(read) {
  try {
    return read() ?? null
  } catch {
    return null
  }
}

/**
 * The look to keep when `count` letters from `pos` are about to go: the one the paragraph ends in
 * if they are all it holds, or null. A paragraph with a table or a picture in its line is left alone.
 */
export function lookBeforeEmptying(wasm, pos, count) {
  if (pos.charOffset !== 0 || !(count > 0)) return null
  return lookOrNull(() => {
    const paragraph = paragraphAt(wasm, pos)
    if (paragraph.length(false) !== count || paragraph.length(true) !== count) return null
    return paragraph.look(count)
  })
}

/**
 * Gives the paragraph at `pos` the look lookBeforeEmptying found, now that its text is gone or
 * replaced. Tells whether it had another one.
 */
export function keepLook(wasm, pos, look) {
  if (look === null) return false
  const paragraph = paragraphAt(wasm, pos)
  if (paragraph.look(0) === look) return false
  paragraph.setLook(paragraph.length(false), look)
  return true
}

/**
 * Runs an edit that takes out everything from `start` to `end`, or joins the two paragraphs. When
 * that leaves an empty paragraph, it is the last one as it was, so it ends in that one's look.
 */
export function keepingLastLook(wasm, start, end, edit) {
  if (start.charOffset !== 0) return edit()
  const look = lookOrNull(() => {
    const last = paragraphAt(wasm, end)
    return last.look(last.length(false))
  })
  const result = edit()
  if (look !== null && paragraphAt(wasm, start).length(true) === 0) keepLook(wasm, start, look)
  return result
}
