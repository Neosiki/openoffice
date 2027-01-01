/**
 * The window the system print dialog opens from: on native Wayland it is shown first, or the
 * compositor ends the app (issue 668), and closing it there ends the print.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface FakeWindow {
  calls: string[]
  destroyed: boolean
  onClosed: (() => void) | undefined
}
const state = vi.hoisted(() => ({
  windows: [] as FakeWindow[],
  /** the dialog stays open: print() does not answer */
  dialogStays: false,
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
  dialog: {},
}))
vi.mock('@genoffice/electron-utils', () => ({}))
vi.mock('../src/main/template-fonts', () => ({
  sheetsTemplateFontsDir: () => '',
  withTemplateFontFaces: (html: string) => html,
}))

import { printWorkbook } from '../src/main/pdf-export'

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

const print = (deviceName?: string) =>
  printWorkbook(
    { sender: {} } as never,
    {
      fileName: 'Book.pdf',
      html: '<html></html>',
      landscape: false,
      pageSize: 'A4',
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      scale: 1,
      ...(deviceName === undefined ? {} : { deviceName }),
    } as never,
  )

describe('the window a workbook prints from', () => {
  it.each([
    ['linux', 'wayland', ['show', 'focus', 'print']],
    ['linux', 'x11', ['print']],
    ['win32', '', ['show', 'focus', 'print']],
    ['darwin', '', ['print']],
  ])('%s', async (platform, session, calls) => {
    on(platform, session)
    expect(await print()).toEqual({ ok: true })
    expect(state.windows[0]!.calls).toEqual(calls)
    expect(state.windows[0]!.destroyed).toBe(true)
  })

  it('stays hidden for a chosen printer, which opens no dialog', async () => {
    on('linux', 'wayland')
    expect(await print('Office')).toEqual({ ok: true })
    expect(state.windows[0]!.calls).toEqual(['print'])
  })

  it('ends the print when it is closed under its dialog on Wayland', async () => {
    on('linux', 'wayland')
    state.dialogStays = true
    const printed = print()
    await vi.waitFor(() => expect(state.windows[0]?.calls).toContain('print'))
    state.windows[0]!.destroyed = true
    state.windows[0]!.onClosed!()
    expect(await printed).toEqual({ ok: false })
  })
})
