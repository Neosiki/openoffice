import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Throwaway window supplied by the caller so each app keeps its own webPreferences. */
export interface PrintDialogWindow {
  loadFile(path: string): Promise<void>
  webContents: {
    executeJavaScript(script: string, userGesture?: boolean): Promise<unknown>
    print(
      options: { silent: boolean; printBackground: boolean },
      callback: (success: boolean, failureReason: string) => void,
    ): void
  }
  show(): void
  focus(): void
  /** a BrowserWindow's own; without it a print whose shown window is closed never ends */
  once?(event: 'closed', listener: () => void): unknown
  isDestroyed(): boolean
  destroy(): void
}

/** what print() answers when the user closed the system dialog */
export const PRINT_CANCELED = 'Print job canceled'

export type PrintDialogOutcome =
  | { ok: true }
  /** the user closed the system dialog: their own outcome, not a failure */
  | { ok: true; canceled: true }
  | { ok: false; error: string }

/** Fonts and bitmaps decoded before print(), or pages print with fallback fonts and missing images. */
export const PRINT_READY_SCRIPT =
  'Promise.all([document.fonts.ready, ...Array.from(document.images).map((i) => i.decode().catch(() => {}))])'

// a user-authored script that never yields must not wedge printing for the session
const PRINT_READY_TIMEOUT_MS = 5_000

/**
 * Whether the app draws through Wayland itself, not through XWayland. The rule Chromium picks its
 * platform by at start-up (ui/linux/display_server_utils.cc): the switch when one was given, the
 * session's type otherwise.
 */
export function isNativeWayland(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  argv: readonly string[] = process.argv,
): boolean {
  if (platform !== 'linux') return false
  const flag = '--ozone-platform='
  const chosen = argv.filter((arg) => arg.startsWith(flag)).at(-1)
  return (chosen?.slice(flag.length) ?? env.XDG_SESSION_TYPE) === 'wayland'
}

export interface PrintDocumentOptions {
  /** final document HTML, assets already resolved by the caller */
  html: string
  /** needs scripting enabled: the readiness probe runs through executeJavaScript */
  window: PrintDialogWindow
  fileName?: string
  /** temp-dir prefix, so a leaked dir is attributable to the calling app */
  dirPrefix?: string
  platform?: NodeJS.Platform
  nativeWayland?: boolean
}

/**
 * Print a document through the system print dialog in a throwaway window.
 * The window outlives the dialog (destroying it as print() opens closes the
 * sheet) and is destroyed on every path.
 */
export async function printHtmlDocument({
  html,
  window: win,
  fileName = 'print.html',
  dirPrefix = 'genoffice-print-',
  platform = process.platform,
  nativeWayland = isNativeWayland(platform),
}: PrintDocumentOptions): Promise<PrintDialogOutcome> {
  let tempDir: string | null = null
  try {
    // a temp file, not a data: URL: long documents truncate the URL
    tempDir = await mkdtemp(join(tmpdir(), dirPrefix))
    const htmlPath = join(tempDir, fileName)
    await writeFile(htmlPath, html, 'utf8')
    await win.loadFile(htmlPath)
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      win.webContents.executeJavaScript(PRINT_READY_SCRIPT, true),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, PRINT_READY_TIMEOUT_MS)
      }),
    ]).catch((err: unknown) => {
      console.error('[print] readiness probe failed:', err)
    })
    clearTimeout(timer)
    // Windows attaches the native dialog to the printed window, which must be visible. So does the
    // GTK dialog on Wayland, by a handle the compositor gives only for a surface that is a window:
    // for one never shown it ends the connection, and the app with it. show() makes it one before
    // it returns, so there is nothing to wait for. X11 has no such handle and needs no window.
    if (platform === 'win32' || nativeWayland) {
      win.show()
      win.focus()
    }
    const result = await new Promise<{ success: boolean; failureReason: string }>((resolve) => {
      // the desktop can close this window under its dialog (`closable` has no effect on Linux),
      // and print() then never answers
      if (nativeWayland) {
        win.once?.('closed', () => resolve({ success: false, failureReason: PRINT_CANCELED }))
      }
      win.webContents.print({ silent: false, printBackground: true }, (success, failureReason) =>
        resolve({ success, failureReason }),
      )
    })
    if (!result.success) {
      if (result.failureReason === PRINT_CANCELED) return { ok: true, canceled: true }
      return { ok: false, error: result.failureReason || 'the print job failed' }
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  } finally {
    try {
      if (!win.isDestroyed()) win.destroy()
    } finally {
      if (tempDir) await rm(tempDir, { recursive: true, force: true })
    }
  }
}
