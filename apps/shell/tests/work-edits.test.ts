/** Changing documents that exist: what one waits for, and how its changes get into it */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GONE_LOOK_MS, GoneDocuments } from '../src/main/projects/work/gone'
import { ASK_LIMIT_MS, HELD_LOOK_MS, SAVED_LOOK_MS } from '../src/main/projects/work/holds'
import { ANSWER, LIMIT, World, asked, changed, edits, made, settle } from './work-world'

let world: World
beforeEach(() => void (world = new World()))
afterEach(() => world.clear())

const waits = (id: string) => {
  const state = world.state(id)
  return state?.kind === 'waiting' ? state.for : state?.kind
}
const told = () =>
  world.events.flatMap((event) => (event.kind === 'waits' ? [`${event.name}: ${event.for}`] : []))
/** `a` with its changes made while the person had some that were not saved */
const readyDocument = async () => {
  await world.change(['a=a.docx'])
  world.heldBy.set('a.docx', 'unsaved')
  await world.run('a').report.draft(['the changes'])
  await world.end('a', changed)
}

describe('a document that is changed', () => {
  it('is asked for just before its run, and its changes are kept before they go in', async () => {
    let onDisk: unknown
    world.apply = async (job) => {
      onDisk = world.onDisk('a')
      return { status: 'done', path: job.base!, made: 4, left: 1 }
    }
    await world.change(['a=sub/a.docx'])
    expect(world.asks).toEqual(['sub/a.docx'])
    expect(world.run('a').job).toMatchObject({
      ...{ how: 'edit', base: 'sub/a.docx', name: 'a.docx', summary: 'other' },
    })
    await world.run('a').report.draft(['the changes'])
    await world.end('a', changed)
    expect(onDisk).toMatchObject({ ready: { said: 'changed it' }, draft: ['the changes'] })
    expect(world.applied[0]).toMatchObject({ base: 'sub/a.docx', draft: ['the changes'] })
    expect(world.state('a')).toEqual({
      ...{ kind: 'done', path: 'sub/a.docx', seen: false },
      changed: { made: 4, left: 1 },
    })
    expect(world.events).toMatchObject([
      { kind: 'started', count: 1, changed: 1 },
      { kind: 'made', path: 'sub/a.docx', said: 'changed it', changed: { made: 4, left: 1 } },
      { kind: 'finished', made: ['sub/a.docx'], changed: 1 },
    ])
  })

  it('is no new document in the numbers, and stays in the list until it is opened', async () => {
    await world.change(['a=a.docx'])
    await world.end('a', changed)
    expect(world.board.counts().p).toMatchObject({ made: 0 })
    expect(Object.keys(world.states())).toEqual(['a'])
    await world.board.seen('p', 'A.docx')
    expect(world.states()).toEqual({})
  })

  it('never becomes a new file, and a new one never the change of another', async () => {
    await world.change(['a=a.docx'])
    await world.end('a', made())
    await world.start(['b'])
    await world.end('b', changed)
    expect(world.states()).toEqual({ a: 'stopped: failed', b: 'stopped: failed' })
    expect(world.files.size).toBe(0)
    expect(world.applied).toEqual([])
  })

  it.each([
    ['is gone', { why: 'gone' }, 'stopped: gone', 'writing'],
    ['is in a folder that is gone', { why: 'folder' }, 'stopped: folder', 'stopped: folder'],
  ] as const)('stops when it %s', async (_what, stop, own, other) => {
    world.settings.p = { mode: 'together' }
    world.apply = async () => ({ status: 'stop', stop })
    await world.change(['a=a.docx', 'b=b.docx'])
    await world.end('a', changed)
    expect(world.states()).toEqual({ a: own, b: other })
  })

  it('fails alone when putting the changes in breaks', async () => {
    world.apply = () => Promise.reject(new Error('disk'))
    await world.change(['a=a.docx', 'b=b.docx'])
    await world.end('a', changed)
    expect(world.states()).toEqual({ a: 'stopped: failed', b: 'writing' })
  })
})

describe('a document that is not free', () => {
  it.each(['unsaved', 'detached', 'ai-busy', 'recovery'] as const)(
    '%s: waits without a place, and begins when the app says that it is free',
    async (reason) => {
      world.heldBy.set('a.docx', reason)
      await world.change(['a=a.docx', 'b=b.docx'])
      expect(world.states()).toEqual({ a: 'waiting', b: 'writing' })
      expect(waits('a')).toEqual({ how: reason, ready: false })
      // of these two nobody can be sure to hear when they are over
      const isLookedAt = reason === 'recovery' || reason === 'unsaved'
      expect(world.timers).toHaveLength(isLookedAt ? 1 : 0)
      expect(world.board.counts().p).toMatchObject({ writing: 1 })
      await world.freed()
      expect(waits('a')).toEqual({ how: reason, ready: false })
      await world.freed('a.docx')
      // free, and now it is only not its turn
      expect(waits('a')).toEqual({ how: 'turn', name: 'b.docx' })
      await world.end('b', changed)
      expect(world.states()).toEqual({ a: 'writing', b: 'done' })
      expect(told()).toEqual([`a.docx: ${reason}`])
    },
  )

  it('held by another program: is looked at again and again, but only then', async () => {
    world.heldBy.set('a.docx', 'held')
    await world.change(['a=a.docx'])
    expect(world.timers).toHaveLength(1)
    const before = world.asks.length
    await world.pass(HELD_LOOK_MS)
    await world.pass(HELD_LOOK_MS)
    expect(world.asks).toHaveLength(before + 2)
    expect(world.timers).toHaveLength(1)
    world.heldBy.clear()
    await world.pass(HELD_LOOK_MS)
    expect(world.states()).toEqual({ a: 'writing' })
    expect(world.timers).toEqual([])
    expect(told()).toEqual(['a.docx: held'])
  })

  it('that still says it is not saved when its save is told is asked again soon', async () => {
    world.heldBy.set('a.docx', 'unsaved')
    await world.change(['a=a.docx'])
    // Word's page counts the save a moment after the file is written
    await world.freed()
    expect(waits('a')).toEqual({ how: 'unsaved', ready: false })
    world.heldBy.clear()
    await world.pass(SAVED_LOOK_MS)
    expect(world.states()).toEqual({ a: 'writing' })
    expect(world.timers).toEqual([])
    expect(told()).toEqual(['a.docx: unsaved'])
  })

  it('whose changes were undone goes on, though nobody saved it', async () => {
    world.heldBy.set('a.docx', 'unsaved')
    await world.change(['a=a.docx'])
    await world.pass(HELD_LOOK_MS)
    world.heldBy.clear()
    await world.pass(HELD_LOOK_MS)
    expect(world.states()).toEqual({ a: 'writing' })
  })

  it('says each reason once, also after a restart', async () => {
    world.heldBy.set('a.docx', 'unsaved')
    await world.change(['a=a.docx'])
    world.heldBy.set('a.docx', 'recovery')
    await world.freed()
    world.heldBy.set('a.docx', 'unsaved')
    await world.freed()
    expect(waits('a')).toEqual({ how: 'unsaved', ready: false })
    expect(told()).toEqual(['a.docx: unsaved', 'a.docx: recovery'])
    await settle()
    world.startApp()
    await world.queue.load()
    await world.queue.resume('p')
    await settle()
    expect(waits('a')).toEqual({ how: 'unsaved', ready: false })
    expect(told()).toEqual([])
  })

  it('that was saved while it was asked about is asked about again', async () => {
    let answer = (_reason: 'unsaved' | null) => {}
    world.isHeld = () => new Promise((resolve) => (answer = resolve))
    await world.change(['a=a.docx'])
    const old = answer
    await world.freed()
    world.isHeld = async () => null
    old('unsaved')
    await settle()
    expect(world.states()).toEqual({ a: 'writing' })
    expect(told()).toEqual([])
  })

  it('nobody goes ahead while it is asked about, but not for good when nothing answers', async () => {
    world.connections.app = { key: 'app', single: true, estimateMB: 0 }
    world.isHeld = () => new Promise(() => {})
    await world.change(['a=a.docx'])
    await world.start(['b'], 'q')
    expect(world.began).toEqual([])
    await world.pass(ASK_LIMIT_MS)
    expect(waits('a')).toEqual({ how: 'held', ready: false })
    expect(world.began).toEqual(['b'])
  })

  it('that nobody can say anything about counts as held', async () => {
    world.isHeld = () => Promise.reject(new Error('disk'))
    await world.change(['a=a.docx'])
    expect(waits('a')).toEqual({ how: 'held', ready: false })
    expect(world.logged.join()).toContain('disk')
  })

  it('is not asked about before its turn', async () => {
    await world.change(['a=a.docx', 'b=b.docx', 'c<a=c.docx'])
    expect(world.asks).toEqual(['a.docx'])
    expect(waits('b')).toEqual({ how: 'turn', name: 'a.docx' })
  })

  it('is nobody’s turn before another', async () => {
    world.heldBy.set('a.docx', 'unsaved')
    await world.change(['a=a.docx', 'b=b.docx', 'c=c.docx'])
    expect(waits('c')).toEqual({ how: 'turn', name: 'b.docx' })
  })

  it('stops, is taken off and comes back like any other', async () => {
    world.heldBy.set('a.docx', 'held')
    await world.change(['a=a.docx'])
    await world.queue.stop({ why: 'person' }, { projectId: 'p' })
    expect(world.states()).toEqual({ a: 'stopped: person' })
    expect(world.timers).toEqual([])
    await world.queue.remove('p')
    await world.queue.undoRemove('p')
    world.heldBy.clear()
    await world.queue.resume('p', 'a')
    await settle()
    expect(world.states()).toEqual({ a: 'writing' })
  })
})

describe('changes that are made', () => {
  it('say so when the work on them stopped, for they need no AI any more', async () => {
    await readyDocument()
    await world.change(['b=b.docx'])
    await world.queue.stop({ why: 'person' }, { projectId: 'p' })
    const stop = { kind: 'stopped', stop: { why: 'person' }, started: true }
    expect(world.state('a')).toEqual({ ...stop, ready: true })
    expect(world.state('b')).toEqual(stop)
  })

  it('wait for the document without a place, and go in without a model', async () => {
    await readyDocument()
    expect(waits('a')).toEqual({ how: 'unsaved', ready: true })
    await world.start(['b'])
    expect(world.states()).toEqual({ a: 'waiting', b: 'writing' })
    await world.freed('a.docx')
    expect(world.states()).toMatchObject({ a: 'done', b: 'writing' })
    expect(world.began).toEqual(['a', 'b'])
    expect(world.applied.at(-1)!.draft).toEqual(['the changes'])
  })

  it('take no place while they go in', async () => {
    await readyDocument()
    world.connections.app = { key: 'app', single: true, estimateMB: 0 }
    let end = () => {}
    world.apply = ({ base }) =>
      new Promise((resolve) => {
        end = () => resolve({ status: 'done', path: base!, made: 1, left: 0 })
      })
    await world.freed('a.docx')
    await world.start(['b'])
    const states = world.states()
    end()
    expect(states).toEqual({ a: 'writing', b: 'writing' })
  })

  it('are not lost for a save between the look and the answer', async () => {
    await world.change(['a=a.docx'])
    let end = (_applied: { status: 'wait'; for: 'unsaved' }) => {}
    const { apply } = world
    world.apply = () => new Promise((resolve) => (end = resolve))
    await world.end('a', changed)
    world.apply = apply
    await world.freed()
    end({ status: 'wait', for: 'unsaved' })
    await settle()
    expect(world.states()).toEqual({ a: 'done' })
  })

  it('are looked at again when another program holds the document', async () => {
    await world.change(['a=a.docx'])
    world.heldBy.set('a.docx', 'held')
    await world.end('a', changed)
    world.heldBy.clear()
    await world.pass(HELD_LOOK_MS)
    expect(world.states()).toEqual({ a: 'done' })
  })

  it.each([
    ['AI is turned off', { why: 'ai-off' }, {}],
    ['the limit is used up', LIMIT, { key: 'app' }],
  ] as const)('stay when %s, and go in', async (_what, stop, where) => {
    await readyDocument()
    await world.start(['b'])
    await world.queue.stop(stop, where)
    world.connections.app = null
    world.lost.app = 'signed-out'
    world.queue.look()
    await settle()
    expect(world.states()).toEqual({ a: 'waiting', b: `stopped: ${stop.why}` })
    await world.freed('a.docx')
    expect(world.states()).toMatchObject({ a: 'done' })
  })

  it('stop when the person says so, also while they are put in, and go in later', async () => {
    await world.change(['a=a.docx'])
    let end = (_applied: { status: 'wait'; for: 'unsaved' }) => {}
    const { apply } = world
    world.apply = () => new Promise((resolve) => (end = resolve))
    await world.end('a', changed)
    const stopped = world.queue.stop({ why: 'person' }, { projectId: 'p', id: 'a' })
    end({ status: 'wait', for: 'unsaved' })
    await stopped
    await settle()
    expect(world.states()).toEqual({ a: 'stopped: person' })
    world.apply = apply
    expect(await world.queue.resumeReady('p')).toBe(true)
    await settle()
    expect(world.states()).toEqual({ a: 'done' })
    expect(world.began).toEqual(['a'])
  })

  it('are there after a restart, begin nothing by themselves, and need no model then', async () => {
    await readyDocument()
    world.startApp()
    world.heldBy.clear()
    await world.queue.load()
    await settle()
    expect(world.states()).toEqual({ a: 'stopped: app-closed' })
    expect(world.applied).toHaveLength(1)
    await world.queue.resumeReady('p', 'a')
    await settle()
    expect(world.states()).toEqual({ a: 'done' })
    expect(world.began).toEqual([])
  })

  it('go in once more when the app ended before it could note that', async () => {
    await world.change(['a=a.docx'])
    world.apply = () => new Promise(() => {})
    await world.end('a', changed)
    world.startApp()
    await world.queue.load()
    world.apply = async (job) => ({ status: 'done', path: job.base!, made: 2, left: 0 })
    await world.queue.resumeReady('p')
    await settle()
    expect(world.states()).toEqual({ a: 'done' })
  })

  it('are not put in before they are on disk', async () => {
    await world.change(['a=a.docx'])
    const { writeFile } = world
    world.writeFile = () => Promise.reject(new Error('full'))
    await world.end('a', changed)
    expect(world.applied).toEqual([])
    expect(world.states()).toEqual({ a: 'stopped: failed' })
    world.writeFile = writeFile
    await world.queue.resumeReady('p')
    await settle()
    expect(world.states()).toEqual({ a: 'done' })
  })

  it('let what needs the document wait until they are in it', async () => {
    await world.queue.start(
      'p',
      {
        ...asked([]),
        documents: [...edits(['a=a.docx']).documents, ...asked(['b<a']).documents],
      },
      { values: [], ai: null },
    )
    await settle()
    world.heldBy.set('a.docx', 'unsaved')
    await world.end('a', changed)
    expect(waits('b')).toEqual({ how: 'after', name: 'a.docx' })
    await world.freed('a.docx')
    expect(world.states()).toEqual({ a: 'done', b: 'writing' })
  })
})

describe('two pieces of work on one document', () => {
  const NFD = 'Bericht Köln.docx'.normalize('NFD')
  it('go one after the other, however its path is written', async () => {
    world.settings.p = { mode: 'together', cap: 'auto' }
    await world.change(['a=sub/Bericht Köln.docx'])
    await world.change([`b=SUB/${NFD}`, 'c=c.docx'])
    expect(world.states()).toEqual({ a: 'writing', b: 'waiting', c: 'writing' })
    expect(waits('b')).toEqual({ how: 'same-document', ready: false })
    expect(told()).toEqual([`${NFD}: same-document`])
    // stopped it is not over
    await world.queue.stop({ why: 'person' }, { projectId: 'p', id: 'a' })
    await settle()
    expect(waits('b')).toEqual({ how: 'same-document', ready: false })
    await world.queue.resume('p', 'a')
    await settle()
    world.heldBy.set('sub/Bericht Köln.docx', 'unsaved')
    await world.end('a', changed)
    expect(waits('b')).toEqual({ how: 'same-document', ready: false })
    await world.freed('sub/Bericht Köln.docx')
    expect(world.states()).toMatchObject({ a: 'done', b: 'writing' })
  })

  it('says so rather than whose turn it is, and what comes behind names it', async () => {
    await world.change(['a=a.docx'])
    await world.change(['b=a.docx', 'c=c.docx'])
    expect(waits('b')).toEqual({ how: 'same-document', ready: false })
    expect(waits('c')).toEqual({ how: 'turn', name: 'a.docx' })
  })

  it('goes on when the first one is taken off, and in another project at once', async () => {
    await world.change(['x=a.docx'], 'q')
    await world.change(['a=a.docx'])
    await world.change(['b=a.docx'])
    expect(world.began).toEqual(['x', 'a'])
    await world.queue.stop({ why: 'person' }, { projectId: 'p', id: 'a' })
    await world.queue.remove('p', 'a')
    await settle()
    expect(world.states()).toEqual({ b: 'writing' })
  })
})

describe('a document that moves or goes', () => {
  it('is followed by the work on it, in a plan as well', async () => {
    const more = { values: [], alwaysAsks: false, oneAtATime: false }
    const [a] = edits(['a=old/a.docx']).documents
    const copy = { ...a!, id: 'c', how: 'copy' as const, name: 'new.docx' }
    await world.board.propose('p', {
      ...{ ...asked([]), ...more, documents: [a!, copy] },
      cannot: [{ id: 'x', path: 'old/x.docx', how: 'edit', why: 'reference', document: a! }],
    })
    await world.change(['b=old/a.docx'])
    await world.board.moved('p', 'old', 'now')
    await world.board.moved('p', 'now/a.docx', 'now/b.docx')
    const { plan } = world.queue.snapshot('p')
    expect(plan!.documents).toMatchObject([
      { base: 'now/b.docx', name: 'b.docx' },
      { base: 'now/b.docx', name: 'new.docx' },
    ])
    expect(plan!.cannot).toEqual([{ id: 'x', path: 'now/x.docx', how: 'edit', why: 'reference' }])
    await world.end('b', changed)
    expect(world.applied[0]).toMatchObject({ base: 'now/b.docx', name: 'b.docx' })
    await world.board.moved('p', 'now/b.docx', 'c.docx')
    expect(world.state('b')).toMatchObject({ path: 'c.docx' })
  })

  it('stops the work on it once it is really gone, and nothing else', async () => {
    const root = join(world.dir, 'folder')
    mkdirSync(join(root, '.ieumoffice'), { recursive: true })
    for (const name of ['a.docx', 'b.docx', 'c.docx']) writeFileSync(join(root, name), 'x')
    world.settings.p = { mode: 'together' }
    await world.change(['a=a.docx', 'b=b.docx', 'c<b=c.docx'])
    await world.ask('a')
    const look = async (ms: number) => {
      gone.look()
      // the disk answers when it likes
      for (let tries = 0; tries < 50 && world.timers.length === 0; tries += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
      await world.pass(ms)
      await new Promise((resolve) => setTimeout(resolve, 100))
      await settle()
    }
    const gone = new GoneDocuments({
      board: world.board,
      guide: { projectRoot: () => root },
      stop: (projectId, id) => world.queue.stop({ why: 'gone' }, { projectId, id }),
      after: (ms, call) => world.timers.push({ at: world.now + ms, call }),
      log: (message) => void world.logged.push(message),
    })
    rmSync(join(root, 'a.docx'))
    rmSync(join(root, 'c.docx'))
    await look(GONE_LOOK_MS)
    expect(world.states()).toEqual({ a: 'stopped: gone', b: 'writing', c: 'stopped: gone' })
    // the question is still there when the document is back
    await world.queue.resume('p', 'a')
    expect(world.states()).toMatchObject({ a: 'asking' })
    await world.queue.answer('p', 'a', ANSWER)
    await settle()
    expect(world.run('a').job.answered).toHaveLength(1)
  })
})

describe('the end of work of both kinds', () => {
  it.each([
    [2, 1],
    [0, 0],
  ])('tells how many of them were changed (%i places)', async (places, count) => {
    world.apply = async (job) => ({ status: 'done', path: job.base!, made: places, left: 0 })
    await world.queue.start(
      'p',
      {
        ...asked([]),
        documents: [...edits(['a=a.docx']).documents, ...asked(['b']).documents],
      },
      { values: [], ai: null },
    )
    await settle()
    await world.end('a', changed)
    await world.end('b')
    expect(world.events[0]).toMatchObject({ kind: 'started', count: 2, changed: 1 })
    expect(world.events.at(-1)).toMatchObject({ kind: 'finished', changed: count })
    expect(world.events.at(-1)).toMatchObject({ made: ['a.docx', 'b.docx'] })
    expect(world.board.counts().p).toMatchObject({ made: 1 })
  })
})
