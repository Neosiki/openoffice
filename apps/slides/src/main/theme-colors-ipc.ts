/** The colors of the deck's theme: the grid the pickers show, and another set of them (Design > Colors). */
import { ipcMain } from 'electron'
import { readThemeScheme, themePalette } from '@genoffice/pptx-engine'
import { runTxn, type TxnRequest, type TxnResult } from '@genoffice/pptx-ops'
import type { SetThemeColorsOp } from '../shared/ipc'
import { sessions, type Session } from './session-state'

export function registerThemeColorsIpc(tools: {
  /** one undo step wrapping a transaction; null when it does not apply */
  txn: (session: Session, req: TxnRequest) => TxnResult | null
  /** the deck read anew and drawn, after its theme changed */
  redraw: (session: Session, fitWidthPx: number) => unknown
}): void {
  ipcMain.handle('slides:get-theme-colors', (e) => {
    const session = sessions.get(e.sender.id)
    return session ? readThemeScheme(session.opened) : null
  })

  /** null: for the master, layout or page open in the master views */
  ipcMain.handle('slides:get-theme-palette', (e, slideIndex: number | null) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const slide =
      slideIndex === null ? session.masterEdit?.slide : session.opened.deck.slides[slideIndex]
    if (!slide) return null
    try {
      return themePalette(session.opened.archive, slide)
    } catch {
      // a theme without a color the grid names: the pickers keep their own
      return null
    }
  })

  ipcMain.handle('slides:set-theme-colors', (e, op: SetThemeColorsOp) => {
    const session = sessions.get(e.sender.id)
    if (!session) return null
    const req = { ops: [{ op: 'setThemeColors', name: op.name, colors: op.colors }] }
    // planned first: the colors the deck has already are not to clear what can be redone
    if (runTxn(session.opened, { ...req, dryRun: true }).failures?.length) return null
    return tools.txn(session, req) && tools.redraw(session, op.fitWidthPx)
  })
}
