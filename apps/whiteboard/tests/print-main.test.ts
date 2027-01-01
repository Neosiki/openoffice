/**
 * The window the system print dialog opens from: on native Wayland it is shown first, or the
 * compositor ends the app (issue 668), and closing it there ends the print.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WHITEBOARD_CHANNELS } from '../src/shared/ipc'
import type { PrintResult } from '../src/shared/ipc'
import { registerWhiteboardExportIpc } from '../src/main/export-main'

interface FakeWindow {
  calls: string[]
  destroyed: boolean
  onClosed: (() => void) | undefined
}
const state = vi.hoisted(() => ({
  windows: [] as FakeWindow[],
  /** the dialog stays open: print() does not answer */
  dialogStays: false,
  handles: new Map<string, (event: unknown, request: unknown) => unknown>(),
}))
vi.mock('electron', () => ({
  BrowserWindow: class {
    calls: string[] = []
    destroyed = false
    onClosed: (() => void) | undefined
    constructor() {
      state.windows.push(this)
    }
    static fromWebContents = () => null
    webContents = {
      on: () => {},
      once: () => {},
      setWindowOpenHandler: () => {},
      executeJavaScript: async () => true,
      print: (_options: unknown, done: (success: boolean, reason: string) => void) => {
        this.calls.push('print')
        if (!state.dialogStays) done(true, '')
      },
    }
    loadFile = async () => {}
    loadURL = async () => {}
    show = () => this.calls.push('show')
    focus = () => this.calls.push('focus')
    once = (_event: 'closed', listener: () => void) => (this.onClosed = listener)
    isDestroyed = () => this.destroyed
    destroy = () => {
      if (this.destroyed) throw new TypeError('Object has been destroyed')
      this.destroyed = true
    }
  },
  app: { getPath: () => '' },
  dialog: {},
  clipboard: {},
  nativeImage: {},
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, request: unknown) => unknown) =>
      state.handles.set(channel, handler),
  },
}))

const PLATFORM = process.platform
const on = (platform: string, session: string): void => {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.stubEnv('XDG_SESSION_TYPE', session)
}
beforeEach(() => {
  state.windows.length = 0
  state.dialogStays = false
})
afterEach(() => {
  Object.defineProperty(process, 'platform', { value: PLATFORM })
  vi.unstubAllEnvs()
})

const PAGE = {
  number: 1,
  svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
  width: 10,
  height: 10,
  pageWidth: 827,
  pageHeight: 1169,
}
const print = (): Promise<PrintResult> => {
  if (!state.handles.size) registerWhiteboardExportIpc(() => undefined)
  const handler = state.handles.get(WHITEBOARD_CHANNELS.print)!
  return handler({ sender: {} }, { pages: [PAGE], title: 'x' }) as Promise<PrintResult>
}

describe('the window a whiteboard prints from', () => {
  it.each([
    ['linux', 'wayland', ['show', 'focus', 'print']],
    ['linux', 'x11', ['print']],
    ['win32', '', ['print']],
    ['darwin', '', ['print']],
  ])('%s', async (platform, session, calls) => {
    on(platform, session)
    expect(await print()).toEqual({ ok: true })
    expect(state.windows[0]!.calls).toEqual(calls)
    expect(state.windows[0]!.destroyed).toBe(true)
  })

  it('ends the print when it is closed under its dialog on Wayland', async () => {
    on('linux', 'wayland')
    state.dialogStays = true
    const printed = print()
    await vi.waitFor(() => expect(state.windows[0]?.calls).toContain('print'))
    state.windows[0]!.destroyed = true
    state.windows[0]!.onClosed!()
    expect(await printed).toEqual({ ok: false, canceled: true })
  })
})
