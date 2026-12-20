/**
 * A press on a table that stands in a header or a footer.
 *
 * The engine's `hitTest` answers such a press with the table's place inside the header (its
 * paragraph and control numbers there) as if it were a place in the body. The body has no table
 * there, so the first typed letter failed and the studio locked the document; or the body does
 * have one, and the letters went into that table instead. It also answers a press on an empty
 * part of the page with the nearest text, which under a short body is the footer's table.
 *
 * The engine does know the right address: a cell path whose first step is the header or footer
 * control (`hitTestInHeaderFooterTarget`), and its by-path calls read and write through it, the
 * way they reach a table inside a table. So a press on the table gets that address, and a press
 * on empty paper gets the nearest place in the body.
 */

/** Module specifier the studio-header-footer-cells patch imports; build-studio.mjs aliases it. */
export const HEADER_FOOTER_CELLS_MODULE = '@ieum/header-footer-cells'

/** A caret may stand this far outside the cell it belongs to, page px. */
const CARET_SLACK = 2
/** Paragraph numbers from here up are the engine's marks for header and footer paragraphs. */
const MARKER_PARA = 0xffffff00

function holds(box, x, y, slack = 0) {
  return (
    x >= box.x - slack &&
    x <= box.x + box.w + slack &&
    y >= box.y - slack &&
    y <= box.y + box.h + slack
  )
}

/** The header or footer object the hit's caret stands in, or null when it stands in the body. */
function headerFooterOwner(controls, hit) {
  const { x, y } = hit.cursorRect
  const around = controls.filter((control) => holds(control, x, y, CARET_SLACK))
  // by where things are drawn, not by asking the engine for the address's caret: for an empty
  // body cell it answers with the caret of a footer cell that has the same numbers
  const inBody = around.some(
    (control) =>
      !control.headerFooter &&
      control.secIdx === hit.sectionIndex &&
      control.paraIdx === hit.parentParaIndex &&
      control.controlIdx === hit.controlIndex,
  )
  return inBody ? null : (around.find((control) => control.headerFooter) ?? null)
}

/** The pressed cell under the address that leads through the header or footer, or null. */
function cellThroughHeaderFooter(doc, page, x, y, owner) {
  const isHeader = owner.headerFooter.kind === 'header'
  const target = JSON.parse(doc.getHeaderFooterEditTarget(page, isHeader))
  const hit = JSON.parse(
    doc.hitTestInHeaderFooterTarget(page, target.sectionIndex, isHeader, target.applyTo, x, y),
  )
  if (!hit.hit || !hit.cellPath?.length) return null
  const [first] = hit.cellPath
  return {
    sectionIndex: hit.sectionIndex,
    paragraphIndex: hit.paraIndex,
    charOffset: hit.charOffset,
    parentParaIndex: hit.parentParaIndex,
    controlIndex: first.controlIndex,
    cellIndex: first.cellIndex,
    cellParaIndex: first.cellParaIndex,
    cellPath: hit.cellPath,
    cursorRect: hit.cursorRect,
  }
}

/** The place in the body text nearest the point, or null on a page whose body shows no text. */
function nearestInBody(doc, page, x, y, controls) {
  const headerFooter = controls.filter((control) => control.headerFooter)
  const gap = (from, size, at) => Math.max(from - at, at - (from + size), 0)
  let nearest = null
  for (const run of JSON.parse(doc.getPageTextLayout(page)).runs) {
    const at = { x: run.x + run.w / 2, y: run.y + run.h / 2 }
    // the header's own paragraphs carry marker numbers, not body paragraphs
    if (run.paraIdx >= MARKER_PARA || headerFooter.some((box) => holds(box, at.x, at.y))) continue
    const down = gap(run.y, run.h, y)
    const across = gap(run.x, run.w, x)
    if (!nearest || down < nearest.down || (down === nearest.down && across < nearest.across)) {
      nearest = { down, across, at }
    }
  }
  if (!nearest) return null
  // on the line's own height the pressed column counts again, as on a press on the line itself
  for (const column of [x, nearest.at.x]) {
    const hit = JSON.parse(doc.hitTest(page, column, nearest.at.y))
    if (hit.paragraphIndex >= MARKER_PARA) continue
    if (!hit.cellPath?.length || !headerFooterOwner(controls, hit)) return hit
  }
  return null
}

/** The engine's answer to a press, with an address that can be edited. */
export function bodyOrHeaderFooterHit(doc, page, x, y, hit) {
  if (!hit.cellPath?.length || !hit.cursorRect) return hit
  // most documents have no header or footer at all: nothing to sort out, nothing to pay for
  if (JSON.parse(doc.getHeaderFooterList(hit.sectionIndex, true, 0)).items.length === 0) return hit
  const { controls } = JSON.parse(doc.getPageControlLayout(page))
  const owner = headerFooterOwner(controls, hit)
  if (!owner) return hit
  const found =
    (holds(owner, x, y) && cellThroughHeaderFooter(doc, page, x, y, owner)) ||
    nearestInBody(doc, page, x, y, controls)
  // callers take a throw as "no text here" and leave the caret where it is
  if (!found) throw new Error('no editable text at this point')
  return found
}

/**
 * Whether the point is on a table cell of the header or footer `target` names (the studio's
 * `hitTestHeaderFooter` answer). Such a press edits the cell; the header's own editing mode
 * reaches only the paragraphs beside the table, so it would put the letters there.
 */
export function pressesHeaderFooterCell(wasm, page, x, y, target) {
  const { sectionIndex, isHeader, applyTo } = target
  if (!target.hit || sectionIndex === undefined || isHeader === undefined) return false
  if (applyTo === undefined) return false
  const hit = wasm.hitTestInHeaderFooterTarget(page, sectionIndex, isHeader, applyTo, x, y)
  return Boolean(hit.hit && hit.cellPath?.length)
}

/**
 * Whether a cell path starts at a header or footer control of the body paragraph `ppi`, as the
 * addresses above do. The engine's text calls follow such a path; its table calls do not.
 */
export function leadsThroughHeaderFooter(wasm, { sec, ppi, cellPath }) {
  if ((cellPath?.length ?? 0) < 2 || ppi === undefined) return false
  const first = cellPath[0].controlIndex
  const items = wasm?.getHeaderFooterList?.(sec, true, 0)?.items ?? []
  return items.some((item) => {
    if (item.sectionIdx !== sec) return false
    const at = JSON.parse(wasm.getHeaderFooter(sec, item.isHeader, item.applyTo))
    return at.exists && at.paraIndex === ppi && at.controlIndex === first
  })
}

/**
 * The links a deletion in a paragraph has to look out for. The engine's link reader follows
 * tables and text boxes but not a header or footer, and its refusal failed the first Backspace
 * in such a cell. There the fields the deletion touches stand in for the links: either way the
 * caller keeps the whole paragraph for undo instead of only the letters.
 */
export function linksForDeletion(wasm, target, position, count) {
  const { sectionIndex: sec, parentParaIndex: ppi, cellPath } = position
  if (!leadsThroughHeaderFooter(wasm, { sec, ppi, cellPath })) {
    return wasm.getHyperlinkContext(target)
  }
  const links = []
  for (let at = position.charOffset; at <= position.charOffset + count; at += 1) {
    const field = wasm.getFieldInfoAt({ ...position, charOffset: at })
    if (field.inField) links.push({ start: field.startCharIdx, end: field.endCharIdx })
  }
  return { links }
}
