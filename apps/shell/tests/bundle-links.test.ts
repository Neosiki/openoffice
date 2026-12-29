/** Shared values that came from a cell of a workbook, as the workbook changes */
import { rmSync } from 'node:fs'
import type { StoredSharedItem } from '@genoffice/project-store/bundle-api'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { STYLE, workbook, type Cell } from './helpers/bundle-reader'
import { ServiceWorld } from './helpers/bundle-service'

let world: ServiceWorld
beforeEach(async () => {
  world = new ServiceWorld()
  world.write('a.txt', '총예산 1,250,000원')
  world.write('b.txt', '합계 1,250,000원')
  budget(1_250_000)
  await world.add()
  await world.make('a.txt', 'b.txt', '예산안.xlsx')
  const [suggestion] = await world.service.suggestions(world.id)
  const items = [{ key: suggestion!.key, name: '총예산', link: true }]
  expect(await world.service.addSuggestions(world.id, items)).toEqual({ status: 'ok' })
})
afterEach(() => world.dispose())

const budget = (total: Cell, before: Record<string, Cell> = {}, at = 'B3') =>
  world.write(
    '예산안.xlsx',
    workbook({ 집계: { ...before, [at.replace('B', 'A')]: '합계', [at]: total } }),
  )
const item = () => world.bundle().shared[0]!
const link = async () => (await world.snapshot()).shared[0]!.link

describe('a linked cell', () => {
  it('that changed is offered, and taken over only when the person says so', async () => {
    expect(await link()).toEqual({
      path: '예산안.xlsx',
      label: '합계',
      status: 'ok',
      differs: false,
    })
    budget(1_180_000)
    const changed = { from: '1250000', to: '1180000' }
    expect(await link()).toMatchObject({ changed, differs: false })
    // it stays offered, also after the app was closed
    world.start()
    expect(await link()).toMatchObject({ changed })
    expect(item()).toMatchObject({ value: 1_250_000, was: [] })

    expect(await world.service.acceptLinked(world.id, item().id)).toEqual({ status: 'ok' })
    expect(item()).toMatchObject({
      value: 1_180_000,
      currency: 'KRW',
      was: [{ value: 1_250_000, currency: 'KRW' }],
    })
    expect(await link()).not.toHaveProperty('changed')
    // the documents wait for the person, and the cell is no place to align
    expect((await world.snapshot()).shared[0]!.oldPlaces).toBe(2)
    expect((await world.preview()).documents.map(({ path }) => path)).toEqual(['a.txt', 'b.txt'])
    expect(world.read('a.txt')).toContain('1,250,000')
  })

  it('differs when the person wrote another value, until it changes again', async () => {
    const save = (raw: string) =>
      world.service.saveShared(world.id, { id: item().id, kind: 'amount', name: '총예산', raw })
    await save('1,300,000')
    expect(await link()).toMatchObject({ status: 'ok', differs: true })
    expect(await link()).not.toHaveProperty('changed')
    world.start()
    expect(await link()).toMatchObject({ differs: true })
    // a new name is no new value
    await world.service.saveShared(world.id, {
      id: item().id,
      kind: 'amount',
      name: '예산',
      raw: '1,300,000',
    })
    budget(1_180_000)
    expect(await link()).toMatchObject({
      changed: { from: '1250000', to: '1180000' },
      differs: false,
    })
    budget(1_300_000)
    expect(await link()).toMatchObject({ differs: false })
    expect(await link()).not.toHaveProperty('changed')
  })

  it('is followed when its row moved', async () => {
    budget(1_250_000, { A3: '강사비', B3: 1 }, 'B7')
    expect(await link()).toMatchObject({ status: 'ok', differs: false })
    expect(item().from).toEqual({ path: '예산안.xlsx', sheet: '집계', cell: 'B7', label: '합계' })
    // where it is now is no place to align either
    await world.service.saveShared(world.id, {
      id: item().id,
      kind: 'amount',
      name: '',
      raw: '1,180,000',
    })
    expect((await world.preview()).documents.map(({ path }) => path)).toEqual(['a.txt', 'b.txt'])
  })

  it('says why it has no value, and the shared one stays', async () => {
    const status = async () => (await link())!.status
    budget('미정')
    expect(await status()).toBe('not-a-number')
    world.write('예산안.xlsx', workbook({ 집계: { A3: '합계', C3: 1 } }))
    expect(await status()).toBe('empty')
    world.write('예산안.xlsx', workbook({ 집계: { A3: '총계', B3: 1 } }))
    expect(await status()).toBe('lost')
    expect(await world.service.acceptLinked(world.id, item().id)).toEqual({ status: 'invalid' })
    world.write('예산안.xlsx', 'no workbook at all')
    expect(await status()).toBe('lost')
    rmSync(world.path('예산안.xlsx'))
    expect(await status()).toBe('missing')
    expect(item()).toMatchObject({ value: 1_250_000, was: [] })
    expect((await world.snapshot()).shared[0]!.nowhere).toBe(false)
  })

  it('is let go, and is an ordinary cell again', async () => {
    expect(await world.service.unlinkShared(world.id, item().id)).toEqual({ status: 'ok' })
    expect(item()).not.toHaveProperty('from')
    const [row] = (await world.snapshot()).shared
    expect(row).not.toHaveProperty('link')
    await world.service.saveShared(world.id, {
      id: item().id,
      kind: 'amount',
      name: '',
      raw: '1,180,000',
    })
    const { documents } = await world.preview()
    expect(documents.map(({ path }) => path)).toContain('예산안.xlsx')
  })

  it('of a workbook that is not on this PC is not read, and nothing is said of it', async () => {
    world.cloudOnly.add(world.path('예산안.xlsx'))
    world.time += 10 * 60_000
    budget(9)
    expect(await link()).toEqual({
      path: '예산안.xlsx',
      label: '합계',
      status: 'ok',
      differs: false,
    })
  })

  it('with a date and a time in it stands for either', async () => {
    const cell = { path: '예산안.xlsx', sheet: '집계', cell: 'B3', label: '합계' }
    const shared = [
      { id: 'day', name: '', kind: 'date', value: '2027-03-13', was: [], from: cell },
      { id: 'start', name: '', kind: 'time', value: '14:00', was: [], from: cell },
      { id: 'sum', name: '', kind: 'amount', value: 5, currency: 'KRW', was: [], from: cell },
    ] as StoredSharedItem[]
    world.writeBundle({ ...world.bundle(), shared })
    budget({ value: 46_466.5, style: STYLE.both })
    const links = (await world.snapshot()).shared.map((row) => row.link)
    expect(links).toMatchObject([
      { changed: { from: '2027-03-13', to: '2027-03-20' } },
      { changed: { from: '14:00', to: '12:00' } },
      { status: 'not-a-number' },
    ])
  })
})
