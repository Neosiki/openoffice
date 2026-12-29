/** Changes an AI proposes: refused or kept, shown on a card, and taken over by the person only */
import { readFileSync } from 'node:fs'
import type { StoredSharedItem } from '@genoffice/project-store/bundle-api'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PROPOSALS_KEPT } from '../src/main/projects/bundle/state'
import { ServiceWorld } from './helpers/bundle-service'

let world: ServiceWorld
beforeEach(async () => {
  world = new ServiceWorld()
  world.write('a.txt', '2027년 3월 13일, 시민회관, 5,000달러')
  world.writeBundle({
    shared: [DAY, HALL, SECRET],
    documents: [{ path: 'a.txt', role: 'made', by: 'person' }],
  })
  await world.add()
})
afterEach(() => world.dispose())

const DAY: StoredSharedItem = {
  id: 'day',
  name: '날짜',
  kind: 'date',
  value: '2027-03-13',
  was: [],
}
const HALL: StoredSharedItem = {
  id: 'hall',
  name: '장소',
  kind: 'text',
  value: '시민회관 2층',
  short: '시민회관',
  was: [],
}
/** No AI is told of it */
const SECRET: StoredSharedItem = {
  id: 'secret',
  name: '상한',
  kind: 'amount',
  value: 5000,
  currency: 'USD',
  was: [],
  ai: false,
}

type Items = Parameters<typeof world.service.propose>[1]
const propose = (...items: Items) => world.service.propose(world.id, items)
async function proposed(...items: Items): Promise<string> {
  const result = await propose(...items)
  if (result.status !== 'ok') throw new Error(result.why)
  return result.proposalId
}
const why = async (...items: Items) => {
  const result = await propose(...items)
  return result.status === 'invalid' ? result.why : result.status
}
const views = (...ids: string[]) => world.service.proposals(world.id, ids)

describe('a proposal', () => {
  it('changes nothing until the person takes it, and then only what they left ticked', async () => {
    const before = readFileSync(world.bundlePath(), 'utf8')
    const id = await proposed(
      { name: '날짜', kind: 'date', raw: '2027년 3월 28일', from: '회의  녹음.m4a' },
      { name: '장소', kind: 'text', raw: '문화센터 3층', short: '문화센터' },
      { name: '마감', kind: 'time', raw: '오후 6시' },
    )
    expect(readFileSync(world.bundlePath(), 'utf8')).toBe(before)
    expect(await views(id)).toEqual([
      {
        id,
        state: 'open',
        items: [
          {
            sharedId: 'day',
            name: '날짜',
            kind: 'date',
            now: '2027년 3월 13일(토)',
            to: '2027년 3월 28일(일)',
            from: '회의 녹음.m4a',
          },
          { sharedId: 'hall', name: '장소', kind: 'text', now: '시민회관 2층', to: '문화센터 3층' },
          { name: '마감', kind: 'time', to: '오후 6시' },
        ],
      },
    ])
    expect(await world.service.settleProposal(world.id, id, { accept: [0, 2] })).toEqual({
      status: 'ok',
    })
    const { shared } = world.bundle()
    expect(shared).toMatchObject([
      { value: '2027-03-28', was: [{ value: '2027-03-13' }] },
      { value: '시민회관 2층', was: [] },
      { value: 5000 },
      { name: '마감', kind: 'time', value: '18:00', was: [] },
    ])
    // the documents wait for the person's next press
    expect(world.read('a.txt')).toContain('3월 13일')
    expect((await world.snapshot()).shared[0]!.oldPlaces).toBe(1)

    // once is once
    const [card] = await views(id)
    expect(card!.state).toBe('applied')
    expect(card!.items[0]).not.toHaveProperty('now')
    expect(await world.service.settleProposal(world.id, id, { accept: [1] })).toEqual({
      status: 'invalid',
    })
    expect(world.bundle().shared[1]!.value).toBe('시민회관 2층')
  })

  it('is taken once when the button is pressed twice', async () => {
    const id = await proposed({ name: '새 값', kind: 'text', raw: '가나다' })
    const both = await Promise.all([
      world.service.settleProposal(world.id, id, { accept: [0] }),
      world.service.settleProposal(world.id, id, { accept: [0] }),
    ])
    expect(both.map(({ status }) => status).sort()).toEqual(['invalid', 'ok'])
    expect(world.bundle().shared.filter(({ name }) => name === '새 값')).toHaveLength(1)
  })

  it('can be put away, and stays so after the app was closed', async () => {
    const [open, away] = [
      await proposed({ name: '날짜', kind: 'date', raw: '2027-03-28' }),
      await proposed({ name: '날짜', kind: 'date', raw: '2027-03-29' }),
    ]
    expect(await world.service.settleProposal(world.id, away, 'dismiss')).toEqual({ status: 'ok' })
    world.start()
    const cards = await views(open, away, 'from-another-pc')
    expect(cards.map(({ state }) => state)).toEqual(['open', 'dismissed', 'unknown'])
    expect(cards[2]!.items).toEqual([])
    expect(await world.service.settleProposal(world.id, away, { accept: [0] })).toEqual({
      status: 'invalid',
    })
    expect(world.bundle().shared[0]!.value).toBe('2027-03-13')
    // and the other one still works
    expect(await world.service.settleProposal(world.id, open, { accept: [0] })).toEqual({
      status: 'ok',
    })
  })

  it('stays open when the folder cannot be written', async () => {
    const id = await proposed({ name: '날짜', kind: 'date', raw: '2027-03-28' })
    world.guide.markUnwritable(world.id)
    expect(await world.service.settleProposal(world.id, id, { accept: [0] })).toEqual({
      status: 'unwritable',
    })
    expect((await views(id))[0]!.state).toBe('open')
  })

  it('answers only for places it has', async () => {
    const id = await proposed({ name: '날짜', kind: 'date', raw: '2027-03-28' })
    for (const accept of [[], [1], [-1], [0, 7]]) {
      const settled = await world.service.settleProposal(world.id, id, { accept })
      expect([accept, settled]).toEqual([accept, { status: 'invalid' }])
    }
  })

  it('is one of the last two hundred', async () => {
    const first = await proposed({ name: '날짜', kind: 'date', raw: '2027-03-28' })
    world.service.state.change(world.id, ({ proposals }) => {
      for (let n = 0; n < PROPOSALS_KEPT; n++)
        proposals.push({ id: `p${n}`, state: 'open', items: [] })
    })
    expect((await views(first, 'p0')).map(({ state }) => state)).toEqual(['unknown', 'open'])
  })
})

describe('what is refused, with a reason for the AI', () => {
  it('is what cannot be read or named', async () => {
    const day = { name: '날짜', kind: 'date', raw: '2027-03-28' } as const
    expect(await why()).toMatch(/No change/)
    expect(await why(...Array.from({ length: 9 }, (_, n) => ({ ...day, name: `${n}` })))).toMatch(
      /At most 8/,
    )
    expect(await why({ ...day, raw: '3월 28일' })).toMatch(/cannot be read.*its year/)
    expect(await why({ ...day, raw: '다음 주' })).toMatch(/cannot be read/)
    expect(await why({ name: '값', kind: 'amount', raw: '-5' })).toMatch(/whole amount/)
    expect(await why({ kind: 'date', raw: '2027-03-28' })).toMatch(/needs a name/)
    expect(await why({ ...day, id: 'nobody' })).toMatch(/no shared item with this id/)
    expect(await why({ ...day, kind: 'time', raw: '10:00' })).toMatch(/is date, not time/)
    expect(await why(day, { ...day, raw: '2027-03-29' })).toMatch(/twice/)
    expect(await why({ name: '장소', kind: 'text', raw: '문화센터', short: '문' })).toMatch(
      /2 to 60/,
    )
    // one that is wrong keeps the others from being kept
    expect(world.service.state.of(world.id).proposals).toEqual([])
    expect(await why({ ...day, id: 'day' })).toBe('ok')
  })
})

describe('the answer to the AI', () => {
  it('has no current value, and only what it gave itself', async () => {
    const result = await propose(
      { name: '날짜', kind: 'date', raw: '2027년 3월 28일' },
      { name: '장소', kind: 'text', raw: '문화센터' },
    )
    expect(result).toMatchObject({
      status: 'ok',
      items: [
        { name: '날짜', kind: 'date', to: '2027-03-28' },
        { name: '장소', kind: 'text', to: '문화센터' },
      ],
    })
    expect(JSON.stringify(result)).not.toMatch(/2027-03-13|시민회관/)
  })

  it('reads the same whether or not there is an item it was not told about', async () => {
    const asked = [
      { name: '상한', kind: 'amount', raw: '6000' },
      { name: '없는 이름', kind: 'amount', raw: '6000' },
      { name: '상한', kind: 'date', raw: '2027-01-01' },
      { name: '없는 이름', kind: 'date', raw: '2027-01-01' },
      { id: 'secret', kind: 'amount', raw: '6000' },
      { id: 'nobody', kind: 'amount', raw: '6000' },
    ] as const
    const said: string[] = []
    for (const item of asked) {
      const result = await propose(item)
      said.push(
        JSON.stringify(result.status === 'ok' ? result.items : result.why).replace(
          /상한|없는 이름/,
          'X',
        ),
      )
    }
    expect(said[0]).toBe(said[1])
    expect(said[2]).toBe(said[3])
    expect(said[4]).toBe(said[5])
    // its currency would tell of the amount there is
    expect(said[0]).not.toMatch(/USD|KRW/)
    const [first] = world.service.state.of(world.id).proposals
    expect(first!.items).toEqual([
      { id: 'secret', name: '상한', kind: 'amount', value: 6000, currency: 'USD' },
    ])
    // the card, which only the person sees, says what is there now
    expect((await views(first!.id))[0]!.items[0]).toMatchObject({ now: 'US$5,000', to: 'US$6,000' })
  })

  it('says a currency the AI gave', async () => {
    for (const item of [{ raw: '6,000원' }, { raw: '6000', currency: 'KRW' }]) {
      const result = await propose({ name: '상한', kind: 'amount', ...item })
      expect(result).toMatchObject({ items: [{ to: '6,000 KRW' }] })
    }
  })
})
