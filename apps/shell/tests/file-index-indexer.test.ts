import type { ParseSidecarClient } from '@genoffice/file-parse'
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileIndexer, type IndexerSources } from '../src/main/file-index/indexer'
import { FileIndexStore } from '../src/main/file-index/store'

// the worker double never answers the extraction for poison.pdf, so these tests
// only pass once a wedged request fails on timeout and the queue moves on to
// the files behind it
const WORKER = join(__dirname, 'file-index-test-worker.mjs')

let dir: string
let storeDir: string
let store: FileIndexStore
let indexer: FileIndexer | null

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'genoffice-indexer-'))
  storeDir = mkdtempSync(join(tmpdir(), 'genoffice-indexer-db-'))
  mkdirSync(join(dir, 'hang'))
  writeFileSync(join(dir, 'hang', 'poison.pdf'), 'unparseable')
  mkdirSync(join(dir, 'good'))
  writeFileSync(join(dir, 'good', 'notes.md'), 'searchable body text')
  store = new FileIndexStore(join(storeDir, 'index.db'))
})
afterEach(() => {
  indexer?.stop()
  indexer = null
  store.close()
  rmSync(dir, { recursive: true, force: true })
  rmSync(storeDir, { recursive: true, force: true })
})

const indexerWithShortTimeout = () =>
  new FileIndexer(store, WORKER, { roots: () => [dir], extraPaths: () => [] }, 400, 1024, {
    useSidecar: false,
  })

const notesPath = () => join(dir, 'good', 'notes.md')
const poisonPath = () => join(dir, 'hang', 'poison.pdf')

describe('FileIndexer wedged-worker recovery', () => {
  it('fails a hung extraction on timeout and keeps indexing the rest of the queue', async () => {
    indexer = indexerWithShortTimeout()
    const started = Date.now()
    await indexer.scan()
    await vi.waitFor(
      () => {
        expect(store.listAll().get(poisonPath())?.status).toBe('error')
      },
      { timeout: 5_000, interval: 25 },
    )
    const settleMs = Date.now() - started
    expect(store.listAll().get(notesPath())?.status).toBe('ok')
    expect(indexer.progress()).toMatchObject({ pending: 0, scanning: false })
    // the queue waited out the injected 400ms wedge, then finished
    expect(settleMs).toBeGreaterThanOrEqual(400)
    expect(settleMs).toBeLessThan(5_000)
    console.log('settle ms:', settleMs)
  })

  it('still runs scans and extractions after a timed-out request', async () => {
    indexer = indexerWithShortTimeout()
    await indexer.scan()
    await vi.waitFor(
      () => {
        expect(indexer!.progress().pending).toBe(0)
      },
      { timeout: 5_000, interval: 25 },
    )
    expect(store.listAll().get(notesPath())?.status).toBe('ok')
    // an unchanged error row is not re-queued; the rescan itself must not wedge
    await indexer.scan()
    await vi.waitFor(
      () => {
        expect(indexer!.progress()).toMatchObject({ pending: 0, scanning: false })
      },
      { timeout: 5_000, interval: 25 },
    )
    expect(store.listAll().get(notesPath())?.status).toBe('ok')
  })
})

// A first file that needs no waiting ends the drain before the rest of the scan
// is enqueued. `nameOnly` is asked with the files in the order they are about to
// be enqueued, so each test picks the first one there, whatever order the walk
// returned.
describe('FileIndexer queue after a first file that finishes at once', () => {
  let files: string[]

  beforeEach(() => {
    rmSync(poisonPath())
    for (const name of ['a.md', 'b.md', 'c.md']) writeFileSync(join(dir, name), 'x')
    files = [notesPath(), ...['a.md', 'b.md', 'c.md'].map((name) => join(dir, name))]
  })

  const indexerWith = (nameOnly: NonNullable<IndexerSources['nameOnly']>) =>
    new FileIndexer(
      store,
      WORKER,
      { roots: () => [dir], extraPaths: () => [], nameOnly },
      400,
      1024,
      {
        useSidecar: false,
      },
    )
  const statuses = (paths: readonly string[]) => paths.map((p) => store.listAll().get(p)?.status)

  it.each(['cloud-only', 'deleted after the scan'])('indexes the rest: %s', async (kind) => {
    let first = ''
    indexer = indexerWith(async (paths) => {
      first = paths[0]!
      if (kind === 'cloud-only') return new Set([first])
      rmSync(first)
      return new Set()
    })
    await indexer.scan()
    await vi.waitFor(
      () => expect(indexer!.progress()).toMatchObject({ pending: 0, scanning: false }),
      { timeout: 2_000, interval: 20 },
    )
    const rest = files.filter((p) => p !== first)
    expect(rest).toHaveLength(3)
    expect(statuses(rest)).toEqual(['ok', 'ok', 'ok'])
    expect(statuses([first])).toEqual([kind === 'cloud-only' ? 'cloud' : undefined])
  })

  it('does not start again once stopped', async () => {
    indexer = indexerWith(async (paths) => new Set(paths))
    const upsert = vi.spyOn(store, 'upsert')
    upsert.mockImplementationOnce(() => indexer!.stop())
    await indexer.scan()
    await new Promise((r) => setTimeout(r, 50))
    expect(upsert).toHaveBeenCalledTimes(1)
  })

  it('stays within the concurrency bound when one slot fails, and still finishes the queue', async () => {
    const path = (name: string) => join(dir, name)
    const listed = (p: string) => {
      const st = statSync(p)
      return { path: p, mtimeMs: st.mtimeMs, sizeBytes: st.size }
    }
    // a format the sidecar extracts, so every extraction is counted below
    for (const name of ['slow.csv', 'a.csv', 'b.csv', 'c.csv']) writeFileSync(path(name), 'x')
    let running = 0
    let most = 0
    let release = (): void => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const sidecar = {
      // the first file finishes at once, the next keeps one slot busy, and the
      // other slot fails on the one that is gone
      scanDir: async () => ({
        files: [
          listed(notesPath()),
          listed(path('slow.csv')),
          { path: path('gone.csv'), mtimeMs: 1, sizeBytes: 1 },
          ...['a.csv', 'b.csv', 'c.csv'].map((name) => listed(path(name))),
        ],
        truncated: false,
      }),
      extractFile: async (req: { path: string }) => {
        most = Math.max(most, ++running)
        await (req.path === path('slow.csv') ? held : new Promise((r) => setTimeout(r, 20)))
        running--
        return { status: 'ok', text: 'body' }
      },
      stop: () => {},
    } as unknown as ParseSidecarClient
    const ix = new FileIndexer(
      store,
      WORKER,
      {
        roots: () => [dir],
        extraPaths: () => [],
        nameOnly: async () => new Set([notesPath()]),
      },
      400,
      1024,
      { sidecarClient: sidecar, concurrency: 2 },
    )
    indexer = ix
    const remove = store.remove.bind(store)
    vi.spyOn(store, 'remove').mockImplementation((paths) => {
      if (paths.includes(path('gone.csv'))) throw new Error('database is locked')
      remove(paths)
    })
    // drain() is not awaited by its callers: collect its failures instead of
    // leaving them to the process
    const failures: unknown[] = []
    const inner = ix as unknown as { drain: () => Promise<void> }
    const drain = inner.drain.bind(ix)
    inner.drain = () => drain().catch((e: unknown) => void failures.push(e))

    await ix.scan()
    await new Promise((r) => setTimeout(r, 100))
    release()
    await vi.waitFor(() => expect(ix.progress().pending).toBe(0), { timeout: 2_000, interval: 20 })
    expect(statuses(['slow.csv', 'a.csv', 'b.csv', 'c.csv'].map(path))).toEqual([
      'ok',
      'ok',
      'ok',
      'ok',
    ])
    expect(most).toBeGreaterThan(0)
    expect(most).toBeLessThanOrEqual(2)
    expect(failures).toEqual([new Error('database is locked')])
  })
})
