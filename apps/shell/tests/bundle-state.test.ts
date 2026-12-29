/** What this PC remembers of the projects between two runs of the app */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeJsonAtomic } from '@genoffice/electron-utils/atomic-write'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CloudVerdicts } from '../src/main/projects/bundle/cloud'
import { BundleState, STATE_FILE } from '../src/main/projects/bundle/state'

let dir: string
let path: string
const logged: string[] = []
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bundle-state-'))
  path = join(dir, STATE_FILE)
  logged.length = 0
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})

const state = (write = writeJsonAtomic) =>
  new BundleState({ path, write, log: (message) => void logged.push(message) })
const READ = { mtimeMs: 1.5, size: 2, hash: 'ab', hides: true }

describe('what is remembered', () => {
  it('is written a moment later, once, and is there in the next run', () => {
    vi.useFakeTimers()
    const write = vi.fn(writeJsonAtomic)
    const first = state(write)
    first.change('p', (project) => void (project.counts = { old: 3, unconfirmed: 1 }))
    first.change('p', ({ moves }) => void moves.push('a.md'))
    first.noteRead('p', 'a.md', READ)
    first.noteRead('p', 'a.md', { ...READ })
    expect(existsSync(path)).toBe(false)
    vi.advanceTimersByTime(1_000)
    expect(write).toHaveBeenCalledTimes(1)
    first.noteRead('p', 'a.md', { ...READ })
    vi.advanceTimersByTime(1_000)
    expect(write).toHaveBeenCalledTimes(1)

    const next = state()
    expect(next.of('p')).toEqual({
      counts: { old: 3, unconfirmed: 1 },
      documents: { 'a.md': READ },
      differs: [],
      cells: {},
      moves: ['a.md'],
      proposals: [],
      rules: [],
    })
    expect(next.of('q').counts).toBeNull()
  })

  it('is written at once when the app ends, and not when nothing waits', () => {
    const write = vi.fn(writeJsonAtomic)
    const own = state(write)
    own.flush()
    expect(write).not.toHaveBeenCalled()
    own.change('p', ({ cells }) => void (cells.sum = 5))
    own.flush()
    own.flush()
    expect(write).toHaveBeenCalledTimes(1)
    expect(state().of('p').cells).toEqual({ sum: 5 })
    own.change('p', ({ cells }) => void (cells.sum = 6))
    own.close()
    expect(state().of('p').cells).toEqual({ sum: 6 })
    // a reading that ends after the app does
    vi.useFakeTimers()
    own.change('p', ({ cells }) => void (cells.sum = 7))
    vi.advanceTimersByTime(1_000)
    own.close()
    expect(write).toHaveBeenCalledTimes(2)
  })

  it('stays in memory when it cannot be written', () => {
    const own = state(() => {
      throw new Error('full')
    })
    own.change('p', ({ moves }) => void moves.push('a.md'))
    own.flush()
    expect(own.of('p').moves).toEqual(['a.md'])
    expect(logged).toHaveLength(1)
  })

  it('is nothing when the file cannot be read, and the rest when a part of it cannot', () => {
    for (const text of ['', '{', '[]', '{"version":9,"projects":{"p":{"moves":["a.md"]}}}']) {
      writeFileSync(path, text)
      expect(state().of('p').moves).toEqual([])
    }
    const rule = { id: 'r', state: 'taken', text: 't' }
    const proposal = { id: 'x', state: 'open', items: [{ name: 'n', kind: 'text', value: 'v' }] }
    writeFileSync(
      path,
      JSON.stringify({
        version: 1,
        projects: {
          '../p': { moves: ['a.md'] },
          p: {
            counts: { old: -1, unconfirmed: 'x' },
            documents: { 'a.md': READ, '../b.md': READ, 'c.md': { ...READ, hides: 'no' } },
            differs: [{ path: 'a.md', id: 'day', value: 1, text: 't' }, { path: 'a.md' }, null],
            cells: { sum: 5, day: null },
            moves: ['a.md', 7, '/etc'],
            proposals: [proposal, { ...proposal, state: 'done' }, { ...proposal, items: [{}] }],
            rules: [rule, { ...rule, state: 'applied' }, { ...rule, text: 1 }, null],
          },
        },
      }),
    )
    expect(state().of('p')).toEqual({
      counts: null,
      documents: { 'a.md': READ },
      differs: [{ path: 'a.md', id: 'day', value: 1, text: 't' }],
      cells: { sum: 5 },
      moves: ['a.md'],
      proposals: [proposal],
      rules: [rule],
    })
  })

  it('holds no text of a document', () => {
    const own = state()
    own.noteRead('p', 'a.md', READ)
    own.flush()
    expect(
      Object.keys(JSON.parse(readFileSync(path, 'utf8')).projects.p.documents['a.md']),
    ).toEqual(['mtimeMs', 'size', 'hash', 'hides'])
  })
})

describe('whether a file is on this PC', () => {
  it('is asked once for a while, and of a file that was just read not at all', async () => {
    let now = 0
    const away = new Set(['b'])
    const resolve = vi.fn(
      async (paths: readonly string[]) => new Map(paths.map((each) => [each, away.has(each)])),
    )
    const cloud = new CloudVerdicts(
      resolve,
      () => now,
      () => {},
    )
    cloud.isHere('c')
    expect([...(await cloud.among(['a', 'b', 'c']))]).toEqual(['b'])
    expect(await cloud.isCloudOnly('a')).toBe(false)
    expect(await cloud.isCloudOnly('b')).toBe(true)
    expect(resolve.mock.calls).toEqual([[['a', 'b']]])
    // downloaded meanwhile
    away.clear()
    now = 60_000
    expect(await cloud.isCloudOnly('b')).toBe(false)
    expect(resolve).toHaveBeenCalledTimes(2)
    now = 10 * 60_000
    await cloud.among(['a', 'c'])
    expect(resolve).toHaveBeenLastCalledWith(['a', 'c'])
  })

  it('is taken for no when nobody can tell, and asked again', async () => {
    const answers = [new Error('no detector'), new Map(), new Map([['a', false]])]
    const cloud = new CloudVerdicts(
      async () => {
        const answer = answers.shift()!
        if (answer instanceof Error) throw answer
        return answer
      },
      () => 0,
      (message) => void logged.push(message),
    )
    expect(await cloud.isCloudOnly('a')).toBe(true)
    expect(await cloud.isCloudOnly('a')).toBe(true)
    expect(await cloud.isCloudOnly('a')).toBe(false)
    expect(logged).toHaveLength(1)
  })
})
