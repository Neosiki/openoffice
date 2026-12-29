/** The values of the work: shown to the person, written at the start, and told to an AI or not */
import { readFileSync } from 'node:fs'
import type { StoredSharedItem } from '@genoffice/project-store/bundle-api'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkRecord } from '../src/main/projects/work/records'
import { WorkApp } from './helpers/work-app'

const item = (more: Partial<StoredSharedItem>): StoredSharedItem => ({
  ...{ id: 'day', name: '날짜', kind: 'date', value: '2027-03-13', was: [] },
  ...more,
})
/** The person told no AI of it */
const SECRET = item({
  id: 'cap',
  name: '상한',
  kind: 'amount',
  value: 7654321,
  currency: 'KRW',
  ai: false,
})

let app: WorkApp
beforeEach(async () => {
  app = new WorkApp()
  app.write('a.txt', '2027년 3월 13일')
  app.writeBundle({
    shared: [item({}), SECRET],
    documents: [{ path: 'a.txt', role: 'made', by: 'person' }],
  })
  await app.add()
  await app.launch()
})
afterEach(() => app.end())

const DAY = { name: '날짜', kind: 'date', raw: '2027-03-21' }
const FEE = { name: '참가비', kind: 'amount', raw: '10000', currency: 'KRW' }
const plan = async (...values: unknown[]) => {
  expect((await app.request(['A'], { values })).status).toBe('planned')
  return app.plan()
}
const edit = async (place: number, raw: string, short?: string) => {
  const { id, values } = await app.plan()
  const value = values[place]!.id
  return app.work.service.editPlan(app.id, id, { value, raw, ...(short && { short }) })
}
const allMade = () => app.until(() => app.happened('finished').length > 0)
const shared = () => app.bundle().shared

describe('the plan', () => {
  it('shows what is, what changes and what no AI is told', async () => {
    const { values } = await plan(DAY, FEE)
    expect(new Set(values.map(({ id }) => id)).size).toBe(3)
    expect(values.map(({ id: _id, ...value }) => value)).toEqual([
      ...[{ sharedId: 'day', name: '날짜', kind: 'date' }].map((day) => ({
        ...day,
        now: '2027년 3월 13일(토)',
        to: '2027년 3월 21일(일)',
      })),
      {
        ...{ sharedId: 'cap', name: '상한', kind: 'amount', currency: 'KRW', keptFromAi: true },
        now: '7,654,321원',
      },
      { name: '참가비', kind: 'amount', currency: 'KRW', to: '10,000원' },
    ])
    expect(shared()).toHaveLength(2)
  })

  it('refuses values the way a proposal does, and says nothing of one held back', async () => {
    const asked = (value: object) => app.request(['A'], { values: [value] })
    expect(await asked({ ...DAY, raw: 'soon' })).toMatchObject({ status: 'invalid', why: /날짜/ })
    // the AI names an item it was not told of: no word of it comes back
    const answer = await asked({ ...FEE, name: '상한', raw: '5' })
    expect(answer).toEqual({ status: 'planned', count: 1 })
  })

  it('takes what the person types, and leaves a value as it is when they clear it', async () => {
    await plan(DAY)
    expect(await edit(0, 'no date')).toMatchObject({ invalid: true })
    const { plan: next } = await edit(0, '2027. 4. 2.')
    expect(next!.values[0]).toMatchObject({ to: '2027년 4월 2일(금)' })
    const { plan: cleared } = await edit(0, '')
    expect(cleared!.values[0]).not.toHaveProperty('to')
    expect(cleared!.values[0]).toMatchObject({ now: '2027년 3월 13일(토)' })
  })

  it('takes documents off and brings them back; without any it cannot begin', async () => {
    await app.request(['A', { name: 'B', after: ['A'] }])
    const { id: planId, documents } = await app.plan()
    const remove = (id: string) => app.work.service.editPlan(app.id, planId, { remove: id })
    const { plan: one } = await remove(documents[0]!.id)
    expect(one).toMatchObject({
      documents: [{ name: 'B.md', after: [] }],
      left: [{ name: 'A.md' }],
    })
    await remove(documents[1]!.id)
    expect(await app.startPlan()).toEqual({ status: 'gone' })
    const { plan: both } = await app.work.service.editPlan(app.id, planId, { restore: true })
    expect(both!.documents).toHaveLength(2)
  })

  it('never writes what is typed into another value, wherever that one moved', async () => {
    const before = await plan({ ...FEE, name: '상한', raw: '9000000' })
    const [day, cap] = before.values
    const type = (value: string, raw: string) =>
      app.work.service.editPlan(app.id, before.id, { value, raw })
    app.writeBundle({ ...app.bundle(), shared: [SECRET, item({ id: 'end', name: '끝나는 날' })] })
    app.work.sharedChanged(app.id)
    await app.until(() => app.work.service.open(app.id)!.plan!.values[1]?.name === '끝나는 날')
    const now = await app.plan()
    expect(now.values[0]!.id).toBe(cap!.id)
    expect(now.values.map(({ id }) => id)).not.toContain(day!.id)

    expect(await type(day!.id, '2027-05-05')).toEqual({ plan: now, gone: true })
    expect((await type(cap!.id, '8000000')).plan!.values).toMatchObject([
      { name: '상한', to: '8,000,000원' },
      { name: '끝나는 날', now: '2027년 3월 13일(토)' },
    ])
    expect(JSON.stringify((await app.plan()).values)).not.toContain('5월 5일')
  })

  it('names the value that cannot be read at the start', async () => {
    await plan(DAY, FEE)
    const { values } = await app.plan()
    const stored = (app.work as unknown as { board: { record(id: string): WorkRecord } }).board
    stored.record(app.id).plan!.values[2]!.raw = 'no amount'
    expect(await app.startPlan()).toEqual({ status: 'invalid', value: values[2]!.id })
    expect(shared()).toHaveLength(2)
  })

  it('follows a change of the shared content while it waits', async () => {
    await plan(DAY)
    await app.service.saveShared(app.id, { kind: 'text', name: '장소', raw: '시민회관' })
    await app.service.saveShared(app.id, {
      id: 'day',
      kind: 'date',
      name: '행사일',
      raw: '2027-03-14',
    })
    app.work.sharedChanged(app.id)
    await app.until(() => app.work.service.open(app.id)!.plan!.values.length === 3)
    expect((await app.plan()).values).toMatchObject([
      { name: '행사일', now: '2027년 3월 14일(일)', to: '2027년 3월 21일(일)' },
      { name: '상한' },
      { name: '장소', now: '시민회관' },
    ])
  })
})

describe('the start', () => {
  it('does not wait until a plan has followed the changes under it', async () => {
    await app.request(['A', 'B'])
    let letGo!: () => void
    const held = new Promise<void>((done) => (letGo = done))
    const told = app.service.toldTo
    const asked = vi.spyOn(app.service, 'toldTo').mockImplementation(async (id) => {
      await held
      return told(id)
    })
    try {
      // the documents are read again and again while the plan is on the screen
      for (let i = 0; i < 5; i++) app.work.sharedChanged(app.id)
      await app.until(() => asked.mock.calls.length > 0)
      expect(await app.startPlan()).toEqual({ status: 'ok' })
      expect(asked).toHaveBeenCalledTimes(1)
    } finally {
      letGo()
      asked.mockRestore()
    }
  }, 5_000)

  it('writes the values first, then tells the AI those it may know', async () => {
    await plan(DAY, FEE)
    expect(await app.startPlan()).toEqual({ status: 'ok' })
    expect(shared()).toMatchObject([
      { id: 'day', value: '2027-03-21', was: [{ value: '2027-03-13' }] },
      { id: 'cap', value: 7654321 },
      { name: '참가비', value: 10000 },
    ])
    await allMade()
    const [{ request }] = app.turns as [(typeof app.turns)[number]]
    const values = /<work-values>([^]*?)<\/work-values>/.exec(request.system)![1]!
    expect(values.trim()).toBe('- 날짜: 2027-03-21\n- 참가비: 10,000 KRW')
  })

  it('never sends a value that is kept, whether it is the old one, a proposed or a typed one', async () => {
    // the AI proposes one for an item it was not told of; the person types another
    await app.request(['A', 'B'], { values: [{ ...FEE, name: '상한', raw: '1234567' }] })
    await edit(1, '8,888,888원')
    expect((await app.plan()).values[1]).toMatchObject({ to: '8,888,888원', keptFromAi: true })
    await app.startPlan('together')
    await allMade()
    expect(shared()[1]).toMatchObject({ id: 'cap', value: 8888888 })
    const sent = app.sent().replace(/[,\s]/g, '')
    for (const value of ['7654321', '8888888', '1234567']) expect(sent).not.toContain(value)
  })

  it('does not tell a typed value that a document hides', async () => {
    const mark = '<span class="redact-span" data-redaction="" data-label="날">4월 9일</span>'
    app.write('hides.md', `${mark}\n\n그날 2027년 4월 9일은 비밀`)
    await app.make('hides.md')
    await plan(DAY, FEE)
    expect((await app.plan()).values[0]).not.toHaveProperty('keptFromAi')
    await edit(0, '2027-04-09')
    await app.startPlan()
    await allMade()
    expect(shared()[0]).toMatchObject({ value: '2027-04-09' })
    const { system } = app.turns[0]!.request
    expect(system).toContain('- 참가비: 10,000 KRW')
    expect(system).not.toMatch(/04-09|4월 9일/)
  })

  it('begins nothing when the shared content cannot be written', async () => {
    await plan(DAY)
    const before = readFileSync(app.bundlePath(), 'utf8')
    app.service.takeValues = async () => ({ status: 'unwritable' })
    expect(await app.startPlan()).toEqual({ status: 'unwritable' })
    expect(app.turns).toEqual([])
    expect(app.work.service.open(app.id)).toMatchObject({
      plan: { documents: [{}] },
      documents: [],
    })
    expect(readFileSync(app.bundlePath(), 'utf8')).toBe(before)
  })

  it('pressed twice begins once', async () => {
    await app.request(['A', 'B'])
    const both = await Promise.all([app.startPlan(), app.startPlan()])
    expect(both.map(({ status }) => status).sort()).toEqual(['gone', 'ok'])
    await allMade()
    expect(app.happened('started')).toHaveLength(1)
  })

  it('remembers the order and whether to ask, and a plan of before is gone', async () => {
    await app.request(['A', 'B'])
    const old = await app.plan()
    await app.request(['C', 'D'])
    const start = (planId: string) =>
      app.work.service.start(app.id, { planId, mode: 'together', ask: false })
    expect(await start(old.id)).toEqual({ status: 'gone' })
    expect(await start((await app.plan()).id)).toEqual({ status: 'ok' })
    expect(app.work.service.settingsOf(app.id)).toMatchObject({ mode: 'together', ask: false })
    await allMade()
  })
})

describe('without a plan', () => {
  it('values go to the documents at once and wait on a card for the shared content', async () => {
    app.work.service.setSettings(app.id, { ask: false })
    const result = await app.request(['A'], {
      values: [DAY, { ...FEE, name: '상한', raw: '1234567' }],
    })
    expect(result).toMatchObject({ status: 'started', count: 1, proposalId: expect.any(String) })
    await allMade()
    expect(shared()[0]).toMatchObject({ value: '2027-03-13' })
    expect(app.turns[0]!.request.system).toContain('- 날짜: 2027-03-21')
    // it would change an item the AI is not told of: the person alone sees that
    expect(app.sent()).not.toMatch(/1,?234,?567/)
    const { proposalId } = result as { proposalId: string }
    expect(await app.service.proposals(app.id, [proposalId])).toMatchObject([
      { state: 'open', items: [{ sharedId: 'day' }, { sharedId: 'cap' }] },
    ])
  })

  it('a project used without its instructions tells only what is new', async () => {
    await app.guide.decideTrust(app.id, 'without', async () => 'without')
    app.work.service.setSettings(app.id, { ask: true })
    await plan(DAY, FEE)
    expect((await app.plan()).values[0]).toMatchObject({ keptFromAi: true })
    await app.startPlan()
    await allMade()
    expect(app.turns[0]!.request.system).toContain('- 참가비: 10,000 KRW')
    expect(app.turns[0]!.request.system).not.toContain('2027-03-21')
  })
})
