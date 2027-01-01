/** What this PC keeps of the work: one whole file per project, whatever happens meanwhile */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { atomicWriteFile } from '../src/main/atomic-write'
import { RECORD_VERSION, WorkRecords, type WorkRecord } from '../src/main/projects/work/records'
import { ANSWER, LIMIT, QUESTIONS, asked } from './work-world'

let dir: string
const logged: string[] = []
beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), 'work-records-')), 'project-work')
  logged.length = 0
})
afterEach(() => rmSync(join(dir, '..'), { recursive: true, force: true }))

const records = (writeFile: typeof atomicWriteFile = atomicWriteFile) =>
  new WorkRecords({ dir, writeFile, log: (message) => void logged.push(message) })
const fileOf = (id = 'p') => join(dir, `${id}.json`)
const onDisk = (id = 'p') => JSON.parse(readFileSync(fileOf(id), 'utf8'))

const job = (id: string, more = {}) => ({
  ...asked([id]).documents[0]!,
  ...{ place: 0, ai: null, state: { kind: 'waiting' }, begun: false, answered: [], read: [] },
  ...more,
})
const FULL = {
  plan: {
    ...asked(['x', 'y<x'], { answer: 'sum it up', drive: true }),
    ...{ id: 'plan', at: 1, off: ['y'], alwaysAsks: true, oneAtATime: true },
    cannot: [
      {
        ...{ id: 'z', path: 'z.docx', how: 'edit', why: 'reference' },
        document: { ...asked(['z']).documents[0]!, how: 'edit', base: 'z.docx' },
      },
      { id: 'w', path: 'w.pdf', how: 'copy', why: 'unsupported' },
    ],
    values: [
      { id: 'v', name: 'Day', kind: 'date', to: '1 May', raw: '2027-05-01', keptFromAi: true },
    ],
  },
  orders: [
    {
      ...{ id: 'o', at: 2, chatId: 'c', said: 'write', values: ['Day: 1 May'], closed: true },
      jobs: [
        job('a', {
          state: { kind: 'waiting', first: 2 },
          answered: [{ view: QUESTIONS, answer: ANSWER }],
        }),
        job('b', { state: { kind: 'writing' }, begun: true, draft: { text: 'half' }, drive: true }),
        job('c', { state: { kind: 'asking' }, question: QUESTIONS, read: ['old.docx'] }),
        job('d', {
          state: { kind: 'stopped', stop: LIMIT, at: 3 },
          ai: { provider: 'custom', endpointId: 'pc', server: 'ab' },
        }),
        job('e', { state: { kind: 'done', path: 'e.docx', seen: false } }),
        job('f', { landing: { name: 'f.docx', format: 'docx', hash: 'ab', said: 'ok' } }),
        job('g', {
          ...{ how: 'edit', base: 'sub/g.docx', summary: 'a buffet', draft: [{ at: 1 }] },
          ...{ ready: { said: 'ok' }, waited: ['unsaved', 'same-document'] },
        }),
        job('h', {
          ...{ how: 'edit', base: 'h.docx' },
          state: { kind: 'done', path: 'h.docx', seen: false, changed: { made: 4, left: 1 } },
        }),
        job('i', {
          ...{ how: 'copy', base: 'h.docx' },
          state: { kind: 'stopped', stop: { why: 'gone' }, at: 3 },
        }),
        job('j', {
          ...{ how: 'edit', base: 'j.docx' },
          state: { kind: 'stopped', stop: { why: 'cannot', cannot: 'tracked' }, at: 3 },
        }),
      ],
    },
  ],
} as unknown as WorkRecord

describe('a record', () => {
  it('comes back as it was', async () => {
    await records().save('p', () => FULL)
    expect(await records().ids()).toEqual(['p'])
    expect(await records().load('p')).toEqual(FULL)
  })

  it('is gone with its file when there is nothing to keep', async () => {
    const own = records()
    await own.save('p', () => FULL)
    await own.save('p', () => null)
    await own.save('p', () => null)
    expect(readdirSync(dir)).toEqual([])
    expect(await own.load('p')).toBeNull()
  })

  const stored = () =>
    ({ version: RECORD_VERSION, projectId: 'p', ...structuredClone(FULL) }) as any
  const BROKEN: Record<string, () => unknown> = {
    'half a file': () => JSON.stringify(stored()).slice(0, 300),
    'an empty file': () => '',
    'something else': () => '[1,2]',
    'a newer version': () => ({ ...stored(), version: RECORD_VERSION + 1 }),
    'the record of another project': () => ({ ...stored(), projectId: 'q' }),
    'no orders': () => ({ ...stored(), orders: undefined }),
    'a plan that is none': () => ({ ...stored(), plan: { id: 'x' } }),
    'a state nobody knows': () => {
      const raw = stored()
      raw.orders[0].jobs[1].state = { kind: 'toString' }
      return raw
    },
    'a question that is not there': () => {
      const raw = stored()
      delete raw.orders[0].jobs[2].question
      return raw
    },
    'a path that is no text': () => {
      const raw = stored()
      raw.orders[0].jobs[4].state.path = 5
      return raw
    },
    'a change of no document': () => {
      const raw = stored()
      delete raw.orders[0].jobs[6].base
      return raw
    },
    'a document to move that has no base': () => {
      const raw = stored()
      delete raw.plan.cannot[0].document.base
      return raw
    },
    'a wait nobody knows': () => {
      const raw = stored()
      raw.orders[0].jobs[6].waited = ['toString']
      return raw
    },
    'a stop without a reason': () => {
      const raw = stored()
      raw.orders[0].jobs[3].state.stop = {}
      return raw
    },
  }
  it.each(Object.keys(BROKEN))('%s is no work, and says so without failing', async (name) => {
    const raw = BROKEN[name]!()
    mkdirSync(dir, { recursive: true })
    writeFileSync(fileOf(), typeof raw === 'string' ? raw : JSON.stringify(raw))
    expect(await records().load('p')).toBeNull()
  })

  it('is read next to files that are not records, and what a dead write left goes', async () => {
    await records().save('p', () => FULL)
    mkdirSync(join(dir, 'folder.json'))
    writeFileSync(join(dir, 'a b.json'), '{}')
    writeFileSync(join(dir, '.p.json.0123456789ab.tmp'), 'half')
    const own = records()
    expect((await own.ids()).sort()).toEqual(['folder', 'p'])
    expect(await own.load('folder')).toBeNull()
    expect(readdirSync(dir)).not.toContain('.p.json.0123456789ab.tmp')
  })

  it('has no file outside its folder', async () => {
    await expect(records().save('../p', () => FULL)).rejects.toThrow()
    expect(await records().load('../p')).toBeNull()
  })
})

describe('a file that is there and was not read', () => {
  const put = (raw: object) => {
    mkdirSync(dir, { recursive: true })
    writeFileSync(fileOf(), JSON.stringify(raw))
  }

  it('of a newer app is never written over; a broken one is', async () => {
    const newer = { version: RECORD_VERSION + 1, projectId: 'p', later: true }
    put(newer)
    const own = records()
    expect(await own.load('p')).toBeNull()
    expect(own.isUnread('p')).toBe(true)
    await expect(own.save('p', () => FULL)).rejects.toThrow()
    expect(onDisk()).toEqual(newer)
    expect(own.isUnread('q')).toBe(false)
    // the person took the project off the list
    await own.save('p', () => null)
    expect(readdirSync(dir)).toEqual([])

    put({ version: RECORD_VERSION, projectId: 'p' })
    expect(await own.load('p')).toBeNull()
    expect(own.isUnread('p')).toBe(false)
    await own.save('p', () => FULL)
    expect(onDisk().orders).toHaveLength(1)
  })

  const held = (times: number) => {
    let left = times
    const readFile = async (path: string) => {
      if (left-- > 0) throw Object.assign(new Error('held'), { code: 'EBUSY' })
      return readFileSync(path, 'utf8')
    }
    return new WorkRecords({
      ...{ dir, writeFile: atomicWriteFile, readFile, log: () => {} },
      wait: async () => {},
    })
  }

  it('because another program holds it for a moment is read a little later', async () => {
    await records().save('p', () => FULL)
    const own = held(2)
    expect(await own.load('p')).toEqual(FULL)
    expect(own.isUnread('p')).toBe(false)
  })

  it('counts for every project when nobody can say which files there are', async () => {
    writeFileSync(dir, 'no folder')
    const own = held(0)
    expect(await own.ids()).toEqual([])
    expect(own.isUnread('p')).toBe(true)
  })

  it('because another program holds it longer is not written over', async () => {
    await records().save('p', () => FULL)
    const own = held(100)
    expect(await own.load('p')).toBeNull()
    expect(own.isUnread('p')).toBe(true)
    await expect(own.save('p', () => ({ ...FULL, plan: null }))).rejects.toThrow()
    expect(onDisk().plan).not.toBeNull()
  })
})

describe('writing', () => {
  const at = (n: number) => ({ ...FULL, orders: [{ ...FULL.orders[0]!, at: n }] })

  it('does one write at a time, and a hundred quick changes leave the last one', async () => {
    let running = 0
    let most = 0
    let writes = 0
    const own = records(async (path, data) => {
      writes += 1
      most = Math.max(most, ++running)
      await atomicWriteFile(path, data)
      running -= 1
    })
    let now = 0
    const kept: Promise<unknown>[] = []
    for (let i = 1; i <= 100; i += 1) {
      now = i
      const mine = i
      // each is told after a state at least as new as its own is on disk
      kept.push(
        own.save('p', () => at(now)).then(() => expect(onDisk().orders[0].at >= mine).toBe(true)),
      )
      if (i % 10 === 0) await new Promise((done) => setTimeout(done, 1))
    }
    await Promise.all(kept)
    expect(onDisk().orders[0].at).toBe(100)
    expect(readdirSync(dir)).toEqual(['p.json'])
    expect(most).toBe(1)
    expect(writes).toBeLessThan(30)
  })

  it('that fails says so, keeps the file as it was, and does not stop the next one', async () => {
    let isFull = false
    const own = records((path, data) =>
      isFull ? Promise.reject(new Error('disk full')) : atomicWriteFile(path, data),
    )
    await own.save('p', () => at(1))
    isFull = true
    await expect(own.save('p', () => at(2))).rejects.toThrow('disk full')
    expect(onDisk().orders[0].at).toBe(1)
    isFull = false
    await own.save('p', () => at(3))
    expect(onDisk().orders[0].at).toBe(3)
  })

  it('of one project waits for no other', async () => {
    let letGo!: () => void
    const held = new Promise<void>((done) => (letGo = done))
    const own = records(async (path, data) => {
      if (path.endsWith('p.json')) await held
      await atomicWriteFile(path, data)
    })
    const slow = own.save('p', () => at(1))
    await own.save('q', () => at(2))
    expect(onDisk('q').orders[0].at).toBe(2)
    letGo()
    await slow
  })
})
