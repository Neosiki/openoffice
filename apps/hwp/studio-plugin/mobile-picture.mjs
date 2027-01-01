/**
 * A picture put in at the caret of the page view on a phone. The studio's own command waits for a
 * place on the page to be pressed or dragged over after the picture is picked; on a phone the
 * picture goes into the text where the caret is, as a pasted one does on the PC.
 */
import { ieumPasteHtmlInCell, ieumPictureHtml } from './clipboard-html.mjs'
import { fittingWidths } from './table-create.mjs'
import { HWPUNIT_PER_PX } from './table-sizes.mjs'

/** Most of the text's height a picture takes, so that a tall photo does not fill a page. */
const MOST_OF_HEIGHT = 0.5

/** The height the text has on a page of the section (HWPUNIT). */
function textHeight(wasm, sec) {
  const page = wasm.getPageDef(sec)
  const { landscape, width, height } = page
  return (
    (landscape ? width : height) -
    page.marginTop -
    page.marginBottom -
    (page.marginHeader ?? 0) -
    (page.marginFooter ?? 0)
  )
}

/** The picture at its own size, or as large as fits where the caret is (HWPUNIT). */
export function fittingSize(wasm, pos, rect, widthPx, heightPx) {
  const width = widthPx * HWPUNIT_PER_PX
  const height = heightPx * HWPUNIT_PER_PX
  const room = fittingWidths(wasm, pos, rect)?.paragraph ?? width
  const scale = Math.min(
    1,
    room / width,
    (textHeight(wasm, pos.sectionIndex) * MOST_OF_HEIGHT) / height,
  )
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

/** Pastes `html` at `pos`, in the body or a cell; where the caret goes, or null when refused. */
function pasteAt(wasm, pos, html) {
  const { sectionIndex: sec, paragraphIndex, charOffset, parentParaIndex: ppi } = pos
  if (ppi === undefined) {
    const done = JSON.parse(wasm.pasteHtml(sec, paragraphIndex, charOffset, html))
    if (!done.ok) return null
    const para = done.paraIdx ?? paragraphIndex
    // at the end of the text the engine answers with the place before the picture
    const isLast = wasm.getParagraphLength(sec, para) === 0
    return {
      sectionIndex: sec,
      paragraphIndex: para,
      charOffset: isLast ? wasm.getLogicalLength(sec, para) : (done.charOffset ?? charOffset),
    }
  }
  const path = pos.cellPath?.length
    ? pos.cellPath
    : [
        {
          controlIndex: pos.controlIndex,
          cellIndex: pos.cellIndex,
          cellParaIndex: pos.cellParaIndex,
        },
      ]
  const done = JSON.parse(
    ieumPasteHtmlInCell(wasm, pos, html, (part) =>
      wasm.pasteHtmlInCellByPath(sec, ppi, JSON.stringify(path), charOffset, part),
    ),
  )
  if (!done.ok) return null
  const cellParaIndex = done.cellParaIdx ?? path[path.length - 1].cellParaIndex
  const cellPath = path.map((step, i) =>
    i === path.length - 1 ? { ...step, cellParaIndex } : step,
  )
  // the engine answers with the place before the picture, which takes one place in the text
  const end = wasm.getCellParagraphLengthByPath(sec, ppi, JSON.stringify(cellPath), true)
  return {
    ...pos,
    charOffset: Math.min((done.charOffset ?? charOffset) + 1, end),
    cellParaIndex: cellPath[0].cellParaIndex,
    cellPath,
  }
}

/**
 * Puts the picture of `request` ({ bytes, extension, widthPx, heightPx }) in at the caret, in place
 * of a selection, as one undo step. `ok` is false where no picture can go: a form, a header, a
 * footer, a note, or a kind of picture the document does not take.
 */
export function insertMobilePicture(services, request) {
  const ih = services?.getInputHandler?.()
  const cursor = ih?.cursor
  const { bytes, extension, widthPx, heightPx } = request ?? {}
  if (!cursor || !(bytes?.length > 0) || !(widthPx > 0) || !(heightPx > 0)) return { ok: false }
  if (ih.isFormMode?.() || cursor.isInHeaderFooter?.() || cursor.isInFootnote?.()) {
    return { ok: false }
  }
  if (cursor.isInCellSelectionMode?.()) ih.exitCellSelectionMode?.()
  // as a paste does
  if (cursor.isInPictureObjectSelection?.()) {
    cursor.moveOutOfSelectedPicture()
    ih.pictureObjectRenderer?.clear()
    ih.eventBus?.emit('picture-object-selection-changed', false)
  }
  if (cursor.isInTableObjectSelection?.()) {
    cursor.moveOutOfSelectedTable()
    ih.eventBus?.emit('table-object-selection-changed', false)
  }
  let ok = false
  try {
    ih.executeOperation({
      kind: 'snapshot',
      operationType: 'insertPicture',
      operation(wasm) {
        const before = wasm.saveSnapshot()
        try {
          if (cursor.hasSelection?.()) ih.deleteSelection({ deferRecord: true })
          const pos = cursor.getPosition()
          const size = fittingSize(wasm, pos, cursor.getRect?.(), widthPx, heightPx)
          const html = ieumPictureHtml(bytes, extension, size.width, size.height)
          const caret = html && pasteAt(wasm, pos, html)
          ok = Boolean(caret)
          if (!caret) wasm.restoreSnapshot(before)
          return caret || null
        } catch (error) {
          wasm.restoreSnapshot(before)
          throw error
        } finally {
          wasm.discardSnapshot(before)
        }
      },
    })
  } catch (error) {
    console.warn('[picture] not put in:', error)
    return { ok: false }
  }
  ih.focus?.()
  return { ok }
}
