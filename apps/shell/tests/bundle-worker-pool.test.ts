/** The threads documents are read in: which one, how many, and what happens when one dies */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  WorkerPool,
  WorkFailed,
  type WorkerPoolOptions,
} from '../src/main/projects/bundle/worker-pool'

const DOUBLE = join(__dirname, 'bundle-worker-double.mjs')
const LARGE = 3 * 1024 * 1024

interface Told {
  path: string
  threadId: number
  answered: number
  began: number
  ended: number
  sidecar: string
}

let pool: WorkerPool | null = null
const start = (options: WorkerPoolOptions = {}, worker = DOUBLE) =>
  (pool = new WorkerPool(worker, options))
afterEach(() => {
  pool?.close()
  pool = null
})

const ask = async (path: string, size = 0): Promise<Told> =>
  (await pool!.run<'hashOf'>({ kind: 'hashOf', path }, { path, size })) as unknown as Told
const failure = (path: string) =>
  ask(path).then(
    () => 'answered',
    (error: unknown) => (error instanceof WorkFailed ? error.why : `other: ${String(error)}`),
  )

describe('the workers', () => {
  it('are two at most, and a document stays with the one it came to first', async () => {
    start()
    const names = ['a', 'b', 'c', 'd', 'e', 'f']
    const first = await Promise.all(names.map((name) => ask(name)))
    expect(new Set(first.map(({ threadId }) => threadId)).size).toBe(2)
    const again = await Promise.all([...names].reverse().map((name) => ask(name)))
    for (const { path, threadId } of again) {
      expect(threadId).toBe(first.find((told) => told.path === path)!.threadId)
    }
    // no native helper is started from inside them
    expect(first[0]!.sidecar).toBe('0')
  })

  it('answer one request at a time', async () => {
    start()
    const told = await Promise.all([ask('slow'), ask('slow'), ask('slow')])
    expect(told[1]!.began).toBeGreaterThanOrEqual(told[0]!.ended)
    expect(told[2]!.began).toBeGreaterThanOrEqual(told[1]!.ended)
  })

  it('never work on two large files at once', async () => {
    start()
    const [a, b, small] = await Promise.all([
      ask('slow a', LARGE),
      ask('slow b', LARGE),
      ask('slow small'),
    ])
    expect(b.began >= a.ended || a.began >= b.ended).toBe(true)
    // a small one does not wait for them
    expect(small.path).toBe('slow small')
  })

  it('are ended when there is no work for a while, and started again', async () => {
    start({ idleMs: 60 })
    const first = await ask('a')
    const soon = await ask('a')
    expect(soon.threadId).toBe(first.threadId)
    await new Promise((resolve) => setTimeout(resolve, 300))
    const later = await ask('a')
    expect(later.threadId).not.toBe(first.threadId)
    expect(later.answered).toBe(1)
  })
})

describe('a worker that is lost', () => {
  it('takes only the document it was at with it', async () => {
    start()
    const told = await Promise.all([failure('throws'), ask('a'), ask('b'), ask('c'), ask('d')])
    expect(told[0]).toBe('crashed')
    expect(told.slice(1).map((one) => (one as Told).path)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('is replaced, and the document is tried once more', async () => {
    start()
    const dir = mkdtempSync(join(tmpdir(), 'bundle-pool-'))
    try {
      expect((await ask(join(dir, 'once'))).answered).toBe(1)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('may have been too slow', async () => {
    start({ timeLimits: { read: 200, rewrite: 10_000 } })
    const began = Date.now()
    const [hung, next] = await Promise.all([failure('hangs'), ask('a')])
    expect(hung).toBe('late')
    expect(Date.now() - began).toBeGreaterThanOrEqual(390)
    expect(next.path).toBe('a')
    expect((await ask('b')).path).toBe('b')
  })

  it('may have run out of its own memory, not of the process', async () => {
    start({ heapLimitMb: 32 })
    expect(await failure('fills')).toBe('memory')
    expect((await ask('a')).path).toBe('a')
  })

  it('may never have started', async () => {
    start({}, join(__dirname, 'no-such-worker.mjs'))
    expect(await failure('a')).toBe('crashed')
  })
})

describe('a request', () => {
  it('that fails in the worker is not tried again, and the worker goes on', async () => {
    start()
    const first = await ask('a')
    expect(await failure('fails')).toBe('failed')
    expect((await ask('a')).threadId).toBe(first.threadId)
  })

  it('ends with the pool', async () => {
    start()
    const waiting = [failure('hangs'), failure('a'), failure('b'), failure('c')]
    pool!.close()
    expect(await Promise.all(waiting)).toEqual(Array(4).fill('closed'))
    expect(await failure('d')).toBe('closed')
  })
})
