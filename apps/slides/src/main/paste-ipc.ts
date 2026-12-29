/** Paste from other programs: what they copied as HTML, and the objects it becomes on a slide. */
import { clipboard, ipcMain } from 'electron'
import { MAX_INSERT_TABLE_DIM } from '@genoffice/pptx-engine'
import { matchesElementRef } from '@genoffice/pptx-engine/identity'
import type { TxnRequest, TxnResult } from '@genoffice/pptx-ops'
import type { PasteContentOp, PasteTable } from '../shared/ipc'
import { lastingRefs, refitBoxes } from './refit-boxes'
import { rebuildSlide, sessions, type Session } from './session-state'

type Txn = (session: Session, req: TxnRequest) => TxnResult | null

const EMU_PER_PT = 12700
const EMU_PER_PX = 9525
/** More than this is read as plain text: a page that size is not laid out on a slide */
const MAX_HTML = 5_000_000
/** What PowerPoint gives a table that does not say: nine tenths of its first slide size, and a line of 18pt */
const TABLE_WIDTH_PT = 648
const ROW_PT = 28.8
/** Between objects of one paste, which PowerPoint leaves on top of each other */
const GAP_PT = 14.4

/**
 * The copied HTML with the style sheet its cells are named in. `readHTML` hands over the
 * fragment alone, and a spreadsheet says its colours and lines in the sheet outside it.
 */
export function clipboardHtml(): string | null {
  try {
    const whole =
      process.platform === 'win32' ? clipboard.readBuffer('HTML Format').toString('utf8') : ''
    const html = whole.trim() ? whole : clipboard.readHTML()
    return html.trim() && html.length <= MAX_HTML ? html : null
  } catch {
    return null
  }
}

/** Columns in EMU: those that say keep it, the others share what is left; no wider than the slide */
function columnWidths({ colWidthsPt }: PasteTable, slideCx: number): number[] {
  const usual = Math.min(TABLE_WIDTH_PT * EMU_PER_PT, slideCx * 0.9)
  const said = colWidthsPt.map((w) => (w ? w * EMU_PER_PT : null))
  const known = said.reduce<number>((sum, w) => sum + (w ?? 0), 0)
  const open = said.filter((w) => w === null).length
  const share = open ? Math.max((usual - known) / open, usual / said.length / 2) : 0
  const widths = said.map((w) => w ?? share)
  const total = widths.reduce((sum, w) => sum + w, 0)
  const k = total > slideCx ? slideCx / total : 1
  return widths.map((w) => Math.round(w * k))
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

export function registerPasteIpc(sessionTxn: Txn, sameStep: Txn): void {
  ipcMain.handle('slides:paste-content', (e, op: PasteContentOp) => {
    const session = sessions.get(e.sender.id)
    if (!session?.opened.deck.slides[op.slideIndex]) return null
    const { cx, cy } = session.opened.deck.size
    const target = { slide: op.slideIndex }
    const middle = (w: number, h: number) => ({
      x: Math.round((cx - w) / 2),
      y: Math.max(0, Math.round((cy - h) / 2)),
      cx: Math.round(w),
      cy: Math.round(h),
    })
    const tables = op.tables
      .filter((t) => t.cells.length && t.colWidthsPt.length)
      .map((t) => {
        const cells = t.cells.slice(0, MAX_INSERT_TABLE_DIM)
        const cols = Math.min(t.colWidthsPt.length, MAX_INSERT_TABLE_DIM)
        const colWidthsEmu = columnWidths({ ...t, colWidthsPt: t.colWidthsPt.slice(0, cols) }, cx)
        const rowHeightsEmu = cells.map((_, r) =>
          Math.round((t.rowHeightsPt[r] ?? ROW_PT) * EMU_PER_PT),
        )
        return {
          op: 'addTable',
          target,
          rows: cells.length,
          cols,
          offset: middle(sum(colWidthsEmu), sum(rowHeightsEmu)),
          colWidthsEmu,
          rowHeightsEmu,
          cells: cells.map((row) => row.slice(0, cols)),
        }
      })
    const box = op.paragraphs.length
      ? [
          {
            op: 'addElement',
            target,
            kind: 'textbox',
            // half the slide wide, as PowerPoint makes it
            offset: middle(cx / 2, ROW_PT * EMU_PER_PT),
            bodyPr: { wrap: 'square', autoFit: 'resize' },
          },
        ]
      : []
    if (!tables.length && !box.length) return null
    const r = sessionTxn(session, { ops: [...tables, ...box] })
    if (!r) return null
    // every table reads the slide anew, which renames what is on it: the new objects are the last ones
    const placed = () =>
      (session.opened.deck.slides[op.slideIndex]?.elements ?? []).slice(
        -(tables.length + box.length),
      )
    let slide = rebuildSlide(session, op.slideIndex)
    // links and lists make the slide be read anew: the objects go by names that outlive that
    const names = lastingRefs(
      session.opened.deck.slides[op.slideIndex],
      placed().map((el) => el.id),
    )
    const text = box.length ? names.at(-1) : undefined
    if (text) {
      // the box closes on its text
      const at = { ...target, el: text }
      sameStep(session, { ops: [{ op: 'setText', target: at, paragraphs: op.paragraphs }] })
      slide = refitBoxes(session, op.slideIndex, [text], rebuildSlide(session, op.slideIndex))
    }
    if (text || names.length > 1) {
      // one under the other in the middle of the slide, the text before its tables
      const order = text ? [text, ...names.slice(0, -1)] : names
      const sizes = order.map((name) => {
        const el = placed().find((x) => matchesElementRef(x, name))
        const node = slide?.nodes.find((n) => n.sourceId === el?.id)
        const { cx: w = 0, cy: h = 0 } = el?.transform.offset ?? {}
        // a row grows with its text, and the slide as drawn knows by how much
        const drawn = node && slide ? Math.round((node.box.h / slide.scale) * EMU_PER_PX) : 0
        return { w, h, room: Math.max(h, drawn) }
      })
      const gap = GAP_PT * EMU_PER_PT
      let y = middle(0, sum(sizes.map((s) => s.room)) + gap * (order.length - 1)).y
      const ops = order.map((el, i) => {
        const { w, h, room } = sizes[i]!
        // what does not fit under the others still shows
        const at = { ...middle(w, h), y: Math.min(y, Math.max(0, cy - room)) }
        y += room + gap
        return { op: 'setTransform', target: { ...target, el }, box: at }
      })
      sameStep(session, { ops })
      slide = rebuildSlide(session, op.slideIndex)
    }
    return slide ? { slide, sourceIds: placed().map((el) => el.id) } : null
  })
}
