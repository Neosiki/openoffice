/** The work in the shell: what `ShellProjectWork` hears and tells, and the lines of index.ts */
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PROJECT_WORK_CHANNELS, PROJECT_WORK_EVENTS } from '@genoffice/project-store/work-api'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reviserOver } from '../src/main/projects/bundle/revise/reviser'
import type { RunSheet } from '../src/main/projects/bundle/revise/sheet-ops'
import type { CliRunner } from '../src/main/mcp/cli-runner'
import { createCachedFileLister } from '../src/main/projects/project-files'
import { SameThread, workbook } from './helpers/bundle-reader'
import { held, standIn } from './helpers/bundle-sheet-command'
import { settingsFor, WorkApp, writes } from './helpers/work-app'
import { untilStopped } from './helpers/work-fakes'

const shell = vi.hoisted(() => ({
  userData: '',
  handlers: new Map<string, (event: unknown, args: unknown) => unknown>(),
  notices: [] as { title: string; body: string; onClick(): void }[],
  awake: [] as boolean[],
  closing: null as null | { remaining(): number; stopForClosing(): Promise<void> },
  detached: [] as { path: string; id: number }[],
  turn: null as unknown,
  focused: false,
  convert: (..._args: unknown[]): unknown => undefined,
}))
vi.mock('electron', () => ({
  app: { getPath: () => shell.userData, quit: () => {} },
  dialog: {},
  ipcMain: { handle: (channel: string, handler: never) => shell.handlers.set(channel, handler) },
  BrowserWindow: { getFocusedWindow: () => (shell.focused ? {} : null) },
}))
vi.mock('../../docs/src/main/ai-turn', () => ({
  runAiTurn: (...args: unknown[]) => (shell.turn as (...given: unknown[]) => unknown)(...args),
}))
vi.mock('../../docs/src/main/docs-main', () => ({
  AI_RUN_TEXTS: { noApiKey: () => 'no key', noModel: () => 'no model' },
  hwpCopy: { convert: (...args: unknown[]) => shell.convert(...args) },
}))
vi.mock('../src/main/detached-windows', () => ({
  detachedWindows: () => [],
  detachedFilePaths: () => shell.detached.map(({ path }) => path),
  findDetachedTabByPath: (path: string) => {
    const found = shell.detached.find((each) => each.path === path)
    return found && { webContents: { id: found.id } }
  },
}))
vi.mock('../src/main/projects/work/ask-before-closing', () => ({
  installWorkClosing: (given: never) => void (shell.closing = given),
}))
vi.mock('../src/main/projects/work/system-signs', () => ({
  showSystemNotice: (notice: never) => shell.notices.push(notice),
  keepPcAwake: (isOn: boolean) => shell.awake.push(isOn),
}))

const { ShellProjectWork } = await import('../src/main/project-work')
const { noteAiChanged } = await import('../../docs/src/main/ai-changes')

const TAB = 1
let app: WorkApp
let own: InstanceType<typeof ShellProjectWork>
let open: { id: string; path: string; window: number; isUnloaded?: boolean }[]
let marked: [string, boolean][]
let sent: [number, string, unknown][]
let written: string[]
let command: CliRunner['run']
/** For the changes while the AI makes them */
let runSheet: RunSheet

beforeEach(async () => {
  app = await WorkApp.open()
  Object.assign(shell, { userData: app.userData, notices: [], awake: [], detached: [] })
  shell.focused = false
  shell.handlers.clear()
  // the turns of the model as the other tests play them
  shell.turn = (request: never, caller: never) =>
    (app as unknown as { turn(...args: unknown[]): unknown }).turn(request, caller)
  ;[open, marked, sent, written] = [[], [], [], []]
  command = async () => ({ ok: false, code: 1, stdout: '', stderr: '' })
  runSheet = (...about) => own.runSheet(...about)
  writeFileSync(join(app.userData, 'ai-settings.json'), '{}')
  own = new ShellProjectWork({
    settingsPath: () => app.settingsPath,
    aiSettingsPath: () => join(app.userData, 'ai-settings.json'),
    readAiSettings: () => app.settings,
    projects: () => app as never,
    projectIpc: () => null,
    bundles: () => app.service,
    reviser: () => reviserOver(new SameThread(), { runSheet: (...about) => runSheet(...about) }),
    index: () => null,
    showChanges: () => {},
    noticesChanged: () => {},
    placer: {
      write: async (at: { root: string }, name: string, bytes: Uint8Array) => {
        const path = join(at.root, name)
        await app.guide.writeNewDocument(app.id, path, bytes)
        return path
      },
    } as never,
    files: createCachedFileLister({ ttlMs: 0 }),
    resolveCloudOnly: app.deps.resolveCloudOnly,
    cli: () => ({ run: (...about) => command(...about) }),
    docxFromMarkdown: async () => new Uint8Array(),
    documentWritten: (path) => void written.push(path),
    drive: () =>
      ({
        isDriveCopy: () => false,
        holdsMaterials: (window: number) => app.driveWindows.has(window),
        mark: ({ id }: { id: number }) => void app.driveWindows.add(id),
      }) as never,
    tabs: () =>
      ({
        list: () => open.map(({ id, path }) => ({ id, filePath: path })),
        isTabUnloaded: (id: string) => open.find((tab) => tab.id === id)?.isUnloaded ?? false,
        webContentsIdsShowing: (path: string) =>
          open.flatMap((tab) => (tab.path === path ? [tab.window] : [])),
        shownProjects: () => [],
        markProject: (id: string, isOn: boolean) => void marked.push([id, isOn]),
      }) as never,
    shellWindow: () => null,
    revealShell: () => {},
    contentsOf: (id) => ({ id }) as never,
    windowOf: (sender) => (sender === TAB ? { kind: 'project', projectId: app.id } : null),
    openTab: () => TAB,
    track: () => {},
    send: (...event) => sent.push(event) > 0,
    quitIsOff: () => {},
    language: () => 'ko',
  })
  own.registerIpc()
  own.start()
  // the tools and the guide of the folder ask the one under test
  app.work = own.work
})
afterEach(async () => {
  own.close()
  await app.end()
})

const ask = (channel: keyof typeof PROJECT_WORK_CHANNELS, args: object = {}) =>
  shell.handlers.get(PROJECT_WORK_CHANNELS[channel])!(
    { sender: { id: TAB } },
    { projectId: app.id, ...args },
  )
const request = async (...names: string[]) => {
  const { scope, chatId, said } = await app.say()
  const documents = names.map((name) => ({ name, format: 'md', what: 'write it' }))
  return ask('request', { scope, chatId, said, documents })
}
const standing = () => app.standing()

describe('the shell', () => {
  it('writes what the tab asks for, keeps the PC awake meanwhile and tells when it is over', async () => {
    expect(await request('A', 'B')).toEqual({ status: 'planned', count: 2 })
    const { plan } = (await ask('open')) as { plan: { id: string } }
    expect(await ask('start', { planId: plan.id, mode: 'turn', ask: true })).toEqual({
      status: 'ok',
    })
    await app.until(() => shell.notices.length === 1)
    expect(standing()).toEqual({ 'A.md': 'done', 'B.md': 'done' })
    expect(written).toEqual([join(app.root, 'A.md'), join(app.root, 'B.md')])
    expect(shell.awake[0]).toBe(true)
    expect(shell.awake.at(-1)).toBe(false)
    expect(marked).toContainEqual([app.id, true])
    expect(shell.notices[0]!.body).toContain('A.md')
    await app.until(() => sent.some(([, channel]) => channel === PROJECT_WORK_EVENTS.onChanged))
    // a click on the notification shows the tab the view
    shell.notices[0]!.onClick()
    expect(sent.at(-1)).toEqual([
      TAB,
      PROJECT_WORK_EVENTS.onShowWork,
      { projectId: app.id, view: 'documents' },
    ])
  })

  it('takes a document for opened when a tab or a window of its own shows it, not a tab at rest', async () => {
    await request('A')
    await app.until(() => standing()['A.md'] === 'done')
    const path = join(app.root, 'A.md')
    open = [{ id: 't', path, window: 7, isUnloaded: true }]
    own.tabsChanged()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(standing()).toEqual({ 'A.md': 'done' })
    open = []
    shell.detached = [{ path, id: 8 }]
    own.tabsChanged()
    await app.until(() => app.documents().length === 0)
  })

  it('ends a converter that never answers when the app closes', async () => {
    let hangs: AbortSignal | undefined
    shell.convert = (_docx, _format, _look, signal) => {
      hangs = signal as AbortSignal
      return untilStopped(hangs)
    }
    const { scope, chatId, said } = await app.say()
    const documents = [{ name: 'A', format: 'hwpx', what: 'write it' }]
    await ask('request', { scope, chatId, said, documents })
    await app.until(() => hangs)
    await shell.closing!.stopForClosing()
    expect(hangs!.aborted).toBe(true)
    expect(standing()).toEqual({ 'A.hwpx': 'stopped: app-closed' })
  })

  describe('the command that changes a workbook', () => {
    const at = () => join(app.root, 'budget.xlsx')
    const BUDGET = { 예산: { A1: 100 } }
    let signals: AbortSignal[]
    const begin = async () => {
      signals = []
      command = async (_args, options) => {
        signals.push(options!.signal!)
        await untilStopped(options!.signal!).catch(() => {})
        return { ok: false, code: -1, stdout: '', stderr: 'genoffice stopped' }
      }
      app.write('budget.xlsx', workbook(BUDGET))
      app.model = ({ results, call, say }) => {
        if (results) return say('done')
        const changes = [{ sheet: '예산', cell: 'B1', value: '=A1*2' }]
        call('change_document', { changes, done: true })
      }
      const { scope, chatId, said } = await app.say()
      const document = { how: 'edit', path: 'budget.xlsx', summary: 'a sum', what: 'a sum' }
      const documents = [{ ...document, name: '', format: '' }]
      await ask('request', { scope, chatId, said, documents })
      const { plan } = (await ask('open')) as { plan: { id: string } }
      await ask('start', { planId: plan.id, mode: 'turn', ask: true })
      await app.until(() => signals.length === 1)
    }
    const cells = () => held(new Uint8Array(readFileSync(at())))

    it('ends when the person stops the document, and lets the next one convert', async () => {
      await begin()
      await ask('stop')
      await app.until(() => signals[0]!.aborted)
      expect(standing()).toEqual({ 'budget.xlsx': 'stopped: person' })
      let isNext = false
      command = async () => ((isNext = true), { ok: false, code: 1, stdout: '', stderr: '' })
      await own.runSheet(new Uint8Array(), { first: [], rows: [], cells: [] } as never)
      expect(isNext).toBe(true)
      expect(signals).toHaveLength(1)
    })

    it.each([
      ['the last window closes', () => shell.closing!.stopForClosing()],
      ['the app ends', async () => own.close()],
    ])(
      'ends while the changes go in when %s; they go in later without an AI',
      async (what, end) => {
        runSheet = standIn().run
        app.runSheet = (...about) => own.runSheet(...about)
        await begin()
        const turns = app.turns.length
        const ended = end()
        // before anything is waited for: the app may be gone right after it
        expect(signals[0]!.aborted).toBe(true)
        await ended
        await app.until(() => standing()['budget.xlsx'] !== 'writing')
        expect(standing()).toEqual({ 'budget.xlsx': 'stopped: app-closed' })
        expect(cells()).toEqual({ 예산: { A1: '100' } })
        if (what === 'the app ends') return
        app.runSheet = standIn().run
        expect(await ask('resume')).toMatchObject({ status: 'ok' })
        await app.until(() => standing()['budget.xlsx'] === 'done')
        expect(cells()).toEqual({ 예산: { A1: '100', B1: '=A1*2 → 200' } })
        expect(app.turns).toHaveLength(turns)
      },
    )
  })

  it('forgets a made document whose file is gone once the person is back in the app', async () => {
    await request('A')
    await app.until(() => standing()['A.md'] === 'done')
    rmSync(join(app.root, 'A.md'))
    own.looked()
    await app.until(() => app.documents().length === 0)
  })

  it('marks the window that shows a document made from Drive content', async () => {
    app.driveWindows.add(TAB)
    await request('A')
    await app.until(() => standing()['A.md'] === 'done')
    open = [{ id: 't', path: join(app.root, 'A.md'), window: 7 }]
    own.tabsChanged()
    await app.until(() => app.driveWindows.has(7))
    open.push({ id: 'u', path: join(app.root, 'old.md'), window: 9 })
    own.tabsChanged()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(app.driveWindows.has(9)).toBe(false)
  })

  it('hears that the AI settings changed, and reads them anew only then', async () => {
    app.model = ({ hang }) => hang()
    app.settings = settingsFor('anthropic')
    writeFileSync(join(app.userData, 'ai-settings.json'), '{"a": 1}')
    await request('A')
    await app.until(() => app.active === 1)
    // the key is gone: what waits for it would stop, and nothing else is taken
    app.settings = settingsFor('openai')
    app.settings.providers.anthropic = { apiKey: '', model: '' }
    writeFileSync(join(app.userData, 'ai-settings.json'), '{"a": 22}')
    expect(await request('B', 'C')).toEqual({ status: 'planned', count: 2 })
    noteAiChanged()
    expect(own.remaining()).toBe(1)
    expect(shell.closing!.remaining()).toBe(1)
    await shell.closing!.stopForClosing()
    expect(app.active).toBe(0)
    expect(standing()).toEqual({ 'A.md': 'stopped: app-closed' })
    app.model = writes
  })

  it('at its end stops every program before it returns', async () => {
    app.model = ({ hang }) => hang()
    await request('A')
    await app.until(() => app.active === 1)
    own.close()
    expect(app.turns[0]!.signal.aborted).toBe(true)
    expect(shell.awake.at(-1)).toBe(false)
  })
})

describe('the memory that is left', () => {
  it('counts on a Mac what the system would give back at once', async () => {
    const { freeMemoryMB } = await import('../src/main/project-work')
    const process_ = process as { getSystemMemoryInfo?: unknown }
    process_.getSystemMemoryInfo = () => ({
      ...{ total: 8 * 1024 * 1024, free: 100 * 1024 },
      ...{ fileBacked: 2000 * 1024, purgeable: 300 * 1024 },
    })
    try {
      expect(freeMemoryMB('darwin')).toBe(2400)
    } finally {
      delete process_.getSystemMemoryInfo
    }
    expect(freeMemoryMB('win32')).toBeGreaterThan(0)
  })
})

describe('index.ts (read as text: it needs a running Electron)', () => {
  const index = readFileSync(
    fileURLToPath(new URL('../src/main/index.ts', import.meta.url)),
    'utf8',
  )
  const between = (start: string, end: string) => {
    const from = index.indexOf(start)
    expect(from, start).toBeGreaterThan(0)
    return index.slice(from, index.indexOf(end, from))
  }

  it('asks before quitting first of all, and ends the work on every way out', () => {
    const quit = between("app.on('before-quit'", 'markAppShuttingDown')
    expect(quit.indexOf('workHoldsQuit()')).toBeLessThan(quit.indexOf('recordingHoldsQuit()'))
    expect(between('function releaseAppResources', '\n}\n')).toContain('projectWork.close()')
    expect(between("process.on('exit'", '\n})')).toContain('projectWork.close()')
    expect(between('markShuttingDown: () => {', '\n  },')).toContain('workSystemIsEnding()')
    expect(between('  turnedOff: () => {', '\n  },')).toContain('projectWork.aiOff()')
  })

  it('has every rename and every change of the tabs go to both services of the projects', () => {
    // one place tells of a move, so none is forgotten
    expect(index.match(/projectBundles\.moved\(/g)).toHaveLength(1)
    expect(index.match(/projectFileMoved\(/g)!.length).toBeGreaterThan(4)
    const changed = (name: string) => index.match(new RegExp(`${name}\\.tabsChanged\\(\\)`, 'g'))
    expect(changed('projectWork')).toHaveLength(changed('projectBundles')!.length)
    const forgotten = (name: string) => index.match(new RegExp(`${name}\\.forget\\(id\\)`, 'g'))
    expect(forgotten('projectWork')).toHaveLength(forgotten('projectBundles')!.length)
  })

  it('gives the Drive guard, the guide and the tools what the work knows', () => {
    const drive = between('driveService = registerDriveIpc({', '\n  })')
    expect(drive).toContain('madeFromDrive: (path) => projectWork.isFromDrive(path)')
    expect(drive).toContain('taskHoldsDrive: (taskId) => projectWork.taskHoldsDrive(taskId)')
    const bundles = between('new ProjectBundles({', '\n})')
    expect(bundles).toContain('projectWork.documentsRead(projectId, folder)')
    expect(bundles).toContain('projectWork.aligning(projectId, path)')
    expect(bundles).toContain('aiNotices: () => projectWork.notices')
    expect(bundles).toContain('projectWork.runSheet(')
    const work = between('new ShellProjectWork({', '\n})')
    expect(work).toContain('reviser: () => projectBundles.reviser')
    expect(work).toContain('noticesChanged: () => projectBundles.saveNotices.update()')
    expect(work).toMatch(/projectWorkspace\.open\(projectId, \{ view: 'changes', path \}\)/)
    const services = between('function projectFolderServices()', '\n}\n')
    expect(services).toContain('workNow: (projectId) => projectWork.now(projectId)')
    expect(services).toContain('noteGiven: (owner, paths) => projectWork.noteGiven(owner, paths)')
  })
})
