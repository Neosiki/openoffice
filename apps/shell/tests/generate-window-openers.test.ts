import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Who may open the create window, with which files, and whose project the new tab follows */

const electron = vi.hoisted(() => {
  type Handler = (event: { sender: unknown }, ...args: unknown[]) => unknown
  const handlers = new Map<string, Handler>()
  const windows: FakeWindow[] = []
  class FakeWindow {
    webContents = { id: 1000 + windows.length, send: () => {}, setWindowOpenHandler: () => {} }
    private gone = false
    constructor() {
      windows.push(this)
    }
    isDestroyed = () => this.gone
    isMinimized = () => false
    close = () => {
      this.gone = true
    }
    removeMenu = () => {}
    once = () => {}
    on = () => {}
    show = () => {}
    focus = () => {}
    loadFile = async () => {}
    loadURL = async () => {}
  }
  return { handlers, windows, FakeWindow }
})
vi.mock('electron', () => ({
  app: { getPath: () => '', isPackaged: false },
  BrowserWindow: electron.FakeWindow,
  dialog: {},
  ipcMain: {
    handle: (channel: string, handler: (event: { sender: unknown }) => unknown) =>
      electron.handlers.set(channel, handler),
  },
  nativeTheme: { shouldUseDarkColors: false, on: () => {}, off: () => {} },
  shell: {},
}))

import { GENERATE_CHANNELS } from '../src/shared/generate-api'
import { GENERATE_HOME_CHANNELS } from '../src/shared/generate-home-channels'
import {
  closeGenerateWindow,
  configureGenerateWindow,
  generateWindowContents,
  type GenerateWindowDeps,
} from '../src/main/generate/generate-window'

const HOME = { id: 1 }
const PROJECT_TAB = { id: 5 }
const EDITOR = { id: 7 }

let folder: string
let mine: string
let openTargetTab: ReturnType<typeof vi.fn>

beforeEach(() => {
  electron.windows.length = 0
  folder = mkdtempSync(join(tmpdir(), 'generate-openers-'))
  mine = join(folder, 'plan.md')
  writeFileSync(mine, '# Plan\n\nThe hall opens at two.\n')
  openTargetTab = vi.fn()
  configureGenerateWindow({
    parentWindow: () => ({ isDestroyed: () => false, webContents: HOME }) as never,
    lang: () => 'en',
    theme: () => 'light',
    openTargetTab,
    mayOpenFrom: (id, path) => id === PROJECT_TAB.id && path.startsWith(folder),
    starredGroupPaths: () => [mine],
    tabIdFor: () => undefined,
    openMaterials: {
      list: async () => [],
      webContentsFor: () => undefined,
      reveal: () => undefined,
      save: {},
    } as unknown as GenerateWindowDeps['openMaterials'],
  })
})
afterEach(() => {
  closeGenerateWindow()
  rmSync(folder, { recursive: true, force: true })
})

const ask = (channel: string, sender: unknown, ...args: unknown[]) =>
  electron.handlers.get(channel)!({ sender }, ...args)

async function make(): Promise<unknown> {
  const page = generateWindowContents()
  await ask(GENERATE_CHANNELS.refresh, page)
  expect(await ask(GENERATE_CHANNELS.make, page, 'Make slides')).toBe(true)
  return openTargetTab.mock.calls[0]![1]
}

describe('the create window', () => {
  it('opens from a project’s tab for that project’s files, and the new tab follows it', async () => {
    ask(GENERATE_HOME_CHANNELS.openWithPaths, PROJECT_TAB, [mine])
    expect(electron.windows).toHaveLength(1)
    expect(await make()).toEqual({ kind: 'window', webContentsId: PROJECT_TAB.id })
  })

  it('opens from home without a project to follow', async () => {
    ask(GENERATE_HOME_CHANNELS.openWithPaths, HOME, [mine])
    expect(await make()).toEqual({ kind: 'home' })
  })

  it('stays closed for a file of elsewhere, for nothing, and for any other window', () => {
    const elsewhere = join(tmpdir(), 'elsewhere.md')
    ask(GENERATE_HOME_CHANNELS.openWithPaths, PROJECT_TAB, [elsewhere])
    ask(GENERATE_HOME_CHANNELS.openWithPaths, PROJECT_TAB, [mine, elsewhere])
    ask(GENERATE_HOME_CHANNELS.openWithPaths, PROJECT_TAB, [])
    ask(GENERATE_HOME_CHANNELS.openWithPaths, EDITOR, [mine])
    ask(GENERATE_HOME_CHANNELS.openWithGroup, PROJECT_TAB, 'Unit A')
    expect(electron.windows).toHaveLength(0)
  })
})
