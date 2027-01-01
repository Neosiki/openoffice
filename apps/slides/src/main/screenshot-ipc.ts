/** Insert > Screenshot: the windows and screens there are, and a picture of the one asked for. */
import { ipcMain } from 'electron'
import {
  captureScreenSource,
  listScreenSources,
  type ScreenCapture,
  type ScreenSourcesList,
} from '@genoffice/electron-utils'
import { hostWindowFor, sessions } from './session-state'

/** Until this window is gone from the screen, and what was behind it is drawn */
const STEP_ASIDE_MS = 350

export function registerScreenshotIpc(): void {
  // only the editor of an open deck may look at the screen, whatever else shares this process
  ipcMain.handle('slides:screen-sources', (e): ScreenSourcesList | Promise<ScreenSourcesList> =>
    sessions.has(e.sender.id)
      ? listScreenSources(hostWindowFor(e.sender)?.getMediaSourceId())
      : { status: 'denied', sources: [] },
  )

  ipcMain.handle(
    'slides:capture-screen-source',
    async (e, op: { id: string; hideWindow?: boolean }): Promise<ScreenCapture | null> => {
      if (!sessions.has(e.sender.id)) return null
      const win = op.hideWindow ? hostWindowFor(e.sender) : undefined
      if (!win) return captureScreenSource(op.id)
      // Screen Clipping shows what is behind this window, as PowerPoint steps aside for it
      win.hide()
      try {
        await new Promise((done) => setTimeout(done, STEP_ASIDE_MS))
        return await captureScreenSource(op.id)
      } finally {
        win.show()
      }
    },
  )
}
