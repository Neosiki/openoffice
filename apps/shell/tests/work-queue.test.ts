/** What is written when, and that no file is written twice or without a record of it */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MEMORY_LOOK_MS } from '../src/main/projects/work/queue'
import { MEMORY_SETTLE_MS } from '../src/main/projects/work/places'
import { ANSWER, LIMIT, World, made, pause, settle } from './work-world'

let world: World
beforeEach(() => void (world = new World()))
afterEach(() => world.clear())

const single = (key: string) => ({ key, single: true, estimateMB: 50 })
const stopped = (stop: object) => ({ kind: 'stopped', stop }) as never

describe('one after another', () => {
  it('goes by the plan, but what a document needs comes first', async () => {
    await world.start(['a<c', 'b', 'c', 'd'])
    for (const id of ['b', 'c', 'a', 'd']) {
      expect(Object.values(world.states()).filter((kind) => kind === 'writing')).toHaveLength(1)
      expect(world.state(id)?.kind).toBe('writing')
      await world.end(id)
    }
    expect(world.began).toEqual(['b', 'c', 'a', 'd'])
    expect(world.kinds()).toEqual(['started', 'made', 'made', 'made', 'made', 'finished'])
  })

  it('lets nobody ahead while the next one waits for its connection', async () => {
    world.connections.free = single('free')
    await world.start(['x'], 'q', 'free')
    await world.start(['a'], 'p', 'free')
    await world.start(['b'])
    expect(world.states()).toEqual({ a: 'waiting', b: 'waiting' })
    await world.end('x')
    expect(world.states()).toEqual({ a: 'writing', b: 'waiting' })
  })

  it('begins no run before that is on disk', async () => {
    const write = world.writeFile
    let letGo!: () => void
    const held = new Promise<void>((done) => (letGo = done))
    world.writeFile = async (...args) => {
      await held
      return write(...args)
    }
    void world.start(['a'])
    await pause()
    expect(world.states()).toEqual({ a: 'writing' })
    expect([world.began, world.events, world.changed]).toEqual([[], [], []])
    letGo()
    await settle()
    expect(world.began).toEqual(['a'])
    expect(world.onDisk('a').state.kind).toBe('writing')
  })

  it('puts work that is asked for meanwhile behind', async () => {
    await world.start(['a', 'b'])
    await world.start(['c'])
    await world.end('a')
    await world.end('b')
    await world.end('c')
    expect(world.began).toEqual(['a', 'b', 'c'])
    expect(world.kinds().filter((kind) => kind === 'finished')).toHaveLength(2)
  })

  it('goes on when one fails, and what needs that one waits', async () => {
    await world.start(['a', 'b<a', 'c'])
    await world.end('a', stopped({ why: 'failed', reason: 'model' }))
    expect(world.states()).toEqual({ a: 'stopped: failed', b: 'waiting', c: 'writing' })
    await world.end('c')
    expect(world.states()).toEqual({ a: 'stopped: failed', b: 'waiting', c: 'done' })
    expect(world.kinds()).not.toContain('finished')
    await world.queue.resume('p', 'a')
    await settle()
    await world.end('a')
    expect(world.state('b')?.kind).toBe('writing')
  })
})

describe('together', () => {
  beforeEach(() => void (world.settings.p = { mode: 'together' }))

  it('writes everything that needs nothing at once', async () => {
    await world.start(['a', 'b<a', 'c', 'd'])
    expect(world.began).toEqual(['a', 'c', 'd'])
    await world.end('a')
    expect(world.began).toEqual(['a', 'c', 'd', 'b'])
  })

  it.each([2, 3] as const)('writes at most %d when the person said so', async (cap) => {
    world.settings.p = { mode: 'together', cap }
    await world.start(['a', 'b', 'c', 'd', 'e'])
    expect(world.began).toHaveLength(cap)
    await world.end('b')
    expect(world.began).toHaveLength(cap + 1)
  })

  it('takes another order or number from the next start on, and ends nothing for it', async () => {
    await world.start(['a', 'b', 'c<a', 'd<a'])
    world.settings.p = { mode: 'turn' }
    world.queue.look()
    await world.end('a')
    expect(world.states()).toEqual({ a: 'done', b: 'writing', c: 'waiting', d: 'waiting' })
    await world.end('b')
    expect(world.states()).toMatchObject({ c: 'writing', d: 'waiting' })
    world.settings.p = { mode: 'together' }
    world.queue.look()
    expect(world.states()).toMatchObject({ c: 'writing', d: 'writing' })
  })
})

describe('memory', () => {
  // short below 512 MB: a start needs 200 MB and twice that line, 1224 MB
  beforeEach(() => {
    world.settings.p = { mode: 'together' }
    world.memory = { freeMB: 1224, totalMB: 4000 }
  })

  it('that is short lets one be written, the others wait and say why', async () => {
    world.memory.freeMB = 10
    await world.start(['a', 'b', 'c<b'])
    expect(world.began).toEqual(['a'])
    expect(world.state('b')).toEqual({ kind: 'waiting', for: { how: 'memory' } })
    expect(world.state('c')).toMatchObject({ for: { how: 'after' } })
    await world.end('a')
    expect(world.began).toEqual(['a', 'b'])
  })

  it('has to be more than twice the line after the start', async () => {
    await world.start(['a'])
    world.now += MEMORY_SETTLE_MS
    await world.start(['b'])
    expect(world.state('b')?.kind).toBe('waiting')
    world.memory.freeMB = 1225
    world.queue.look()
    expect(world.state('b')?.kind).toBe('writing')
  })

  it('counts by the size of the PC', async () => {
    // 8 % of 32 GB: 2560 MB, twice that and 200 MB
    world.memory = { freeMB: 5320, totalMB: 32_000 }
    await world.start(['a'])
    world.now += MEMORY_SETTLE_MS
    await world.start(['b'])
    expect(world.state('b')?.kind).toBe('waiting')
  })

  it('that a run just started has yet to take is not given twice', async () => {
    world.memory.freeMB = 1500
    await world.start(['a', 'b', 'c'])
    expect(world.began).toEqual(['a', 'b'])
    await world.pass(MEMORY_LOOK_MS)
    expect(world.began).toEqual(['a', 'b', 'c'])
  })

  it('is looked at again while something waits for it, and only then', async () => {
    await world.start(['a'])
    expect(world.timers).toHaveLength(0)
    world.memory.freeMB = 100
    await world.start(['b'])
    expect(world.timers).toHaveLength(1)
    await world.pass(MEMORY_LOOK_MS)
    expect(world.began).toEqual(['a'])
    expect(world.timers).toHaveLength(1)
    world.memory.freeMB = 9000
    world.changed = []
    await world.pass(MEMORY_LOOK_MS)
    expect(world.began).toEqual(['a', 'b'])
    expect(world.changed).toContain('p')
    expect(world.timers).toHaveLength(0)
  })

  it('binds the numbers the person picked and other projects as well', async () => {
    world.memory.freeMB = 100
    world.settings.p = { mode: 'together', cap: 3 }
    await world.start(['a', 'b'])
    await world.start(['c'], 'q')
    expect(world.began).toEqual(['a'])
    expect(world.state('c', 'q')).toEqual({ kind: 'waiting', for: { how: 'memory' } })
  })

  it('goes to the one that waited longest, not to the one that takes less', async () => {
    world.connections.small = { key: 'small', single: false, estimateMB: 50 }
    world.memory.freeMB = 100
    await world.start(['a'])
    await world.start(['b'])
    await world.start(['c'], 'q', 'small')
    world.now += MEMORY_SETTLE_MS
    world.memory.freeMB = 1100
    world.queue.look()
    await settle()
    expect(world.began).toEqual(['a'])
    world.memory.freeMB = 1240
    world.queue.look()
    await settle()
    expect(world.began).toEqual(['a', 'b'])
  })
})

describe('two projects', () => {
  it('each go by their own order', async () => {
    await world.start(['a', 'b'])
    await world.start(['x', 'y'], 'q')
    expect(world.began).toEqual(['a', 'x'])
    await world.end('x')
    expect(world.began).toEqual(['a', 'x', 'y'])
  })

  it('take turns on a connection that writes one at a time', async () => {
    world.connections.free = single('free')
    world.settings = { p: { mode: 'together' }, q: { mode: 'together' } }
    await world.start(['a', 'b', 'c'], 'p', 'free')
    await world.start(['x', 'y'], 'q', 'free')
    expect(world.state('x', 'q')).toEqual({ kind: 'waiting', for: { how: 'connection' } })
    // the documents of one project say which one they come after
    expect(world.state('b')).toEqual({ kind: 'waiting', for: { how: 'turn', name: 'a.docx' } })
    // b waited before x did; from then on the project that was served goes behind
    for (const id of ['a', 'b', 'x', 'c', 'y']) await world.end(id)
    expect(world.began).toEqual(['a', 'b', 'x', 'c', 'y'])
  })

  it('do not wait for each other on two such connections', async () => {
    world.connections = { free: single('free'), local: single('local') }
    await world.start(['a'], 'p', 'free')
    await world.start(['x'], 'q', 'local')
    expect(world.began).toEqual(['a', 'x'])
  })
})

describe('a question', () => {
  it.each(['turn', 'together'] as const)(
    'gives up the place, and the answer comes back first (%s)',
    async (mode) => {
      world.settings.p = { mode, cap: 2 }
      const others = mode === 'turn' ? ['b', 'c'] : ['b', 'c', 'd']
      await world.start(['a', ...others, 'z'])
      const got = await world.ask('a')
      expect(world.state('a')).toEqual({ kind: 'asking', count: 2 })
      expect(world.events.at(-1)).toMatchObject({
        ...{ kind: 'asking', id: 'a', name: 'a.docx', count: 2, chatId: 'chat' },
      })
      const next = mode === 'turn' ? 'b' : 'c'
      expect(world.began.at(-1)).toBe(next)

      await world.queue.answer('p', 'a', ANSWER)
      await settle()
      expect(got.answer).toBeUndefined()
      expect(world.state('a')?.kind).toBe('waiting')
      await world.end(next)
      expect(got.answer).toEqual(ANSWER)
      expect(world.state('a')).toEqual({ kind: 'writing', step: 'thinking' })
      // the same run went on, and nobody else took the place
      expect(world.began.filter((id) => id === 'a')).toHaveLength(1)
      expect(world.state('z')?.kind).toBe('waiting')
      await world.end('a')
      expect(world.state('a')?.kind).toBe('done')
    },
  )

  it('answered ones go in the order of their answers', async () => {
    await world.start(['a', 'b', 'c', 'd'])
    await world.ask('a')
    await world.ask('b')
    await world.queue.answer('p', 'b', ANSWER)
    await world.queue.answer('p', 'a', ANSWER)
    expect(world.state('a')).toMatchObject({ for: { how: 'turn', name: 'b.docx' } })
    await world.end('c')
    expect(world.states()).toMatchObject({ a: 'waiting', b: 'writing', d: 'waiting' })
  })

  it('goes on without the memory a new run would need', async () => {
    world.settings.p = { mode: 'together' }
    await world.start(['a', 'b'])
    const got = await world.ask('a')
    world.memory.freeMB = 1
    await world.queue.answer('p', 'a', ANSWER)
    await settle()
    expect(got.answer).toEqual(ANSWER)
  })

  it('begins a new run after the program was let go, and after a restart', async () => {
    await world.start(['a'])
    await world.run('a').report.draft('half')
    await world.ask('a')
    await world.end('a', { kind: 'parked' })
    expect(world.state('a')?.kind).toBe('asking')
    expect(await world.queue.answer('p', 'a', ANSWER)).toBe(true)
    await settle()
    expect(world.began).toEqual(['a', 'a'])
    expect(world.run('a').job).toMatchObject({ draft: 'half', answered: [{ answer: ANSWER }] })
    expect(await world.queue.answer('p', 'a', ANSWER)).toBe(false)

    await world.start(['b'], 'q')
    await world.ask('b')
    world.startApp()
    await world.queue.load()
    expect(world.began).toEqual([])
    world.connections.other = { key: 'other', single: false, estimateMB: 1 }
    await world.queue.answer('q', 'b', ANSWER, { provider: 'other' })
    await settle()
    expect(world.run('b').job).toMatchObject({
      ...{ answered: [{ answer: ANSWER }], ai: { provider: 'other' } },
    })
  })

  it('whose answer meets the end of the program is not lost', async () => {
    await world.start(['a'])
    await world.ask('a')
    // the place is free, so the document is written again when the run says it was let go
    await world.queue.answer('p', 'a', ANSWER)
    await world.end('a', { kind: 'parked' })
    expect(world.began).toEqual(['a', 'a'])
    expect(world.run('a').job.answered).toHaveLength(1)
    // a run that asked nothing and made nothing is a failure, not a circle
    await world.end('a', { kind: 'parked' })
    expect(world.states()).toEqual({ a: 'stopped: failed' })
  })

  it('stays open when the program dies over it, and when the limit is reached', async () => {
    await world.start(['a', 'b'])
    await world.ask('a')
    await world.end('b', stopped(LIMIT))
    expect(world.states()).toEqual({ a: 'asking', b: 'stopped: limit' })
    expect(world.run('a').signal.aborted).toBe(false)
    await world.end('a', stopped({ why: 'connection', kind: 'network' }))
    expect(world.states()).toEqual({ a: 'asking', b: 'stopped: limit' })
  })

  it('is refused to a run that was stopped', async () => {
    world.isSlowToEnd = true
    await world.start(['a'])
    const run = world.run('a')
    await world.queue.stop({ why: 'person' }, { projectId: 'p' })
    expect((await world.ask('a')).answer).toBeInstanceOf(Error)
    await expect(run.report.draft('late')).rejects.toThrow()
    run.report.step('writing')
    expect(world.states()).toEqual({ a: 'stopped: person' })
    run.end(made())
    await settle()
    expect(world.files.size).toBe(0)
  })
})

describe('what stops with what', () => {
  beforeEach(async () => {
    world.connections.other = { key: 'other', single: false, estimateMB: 1 }
    world.settings = { p: { mode: 'together' }, q: { mode: 'turn' } }
    await world.start(['a', 'b', 'c<a'])
    await world.start(['o'], 'p', 'other')
    await world.start(['x', 'y'], 'q')
  })

  it.each([LIMIT, { why: 'connection', kind: 'signed-out', provider: 'codex' }] as const)(
    'everything on the connection, in every project: $why',
    async (stop) => {
      await world.end('a', stopped(stop))
      const word = `stopped: ${stop.why}`
      expect(world.states()).toEqual({ a: word, b: word, c: word, o: 'writing' })
      expect(world.states('q')).toEqual({ x: word, y: word })
      expect(world.run('b').signal.aborted && world.run('x').signal.aborted).toBe(true)
      const told = world.events.filter(({ kind }) => kind === 'stopped')
      expect(told.sort((x, y) => x.projectId.localeCompare(y.projectId))).toEqual([
        { kind: 'stopped', projectId: 'p', chatId: 'chat', stop, ids: ['a', 'b', 'c'] },
        { kind: 'stopped', projectId: 'q', chatId: 'chat', stop, ids: ['x', 'y'] },
      ])
      // nothing begins again by itself
      await world.pass(60 * 60_000)
      world.queue.look()
      expect(world.began).toEqual(['a', 'b', 'o', 'x'])
    },
  )

  it.each([{ why: 'failed', reason: 'build' }, { why: 'drive' }] as const)(
    'that document only: $why',
    async (stop) => {
      await world.end('a', stopped(stop))
      expect(world.states()).toEqual({
        ...{ a: `stopped: ${stop.why}`, b: 'writing', c: 'waiting', o: 'writing' },
      })
    },
  )

  it('the project when its folder is gone', async () => {
    await world.end('a', stopped({ why: 'folder' }))
    expect(new Set(Object.values(world.states()))).toEqual(new Set(['stopped: folder']))
    expect(world.states('q')).toEqual({ x: 'writing', y: 'waiting' })
  })

  it('everything when AI is off, an open question too, which is there again later', async () => {
    await world.ask('b')
    await world.end('a', stopped({ why: 'ai-off' }))
    expect(new Set(Object.values({ ...world.states(), ...world.states('q') }))).toEqual(
      new Set(['stopped: ai-off']),
    )
    expect(world.runs.every(({ job, signal }) => job.id === 'a' || signal.aborted)).toBe(true)
    await world.queue.resume('p', 'b')
    await settle()
    expect(world.state('b')?.kind).toBe('asking')
    expect(world.began.filter((id) => id === 'b')).toHaveLength(1)
  })

  it('one program that was turned off: its documents', async () => {
    await world.queue.stop({ why: 'ai-off' }, { key: 'other' })
    expect(world.states()).toMatchObject({ a: 'writing', o: 'stopped: ai-off' })
  })

  it('goes on with another AI only when the person says so', async () => {
    await world.end('a', stopped(LIMIT))
    await world.queue.resume('p', undefined, { provider: 'other' })
    await settle()
    expect(world.run('a').job.ai).toEqual({ provider: 'other' })
    expect(world.states('q')).toEqual({ x: 'stopped: limit', y: 'stopped: limit' })
  })
})

describe('a connection that cannot be used', () => {
  it('stops what waits for it and takes no other', async () => {
    world.connections.lost = null
    await world.start(['a', 'b'], 'p', 'lost')
    expect(world.began).toEqual([])
    const stop = { why: 'connection', kind: 'not-connected', provider: 'lost' }
    expect(world.state('a')).toEqual({ kind: 'stopped', stop, started: false })
    expect(world.events.filter(({ kind }) => kind === 'stopped')).toMatchObject([
      { ids: ['a', 'b'] },
    ])
  })
})

describe('a connection that is lost', () => {
  const lose = async (why: string) => {
    world.lost.one = why
    world.connections.one = null
    world.queue.look()
    await settle()
  }
  beforeEach(async () => {
    world.connections.one = { key: 'one', single: false, estimateMB: 1 }
    world.connections.other = { key: 'other', single: false, estimateMB: 1 }
    world.settings = { p: { mode: 'together' }, q: { mode: 'turn' } }
    await world.start(['a', 'b'], 'p', 'one')
    await world.start(['x', 'y'], 'q', 'one')
    await world.start(['o'], 'p', 'other')
    world.events = []
  })

  it('ends what is written with it at once, and what waits for it, and nothing else', async () => {
    await lose('signed-out')
    const stop = { why: 'connection', kind: 'signed-out', provider: 'one' }
    expect(world.state('a')).toEqual({ kind: 'stopped', stop, started: true })
    expect(world.state('y', 'q')).toEqual({ kind: 'stopped', stop, started: false })
    expect(world.states()).toEqual({
      ...{ a: 'stopped: connection', b: 'stopped: connection', o: 'writing' },
    })
    expect(['a', 'b', 'x', 'o'].map((id) => world.run(id).signal.aborted)).toEqual([
      ...[true, true, true, false],
    ])
    expect(world.kinds()).toEqual(['stopped', 'stopped'])
  })

  it('ends a run that waits for an answer; the question stays, and its answer begins anew', async () => {
    const got = await world.ask('a')
    world.events = []
    expect(world.queue.mayAnswer('a')).toBe(true)
    await lose('off-in-app')
    expect(world.run('a').signal.aborted).toBe(true)
    expect(got.answer).toBeInstanceOf(Error)
    expect(world.states()).toMatchObject({ a: 'asking', b: 'stopped: connection' })
    expect(world.events.flatMap((event) => (event as { ids: string[] }).ids).sort()).toEqual([
      ...['b', 'x', 'y'],
    ])
    expect(world.queue.mayAnswer('a')).toBe(false)
    await world.queue.answer('p', 'a', ANSWER, { provider: 'other' })
    await settle()
    expect(world.began.filter((id) => id === 'a')).toHaveLength(2)
    expect(world.run('a').job).toMatchObject({
      ...{ ai: { provider: 'other' }, answered: [{ answer: ANSWER }] },
    })
  })

  it('is found out by an answer, too, before anybody told of it', async () => {
    await world.ask('a')
    world.connections.one = null
    expect(world.queue.mayAnswer('a')).toBe(false)
    expect(world.run('a').signal.aborted).toBe(true)
    expect(world.states()).toMatchObject({ a: 'asking' })
  })

  it('stops a run whose answer waits for a place, and keeps the answer', async () => {
    world.settings.q = { mode: 'turn' }
    await world.ask('x')
    await world.queue.answer('q', 'x', ANSWER)
    await settle()
    expect(world.states('q')).toEqual({ x: 'waiting', y: 'writing' })
    await lose('off-in-app')
    expect(world.states('q')).toEqual({ x: 'stopped: connection', y: 'stopped: connection' })
    expect(world.run('x').signal.aborted).toBe(true)
    expect(world.onDisk('x', 'q').answered).toHaveLength(1)
  })

  it('takes a waiting run along when another document finds out', async () => {
    await world.ask('a')
    await world.end('b', stopped({ why: 'connection', kind: 'signed-out' }))
    expect(world.states()).toMatchObject({ a: 'asking', b: 'stopped: connection' })
    expect(world.run('a').signal.aborted).toBe(true)
  })

  it('is no reason to cut off a run while nobody can say how it stands', async () => {
    world.connections.one = null
    world.queue.look()
    await settle()
    expect(world.states()).toMatchObject({ a: 'writing', b: 'writing' })
    expect(world.states('q')).toEqual({ x: 'writing', y: 'stopped: connection' })
  })
})

describe('stopping', () => {
  it('holds at once, and the end that comes later changes nothing', async () => {
    world.isSlowToEnd = true
    await world.start(['a', 'b'])
    const run = world.run('a')
    const done = world.queue.stop({ why: 'person' }, { projectId: 'p', id: 'a' })
    expect(world.states()).toEqual({ a: 'stopped: person', b: 'waiting' })
    expect(run.signal.aborted).toBe(true)
    await done
    // its program may still run: the place is not free
    expect(world.began).toEqual(['a'])
    run.end(made())
    await settle()
    expect(world.states()).toEqual({ a: 'stopped: person', b: 'writing' })
    expect(world.files.size).toBe(0)
  })

  it('and going on at once never runs a document twice at a time', async () => {
    world.isSlowToEnd = true
    world.settings.p = { mode: 'together' }
    await world.start(['a'])
    const first = world.run('a')
    await world.queue.stop({ why: 'person' }, { projectId: 'p' })
    await world.queue.resume('p')
    await settle()
    expect(world.began).toEqual(['a'])
    first.end(made('first'))
    await settle()
    expect(world.began).toEqual(['a', 'a'])
    expect(world.files.size).toBe(0)
    await world.end('a')
    expect(world.kinds().filter((kind) => kind === 'made')).toHaveLength(1)
  })

  it('before the file is written down wins over the file', async () => {
    await world.start(['a'])
    const write = world.writeFile
    let letGo!: () => void
    const held = new Promise<void>((done) => (letGo = done))
    world.writeFile = async (...args) => {
      await held
      return write(...args)
    }
    world.run('a').end(made())
    await pause()
    void world.queue.stop({ why: 'person' }, { projectId: 'p' })
    letGo()
    await settle()
    expect(world.states()).toEqual({ a: 'stopped: person' })
    expect(world.files.size).toBe(0)
    expect(world.onDisk('a').state.kind).toBe('stopped')
  })

  it('after it comes too late: the document is made, and no answer follows', async () => {
    const land = world.land
    let letGo!: () => void
    const held = new Promise<void>((done) => (letGo = done))
    world.land = async (...args) => {
      // there is no file without a record that names it
      expect(world.onDisk('a').landing).toMatchObject({ name: 'a.docx' })
      await held
      return land(...args)
    }
    await world.start(['a'], 'p', null, { answer: 'sum it up' })
    await world.end('a')
    expect(world.state('a')).toEqual({ kind: 'writing', step: 'building' })
    let isClosed = false
    const closed = world.queue.stopForClosing().then(() => (isClosed = true))
    await settle()
    expect(world.states()).toEqual({ a: 'writing' })
    expect(isClosed).toBe(false)
    letGo()
    await closed
    expect(world.states()).toEqual({ a: 'done' })
    expect(world.onDisk('a').state).toEqual({ kind: 'done', path: 'a.docx', seen: false })
    expect(world.events.at(-1)?.kind).toBe('finished')
    expect(world.events.at(-1)).not.toHaveProperty('answer')
  })

  it('for closing ends every program, leaves questions open, and allows going on', async () => {
    world.settings.p = { mode: 'together' }
    await world.start(['a', 'b', 'c<a'])
    const got = await world.ask('b')
    expect(world.queue.remaining()).toBe(2)
    await world.queue.stopForClosing()
    expect(world.states()).toEqual({
      ...{ a: 'stopped: app-closed', b: 'asking', c: 'stopped: app-closed' },
    })
    expect(world.runs.every(({ signal }) => signal.aborted)).toBe(true)
    expect(got.answer).toBeInstanceOf(Error)
    expect(world.queue.remaining()).toBe(0)
    await world.queue.resume('p', 'a')
    await settle()
    expect(world.began).toEqual(['a', 'b', 'a'])
    await world.queue.close()
    await world.queue.resume('p')
    await settle()
    expect(world.began).toHaveLength(3)
  })

  it('for closing waits for a question that is still being written down', async () => {
    await world.start(['a'])
    const write = world.writeFile
    let letGo!: () => void
    const held = new Promise<void>((done) => (letGo = done))
    world.writeFile = async (...args) => {
      await held
      return write(...args)
    }
    void world.ask('a')
    await pause()
    let isClosed = false
    const closed = world.queue.close().then(() => (isClosed = true))
    await pause()
    expect(isClosed).toBe(false)
    letGo()
    await closed
    expect(world.onDisk('a').state.kind).toBe('asking')
  })

  it('a project that left the list leaves nothing', async () => {
    await world.start(['a', 'b'])
    await world.queue.forget('p')
    await settle()
    expect(world.run('a').signal.aborted).toBe(true)
    expect(world.queue.snapshot('p').documents).toEqual([])
    expect(world.disk()).toBeNull()
    expect(world.began).toEqual(['a'])
  })
})

describe('the file', () => {
  it('is told about after it is on disk, with what belongs to it', async () => {
    await world.start(['a'], 'p', null, { answer: 'sum it up', drive: true })
    await world.run('a').report.read('old.docx')
    world.events = []
    await world.end('a')
    expect(world.events).toMatchObject([
      {
        ...{ kind: 'made', projectId: 'p', chatId: 'chat', path: 'a.docx', said: 'done' },
        ...{ read: ['old.docx'], drive: true, job: { id: 'a', what: 'write a' } },
      },
      {
        ...{ kind: 'finished', said: 'please write them', made: ['a.docx'] },
        ...{ answer: 'sum it up', drive: true },
      },
    ])
    expect(world.onDisk('a')).not.toHaveProperty('landing')
  })

  it('has the place the project gave it, and the format it could be made in', async () => {
    world.land = async (job) => {
      expect(job.name).toBe('a.hwpx')
      return { path: 'a (2).hwpx' }
    }
    const documents = [{ id: 'a', name: 'a.hwp', format: 'hwp', what: 'w', from: [], after: [] }]
    await world.start([], 'p', null, { documents })
    await world.end('a', made('x', 'hwpx'))
    expect(world.queue.snapshot('p').documents).toMatchObject([
      { name: 'a (2).hwpx', format: 'hwpx', state: { path: 'a (2).hwpx' } },
    ])
    expect(world.events[1]).toMatchObject({ kind: 'made', asHwpx: true, job: { format: 'hwp' } })
  })

  it('that cannot be written stops the project, and going on does not lose the text', async () => {
    const { land } = world
    world.land = () => Promise.reject(new Error('read only'))
    await world.start(['a', 'b'])
    await world.run('a').report.draft('all of it')
    await world.end('a')
    expect(world.states()).toEqual({ a: 'stopped: folder', b: 'stopped: folder' })
    world.land = land
    await world.queue.resume('p', 'a')
    await settle()
    expect(world.run('a').job.draft).toBe('all of it')
  })

  it('is not written when that cannot be written down first', async () => {
    await world.start(['a', 'b'])
    world.writeFile = () => Promise.reject(new Error('disk full'))
    await world.end('a')
    expect(world.files.size).toBe(0)
    expect(world.states()).toEqual({ a: 'stopped: failed', b: 'writing' })
    await expect(world.run('b').report.read('x')).rejects.toThrow()
  })

  it('the answer is written with the AI of the document that was made last', async () => {
    const first = { key: 'first', single: false, estimateMB: 1 }
    Object.assign(world.connections, { first, second: { ...first, key: 'second' } })
    world.settings.p = { mode: 'together' }
    await world.start(['a', 'b'], 'p', 'first', { answer: 'sum it up' })
    world.now += 1
    await world.end('b')
    await world.end('a', stopped(LIMIT))
    await world.queue.resume('p', 'a', { provider: 'second' })
    await settle()
    world.now += 1
    await world.end('a')
    const ends = () => world.events.filter(({ kind }) => kind === 'finished')
    expect(ends()).toMatchObject([{ answer: 'sum it up', ai: { provider: 'second' } }])

    // nothing is made by taking the rest off: what was made last before that counts
    await world.start(['c', 'd', 'e'], 'p', 'first', { answer: 'sum it up' })
    await world.end('d', stopped({ why: 'failed', reason: 'model' }))
    await world.queue.resume('p', 'd', { provider: 'second' })
    await settle()
    world.now += 1
    await world.end('d')
    world.now += 1
    await world.end('c')
    await world.end('e', stopped({ why: 'failed', reason: 'model' }))
    await world.queue.remove('p', 'e')
    expect(ends()[1]).toMatchObject({ made: ['c.docx', 'd.docx'], ai: { provider: 'first' } })
  })

  it('an answer is due once, and only when something was made', async () => {
    await world.start(['a', 'b'], 'p', null, { answer: 'sum it up' })
    await world.end('a')
    await world.queue.stop({ why: 'person' }, { projectId: 'p' })
    await world.queue.remove('p')
    expect(world.events.at(-1)).toMatchObject({ kind: 'finished', answer: 'sum it up' })
    await world.board.seen('p', 'a.docx')
    await world.queue.undoRemove('p')
    await world.queue.resume('p')
    await settle()
    await world.end('b')
    expect(world.events.at(-1)).toMatchObject({ kind: 'finished', made: ['a.docx', 'b.docx'] })
    expect(world.events.at(-1)).not.toHaveProperty('answer')

    world.events = []
    await world.start(['c'], 'q', null, { answer: 'sum it up' })
    await world.queue.stop({ why: 'person' }, { projectId: 'q' })
    await world.queue.remove('q')
    expect(world.kinds()).toEqual(['started', 'stopped'])
  })
})

describe('the app ends in the middle', () => {
  const restart = async () => {
    world.startApp()
    await world.queue.load()
    await settle()
  }

  it('while a document is written: it is stopped, and goes on from its text', async () => {
    await world.start(['a', 'b'])
    await world.run('a').report.draft({ parts: ['half'] })
    await restart()
    expect(world.states()).toEqual({ a: 'stopped: app-closed', b: 'stopped: app-closed' })
    await world.queue.resume('p')
    await settle()
    expect(world.began).toEqual(['a'])
    expect(world.run('a').job.draft).toEqual({ parts: ['half'] })
  })

  it('between the note of the file and the file: it is written once, later', async () => {
    world.land = () => new Promise(() => {})
    await world.start(['a'])
    await world.end('a')
    expect(world.onDisk('a').landing).toBeDefined()
    await restart()
    expect(world.states()).toEqual({ a: 'stopped: app-closed' })
    expect(world.events).toEqual([])
  })

  it('between the file and its record: it counts as made, and starts no answer', async () => {
    const { land } = world
    world.land = async (job, file) => {
      await land({ ...job, name: 'a (2).docx' }, file)
      return new Promise(() => {})
    }
    await world.start(['a'], 'p', null, { answer: 'sum it up' })
    await world.end('a')
    expect(world.onDisk('a').state.kind).toBe('writing')
    await restart()
    expect(world.state('a')).toEqual({ kind: 'done', path: 'a (2).docx', seen: false })
    expect(world.kinds()).toEqual(['made', 'finished'])
    expect(world.events[0]).toMatchObject({ path: 'a (2).docx', said: 'done' })
    expect(world.events[1]).not.toHaveProperty('answer')
    expect(world.began).toEqual([])
    expect(world.onDisk('a').state.kind).toBe('done')
  })

  it('and the folder cannot be looked at until the person goes on: still not twice', async () => {
    const { land, landed } = world
    world.land = async (job, file) => {
      await land(job, file)
      return new Promise(() => {})
    }
    await world.start(['a', 'b'])
    await world.end('a')
    world.landed = () => Promise.reject(new Error('no drive'))
    await restart()
    expect(world.states()).toEqual({ a: 'stopped: app-closed', b: 'stopped: app-closed' })
    world.landed = landed
    world.land = land
    await world.queue.resume('p')
    await settle()
    expect(world.states()).toEqual({ a: 'done', b: 'writing' })
    expect(world.began).toEqual(['b'])
    expect(world.files.size).toBe(1)
  })

  it('a file somebody broke is no work, and new work can be asked for', async () => {
    const { mkdirSync, writeFileSync } = await import('node:fs')
    mkdirSync(`${world.dir}/project-work`, { recursive: true })
    writeFileSync(`${world.dir}/project-work/p.json`, '{"version":1,"projectId":"p","orders":[{}]}')
    await restart()
    expect(world.queue.snapshot('p').documents).toEqual([])
    await world.start(['a'])
    expect(world.onDisk('a').state.kind).toBe('writing')
  })

  it('a hundred quick changes leave one whole record', async () => {
    await world.start(['a', 'b', 'c'])
    const { report } = world.run('a')
    await Promise.all(
      Array.from({ length: 100 }, (_, i) =>
        i % 2 ? report.draft(`text ${i}`) : report.read(`f${i}.md`),
      ),
    )
    expect(world.onDisk('a').draft).toBe('text 99')
    expect(world.onDisk('a').read).toHaveLength(50)
    await restart()
    expect(Object.keys(world.states())).toEqual(['a', 'b', 'c'])
  })
})
