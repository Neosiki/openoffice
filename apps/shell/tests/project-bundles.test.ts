/** What the shell says of a document's windows and copies before the app may write it */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setOpenFilesSource } from '@genoffice/electron-utils'
import { forgetAiRun, noteAiRun, registerAiJob } from '@genoffice/electron-utils/ai-activity'
import { noteDocumentWritten } from '@genoffice/electron-utils/document-saved'
import type { AlignerDeps } from '../src/main/projects/bundle/aligner'
import type { BundleServiceDeps } from '../src/main/projects/bundle/service'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface Link {
  derived: string
  sources: string[]
  createdAt: string
  via: 'ai'
}
const shell = vi.hoisted(() => ({
  userData: '',
  given: null as unknown,
  calls: [] as unknown[][],
  freed: [] as unknown[],
  detached: new Map<string, { kind: string; id: number }>(),
  memos: new Set<number>(),
  copies: [] as { filePath: string | null }[],
  legacy: new Set<string>(),
  links: [] as unknown[],
  linksChanged: (): void => {},
}))
vi.mock('electron', () => ({
  app: { getPath: () => shell.userData },
  dialog: {},
  ipcMain: { handle: () => {}, on: () => {} },
}))
vi.mock('../src/main/projects/bundle/worker?modulePath', () => ({ default: 'worker.js' }))
vi.mock('../../hwp/src/main/hwp-main', () => ({
  hwpMemoModalOpen: (id: number) => shell.memos.has(id),
}))
vi.mock('../src/main/tab-manager', () => ({ canonicalPath: (path: string) => path.toLowerCase() }))
vi.mock('../src/main/detached-windows', () => ({
  detachedFilePaths: () => [...shell.detached.keys()],
  findDetachedTabByPath: (path: string) => {
    const found = shell.detached.get(path)
    return found && { id: 'd', kind: found.kind, webContents: { id: found.id } }
  },
}))
vi.mock('../src/main/recovery-shell', () => ({
  shellRecoveryStore: () => ({
    listCopies: () => shell.copies,
    copyInfo: ({ kind, filePath }: { kind: string; filePath: string }) =>
      kind === 'docs' && shell.legacy.has(filePath) ? {} : null,
  }),
}))
vi.mock('../src/main/document-links-shell', () => ({
  documentLinks: () => ({
    links: () => shell.links,
    sourcesOf: () => [],
    onChange: (listener: () => void) => void (shell.linksChanged = listener),
  }),
}))
vi.mock('../src/main/projects/bundle/service', () => ({
  createBundleService: (deps: unknown) => {
    shell.given = deps
    const noted =
      (name: string) =>
      async (...args: unknown[]) =>
        void shell.calls.push([name, ...args])
    return {
      onMarksChanged: () => {},
      freed: {
        shown: (documents: unknown) => void shell.freed.push(documents),
        aiAtWorkIn: (paths: unknown) => void shell.freed.push(paths),
      },
      documentSaved: noted('saved'),
      documentMade: noted('made'),
      moved: noted('moved'),
      cleanUp: noted('cleanUp'),
      close: noted('close'),
    }
  },
}))

vi.mock('../src/main/projects/bundle/on-save', () => ({
  OnSave: class {
    notices = () => []
    projectChanged = async () => {}
    shown = (documents: unknown) => void shell.calls.push(['shown', documents])
    written = (save: unknown) => void shell.calls.push(['written', save])
    writtenByApp = (path: string) => void shell.calls.push(['writtenByApp', path])
    moved = (...paths: string[]) => void shell.calls.push(['watched', ...paths])
    close = () => void shell.calls.push(['unwatched'])
  },
}))

const { ProjectBundles } = await import('../src/main/project-bundles')

let base: string
let path: string
let tabs: {
  shown: Map<string, number[]>
  unloaded: string[]
  held: Set<string>
  projects: string[]
}
let bundles: InstanceType<typeof ProjectBundles>
const given = () => shell.given as BundleServiceDeps & AlignerDeps

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'project-bundles-'))
  shell.userData = base
  path = join(base, 'a.docx')
  writeFileSync(path, '')
  for (const all of [shell.detached, shell.memos, shell.legacy]) all.clear()
  shell.copies = []
  shell.links = []
  shell.calls = []
  shell.freed = []
  tabs = { shown: new Map(), unloaded: [], held: new Set(), projects: [] }
  const manager = {
    openFilePaths: () => [...tabs.shown.keys(), ...tabs.unloaded],
    list: () => [
      { id: 'home', active: false },
      ...[...tabs.shown.keys(), ...tabs.unloaded].map((filePath, n) => {
        return { id: `t${n}`, filePath, active: n === 0 }
      }),
    ],
    isTabUnloaded: (id: string) => Number(id.slice(1)) >= tabs.shown.size,
    tabIdForWebContents: (id: number) => (id === 7 ? 't0' : undefined),
    webContentsIdsShowing: (each: string) => tabs.shown.get(each) ?? [],
    isFileHeld: (each: string) => tabs.held.has(each),
    shownProjects: () => tabs.projects,
    reopenFile: async () => 'ok',
  }
  bundles = new ProjectBundles({
    tabs: () => manager,
    settingsPath: () => join(base, 'app-settings.json'),
    guide: () => ({}),
    index: () => null,
    refreshIndex: () => {},
    letGoOfFile: (each: string) => void shell.calls.push(['letGo', each]),
    aiNotices: () => ({ notices: () => [], answer: async () => false }),
  } as never)
  void bundles.service
})
afterEach(() => {
  setOpenFilesSource(null)
  bundles.close()
  rmSync(base, { recursive: true, force: true })
})

describe("a project's page", () => {
  it('reads its documents anew when it comes to the front, and when the window does', async () => {
    const told: string[] = []
    Object.assign(bundles, { ipc: { changed: (id: string) => told.push(id), forget: () => {} } })
    bundles.start()
    const change = async (projects: string[]) => {
      tabs.projects = projects
      bundles.tabsChanged()
      await Promise.resolve()
      return told.splice(0)
    }
    expect(await change(['p1'])).toEqual(['p1'])
    // another tab got a title: nothing came to the front
    expect(await change(['p1'])).toEqual([])
    expect(await change([])).toEqual([])
    expect(await change(['p1', 'p2'])).toEqual(['p1', 'p2'])
    // the person comes back from another program, where files may have been deleted
    bundles.looked()
    expect(told).toEqual(['p1', 'p2'])
  })
})

describe('writing a document', () => {
  it('has an editor let go of the file, once it is sure to be replaced', async () => {
    const bytes = Buffer.from('new')
    const refuse = async () => {
      throw new Error('not now')
    }
    await expect(given().writeFile(path, bytes, refuse)).rejects.toThrow('not now')
    expect(shell.calls).toEqual([])
    await given().writeFile(path, bytes)
    expect(shell.calls).toEqual([['letGo', path]])
    expect(readFileSync(path, 'utf8')).toBe('new')
    // an editor may have opened it again by the next try
    let looks = 0
    await given().writeFile(path, Buffer.from('newer'), async () => {
      if (++looks === 1) throw Object.assign(new Error('held'), { code: 'EBUSY' })
      shell.calls.push(['looked'])
    })
    expect(shell.calls.slice(1)).toEqual([['looked'], ['letGo', path]])
    expect(readFileSync(path, 'utf8')).toBe('newer')
  })
})

describe('the state of an open document', () => {
  const state = () => given().openStateOf(path)

  it('is the one that keeps the app from writing it, if there is one', async () => {
    expect(await state()).toBe('closed')
    // a tab that was not loaded yet holds nothing of it
    tabs.unloaded.push(path)
    expect(await state()).toBe('closed')
    tabs.shown.set(path, [7, 8])
    expect(await state()).toBe('clean')
    noteAiRun(8, true)
    expect(await state()).toBe('busy')
    forgetAiRun(8)
    tabs.held.add(path)
    expect(await state()).toBe('dirty')
    tabs.held.clear()
    setOpenFilesSource(async () => [{ filePath: path, dirty: true }])
    expect(await state()).toBe('dirty')
    // nobody can say
    setOpenFilesSource(async () => {
      throw new Error('no answer')
    })
    expect(await state()).toBe('dirty')
    shell.detached.set(path, { kind: 'docs', id: 9 })
    expect(await state()).toBe('detached')
  })

  it('counts for an AI request too, with a memo being written in a window of its own', async () => {
    const other = join(base, 'b.hwp')
    expect(await given().areSaved([path, other])).toBe(true)
    shell.detached.set(other, { kind: 'hwp', id: 9 })
    shell.memos.add(9)
    expect(await given().areSaved([path, other])).toBe(false)
    expect(await given().areSaved([path])).toBe(true)
    setOpenFilesSource(async () => [{ filePath: path, dirty: true }])
    expect(await given().areSaved([path])).toBe(false)
  })
})

describe('a recovery copy that waits', () => {
  it('is found by the file, however it is spelled, and by the name earlier versions gave', () => {
    expect(given().leftoverCopyOf(path)).toBe(false)
    shell.copies = [{ filePath: null }, { filePath: path.toUpperCase() }]
    expect(given().leftoverCopyOf(path)).toBe(true)
    shell.copies = []
    shell.legacy.add(path)
    expect(given().leftoverCopyOf(path)).toBe(true)
  })
})

describe('what the app tells the service', () => {
  it('is each save, and each document it made since the start once', async () => {
    const link = (derived: string, createdAt: string): Link => ({
      derived,
      sources: ['s.md'],
      createdAt,
      via: 'ai',
    })
    shell.links = [link('old.md', '1')]
    bundles.start()
    noteDocumentWritten({ path, webContentsId: 1, auto: true })
    // it may join a project with this save, and is judged after that
    const written = { path, tabId: null, auto: true }
    const calls = [
      ['shown', []],
      ['saved', path],
      ['written', written],
    ]
    await expect.poll(() => shell.calls).toEqual(calls)
    shell.links = [link('renamed.md', '1'), link('new.md', '2')]
    shell.linksChanged()
    shell.linksChanged()
    expect(shell.calls.slice(calls.length)).toEqual([['made', 'new.md', ['s.md']]])
  })

  it('is every document in a tab or window, once after each change of them', async () => {
    const [loaded, waiting, apart] = ['a.docx', 'b.md', 'c.txt'].map((name) => join(base, name))
    tabs.shown.set(loaded!, [7])
    tabs.unloaded.push(waiting!)
    shell.detached.set(apart!, { kind: 'markdown', id: 9 })
    bundles.tabsChanged()
    await Promise.resolve()
    // the records of made documents cannot be read yet
    expect(shell.calls).toEqual([])
    bundles.start()
    bundles.tabsChanged()
    // a renamed document has its new path in its tab first
    bundles.moved('old.docx', loaded!)
    await Promise.resolve()
    expect(shell.calls).toEqual([
      ['watched', 'old.docx', loaded],
      ['moved', 'old.docx', loaded],
      [
        'shown',
        [
          { path: loaded, tabId: 't0', isInFront: true, isLoaded: true },
          { path: waiting, tabId: 't1', isInFront: false, isLoaded: false },
          { path: apart, tabId: null, isInFront: true, isLoaded: true },
        ],
      ],
    ])
    // a tab at rest holds nothing of its document
    const isOpen = ({ isLoaded }: { isLoaded: boolean }) => isLoaded
    const [shown] = shell.calls.slice(-1) as [[string, { isLoaded: boolean }[]]]
    expect(shell.freed).toEqual([shown[1].filter(isOpen), []])
    // an AI may work in a window without any job of its own, and says when it is done
    noteAiRun(9, true)
    bundles.aiChanged()
    forgetAiRun(9)
    registerAiJob({ kind: 'chat', stop: () => {}, owner: 7 })()
    expect(shell.freed.slice(2)).toEqual([[apart], [loaded], []])
    shell.calls = []
    noteDocumentWritten({ path: loaded!, webContentsId: 7, auto: false })
    given().fileWritten(loaded!)
    await expect
      .poll(() => shell.calls)
      .toEqual([
        ['writtenByApp', loaded],
        ['saved', loaded],
        ['written', { path: loaded, tabId: 't0', auto: false }],
      ])
    // what nobody answered is kept while the service can still write
    shell.calls = []
    bundles.close()
    expect(shell.calls).toEqual([['unwatched'], ['close']])
  })

  it('names the projects whose folder is there', () => {
    const root = join(base, 'project')
    mkdirSync(root)
    const list = [root, join(base, 'gone')].map((each, n) => ({
      id: `p${n}`,
      path: each,
      pinned: false,
      lastUsedAt: '2027-01-01T00:00:00.000Z',
    }))
    writeFileSync(join(base, 'app-settings.json'), JSON.stringify({ projects: { list } }))
    expect(given().projects()).toEqual([{ id: 'p0', root }])
    rmSync(root, { recursive: true })
    bundles.projectsChanged()
    expect(given().projects()).toEqual([])
  })
})
