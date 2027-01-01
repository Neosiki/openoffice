/** Plans, orders and documents: what may happen to each, and what the screens get */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { STOPPED_KEPT_MS } from '../src/main/projects/work/board'
import { advance, type JobEvent } from '../src/main/projects/work/job-state'
import type { StoredJob, StoredState } from '../src/main/projects/work/records'
import { ANSWER, LIMIT, QUESTIONS, World, asked, settle } from './work-world'

let world: World
beforeEach(() => void (world = new World()))
afterEach(() => world.clear())

const VALUES = [
  { id: 'day', name: 'Day', kind: 'date' as const, to: '1 May', raw: '2027-05-01' },
  { id: 'fee', name: 'Fee', kind: 'amount' as const, now: '5 won' },
]
const propose = (names: string[], more = {}) =>
  world.board.propose('p', {
    ...asked(names, more),
    ...{ values: VALUES, alwaysAsks: false, oneAtATime: false },
  })
const names = (documents: { id: string }[] = []) => documents.map(({ id }) => id)

describe('what may happen to a document', () => {
  const STATES: Record<StoredState['kind'], StoredState> = {
    waiting: { kind: 'waiting' },
    writing: { kind: 'writing' },
    asking: { kind: 'asking' },
    stopped: { kind: 'stopped', stop: LIMIT, at: 1 },
    done: { kind: 'done', path: 'a.docx', seen: false },
  }
  const EVENTS: Record<JobEvent['type'], JobEvent> = {
    begin: { type: 'begin' },
    ask: { type: 'ask', view: QUESTIONS },
    answer: { type: 'answer', answer: ANSWER, turn: 1 },
    again: { type: 'again', turn: 1 },
    stop: { type: 'stop', stop: { why: 'person' }, at: 2 },
    resume: { type: 'resume' },
    made: { type: 'made', path: 'a.docx', format: 'docx', at: 1 },
    ready: { type: 'ready', said: 'done' },
    hold: { type: 'hold' },
  }
  const TABLE: Record<StoredState['kind'], Partial<Record<JobEvent['type'], string>>> = {
    waiting: { begin: 'writing', stop: 'stopped' },
    writing: { ask: 'asking', again: 'waiting', stop: 'stopped', made: 'done' },
    asking: { answer: 'waiting', stop: 'stopped' },
    stopped: { resume: 'waiting', made: 'done' },
    done: {},
  }
  const jobIn = (kind: StoredState['kind']): StoredJob => ({
    ...asked(['a']).documents[0]!,
    ...{ place: 0, ai: null, begun: false, answered: [], read: [], state: STATES[kind] },
    ...(kind === 'asking' && { question: QUESTIONS }),
  })
  const all = Object.keys(STATES).flatMap((kind) =>
    Object.keys(EVENTS).map((type) => [kind, type] as [StoredState['kind'], JobEvent['type']]),
  )
  it.each(all)('%s, %s', (kind, type) => {
    const job = jobIn(kind)
    const before = structuredClone(job)
    expect(advance(job, EVENTS[type])?.state.kind).toBe(TABLE[kind][type])
    expect(job).toEqual(before)
  })

  it('only a document that exists has changes to put in, and only those can wait for it', () => {
    const edit = { ...jobIn('writing'), how: 'edit' as const, base: 'a.docx', draft: ['x'] }
    expect(advance(edit, EVENTS.hold)).toBeNull()
    const ready = advance(edit, EVENTS.ready)!
    expect(ready).toMatchObject({ state: { kind: 'writing' }, ready: { said: 'done' } })
    const waits = advance(ready, EVENTS.hold)!
    expect(waits).toMatchObject({ state: { kind: 'waiting' }, draft: ['x'] })
    const stopped = advance(waits, EVENTS.stop)!
    const again = advance(advance(stopped, EVENTS.resume)!, EVENTS.begin)!
    const changed = { made: 3, left: 1 }
    const done = advance(again, { ...EVENTS.made, changed } as JobEvent)!
    expect(done.state).toEqual({ kind: 'done', path: 'a.docx', seen: false, changed })
    expect(done).not.toHaveProperty('ready')
    expect(done).not.toHaveProperty('draft')
  })

  it('a question stays open over a stop, and going on comes back to it', () => {
    const stopped = advance(jobIn('asking'), EVENTS.stop)!
    const again = advance(stopped, EVENTS.resume)!
    expect(again.state.kind).toBe('asking')
    const answered = advance(again, EVENTS.answer)!
    expect(answered.answered).toEqual([{ view: QUESTIONS, answer: ANSWER }])
    expect(answered.question).toBeUndefined()
  })

  it('a made document keeps no draft, and is called what its file is called', () => {
    const job = { ...jobIn('writing'), draft: 'text', format: 'hwp' as const }
    const done = advance(job, { type: 'made', path: 'sub/a (2).hwpx', format: 'hwpx', at: 1 })!
    expect(done).toMatchObject({ name: 'a (2).hwpx', format: 'hwpx' })
    expect('draft' in done).toBe(false)
  })
})

describe('the plan', () => {
  it('shows what was asked for, without what is not for a screen', async () => {
    const id = await propose(['a', 'b<a'], { answer: 'sum it up' })
    const { plan } = world.queue.snapshot('p')
    expect(plan).toEqual({
      id,
      documents: [
        { id: 'a', name: 'a.docx', format: 'docx', from: ['old.docx'], after: [] },
        { id: 'b', name: 'b.docx', format: 'docx', from: ['old.docx'], after: ['a'] },
      ],
      left: [],
      values: [
        { id: 'day', name: 'Day', kind: 'date', to: '1 May' },
        { id: 'fee', name: 'Fee', kind: 'amount', now: '5 won' },
      ],
      ...{ answersAfter: true, alwaysAsks: false, oneAtATime: false },
    })
    expect(world.changed).toContain('p')
  })

  it('takes documents off and back at their places, and nothing waits for one that is off', async () => {
    const id = await propose(['a', 'b<a', 'c<a<b'])
    const plan = () => world.queue.snapshot('p').plan!
    expect(await world.board.takeOff('p', id, 'a')).toBe(true)
    expect(plan().documents.map(({ id: own, after }) => [own, after])).toEqual([
      ['b', []],
      ['c', ['b']],
    ])
    expect(names(plan().left)).toEqual(['a'])
    expect(await world.board.takeOff('p', id, 'a')).toBe(false)
    expect(await world.board.takeOff('p', id, 'nothing')).toBe(false)
    expect(await world.board.takeOff('p', 'other', 'b')).toBe(false)
    await world.board.putBack('p', id)
    expect(plan().documents.map(({ id: own, after }) => [own, after])).toEqual([
      ['a', []],
      ['b', ['a']],
      ['c', ['a', 'b']],
    ])
  })

  it('is one: a new one takes the place of the old, which cannot be started any more', async () => {
    const old = await propose(['a'])
    await propose(['b'])
    expect(names(world.queue.snapshot('p').plan!.documents)).toEqual(['b'])
    expect(await world.queue.startPlan('p', old, { values: [], ai: null })).toBe(false)
    expect(world.began).toEqual([])
  })

  it('is over when it starts, and only what was not taken off is written', async () => {
    const id = await propose(['a', 'b<a', 'c'])
    await world.board.takeOff('p', id, 'a')
    expect(await world.queue.startPlan('p', id, { values: ['Day: 1 May'], ai: null })).toBe(true)
    await settle()
    expect(world.queue.snapshot('p').plan).toBeNull()
    expect(world.states()).toEqual({ b: 'writing', c: 'waiting' })
    expect(world.run('b').job).toMatchObject({
      ...{ what: 'write b', said: 'please write them', values: ['Day: 1 May'], name: 'b.docx' },
    })
  })

  it('without a document left does not start', async () => {
    const id = await propose(['a'])
    await world.board.takeOff('p', id, 'a')
    expect(await world.queue.startPlan('p', id, { values: [], ai: null })).toBe(false)
    expect(world.queue.snapshot('p').plan).not.toBeNull()
  })

  it('takes another value, is there after a restart, and can be thrown away', async () => {
    const id = await propose(['a'])
    expect(await world.board.setValue('p', id, { ...VALUES[1]!, to: '7 won' })).toBe(true)
    expect(await world.board.setValue('p', id, { ...VALUES[1]!, id: 'gone' })).toBe(false)
    world.startApp()
    await world.queue.load()
    const { plan, progress } = world.queue.snapshot('p')
    expect(plan?.values.map(({ to }) => to)).toEqual(['1 May', '7 won'])
    expect(progress).toBeNull()
    expect(world.board.record('p').plan?.values[0]!.raw).toBe('2027-05-01')
    await world.board.discardPlan('p')
    expect(world.queue.snapshot('p').plan).toBeNull()
    expect(world.disk()).toBeNull()
  })
})

describe('what a waiting document waits for', () => {
  const waits = () =>
    Object.fromEntries(
      world.queue
        .snapshot('p')
        .documents.flatMap(({ id, state }) =>
          state.kind === 'waiting' ? [[id, state.for ?? null]] : [],
        ),
    )
  const turn = (name: string) => ({ how: 'turn', name: `${name}.docx` })
  const after = (name: string) => ({ how: 'after', name: `${name}.docx` })

  it('one after another: the one it really comes after', async () => {
    await world.start(['a', 'b<c', 'c', 'd'])
    expect(waits()).toEqual({ c: turn('a'), b: turn('c'), d: turn('b') })
  })

  it('together: the one it needs', async () => {
    world.settings.p = { mode: 'together' }
    await world.start(['a', 'b', 'c<a<b', 'd<c'])
    expect(waits()).toEqual({ c: after('b'), d: after('c') })
    await world.end('b')
    expect(waits()).toEqual({ c: after('a'), d: after('c') })
  })

  it('a stopped one, for as long as it is stopped', async () => {
    await world.start(['a', 'b<a', 'c', 'd<c'])
    await world.queue.stop({ why: 'person' }, { projectId: 'p', id: 'a' })
    await settle()
    expect(world.states()).toMatchObject({ a: 'stopped: person', c: 'writing' })
    expect(waits()).toEqual({ b: after('a'), d: turn('c') })
    await world.queue.remove('p', 'a')
    expect(waits()).toEqual({ b: turn('c'), d: turn('b') })
  })

  it('the stopped one of several it needs', async () => {
    world.settings.p = { mode: 'together' }
    await world.start(['a', 'b', 'c<a<b'])
    await world.queue.stop({ why: 'person' }, { projectId: 'p', id: 'a' })
    expect(waits()).toEqual({ c: after('a') })
  })

  it('names nothing that was taken off', async () => {
    await world.start(['a', 'b<a'])
    await world.queue.stop({ why: 'person' }, { projectId: 'p', id: 'a' })
    await world.queue.remove('p', 'a')
    await settle()
    expect(world.queue.snapshot('p').documents.map(({ after: needs }) => needs)).toEqual([[]])
    expect(world.states()).toEqual({ b: 'writing' })
  })
})

describe('the rows and the numbers', () => {
  it('keep made documents at their places until the order is over', async () => {
    await world.start(['a', 'b', 'c'])
    await world.end('a')
    expect(world.states()).toEqual({ a: 'done', b: 'writing', c: 'waiting' })
    expect(world.queue.snapshot('p').progress).toEqual({
      ...{ total: 3, done: 1, writing: 1, waiting: 1, asking: 0, stopped: 0 },
    })
    expect(world.board.counts().p).toEqual({ asking: 0, stopped: 0, writing: 1, made: 1 })
  })

  it('put finished work nobody looked at behind the work that goes on', async () => {
    await world.start(['a'])
    await world.start(['b'])
    await world.start(['c'])
    await world.end('a')
    await world.end('b')
    expect(names(world.queue.snapshot('p').documents)).toEqual(['c', 'a', 'b'])
    expect(world.queue.snapshot('p').progress?.total).toBe(1)
    expect(world.board.latestChat('p')).toBe('chat')
  })

  it('a finished order goes when each document was opened, also after a restart', async () => {
    await world.start(['a', 'b'])
    await world.end('a')
    await world.board.seen('p', 'A.docx')
    expect(world.state('a')).toEqual({ kind: 'done', path: 'a.docx', seen: true })
    await world.end('b')
    expect(world.states()).toEqual({ b: 'done' })
    world.startApp()
    await world.queue.load()
    expect(world.states()).toEqual({ b: 'done' })
    await world.board.seen('p', 'b.docx')
    expect(world.queue.snapshot('p').documents).toEqual([])
    expect(world.disk()).toBeNull()
  })

  it('say how far a document is, and whether it had begun when it stopped', async () => {
    await world.start(['a', 'b'])
    expect(world.state('a')).toEqual({ kind: 'writing', step: 'thinking' })
    world.run('a').report.step('reading', 'old.docx')
    expect(world.state('a')).toEqual({ kind: 'writing', step: 'reading', file: 'old.docx' })
    await world.queue.stop({ why: 'person' }, { projectId: 'p' })
    expect(world.state('a')).toMatchObject({ started: true })
    expect(world.state('b')).toMatchObject({ started: false })
  })
})

describe('giving up', () => {
  it('takes off what waits or stopped, and Undo brings it back as it was', async () => {
    await world.start(['a', 'b', 'c<b', 'd'])
    await world.end('a')
    await world.run('b').report.draft('half of it')
    await world.queue.stop({ why: 'person' }, { projectId: 'p', id: 'b' })
    await settle()
    expect(world.states()).toEqual({
      ...{ a: 'done', b: 'stopped: person', c: 'waiting', d: 'writing' },
    })
    await world.queue.remove('p')
    expect(world.states()).toEqual({ a: 'done', d: 'writing' })
    expect(world.queue.snapshot('p').dropped).toBe(2)
    // a draft of a document that was taken off is not on disk any more
    expect(JSON.stringify(world.disk())).not.toContain('half of it')
    await world.end('d')
    await world.board.seen('p', 'd.docx')
    await world.board.seen('p', 'a.docx')
    expect(world.queue.snapshot('p').documents).toEqual([])
    await world.queue.undoRemove('p')
    expect(world.queue.snapshot('p').dropped).toBe(0)
    expect(world.states()).toMatchObject({ b: 'stopped: person', c: 'waiting' })
    await world.queue.resume('p')
    await settle()
    expect(world.run('b').job.draft).toBe('half of it')
    expect(world.state('c')).toMatchObject({ for: { name: 'b.docx' } })
  })

  it('cannot be undone after new work, after the tab was left, or after a restart', async () => {
    const giveUp = async (name: string) => {
      await world.start([name])
      await world.queue.stop({ why: 'person' }, { projectId: 'p' })
      await world.queue.remove('p')
      expect(world.queue.snapshot('p').dropped).toBe(1)
    }
    await giveUp('a')
    await propose(['x'])
    expect(world.queue.snapshot('p').dropped).toBe(0)
    await giveUp('b')
    world.board.forgetDropped('p')
    expect(world.queue.snapshot('p').dropped).toBe(0)
    await giveUp('c')
    world.startApp()
    await world.queue.load()
    await world.queue.undoRemove('p')
    expect(world.queue.snapshot('p').documents).toEqual([])
  })

  it('what is written stays, and so does what asks', async () => {
    await world.start(['a', 'b', 'c'])
    await world.ask('a')
    await world.queue.remove('p')
    expect(world.states()).toEqual({ a: 'asking', b: 'writing' })
    expect(await world.queue.remove('p', 'b')).toBe(false)
    expect(await world.queue.remove('p', 'a')).toBe(true)
    // one that was taken off by itself does not take the place of what [Undo] brings back
    expect(world.queue.snapshot('p').dropped).toBe(1)
    await world.queue.undoRemove('p')
    expect(world.states()).toEqual({ b: 'writing', c: 'waiting' })
    expect(world.run('a').signal.aborted).toBe(true)
  })

  it('stops with the rest when its connection goes meanwhile', async () => {
    await world.start(['a', 'b'])
    await world.queue.remove('p')
    await world.end('a', { kind: 'stopped', stop: LIMIT })
    await world.queue.undoRemove('p')
    await settle()
    expect(world.states()).toEqual({ a: 'stopped: limit', b: 'stopped: limit' })
    expect(world.began).toEqual(['a'])
  })
})

describe('after a restart', () => {
  it('nothing goes on by itself, and a question is still open', async () => {
    world.settings.p = { mode: 'together' }
    await world.start(['a', 'b', 'c<a'])
    await world.ask('b')
    world.startApp()
    await world.queue.load()
    await settle()
    expect(world.states()).toEqual({
      ...{ a: 'stopped: app-closed', b: 'asking', c: 'stopped: app-closed' },
    })
    expect(world.state('b')).toEqual({ kind: 'asking', count: 2 })
    expect(world.began).toEqual([])
    expect(world.events).toEqual([])
    // what the person sees now is what is on disk
    expect(world.onDisk('a').state.stop.why).toBe('app-closed')
  })

  it('work that was stopped for sixty days is gone, a plan and a question are not', async () => {
    await world.start(['a', 'b', 'c'])
    await world.ask('a')
    await world.queue.stop({ why: 'person' }, { projectId: 'p', id: 'b' })
    await settle()
    await world.end('c')
    await propose(['x'])
    world.now += STOPPED_KEPT_MS
    world.startApp()
    await world.queue.load()
    expect(world.states()).toEqual({ a: 'asking', b: 'stopped: person', c: 'done' })
    world.now += 1
    world.startApp()
    await world.queue.load()
    expect(world.states()).toEqual({ a: 'asking', c: 'done' })
    expect(world.queue.snapshot('p').plan).not.toBeNull()
  })

  it('remembers what was read and that it held Drive content', async () => {
    await world.start(['a', 'b'])
    await world.run('a').report.read('old.docx')
    await world.run('a').report.read('old.docx')
    expect(await world.board.markDrive('p', 'a')).toBe(true)
    world.startApp()
    await world.queue.load()
    expect(world.board.find('p', 'a')?.job.read).toEqual(['old.docx'])
    expect(world.board.holdsDrive(world.board.find('p', 'a')!)).toBe(true)
    expect(world.board.holdsDrive(world.board.find('p', 'b')!)).toBe(false)
  })
})
