/**
 * The memory of the computer on its way to the page. On Linux a sandboxed
 * preload cannot read /proc/meminfo and process.getSystemMemoryInfo() throws
 * there: one throw while the preload loads leaves the page without
 * window.desktopApi, and the editor stays blank (#1473).
 */
import { totalmem } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DesktopApi } from '../src/shared/desktop-api'

interface ViewOptions {
  webPreferences: { preload: string; sandbox: boolean; additionalArguments?: string[] }
}

const { exposed, created } = vi.hoisted(() => ({
  exposed: {} as Record<string, unknown>,
  created: [] as unknown[],
}))

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  const { tmpdir } = await import('node:os')
  let nextId = 0
  class FakeContents extends EventEmitter {
    id = ++nextId
    isDestroyed = () => false
    setWindowOpenHandler = () => {}
    // the page never comes up: that ends an export at once
    loadURL = async () => {
      this.emit('render-process-gone', {}, { reason: 'crashed' })
    }
    send = () => {}
  }
  class FakeHost extends EventEmitter {
    webContents = new FakeContents()
    constructor(options: unknown) {
      super()
      created.push(options)
    }
    loadURL = async () => {}
    isDestroyed = () => false
    destroy = () => {}
  }
  return {
    app: {
      getPath: () => tmpdir(),
      getName: () => 'sheets-test',
      getVersion: () => '0',
      getAppPath: () => tmpdir(),
      isPackaged: false,
      on: () => {},
      once: () => {},
      whenReady: () => new Promise(() => {}),
    },
    ipcMain: { handle: () => {}, on: () => {}, removeHandler: () => {} },
    BrowserWindow: FakeHost,
    WebContentsView: FakeHost,
    Menu: { buildFromTemplate: () => ({}), setApplicationMenu: () => {} },
    desktopCapturer: {},
    dialog: {},
    net: {},
    screen: {},
    session: {},
    shell: {},
    systemPreferences: {},
    webContents: { getAllWebContents: () => [], fromId: () => null },
    contextBridge: {
      exposeInMainWorld: (name: string, api: unknown) => {
        exposed[name] = api
      },
    },
    ipcRenderer: {
      invoke: vi.fn(),
      on: vi.fn(),
      off: vi.fn(),
      send: vi.fn(),
      removeListener: vi.fn(),
    },
    webFrame: {},
    webUtils: {},
  }
})

// no spreadsheet engine process: a view only needs a client object to exist
vi.mock('../src/main/xlsx-sidecar-client', () => ({
  XlsxSidecarClient: class {
    start(): void {}
    onProcessExit(): void {}
  },
}))

import {
  createSheetsView,
  createSheetsWindow,
  exportSheetsPdfHeadless,
} from '../src/main/sheets-main'

const argv = process.argv
const electronProcess = process as { getSystemMemoryInfo?: unknown }

beforeEach(() => {
  // What Electron's own call does in a sandboxed preload on Linux.
  electronProcess.getSystemMemoryInfo = () => {
    throw new Error('Unable to retrieve system memory information')
  }
  created.length = 0
  delete exposed['desktopApi']
  vi.resetModules()
})

afterEach(() => {
  process.argv = argv
  delete electronProcess.getSystemMemoryInfo
})

/** What the page of a view with these arguments gets from the preload. */
async function pageApi(additionalArguments: readonly string[]): Promise<DesktopApi> {
  process.argv = ['electron', '--type=renderer', ...additionalArguments]
  await import('../src/preload/index')
  return exposed['desktopApi'] as DesktopApi
}

describe('the memory of the computer in the page', () => {
  it.each([
    ['a window', 'window'],
    ['a tab', 'tab'],
    ['an export without a window', 'export'],
  ])('reaches %s although the sandbox cannot read it', async (_name, kind) => {
    if (kind === 'window') await createSheetsWindow({ includeAiHandlers: false })
    else if (kind === 'tab') createSheetsView({ includeAiHandlers: false })
    else {
      await expect(exportSheetsPdfHeadless('book.xlsx', 'book.pdf')).rejects.toThrow('crashed')
    }

    expect(created).toHaveLength(1)
    const { webPreferences } = created[0] as ViewOptions
    expect(webPreferences.sandbox).toBe(true)
    const api = await pageApi(webPreferences.additionalArguments ?? [])
    expect(api.systemMemoryBytes).toBe(totalmem())
  })

  it.each([
    ['no value', []],
    ['an empty value', ['--sheets-system-memory=']],
    ['a value that is no size', ['--sheets-system-memory=lots']],
  ])('is unknown with %s, and the page still gets its API', async (_name, additionalArguments) => {
    const api = await pageApi(additionalArguments)
    expect(api.getLanguage).toBeTypeOf('function')
    expect(api.systemMemoryBytes).toBeUndefined()
  })
})
