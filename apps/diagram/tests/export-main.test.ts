// @vitest-environment node
/**
 * Print and PDF in the main process: a closed print dialog is a quiet cancel,
 * a real failure keeps its reason, and no hidden print window outlives its
 * job (printed, failed, or not even loaded).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (event: unknown, ...args: unknown[]) => unknown
const handlers = new Map<string, Handler>()

interface FakeWindow {
  destroyed: boolean
  calls: string[]
  onClosed?: () => void
  loadFails: boolean
  printOutcome: [boolean, string]
  webContents: Record<string, unknown>
  isDestroyed(): boolean
  destroy(): void
  loadURL(url: string): Promise<void>
  show(): void
  focus(): void
}
const windows: FakeWindow[] = []
let nextLoadFails = false
let nextPrint: [boolean, string] = [true, '']
/** the system dialog stays open: print() does not answer */
let dialogStays = false

vi.mock('electron', () => {
  class BrowserWindow {
    static fromWebContents = () => null
    static getFocusedWindow = () => null
    destroyed = false
    calls: string[] = []
    onClosed?: () => void
    loadFails = nextLoadFails
    printOutcome = nextPrint
    webContents = {
      setWindowOpenHandler: () => {},
      on: () => {},
      getURL: () => '',
      executeJavaScript: async () => {},
      print: (_options: unknown, done: (success: boolean, reason: string) => void) => {
        this.calls.push('print')
        if (!dialogStays) done(...this.printOutcome)
      },
      printToPDF: async () => Buffer.from('%PDF-1.4'),
    }
    constructor() {
      windows.push(this as unknown as FakeWindow)
    }
    isDestroyed() {
      return this.destroyed
    }
    destroy() {
      this.destroyed = true
    }
    async loadURL() {
      if (this.loadFails) throw new Error('ERR_FAILED')
    }
    show() {
      this.calls.push('show')
    }
    focus() {
      this.calls.push('focus')
    }
    once(_event: 'closed', listener: () => void) {
      this.onClosed = listener
    }
  }
  return {
    BrowserWindow,
    app: { getPath: () => '', on: vi.fn() },
    dialog: { showMessageBox: vi.fn(), showSaveDialog: vi.fn() },
    ipcMain: { handle: (channel: string, fn: Handler) => handlers.set(channel, fn) },
  }
})
vi.mock('@genoffice/electron-utils', () => ({
  configuredDefaultSaveDir: () => '',
  showSaveDialogWithMemory: vi.fn(),
}))
vi.mock('@genoffice/electron-utils/print-window', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  PRINT_READY_SCRIPT: '',
}))
vi.mock('@genoffice/electron-utils/atomic-write', () => ({ atomicWriteFile: vi.fn() }))

import { registerDiagramExportIpc, renderPdf } from '../src/main/export-main'
import { DIAGRAM_CHANNELS } from '../src/shared/ipc'

const page = {
  svg: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>',
  width: 10,
  height: 10,
  pageWidth: 827,
  pageHeight: 1169,
}
const print = () =>
  handlers.get(DIAGRAM_CHANNELS.print)!({ sender: {} }, { pages: [page], title: 'x' })

const PLATFORM = process.platform
function on(platform: string, session: string): void {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.stubEnv('XDG_SESSION_TYPE', session)
}

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: PLATFORM })
  vi.unstubAllEnvs()
})
beforeEach(() => {
  windows.length = 0
  dialogStays = false
  nextLoadFails = false
  nextPrint = [true, '']
  if (!handlers.size) registerDiagramExportIpc({ filePathOf: () => undefined })
})

describe('print', () => {
  it('is a quiet cancel when the person closes the print dialog', async () => {
    nextPrint = [false, 'cancelled']
    expect(await print()).toEqual({ ok: true, canceled: true })
    nextPrint = [false, 'Print job canceled']
    expect(await print()).toEqual({ ok: true, canceled: true })
    expect(windows.every((w) => w.destroyed)).toBe(true)
  })

  it('keeps the reason of a real failure', async () => {
    nextPrint = [false, 'failed']
    expect(await print()).toEqual({ ok: false, error: 'failed' })
    expect(windows.every((w) => w.destroyed)).toBe(true)
  })

  it('leaves no hidden window when the print document does not load', async () => {
    nextLoadFails = true
    expect(await print()).toEqual({ ok: false, error: 'ERR_FAILED' })
    expect(windows).toHaveLength(1)
    expect(windows[0]!.destroyed).toBe(true)
  })
})

describe('the window the system dialog prints from', () => {
  it.each([
    ['linux', 'wayland', ['show', 'focus', 'print']],
    ['linux', 'x11', ['print']],
    ['win32', '', ['show', 'focus', 'print']],
    ['darwin', '', ['print']],
  ])('%s', async (platform, session, calls) => {
    on(platform, session)
    expect(await print()).toEqual({ ok: true })
    expect(windows[0]!.calls).toEqual(calls)
  })

  it('ends the print when it is closed under its dialog on Wayland', async () => {
    on('linux', 'wayland')
    dialogStays = true
    const printed = print()
    await vi.waitFor(() => expect(windows[0]?.calls).toContain('print'))
    windows[0]!.onClosed!()
    expect(await printed).toEqual({ ok: true, canceled: true })
  })
})

describe('PDF', () => {
  it('destroys its hidden window once the PDF is made', async () => {
    const pdf = await renderPdf([page], 'x')
    expect(new TextDecoder().decode(pdf)).toBe('%PDF-1.4')
    expect(windows).toHaveLength(1)
    expect(windows[0]!.destroyed).toBe(true)
  })
})
