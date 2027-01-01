/** The linked documents of a project from its tab's first opening to a document taken back */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readDocument } from '../src/main/projects/bundle/files'
import { ServiceWorld } from './helpers/bundle-service'
import { hangul5, para as hwpPara } from './helpers/bundle-hangul5'
import { officeFile, textPara, wordPart } from './helpers/bundle-office'
import { hangulX, STYLE, workbook } from './helpers/bundle-reader'

let world: ServiceWorld
beforeEach(() => {
  world = new ServiceWorld()
})
afterEach(() => world.dispose())

const word = (...lines: string[]) =>
  officeFile({ 'word/document.xml': wordPart('document', lines.map(textPara).join('')) })
const textsIn = (relPath: string) => {
  const ext = relPath.split('.').pop()!
  const read = readDocument(ext, new Uint8Array(readFileSync(world.path(relPath))))
  if ('refused' in read) throw new Error(read.refused)
  return read.units.map(({ text }) => text)
}
const saved = <T extends { status: string }>(result: T) => {
  if (result.status !== 'ok') throw new Error(JSON.stringify(result))
  return result as Extract<T, { status: 'ok' }>
}

describe('from picking documents to taking one back', () => {
  it('works without an AI', async () => {
    const plan = [
      '봄 워크숍 운영 계획',
      '일시: 2027년 3월 13일(토) 오후 2시',
      '장소는 시민회관입니다',
      '총예산 1,250,000원',
    ]
    world.write('운영 계획서.hwp', hangul5(plan.map((line) => hwpPara(line))))
    world.write(
      '참가 안내문.docx',
      word('참가를 환영합니다', '일시: 3월 13일(토) 오후 2시', '총예산: 125만원'),
    )
    world.write('순서지.hwpx', hangulX(['함께하는 순서', '일시: 2027. 3. 13.(토) 14:00']))
    world.write(
      '예산안.xlsx',
      workbook({
        집계: {
          A1: '일시',
          B1: { value: 46_459, style: STYLE.date },
          A2: '총예산',
          B2: { formula: 'SUM(C1:C9)', result: 1_250_000 },
        },
      }),
    )
    const old = world.write('작년 결과.docx', word('2027년 3월 13일 전 기록'), 200)
    world.indexed.set(old, '2027년 3월 13일 전 기록')
    world.recent = [world.path('운영 계획서.hwp'), old]
    world.sources.set(world.path('참가 안내문.docx'), [world.path('운영 계획서.hwp')])
    await world.add()

    // 1. the first opening asks for the documents
    const first = await world.snapshot()
    expect(first).toMatchObject({ firstTime: true, shared: [], made: [], newer: false })
    const pickable = await world.service.pickable(world.id)
    expect(pickable.filter(({ picked }) => picked).map(({ path }) => path)).toEqual([
      '참가 안내문.docx',
      '운영 계획서.hwp',
    ])
    await world.make('운영 계획서.hwp', '참가 안내문.docx', '순서지.hwpx', '예산안.xlsx')

    // 2. values the documents repeat
    const picked = await world.snapshot()
    expect(picked).toMatchObject({ firstTime: false, suggestionCount: 3, defaultCurrency: 'KRW' })
    expect(picked.made.map(({ path, madeFrom }) => [path, madeFrom])).toEqual([
      ['운영 계획서.hwp', []],
      ['참가 안내문.docx', ['운영 계획서.hwp']],
      ['순서지.hwpx', []],
      ['예산안.xlsx', []],
    ])
    expect(picked.reference.map(({ path }) => path)).toEqual(['작년 결과.docx'])
    const offered = await world.service.suggestions(world.id)
    expect(offered.map(({ key, documents }) => [key, documents])).toEqual([
      ['date:2027-03-13', 4],
      ['time:14:00', 3],
      ['amount:KRW:1250000', 3],
    ])
    expect(offered[2]!.link).toEqual({ path: '예산안.xlsx', label: '총예산' })
    expect(offered[2]).not.toHaveProperty('from')
    saved(
      await world.service.addSuggestions(
        world.id,
        offered.map(({ key }, n) => ({ key, name: ['날짜', '시작', '총예산'][n]!, link: true })),
      ),
    )
    const added = await world.snapshot()
    expect(added.suggestionCount).toBe(0)
    const [day, start, budget] = added.shared
    expect(day).toMatchObject({
      name: '날짜',
      documents: 4,
      places: 4,
      oldPlaces: 0,
      nowhere: false,
    })
    // the linked cell is no place of its own
    expect(budget).toMatchObject({
      documents: 2,
      places: 2,
      link: { path: '예산안.xlsx', label: '총예산', status: 'ok', differs: false },
    })
    expect(added.made[0]!.places).toEqual({ [day!.id]: 1, [start!.id]: 1, [budget!.id]: 1 })

    // 3. a new date
    const change = saved(
      await world.service.saveShared(world.id, {
        id: day!.id,
        kind: 'date',
        name: '날짜',
        raw: '2027년 3월 21일',
      }),
    )
    expect(change).toEqual({ status: 'ok', id: day!.id, sameAs: [], nowhere: false, toAlign: 4 })
    const behind = await world.snapshot()
    expect(behind.shared[0]).toMatchObject({ oldPlaces: 4, checkPlaces: 0 })
    expect(behind.made.map(({ state }) => state)).toEqual(
      Array.from({ length: 4 }, () => ({ kind: 'old', count: 1 })),
    )
    expect(world.service.lastCounts()).toEqual({ [world.id]: { old: 4, unconfirmed: 0 } })

    const preview = await world.preview()
    expect(preview).toMatchObject({ references: 1, unread: [] })
    expect(preview.documents.map(({ places }) => places.map(({ now }) => now))).toEqual([
      ['2027년 3월 21일(일)'],
      ['3월 21일(일)'],
      ['2027. 3. 21.(일)'],
      ['2027-03-21'],
    ])
    // one of them stays as it is
    const ids = preview.documents.slice(0, 3).flatMap(({ places }) => places.map(({ id }) => id))
    const result = saved(await world.service.apply(world.id, preview.previewId, ids))
    expect(result).toMatchObject({ kept: 1, references: 1 })
    expect(result.documents.map(({ changed, left }) => [changed, left.old])).toEqual([
      [1, []],
      [1, []],
      [1, []],
    ])

    // 4. what was changed, and taking one of them back
    const aligned = await world.snapshot()
    expect(aligned.made.map(({ state, changed }) => [state.kind, changed])).toEqual([
      ['changed', 1],
      ['changed', 1],
      ['changed', 1],
      ['idle', 0],
    ])
    expect(world.bundle().kept).toHaveLength(1)
    expect(world.service.lastCounts()).toEqual({ [world.id]: { old: 0, unconfirmed: 3 } })
    expect(textsIn('순서지.hwpx')).toEqual(['함께하는 순서', '일시: 2027. 3. 21.(일) 14:00'])
    // the app was closed in between
    world.start()
    expect(world.service.lastCounts()).toEqual({ [world.id]: { old: 0, unconfirmed: 3 } })
    const changes = await world.service.changes(world.id, '순서지.hwpx')
    expect(changes?.runs).toMatchObject([{ shared: [{ name: '날짜' }] }])
    saved(await world.service.revert(world.id, '순서지.hwpx', false))
    saved(await world.service.confirmChanges(world.id, '운영 계획서.hwp'))
    expect(textsIn('순서지.hwpx')).toEqual(['함께하는 순서', '일시: 2027. 3. 13.(토) 14:00'])
    const last = await world.snapshot()
    expect(last.shared[0]).toMatchObject({ value: '2027-03-21', oldPlaces: 1 })
    expect(last.made.map(({ state }) => state.kind)).toEqual(['idle', 'changed', 'old', 'idle'])
    expect(readFileSync(old).length).toBeGreaterThan(0)
    expect(world.logged).toEqual([])
  })
})

describe('the first answer', () => {
  it('comes before the documents are read, and tells when they were', async () => {
    world.write('a.txt', '2027-03-13')
    world.write('b.txt', '2027-03-13')
    await world.add()
    world.writeBundle({
      shared: [{ id: 'day', name: '', kind: 'date', value: '2027-03-13', was: [] }],
      documents: ['a.txt', 'b.txt'].map((path) => ({ path, role: 'made', by: 'person' })),
    })
    let go = (): void => {}
    const gate = new Promise<void>((resolve) => (go = resolve))
    world.thread.before = () => gate
    const early = await world.service.open(world.id)
    expect(early).toMatchObject({
      counting: true,
      made: [{ path: 'a.txt', state: { kind: 'idle' } }, { path: 'b.txt' }],
      shared: [{ places: 0, nowhere: false }],
    })
    expect(world.changed).toEqual([])
    go()
    await expect.poll(() => world.changed.length).toBeGreaterThan(0)
    const seen = world.thread.seen.length
    const late = await world.snapshot()
    expect(late).toMatchObject({ counting: false, shared: [{ places: 2, documents: 2 }] })
    // nothing changed, so nothing is opened again
    await world.snapshot()
    await world.preview()
    expect(world.thread.seen.length).toBe(seen)
  })

  it('reads again only what changed', async () => {
    for (const name of ['a.txt', 'b.txt', 'c.txt']) world.write(name, '2027-03-13')
    await world.add()
    await world.make('a.txt', 'b.txt', 'c.txt')
    await world.service.saveShared(world.id, { kind: 'date', name: '', raw: '2027-03-13' })
    await world.snapshot()
    world.thread.seen.length = 0
    world.write('b.txt', '2027-03-13 2027-03-13')
    const { shared } = await world.snapshot()
    expect(shared[0]!.places).toBe(4)
    const read = world.thread.seen.filter((work) => 'document' in work)
    expect(new Set(read.map((work) => 'document' in work && work.document.relPath))).toEqual(
      new Set(['b.txt']),
    )
  })

  it('never opens a file that is not on this PC', async () => {
    const away = world.write('a.txt', '2027-03-13')
    world.write('b.txt', '2027-03-13')
    world.cloudOnly.add(away)
    await world.add()
    await world.make('a.txt', 'b.txt')
    await world.service.saveShared(world.id, { kind: 'date', name: '', raw: '2027-03-13' })
    const { made } = await world.snapshot()
    expect(made[0]!.state).toEqual({ kind: 'blocked', why: 'cloud-only' })
    expect(
      world.thread.seen.some((work) => 'document' in work && work.document.path === away),
    ).toBe(false)
    const preview = await world.preview()
    expect(preview.unread).toEqual([{ path: 'a.txt', why: 'cloud-only' }])
  })
})

describe('changing a shared value', () => {
  const save = (raw: string, more: object = {}) =>
    world.service.saveShared(world.id, { kind: 'text', name: '장소', raw, ...more })
  beforeEach(async () => {
    world.write('a.txt', '시민회관 2층 대강당에서\n시민회관은 넓다')
    world.write('b.txt', '모임')
    await world.add()
    await world.make('a.txt', 'b.txt')
  })

  it('keeps only what a document held as an old value', async () => {
    const { id } = saved(await save('시민회관 2층 대강당', { short: '시민회관' }))
    saved(await save('문화샌터', { id, short: '샌터' }))
    // a slip that never was in a document
    saved(await save('문화센터', { id }))
    const [item] = world.bundle().shared
    expect(item).toMatchObject({
      value: '문화센터',
      was: [{ value: '시민회관 2층 대강당', short: '시민회관' }],
    })
    expect(item).not.toHaveProperty('short')
    // back again: it is no old value any more
    saved(await save('시민회관 2층 대강당', { id, short: '시민회관' }))
    expect(world.bundle().shared[0]!.was).toEqual([])
  })

  it('keeps the old value while a document cannot be read', async () => {
    const { id } = saved(await save('어디에도 없는 곳'))
    const locked = world.path('b.txt')
    world.cloudOnly.add(locked)
    world.time += 10 * 60_000
    saved(await save('문화센터', { id }))
    expect(world.bundle().shared[0]!.was).toEqual([{ value: '어디에도 없는 곳' }])
  })

  it('asks what the documents say when none holds the value', async () => {
    const first = saved(await save('문화센터'))
    expect(first).toMatchObject({ nowhere: true, toAlign: 0 })
    expect((await world.snapshot()).shared[0]!.nowhere).toBe(true)
    const told = saved(await world.service.setWas(world.id, first.id, '시민회관'))
    expect(told).toMatchObject({ nowhere: false, toAlign: 2 })
    expect(await world.service.setWas(world.id, 'other', '시민회관')).toEqual({ status: 'missing' })
    expect(await world.service.setWas(world.id, first.id, ' ')).toEqual({
      status: 'invalid',
      field: 'value',
    })
  })

  it('asks for a short form, and takes it', async () => {
    const { id } = saved(await save('시민회관 2층 대강당', { short: '시민회관' }))
    const change = saved(await save('문화센터 3층 회의실', { id }))
    // the short one has nothing to become yet
    expect(change.toAlign).toBe(2)
    expect((await world.snapshot()).shared[0]).toMatchObject({ oldPlaces: 1, checkPlaces: 1 })
    expect((await world.preview()).askShort).toEqual([{ sharedId: id, short: '시민회관' }])
    expect(await world.service.setShort(world.id, id, '센')).toMatchObject({ field: 'short' })
    saved(await world.service.setShort(world.id, id, '문화센터'))
    expect((await world.snapshot()).shared[0]).toMatchObject({ oldPlaces: 2, checkPlaces: 0 })
    saved(await world.align())
    expect(world.read('a.txt')).toBe('문화센터 3층 회의실에서\n문화센터는 넓다')
  })

  it('names others with the same value, and refuses what cannot be read', async () => {
    const day = { kind: 'date', name: '계약일', raw: '2027-03-13' } as const
    saved(await world.service.saveShared(world.id, day))
    const second = saved(await world.service.saveShared(world.id, { ...day, name: '착공일' }))
    expect(second.sameAs).toEqual(['계약일'])
    const refused = async (more: object) => {
      const result = await world.service.saveShared(world.id, { ...day, ...more })
      return result.status === 'invalid' ? result.field : result.status
    }
    expect(await refused({ raw: '3월 13일' })).toBe('value')
    expect(await refused({ name: '이'.repeat(41) })).toBe('name')
    expect(await refused({ kind: 'amount', raw: '5000', currency: 'QQQ' })).toBe('currency')
    expect(await refused({ kind: 'text', raw: '시민회관', short: '시' })).toBe('short')
    // the kind of an item stays
    expect(await refused({ id: second.id, kind: 'text' })).toBe('value')
    expect(world.bundle().shared).toHaveLength(2)
  })

  it('leaves the documents alone when an item is taken off the list', async () => {
    const { id } = saved(await save('시민회관'))
    saved(await save('문화센터', { id }))
    const preview = await world.preview()
    const places = preview.documents[0]!.places.map((place) => place.id)
    saved(await world.service.keep(world.id, preview.previewId, places))
    expect((await world.snapshot()).made[0]).toMatchObject({ state: { kind: 'idle' } })
    expect(world.bundle().kept).toHaveLength(2)
    saved(await world.service.forgetKept(world.id, { shared: id }))
    expect((await world.snapshot()).made[0]!.state).toEqual({ kind: 'old', count: 2 })
    saved(await world.service.keep(world.id, preview.previewId, places))
    saved(await world.service.removeShared(world.id, id))
    expect(world.bundle()).toMatchObject({ shared: [], kept: [] })
    expect(world.read('a.txt')).toContain('시민회관은')
  })

  it('stays out of AI requests when the person says so', async () => {
    const { id } = saved(await save('시민회관', { ai: false }))
    expect(world.bundle().shared[0]!.ai).toBe(false)
    saved(await save('시민회관', { id }))
    expect((await world.snapshot()).shared[0]!.ai).toBe(false)
    saved(await save('시민회관', { id, ai: true }))
    expect(world.bundle().shared[0]).not.toHaveProperty('ai')
  })

  it('loses nothing when two windows do it together', async () => {
    const names = Array.from({ length: 6 }, (_, n) => `이름 ${n}`)
    await Promise.all([
      ...names.map((name) => world.service.saveShared(world.id, { kind: 'text', name, raw: name })),
      world.service.dismissSuggestion(world.id, 'date:2027-01-01'),
      world.service.setRoles(world.id, [{ path: 'b.txt', role: 'reference' }]),
    ])
    const bundle = world.bundle()
    expect(bundle.shared.map(({ name }) => name).sort()).toEqual(names)
    expect(bundle.dismissed).toEqual(['date:2027-01-01'])
    expect(bundle.documents[1]).toMatchObject({ path: 'b.txt', role: 'reference' })
  })
})

describe('counting', () => {
  it('calls only certain old places old', async () => {
    world.write(
      '3월 13일 안내.txt',
      ['2027년 3월 13일', '3/13', '작년 3월 13일', '3월중순(13일)', '2027년 3월 21일'].join('\n'),
    )
    await world.add()
    await world.make('3월 13일 안내.txt')
    world.writeBundle({
      ...world.bundle(),
      shared: [
        {
          id: 'day',
          name: '날짜',
          kind: 'date',
          value: '2027-03-21',
          was: [{ value: '2027-03-13' }],
        },
      ],
    })
    const { shared, made } = await world.snapshot()
    // the name of the file is a place too, one the app does not change
    expect(shared[0]).toMatchObject({ documents: 1, places: 3, oldPlaces: 1, checkPlaces: 2 })
    expect(made[0]).toMatchObject({ places: { day: 3 }, state: { kind: 'old', count: 1 } })
    const preview = await world.preview()
    expect(preview.documents[0]).toMatchObject({
      near: { more: 0 },
      manual: [{ why: 'file-name' }],
    })
    expect(preview.documents[0]!.near.shown).toHaveLength(1)
  })

  it('counts a place two items have for both of them', async () => {
    world.write('a.txt', '2027-03-13')
    await world.add()
    await world.make('a.txt')
    world.writeBundle({
      ...world.bundle(),
      shared: ['계약일', '착공일'].map((name, n) => ({
        id: `day-${n}`,
        name,
        kind: 'date',
        value: '2027-03-21',
        was: [{ value: '2027-03-13' }],
      })),
    })
    const { shared, made } = await world.snapshot()
    expect(shared.map(({ oldPlaces }) => oldPlaces)).toEqual([1, 1])
    expect(made[0]!.state).toEqual({ kind: 'old', count: 1 })
    expect(world.service.lastCounts()[world.id]!.old).toBe(1)
  })
})

describe('the state of a document', () => {
  beforeEach(async () => {
    world.write('a.txt', '2027-03-13')
    world.write('b.txt', '2027-03-13')
    await world.add()
    await world.make('a.txt', 'b.txt')
    world.writeBundle({
      ...world.bundle(),
      shared: [
        {
          id: 'day',
          name: '날짜',
          kind: 'date',
          value: '2027-03-21',
          was: [{ value: '2027-03-13' }],
        },
      ],
    })
  })
  const stateOf = async (path = 'a.txt') =>
    (await world.snapshot()).made.find((row) => row.path === path)?.state

  it('is not aligned by what a closed tab showed', async () => {
    const { previewId, documents } = await world.preview()
    const ids = documents.flatMap(({ places }) => places.map(({ id }) => id))
    world.service.left(world.id)
    expect(await world.service.apply(world.id, previewId, ids)).toEqual({ status: 'stale' })
    expect(world.read('a.txt')).toBe('2027-03-13')
  })

  it('says why it cannot be aligned now, as long as there is something to align', async () => {
    world.states.set(world.path('a.txt'), 'dirty')
    expect(await stateOf()).toEqual({ kind: 'blocked', why: 'unsaved' })
    const preview = await world.preview()
    expect(preview.documents[0]).toMatchObject({ open: true, refused: 'unsaved' })
    const ids = preview.documents.flatMap(({ places }) => places.map(({ id }) => id))
    const result = saved(await world.service.apply(world.id, preview.previewId, ids))
    expect(result.documents).toMatchObject([
      { path: 'a.txt', refused: 'unsaved', changed: 0 },
      { path: 'b.txt', changed: 1 },
    ])
    expect(world.read('a.txt')).toBe('2027-03-13')
    world.write('a.txt', '2027-03-21')
    expect(await stateOf()).toMatchObject({ kind: 'idle' })
  })

  it('may be that it says something else, until somebody answers', async () => {
    world.write('a.txt', '2027-03-28')
    const text = '0123456789abcdef'
    const entry = { path: 'a.txt', id: 'day', value: '2027-03-28', text }
    world.service.state.change(world.id, ({ differs }) => void differs.push(entry))
    expect(await stateOf()).toEqual({ kind: 'differs', shared: ['day'] })
    expect(await world.service.answerDiffers(world.id, 'b.txt', 'keep')).toEqual({
      status: 'invalid',
    })
    saved(await world.service.answerDiffers(world.id, 'a.txt', 'keep'))
    expect(world.bundle().kept).toEqual([
      { path: 'a.txt', id: 'day', value: '2027-03-28', against: '2027-03-21', text },
    ])
    expect(await stateOf()).toMatchObject({ kind: 'idle' })

    world.service.state.change(world.id, ({ differs }) => void differs.push(entry))
    saved(await world.service.answerDiffers(world.id, 'a.txt', 'align'))
    expect(world.bundle().shared[0]).toMatchObject({
      value: '2027-03-28',
      was: [{ value: '2027-03-13' }],
    })
    // the other one has to follow now, and nothing was written
    expect(await stateOf('b.txt')).toEqual({ kind: 'old', count: 1 })
    expect(world.read('b.txt')).toBe('2027-03-13')
    expect(await stateOf()).toMatchObject({ kind: 'idle' })
  })

  it('stays in sight when the changed document is gone or hidden', async () => {
    saved(await world.align())
    rmSync(world.path('a.txt'))
    saved(await world.service.setRoles(world.id, [{ path: 'b.txt', role: 'reference' }]))
    const { made, reference } = await world.snapshot()
    expect(made).toMatchObject([
      { path: 'a.txt', changed: 1, state: { kind: 'blocked', why: 'gone' } },
    ])
    // a reference document now, and still one to take back
    expect(reference).toMatchObject([{ path: 'b.txt', changed: 1, state: { kind: 'changed' } }])
    saved(await world.service.revert(world.id, 'b.txt', false))
    expect(world.read('b.txt')).toBe('2027-03-13')
  })
})

describe('a password set on a document the app changed', () => {
  const copies = () => {
    const dir = join(world.userData, 'project-copies', world.id)
    return existsSync(dir) ? readdirSync(dir) : []
  }
  /** a.txt is a reference document by now, with what came of the alignment still on this PC */
  beforeEach(async () => {
    world.write('a.txt', '2027-03-13')
    world.write('b.txt', 'nothing')
    world.writeBundle({
      shared: [
        { id: 'day', name: '', kind: 'date', value: '2027-03-21', was: [{ value: '2027-03-13' }] },
      ],
      documents: ['a.txt', 'b.txt'].map((path) => ({ path, role: 'made', by: 'person' })),
    })
    await world.add()
    saved(await world.align())
    saved(await world.service.setRoles(world.id, [{ path: 'a.txt', role: 'reference' }]))
    expect(copies()).toHaveLength(2)
  })
  const protect = () => {
    const { look } = world.reader
    world.reader.look = async (document, what) =>
      document.relPath === 'a.txt'
        ? { status: 'refused', why: 'password', version: null }
        : look(document, what)
  }

  it('takes the copies away while the tab of the project is open', async () => {
    await world.snapshot()
    protect()
    await world.service.documentSaved(world.path('a.txt'))
    const { reference } = await world.snapshot()
    expect(copies()).toEqual([])
    expect(reference).toMatchObject([{ path: 'a.txt', changed: 0 }])
  })

  it('is noticed when the tab opens, for a taking back too', async () => {
    saved(await world.service.revert(world.id, 'a.txt', false))
    expect(copies()).not.toEqual([])
    protect()
    await world.snapshot()
    expect(copies()).toEqual([])
  })

  it('takes away the copy that a taking back left, with the tab closed', async () => {
    saved(await world.service.revert(world.id, 'a.txt', false))
    world.service.left(world.id)
    protect()
    await world.service.documentSaved(world.path('a.txt'))
    expect(copies()).toEqual([])
  })

  it('opens no document that is not on this PC to find out', async () => {
    // the reading that went on ends, and what it was told of the file ends with the app
    await world.snapshot()
    world.cloudOnly.add(world.path('a.txt'))
    world.start()
    world.thread.seen.length = 0
    await world.snapshot()
    const read = world.thread.seen.filter(({ kind }) => kind !== 'hashOf')
    expect(read.map((work) => 'document' in work && work.document.relPath)).not.toContain('a.txt')
    expect(copies()).toHaveLength(2)
  })
})

describe('a project', () => {
  it('that is not there any more is missing', async () => {
    world.write('a.txt', '2027-03-13')
    await world.add()
    await world.make('a.txt')
    await world.snapshot()
    rmSync(world.root, { recursive: true })
    expect(await world.service.open(world.id)).toEqual({ status: 'missing' })
    expect(await world.service.preview(world.id, {})).toEqual({ status: 'missing' })
    const save = { kind: 'date', name: '', raw: '2027-03-13' } as const
    expect(await world.service.saveShared(world.id, save)).toEqual({ status: 'missing' })
    expect(await world.service.open('unknown')).toEqual({ status: 'missing' })
    expect(world.service.lastCounts()).toEqual({})
  })

  it('that left the list is forgotten at the next start, once no copy of it is left', async () => {
    const remembered = () =>
      Object.keys(
        (JSON.parse(readFileSync(world.statePath, 'utf8')) as { projects: object }).projects,
      )
    const add = async (name: string) => {
      const root = join(world.base, name)
      mkdirSync(root)
      const id = await world.add(root)
      world.service.state.change(id, ({ moves }) => void moves.push('a.txt'))
      return { id, root }
    }
    const [listed, left, copied] = [await add('listed'), await add('left'), await add('copied')]
    await world.guide.removeFromList(left.id)
    await world.guide.removeFromList(copied.id)
    const hash = createHash('sha256').update('x').digest('hex')
    const dir = join(world.userData, 'project-copies', copied.id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'r.copy'), 'x')
    const at = new Date(world.time).toISOString()
    const run = { version: 1, id: 'r', path: 'a.txt', at, beforeHash: hash, afterHash: hash }
    const record = { ...run, shared: [], places: [], moved: [], finished: true }
    writeFileSync(join(dir, 'r.json'), JSON.stringify(record))
    // the drive of this one is not there now, but the person did not take it off the list
    rmSync(listed.root, { recursive: true })
    world.start()
    // nor does it leave the list when that cannot be read for once
    const settings = readFileSync(world.settingsPath)
    writeFileSync(world.settingsPath, '{')
    await world.service.cleanUp()
    writeFileSync(world.settingsPath, settings)
    world.start()
    expect(remembered().sort()).toEqual([listed.id, left.id, copied.id].sort())

    await add('another')
    await world.service.cleanUp()
    world.start()
    expect(remembered()).not.toContain(left.id)
    expect(remembered()).toEqual(expect.arrayContaining([listed.id, copied.id]))
    world.time += 31 * 86_400_000
    await world.service.cleanUp()
    world.start()
    expect(remembered()).not.toContain(copied.id)
    expect(remembered()).toContain(listed.id)
  })

  it('of a newer app is shown and never changed', async () => {
    world.write('a.txt', '2027-03-13')
    await world.add()
    const shared = [
      {
        id: 'day',
        name: '날짜',
        kind: 'date',
        value: '2027-03-21',
        was: [{ value: '2027-03-13' }],
      },
    ] as const
    const documents = [{ path: 'a.txt', role: 'made', by: 'person' }] as const
    world.writeBundle({
      version: 2,
      shared: structuredClone(shared) as never,
      documents: [...documents],
    })
    const before = readFileSync(world.bundlePath(), 'utf8')
    expect(await world.snapshot()).toMatchObject({ newer: true, shared: [{ oldPlaces: 1 }] })
    const input = { id: 'day', kind: 'date', name: '날짜', raw: '2027-03-22' } as const
    expect(await world.service.saveShared(world.id, input)).toEqual({ status: 'newer' })
    const preview = await world.preview()
    const ids = [preview.documents[0]!.places[0]!.id]
    expect(await world.service.apply(world.id, preview.previewId, ids)).toEqual({
      status: 'invalid',
    })
    await world.service.documentSaved(world.path('a.txt'))
    expect(world.read('a.txt')).toBe('2027-03-13')
    expect(readFileSync(world.bundlePath(), 'utf8')).toBe(before)
  })

  it('whose folder cannot be written says so, and is still looked through', async () => {
    world.write('a.txt', '2027-03-13')
    await world.add()
    world.writeBundle({
      shared: [
        { id: 'day', name: '', kind: 'date', value: '2027-03-21', was: [{ value: '2027-03-13' }] },
      ],
      documents: [{ path: 'a.txt', role: 'made', by: 'person' }],
    })
    world.guide.markUnwritable(world.id)
    expect(await world.service.removeShared(world.id, 'day')).toEqual({ status: 'unwritable' })
    const input = { id: 'day', kind: 'date', name: '', raw: '2027-03-22' } as const
    expect(await world.service.saveShared(world.id, input)).toEqual({ status: 'unwritable' })
    expect(await world.snapshot()).toMatchObject({ unwritable: true, shared: [{ oldPlaces: 1 }] })
    expect((await world.preview()).documents).toHaveLength(1)
  })

  it('without its bundle file opens empty, and with a broken one too', async () => {
    world.write('a.txt', '2027-03-13')
    await world.add()
    expect(await world.snapshot()).toMatchObject({ shared: [], otherCount: 0 })
    world.writeBundle({})
    rmSync(world.bundlePath())
    expect(await world.snapshot()).toMatchObject({ firstTime: true })
  })
})

describe('opening a document', () => {
  it('takes only one of the project', async () => {
    world.write('안/a.txt', '')
    await world.add()
    expect(await world.service.openDocument(world.id, '안/a.txt')).toEqual({ status: 'ok' })
    expect(world.opened).toEqual([world.path('안/a.txt')])
    expect(await world.service.openDocument(world.id, 'b.txt')).toEqual({ status: 'missing' })
    expect(await world.service.openDocument(world.id, '.ieumoffice/bundle.json')).toEqual({
      status: 'missing',
    })
  })
})

describe('a document an AI was asked to change', () => {
  const LINES = ['참가 안내', '점심은 도시락입니다', '문의는 담당자에게']
  const FILES: Record<string, () => Uint8Array> = {
    'a.docx': () => word(...LINES),
    'a.hwp': () => hangul5(LINES.map((line) => hwpPara(line))),
    'a.hwpx': () => hangulX(LINES),
    'a.md': () => Buffer.from(LINES.join('\n\n')),
  }

  it.each(Object.keys(FILES))('is changed, shown and taken back: %s', async (relPath) => {
    const path = world.write(relPath, FILES[relPath]!())
    const base = readFileSync(path)
    await world.add()
    const { revisions } = world.service
    const ask = {
      projectId: world.id,
      path: relPath,
      workId: 'job-1',
      base,
      summary: '식사를 뷔페로',
      changes: [
        { at: 2, text: '점심은 뷔페입니다' },
        { after: 3, add: ['컵을 가져오세요'] },
      ],
    }
    const stop = { why: 'cannot', cannot: 'reference' }
    expect(await revisions.mayChange(world.root, relPath, 'edit')).toBeNull()
    expect(await revisions.land(ask)).toEqual({ status: 'stop', stop })
    await world.make(relPath)
    expect(await revisions.mayChange(world.root, relPath, 'edit')).toBeNull()
    expect(await revisions.land(ask)).toMatchObject({ status: 'done', made: 2, left: 0 })
    expect(textsIn(relPath)).toEqual([LINES[0], '점심은 뷔페입니다', LINES[2], '컵을 가져오세요'])
    expect((await world.snapshot()).made).toMatchObject([
      {
        changed: 2,
        state: { kind: 'changed', count: 2 },
        byAi: { summary: '식사를 뷔페로', left: 0, onlyLeft: false },
      },
    ])
    expect(world.service.lastCounts()).toEqual({ [world.id]: { old: 0, unconfirmed: 1 } })
    expect(await world.service.revert(world.id, relPath, false)).toEqual({ status: 'ok' })
    expect(readFileSync(path)).toEqual(base)
  })

  it('are news until the person checked them, also when all of them were left', async () => {
    const relPath = 'a.md'
    const path = world.write(relPath, LINES.join('\n\n'))
    await world.add()
    await world.make(relPath)
    const base = readFileSync(path)
    writeFileSync(path, base.toString().replace(LINES[1]!, 'Mine now'))
    const ask = {
      ...{ projectId: world.id, path: relPath, workId: 'w1', base },
      ...{ summary: 'A buffet', changes: [{ at: 2, text: 'A buffet' }] },
    }
    expect(await world.service.revisions.land(ask)).toMatchObject({ left: 1 })
    expect((await world.snapshot()).made).toMatchObject([
      { changed: 1, byAi: { summary: 'A buffet', left: 1, onlyLeft: true } },
    ])
    expect(world.confirmed).toEqual([])
    saved(await world.service.confirmChanges(world.id, relPath))
    expect(world.confirmed).toEqual([relPath])
    expect((await world.snapshot()).made[0]).not.toHaveProperty('byAi')
  })

  it('may be free once an editor saved it', async () => {
    const path = world.write('a.md', LINES.join('\n\n'))
    await world.add()
    const heard: string[] = []
    world.service.freed.onFreed((at) => heard.push(at))
    await world.service.documentSaved(path)
    expect(heard).toEqual([path])
  })
})
