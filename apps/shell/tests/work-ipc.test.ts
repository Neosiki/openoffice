/** Who may ask what about the work of a project, and with which words */
import {
  PROJECT_WORK_CHANNELS,
  PROJECT_WORK_EVENTS,
  type WorkCounts,
} from '@genoffice/project-store/work-api'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProjectWindow } from '../src/main/projects/project-ipc'
import { PROJECT_SCOPE_UNKNOWN } from '../src/main/projects/project-tools'
import {
  registerProjectWorkIpc,
  WORK_IPC_BAD_REQUEST,
  WORK_IPC_REFUSED,
  type WorkIpcController,
} from '../src/main/projects/work/ipc'
import { WorkApp } from './helpers/work-app'

const [HOME, TAB, OTHER_TAB, EDITOR, STRANGER] = [1, 2, 3, 4, 9]
type Method = keyof typeof PROJECT_WORK_CHANNELS
const METHODS = Object.keys(PROJECT_WORK_CHANNELS) as Method[]
const OF_RUN: Method[] = ['request', 'proposeRule']

let calls: [string, ...unknown[]][]
let sent: [number, string, unknown][]
let gone: Set<number>
let controller: WorkIpcController
const handlers = new Map<string, (sender: number, args: unknown) => unknown>()
const left = vi.fn()
const NONE: WorkCounts = { asking: 0, stopped: 0, writing: 0, made: 0 }

beforeEach(() => {
  vi.useFakeTimers()
  calls = []
  sent = []
  gone = new Set()
  handlers.clear()
  left.mockClear()
  const part = () =>
    new Proxy({} as never, {
      get: (_target, name: string) =>
        vi.fn((...args: unknown[]) => {
          calls.push([name, ...args])
          return name === 'counts' ? { p1: NONE, p2: NONE } : { status: 'ok' }
        }),
    })
  const windows = new Map<number, ProjectWindow>([
    [HOME, { kind: 'home' }],
    [TAB, { kind: 'project', projectId: 'p1' }],
    [OTHER_TAB, { kind: 'project', projectId: 'p2' }],
    [EDITOR, { kind: 'editor', editor: 'docs', docPath: 'C:\\p1\\a.docx' }],
  ])
  controller = registerProjectWorkIpc({
    work: () => ({ service: part(), rules: part(), load: async () => {}, left }),
    handle: (channel, handler) => void handlers.set(channel, handler),
    windowOf: (sender) => windows.get(sender) ?? null,
    send: (target, channel, payload) => {
      if (gone.has(target)) return false
      sent.push([target, channel, payload])
      return true
    },
    scopes: () => ({
      projectOf: (owner, raw) => {
        const { scope } = raw as { scope: string }
        if (owner !== TAB || !scope.startsWith('of-')) throw new Error('not held')
        return scope.slice(3)
      },
    }),
    openTab: (projectId) => (projectId === 'p1' ? TAB : null),
  })
})
afterEach(() => vi.useRealTimers())

const ask = async (sender: number, method: Method, args?: unknown) =>
  handlers.get(PROJECT_WORK_CHANNELS[method])!(sender, args)
const ARGS: Partial<Record<Method, object>> = {
  editPlan: { planId: 'plan', edit: { restore: true } },
  reflect: { path: 'a.docx' },
  keepAsIs: { path: 'a.docx' },
  start: { planId: 'plan', mode: 'turn', ask: true },
  question: { id: 'd1' },
  answer: { id: 'd1', answer: { kind: 'skip' } },
  setSettings: { settings: { ask: false } },
  startDraft: { about: 'a hike' },
  addRules: { rules: ['Be brief.'] },
  rules: { ids: ['r1'] },
  settleRule: { id: 'r1', take: true },
  request: { scope: 'of-p1', chatId: 'c1', said: 'x', documents: [] },
  proposeRule: { scope: 'of-p1', rule: 'x' },
}
const of = (method: Method, projectId = 'p1') => ({ projectId, ...ARGS[method] })

describe('the asking window', () => {
  it('of the project itself may ask everything', async () => {
    expect([...handlers.keys()].sort()).toEqual(Object.values(PROJECT_WORK_CHANNELS).sort())
    for (const method of METHODS) await ask(TAB, method, of(method))
    expect(calls).toHaveLength(METHODS.length)
  })

  it.each([
    ['home', HOME],
    ['an editor', EDITOR],
    ['a stranger', STRANGER],
  ])('%s may ask nothing about one project', async (_who, sender) => {
    for (const method of METHODS) {
      if (method === 'counts') continue
      await expect(ask(sender, method, of(method)), method).rejects.toThrow(WORK_IPC_REFUSED)
    }
    expect(calls).toEqual([])
  })

  it('of another project is refused, whatever it names', async () => {
    for (const method of METHODS) {
      if (method === 'counts') continue
      await expect(ask(OTHER_TAB, method, of(method)), method).rejects.toThrow(
        OF_RUN.includes(method) ? PROJECT_SCOPE_UNKNOWN : WORK_IPC_REFUSED,
      )
    }
    expect(calls).toEqual([])
  })

  it('gets the numbers of all projects at home, of its own in a tab, and none elsewhere', async () => {
    expect(await ask(HOME, 'counts')).toEqual({ p1: NONE, p2: NONE })
    expect(await ask(TAB, 'counts')).toEqual({ p1: NONE })
    await expect(ask(EDITOR, 'counts')).rejects.toThrow(WORK_IPC_REFUSED)
  })
})

describe('the run of an AI', () => {
  it('names a scope this window holds, and its project comes from there alone', async () => {
    const args = { ...ARGS.request, projectId: 'p2' }
    await ask(TAB, 'request', args)
    expect(calls).toMatchObject([['request', { projectId: 'p1', window: TAB, scope: 'of-p1' }]])
    for (const scope of ['of-p2', 'made-up', undefined, 7]) {
      await expect(ask(TAB, 'request', { ...args, scope })).rejects.toThrow(PROJECT_SCOPE_UNKNOWN)
    }
    expect(calls).toHaveLength(1)
  })

  it('hears what is wrong with its input in words, and only known parts are passed on', async () => {
    const request = (more: object) => ask(TAB, 'request', { ...ARGS.request, ...more })
    expect(await request({ documents: 'A' })).toMatchObject({ status: 'invalid' })
    expect(await request({ documents: [{ name: 'A' }] })).toMatchObject({ status: 'invalid' })
    const wrong = { name: 'A', format: 'md', what: 'x', path: 5 }
    expect(await request({ documents: [wrong] })).toMatchObject({ status: 'invalid' })
    expect(await request({ documents: [], values: [{ name: 'x' }] })).toMatchObject({
      status: 'invalid',
    })
    expect(calls).toEqual([])
    const known = { name: 'A', format: 'md', what: 'x', from: ['a.md'] }
    const change = { how: 'edit', path: 'a.md', summary: 'short', name: '', format: '', what: 'x' }
    const documents = [{ ...known, folder: 'C:/x', path: '' }, change]
    await request({ documents, answer: '  ' })
    expect((calls[0]![1] as { documents: unknown }).documents).toEqual([known, change])
    expect(calls[0]![1]).not.toHaveProperty('answer')
  })
})

describe('arguments', () => {
  const BAD: [Method, object][] = [
    ['open', { projectId: '../p1' }],
    ['editPlan', { edit: { remove: '../x' } }],
    ['editPlan', { edit: { value: 0, raw: 'x' } }],
    ['editPlan', { edit: { value: 'v', raw: 5 } }],
    ['editPlan', { edit: {} }],
    ['editPlan', { edit: { way: { id: 'd1', how: 'edit' } } }],
    ['editPlan', { edit: { way: { id: '../x', how: 'new' } } }],
    ['editPlan', { edit: { move: 5 } }],
    ['start', { mode: 'all' }],
    ['start', { ask: 1 }],
    ['stop', { id: 4 }],
    ['resume', { id: '' }],
    ['question', { id: undefined }],
    ['setSettings', { settings: { mode: 'x' } }],
    ['setSettings', { settings: undefined }],
    ['startDraft', { about: 3 }],
    ['startDraft', { paths: 'a.md' }],
    ['addRules', { rules: [1] }],
    ['settleRule', { take: 'yes' }],
  ]
  it.each([
    { way: { id: 'd1', how: 'new' } },
    { way: { id: 'd1', how: 'copy' } },
    { move: 'a.md' },
  ])('an edit of the plan is passed on: %j', async (edit) => {
    await ask(TAB, 'editPlan', { ...of('editPlan'), edit: { ...edit, more: 1 } })
    expect(calls).toEqual([['editPlan', 'p1', 'plan', edit]])
  })

  it.each(BAD)('%s refuses %j', async (method, wrong) => {
    await expect(ask(TAB, method, { ...of(method), ...wrong })).rejects.toThrow()
    await expect(ask(TAB, method, null)).rejects.toThrow(WORK_IPC_BAD_REQUEST)
    expect(calls).toEqual([])
  })
})

describe('events', () => {
  it('reach the tab of the project and home, many changes as one', async () => {
    await ask(TAB, 'open', { projectId: 'p1' })
    await ask(OTHER_TAB, 'open', { projectId: 'p2' })
    await ask(HOME, 'counts')
    for (let n = 0; n < 50; n += 1) controller.changed('p1')
    expect(sent).toEqual([])
    vi.advanceTimersByTime(100)
    const event = [PROJECT_WORK_EVENTS.onChanged, { projectId: 'p1' }]
    expect(sent).toEqual([
      [TAB, ...event],
      [HOME, ...event],
    ])
    gone.add(HOME)
    controller.forget(TAB)
    expect(left).toHaveBeenCalledWith('p1')
    sent = []
    controller.changed('p1')
    vi.advanceTimersByTime(100)
    expect(sent).toEqual([])
  })

  it('a view waits until the page of the tab listens, and nothing is asked of a project that is gone', async () => {
    controller.show('p1', 'question', 'd1')
    controller.show('p9', 'documents')
    expect(sent).toEqual([])
    await ask(TAB, 'open', { projectId: 'p1' })
    const shown = [TAB, PROJECT_WORK_EVENTS.onShowWork]
    expect(sent).toEqual([[...shown, { projectId: 'p1', view: 'question', id: 'd1' }]])
    controller.show('p1', 'documents')
    expect(sent[1]).toEqual([...shown, { projectId: 'p1', view: 'documents' }])
  })
})

describe('with the work itself', () => {
  it('a request from a real scope begins, and a draft or run of the main process has none a window can name', async () => {
    vi.useRealTimers()
    const app = await WorkApp.open()
    const real = new Map<string, (sender: number, args: unknown) => unknown>()
    registerProjectWorkIpc({
      work: () => app.work,
      handle: (channel, handler) => void real.set(channel, handler),
      windowOf: () => ({ kind: 'project', projectId: app.id }),
      send: () => true,
      scopes: () => app.scopes,
      openTab: () => null,
    })
    const request = (sender: number, args: object) =>
      real.get(PROJECT_WORK_CHANNELS.request)!(sender, {
        ...{ said: 'x', documents: [{ name: 'A', format: 'md', what: 'x' }] },
        ...args,
      })
    const { scope, chatId } = await app.say()
    const ofTask = await app.tools.openScope('d1', { projectId: app.id })
    await expect(request(1, { chatId, scope: ofTask })).rejects.toThrow(PROJECT_SCOPE_UNKNOWN)
    expect(await request(1, { chatId, scope })).toEqual({ status: 'started', count: 1 })
    await app.until(() => app.happened('finished').length === 1)
    await app.end()
  })
})
