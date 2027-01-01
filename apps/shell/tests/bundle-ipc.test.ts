/** Who may ask what about a project's linked documents, and with which words */
import { PROJECT_BUNDLE_CHANNELS, PROJECT_BUNDLE_EVENTS } from '@genoffice/project-store/bundle-api'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BUNDLE_IPC_BAD_REQUEST,
  BUNDLE_IPC_REFUSED,
  registerProjectBundleIpc,
  type BundleIpcController,
} from '../src/main/projects/bundle/ipc'
import type { BundleService } from '../src/main/projects/bundle/service'
import type { ProjectWindow } from '../src/main/projects/project-ipc'
import { PROJECT_SCOPE_UNKNOWN } from '../src/main/projects/project-tools'

const HOME = 1
const TAB = 2
const OTHER_TAB = 3
const EDITOR = 4
const STRANGER = 9

type Method = keyof typeof PROJECT_BUNDLE_CHANNELS
const METHODS = Object.keys(PROJECT_BUNDLE_CHANNELS) as Method[]

let calls: [string, ...unknown[]][]
let sent: [number, string, unknown][]
let gone: Set<number>
let listening: number[]
let controller: BundleIpcController
const handlers = new Map<string, (sender: number, args: unknown) => unknown>()

beforeEach(() => {
  calls = []
  sent = []
  gone = new Set()
  listening = []
  handlers.clear()
  const service = new Proxy({} as BundleService, {
    get: (_target, name: string) =>
      vi.fn((...args: unknown[]) => {
        calls.push([name, ...args])
        return name === 'lastCounts'
          ? { p1: { old: 1, unconfirmed: 0 }, p2: { old: 2, unconfirmed: 0 } }
          : { status: 'ok' }
      }),
  })
  const windows = new Map<number, ProjectWindow>([
    [HOME, { kind: 'home' }],
    [TAB, { kind: 'project', projectId: 'p1' }],
    [OTHER_TAB, { kind: 'project', projectId: 'p2' }],
    [EDITOR, { kind: 'editor', editor: 'docs', docPath: 'C:\\p1\\a.docx' }],
  ])
  controller = registerProjectBundleIpc({
    service: () => service,
    handle: (channel, handler) => void handlers.set(channel, handler),
    windowOf: (sender) => windows.get(sender) ?? null,
    send: (target, channel, payload) => {
      if (gone.has(target)) return false
      sent.push([target, channel, payload])
      return true
    },
    listens: (sender) => void listening.push(sender),
    scopes: () => ({
      projectOf: (owner, raw) => {
        const { scope } = raw as { scope?: unknown }
        if (scope === 'mine' && owner === TAB) return 'p1'
        if (scope === 'theirs' && owner === TAB) return 'p2'
        if (scope === 'starred') return null
        throw new Error('unknown scope')
      },
    }),
  })
})

/** The answer, or what the request was refused with */
const ask = (sender: number, method: Method, args?: unknown): unknown => {
  try {
    return handlers.get(PROJECT_BUNDLE_CHANNELS[method])!(sender, args)
  } catch (error) {
    return (error as Error).message
  }
}

/** A request of every kind that is right in every part */
const RIGHT: Record<Method, Record<string, unknown>> = {
  open: {},
  saveShared: { shared: { kind: 'date', name: '날짜', raw: '2027-03-21' } },
  setWas: { id: 'day', raw: '2027-03-13' },
  setShort: { id: 'hall', short: '회관' },
  removeShared: { id: 'day' },
  unlinkShared: { id: 'day' },
  acceptLinked: { id: 'day' },
  suggestions: {},
  addSuggestions: { items: [{ key: 'date:2027-03-13', name: '', link: false }] },
  dismissSuggestion: { key: 'date:2027-03-13' },
  pickable: {},
  setRoles: { documents: [{ path: '안/a.md', role: 'made' }] },
  seenMove: { path: 'a.md' },
  preview: { shared: ['day'], path: 'a.md' },
  apply: { previewId: 'x', placeIds: ['y'] },
  keep: { previewId: 'x', placeIds: ['y'] },
  forgetKept: { shared: 'day' },
  answerDiffers: { path: 'a.md', answer: 'keep' },
  changes: { path: 'a.md' },
  confirmChanges: { path: 'a.md' },
  takeLeft: { path: 'a.md', run: 'x', left: '1' },
  revert: { path: 'a.md', force: false },
  undoRevert: { path: 'a.md', force: true },
  exportCopy: { path: 'a.md' },
  proposals: { ids: ['x'] },
  settleProposal: { id: 'x', answer: { accept: [0] } },
  openDocument: { path: 'a.md' },
  propose: { scope: 'mine', items: [{ name: '날짜', kind: 'date', raw: '2027-03-21' }] },
  lastCounts: {},
  openWorkspace: { view: 'align' },
}

describe('who may ask', () => {
  it('a project tab: everything about its own project', () => {
    for (const method of METHODS) {
      calls = []
      ask(TAB, method, { projectId: 'p1', ...RIGHT[method] })
      expect([method, calls.length, calls[0]?.[0]]).toEqual([method, 1, method])
      if (method !== 'lastCounts') expect(calls[0]![1]).toBe('p1')
    }
    expect(ask(TAB, 'lastCounts')).toEqual({ p1: { old: 1, unconfirmed: 0 } })
  })

  it('a project tab: nothing about another project', () => {
    for (const method of METHODS.filter((each) => each !== 'propose' && each !== 'lastCounts')) {
      const answer = ask(TAB, method, { projectId: 'p2', ...RIGHT[method] })
      expect([method, answer]).toEqual([method, BUNDLE_IPC_REFUSED])
    }
    expect(calls).toEqual([])
  })

  it('home: the numbers of its list, and to open a tab', () => {
    for (const method of METHODS) {
      const answer = ask(HOME, method, { projectId: 'p1', ...RIGHT[method] })
      const may = method === 'lastCounts' || method === 'openWorkspace'
      expect([method, answer === BUNDLE_IPC_REFUSED]).toEqual([method, !may])
    }
    expect(calls.map(([name]) => name)).toEqual(['lastCounts', 'openWorkspace'])
  })

  it('an editor and any other window: nothing', () => {
    for (const sender of [EDITOR, STRANGER]) {
      for (const method of METHODS) {
        const answer = ask(sender, method, { projectId: 'p1', ...RIGHT[method] })
        expect([sender, method, answer]).toEqual([sender, method, BUNDLE_IPC_REFUSED])
      }
    }
    expect(calls).toEqual([])
  })

  it('a proposal names a run of the asking tab, never a project', () => {
    const items = RIGHT.propose.items
    for (const scope of ['theirs', 'starred', 'made up', undefined]) {
      const answer = ask(TAB, 'propose', { projectId: 'p1', scope, items })
      expect([scope, answer]).toEqual([scope, PROJECT_SCOPE_UNKNOWN])
    }
    expect(ask(OTHER_TAB, 'propose', { scope: 'mine', items })).toBe(PROJECT_SCOPE_UNKNOWN)
    expect(calls).toEqual([])
  })
})

describe('what a request may hold', () => {
  const PATHS = ['../a.md', '/a.md', 'C:/a.md', 'a\\b.md', 'a/./b.md', '', 'a.md ', 7, null]

  it('paths below the folder only', () => {
    const named: [Method, (path: unknown) => Record<string, unknown>][] = [
      ['setRoles', (path) => ({ documents: [{ path, role: 'made' }] })],
      ['forgetKept', (path) => ({ path })],
      ['preview', (path) => ({ path })],
      ['answerDiffers', (path) => ({ path, answer: 'keep' })],
      ['takeLeft', (path) => ({ path, run: 'x', left: '1' })],
      ['revert', (path) => ({ path, force: true })],
      ['undoRevert', (path) => ({ path, force: true })],
      ...(['seenMove', 'changes', 'confirmChanges', 'exportCopy', 'openDocument'] as const).map(
        (method): [Method, (path: unknown) => Record<string, unknown>] => [
          method,
          (path) => ({ path }),
        ],
      ),
    ]
    for (const [method, args] of named) {
      for (const path of PATHS) {
        const answer = ask(TAB, method, { projectId: 'p1', ...args(path) })
        expect([method, path, answer]).toEqual([method, path, BUNDLE_IPC_BAD_REQUEST])
      }
    }
    expect(calls).toEqual([])
  })

  it('nothing of another shape', () => {
    const wrong: [Method, Record<string, unknown>][] = [
      ['open', { projectId: '../p1' }],
      ['saveShared', { shared: { kind: 'place', name: '', raw: '' } }],
      ['saveShared', { shared: { kind: 'text', name: 1, raw: '' } }],
      ['saveShared', { shared: { kind: 'text', name: '', raw: 'x'.repeat(20_000) } }],
      ['saveShared', { shared: { kind: 'text', name: '', raw: '', ai: 'no' } }],
      ['setWas', { id: 'a b', raw: '' }],
      ['addSuggestions', { items: {} }],
      ['addSuggestions', { items: [{ key: 'x', name: '' }] }],
      ['setRoles', { documents: [{ path: 'a.md', role: 'owner' }] }],
      ['apply', { previewId: 'x', placeIds: [1] }],
      ['apply', { previewId: 'x' }],
      ['answerDiffers', { path: 'a.md', answer: 'write' }],
      ['takeLeft', { path: 'a.md', run: 'x' }],
      ['takeLeft', { path: 'a.md', run: '../x', left: '1' }],
      ['takeLeft', { path: 'a.md', run: 'x', left: 1 }],
      ['revert', { path: 'a.md' }],
      ['settleProposal', { id: 'x', answer: 'accept' }],
      ['settleProposal', { id: 'x', answer: { accept: [0.5] } }],
      ['openWorkspace', { view: 'agent' }],
      ['openWorkspace', { view: 'changes', path: 'a.md' }],
    ]
    for (const [method, args] of wrong) {
      const answer = ask(TAB, method, { projectId: 'p1', ...args })
      expect([method, args, answer]).toEqual([method, args, BUNDLE_IPC_BAD_REQUEST])
    }
    expect(ask(TAB, 'open')).toBe(BUNDLE_IPC_BAD_REQUEST)
    expect(ask(TAB, 'open', 'p1')).toBe(BUNDLE_IPC_BAD_REQUEST)
    expect(calls).toEqual([])
  })

  it('passes on only what the contract names', () => {
    const shared = { kind: 'text', name: '장소', raw: '회관', was: [], path: 'C:/x' }
    ask(TAB, 'saveShared', { projectId: 'p1', shared })
    expect(calls[0]).toEqual(['saveShared', 'p1', { kind: 'text', name: '장소', raw: '회관' }])
  })

  it('tells an AI what is wrong with its changes', () => {
    const propose = (items: unknown) => ask(TAB, 'propose', { scope: 'mine', items })
    expect(propose('날짜')).toMatchObject({ status: 'invalid', why: expect.stringMatching(/list/) })
    expect(propose([{ name: '날짜', raw: '2027' }])).toMatchObject({
      status: 'invalid',
      why: expect.stringMatching(/kind/),
    })
    expect(calls).toEqual([])
    // models write a number for an amount, and null for nothing
    propose([{ id: null, name: '총예산', kind: 'amount', raw: 5000, short: null, secret: 1 }])
    expect(calls[0]).toEqual(['propose', 'p1', [{ name: '총예산', kind: 'amount', raw: '5000' }]])
  })
})

describe('telling the windows', () => {
  it('reaches the tabs of the project and home, once they asked', () => {
    controller.changed('p1')
    expect(sent).toEqual([])
    ask(TAB, 'open', { projectId: 'p1' })
    ask(OTHER_TAB, 'open', { projectId: 'p2' })
    ask(HOME, 'lastCounts')
    expect(listening).toEqual([TAB, OTHER_TAB])
    controller.changed('p1')
    const event = [PROJECT_BUNDLE_EVENTS.onChanged, { projectId: 'p1' }]
    expect(sent).toEqual([
      [TAB, ...event],
      [HOME, ...event],
    ])
  })

  it('ends with the window, and the service lets go of the project', () => {
    ask(TAB, 'open', { projectId: 'p1' })
    calls = []
    gone.add(TAB)
    controller.changed('p1')
    expect(calls).toEqual([['left', 'p1']])
    controller.forget(TAB)
    controller.forget(STRANGER)
    expect(calls).toHaveLength(1)
  })
})
