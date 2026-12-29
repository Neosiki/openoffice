import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  windows: [] as Array<{ webContents: object }>,
}))
vi.mock('electron', () => ({
  BrowserWindow: class {
    static fromWebContents = (contents: object) =>
      electron.windows.find((win) => win.webContents === contents) ?? null
  },
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => unknown) =>
      electron.handlers.set(channel, fn),
  },
  Menu: {},
  Tray: class {},
  screen: {},
  shell: {},
}))

import {
  configureQuickLookWindow,
  stopQuickLookRuntime,
  type QuickLookWindowDeps,
} from '../src/main/quick-look/quick-look-window'
import { QUICK_LOOK_HOME_CHANNELS } from '../src/shared/quick-look-home'

/** Which page may read a file through the preview: home, a window's own page, and a project's tab */

const page = (id: number) => ({ id })
const HOME = page(1)
const PROJECT = page(2)
const EDITOR = page(3)

let dir: string
let mine: string
let other: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'preview-access-'))
  mine = join(dir, 'mine.md')
  other = join(dir, 'other.md')
  writeFileSync(mine, '# mine')
  writeFileSync(other, '# other')
  electron.windows = [{ webContents: HOME }]
  for (const win of electron.windows) Object.assign(win, { isDestroyed: () => false })
  configureQuickLookWindow({
    parentWindow: () => electron.windows[0],
    mayPreview: (id: number, path: string) => id === PROJECT.id && path === mine,
    readSettings: () => ({ explorerSpacePreview: false, keepInTray: true }),
  } as unknown as QuickLookWindowDeps)
})
afterEach(() => {
  stopQuickLookRuntime()
  rmSync(dir, { recursive: true, force: true })
})

const ask = (channel: string, sender: object, ...args: unknown[]) =>
  electron.handlers.get(channel)!({ sender }, ...args)

describe('asking for a preview', () => {
  it('home sees any file, a project’s tab the files it may, another page none', async () => {
    const preview = QUICK_LOOK_HOME_CHANNELS.preview
    expect(await ask(preview, HOME, other)).toMatchObject({ name: 'other.md' })
    expect(await ask(preview, PROJECT, mine)).toMatchObject({ name: 'mine.md' })
    expect(await ask(preview, PROJECT, other)).toBeNull()
    expect(await ask(preview, EDITOR, mine)).toBeNull()
    expect(await ask(preview, HOME, '  ')).toBeNull()
  })

  it('leaves the preview’s settings to home', () => {
    const defaults = ask(QUICK_LOOK_HOME_CHANNELS.getSettings, EDITOR)
    expect(ask(QUICK_LOOK_HOME_CHANNELS.setSettings, PROJECT, { keepInTray: false })).toEqual(
      defaults,
    )
  })
})
