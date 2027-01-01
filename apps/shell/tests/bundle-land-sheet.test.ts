/** The changes of an AI in a workbook on disk that the person went on with, taken in and taken back */
import { readFileSync, writeFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { withDocumentWriteLock } from '@genoffice/electron-utils/atomic-write'
import type { Change } from '../src/main/projects/bundle/revise/types'
import { PROJECT, World } from './bundle-align-world'
import type { StoredRun } from '../src/main/projects/bundle/copy-records'
import { reviserOver } from '../src/main/projects/bundle/revise/reviser'
import { wasWritten } from '../src/main/projects/bundle/was-written'
import { SameThread, workbook, type Cell } from './helpers/bundle-reader'
import { changed, held, LOOK, standIn, withLooks } from './helpers/bundle-sheet-command'

const COSTS: Record<string, Cell> = {
  A1: '항목',
  B1: '금액',
  A2: '도시락',
  B2: 800,
  A3: '생수',
  B3: 100,
  A4: '합계',
  B4: { formula: 'SUM(B2:B3)', result: 900 },
}
const book = (more: Record<string, Cell> = {}) =>
  workbook({ 예산: { ...COSTS, ...more }, 메모: { A1: '장소' } })
const at = (cell: string, value: string | number, sheet = '예산'): Change => ({
  sheet,
  cell,
  value,
})
const SNACKS: Change = { sheet: '예산', rowsAfter: 3, count: 1, cells: [{ A: '간식', B: 300 }] }

let world: World
let path: string
beforeEach(() => {
  world = new World()
  path = world.write('b.xlsx', '')
})
afterEach(() => world.dispose())

const land = (now: Uint8Array, changes: Change[]) => {
  writeFileSync(path, now)
  const ask = { projectId: PROJECT, path: 'b.xlsx', workId: 'job-1', summary: '간식을 더함' }
  return world.aligner.revisions.land({ ...ask, base: Buffer.from(book()), changes })
}
const cells = () => held(new Uint8Array(readFileSync(path)))
const runs = async () => (await world.aligner.changes(PROJECT, 'b.xlsx'))?.runs ?? []
const take = async (left: string) =>
  world.aligner.revisions.takeLeft(PROJECT, 'b.xlsx', (await runs())[0]!.id, left)

describe('a workbook', () => {
  it('gets rows, formulas and values, and all of it goes back', async () => {
    const changes = [SNACKS, at('B2', 900), at('B1', '=예산!B4*2', '메모')]
    expect(await land(book(), changes)).toMatchObject({ status: 'done', left: 0 })
    expect(cells()).toMatchObject({
      예산: { B2: '900', A4: '간식', B4: '300', B5: '=SUM(B2:B4) → 1300' },
      메모: { B1: '=예산!B5*2 → 2600' },
    })
    expect(await world.aligner.revert(PROJECT, 'b.xlsx', { force: false })).toEqual({
      status: 'ok',
    })
    expect(new Uint8Array(readFileSync(path))).toEqual(new Uint8Array(book()))
  })

  it('keeps what the person wrote, and takes a left amount and formula in when asked', async () => {
    const mine = book({ B2: 750, B4: 850 })
    const changes = [at('B2', 900), at('B3', 120), at('B4', '=SUM(B2:B3)*1.1')]
    expect(await land(mine, changes)).toMatchObject({ status: 'done', left: 2 })
    expect(cells().예산).toMatchObject({ B2: '750', B3: '120', B4: '850' })
    // the record is read again as after a new start of the app
    world.start()
    expect(await take('1')).toEqual({ status: 'ok' })
    expect(await take('2')).toEqual({ status: 'ok' })
    expect(cells().예산).toMatchObject({ B2: '900', B4: '=SUM(B2:B3)*1.1 → 1122' })
    expect((await runs())[0]).toMatchObject({ byAi: { left: [] } })
  })

  it('does not take one in where the person wrote something else since', async () => {
    await land(book({ B2: 750 }), [at('B2', 900), at('B3', 120)])
    writeFileSync(path, book({ B2: 700, B3: 120 }))
    expect(await take('1')).toEqual({ status: 'refused', why: 'changed-since' })
    expect(cells().예산!.B2).toBe('700')
    // now they were shown what is there
    expect(await take('1')).toEqual({ status: 'ok' })
    expect(cells().예산!.B2).toBe('900')
  })

  it('leaves rows out when the sheet is another one by then, and has nothing to take', async () => {
    expect(await land(book({ B2: 750 }), [SNACKS])).toMatchObject({ status: 'done', left: 1 })
    expect(await take('1')).toEqual({ status: 'nothing' })
    expect(cells()).toEqual(held(book({ B2: 750 })))
  })

  it('stays as it is when the command does not take the changes', async () => {
    world.runSheet = async () => ({ problem: 'rules overlap' })
    const result = await land(book(), [SNACKS])
    expect(result.status).not.toBe('done')
    expect(new Uint8Array(readFileSync(path))).toEqual(new Uint8Array(book()))
    world.runSheet = standIn().run
    expect(await land(book(), [SNACKS])).toMatchObject({ status: 'done' })
  })
})

describe('while the command runs', () => {
  /** `act` happens during the first run of the command, which ends only after it */
  const during = (act: () => void | Promise<void>) => {
    const run = standIn().run
    const at = { runs: 0 }
    world.runSheet = async (...args) => {
      if (++at.runs === 1) await act()
      return run(...args)
    }
    return at
  }
  /** What Ctrl+S does; rejects when the file is not free */
  const save = (bytes: Uint8Array) => {
    const isLate = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('the save has to wait')), 2000).unref()
    })
    return Promise.race([
      withDocumentWriteLock(path, async () => writeFileSync(path, bytes)),
      isLate,
    ])
  }

  it('the person can save, and has their text and the changes in the end', async () => {
    const command = during(() => save(book({ B2: 750, A5: '내 메모' })))
    expect(await land(book(), [at('B1', '=예산!B2*2', '메모')])).toMatchObject({
      status: 'done',
      left: 0,
    })
    expect(command.runs).toBe(2)
    expect(cells()).toMatchObject({
      예산: { B2: '750', A5: '내 메모' },
      메모: { B1: '=예산!B2*2 → 1500' },
    })
    expect(await runs()).toHaveLength(1)
    expect(await world.aligner.revert(PROJECT, 'b.xlsx', { force: false })).toEqual({
      status: 'ok',
    })
    expect(new Uint8Array(readFileSync(path))).toEqual(
      new Uint8Array(book({ B2: 750, A5: '내 메모' })),
    )
  })

  it('the person can save before a left formula is taken in', async () => {
    await land(book({ B4: 850 }), [at('B3', 120), at('B4', '=SUM(B2:B3)*2')])
    const mine = book({ B3: 120, B4: 850, A5: '내 메모' })
    during(() => save(mine))
    expect(await take('1')).toEqual({ status: 'ok' })
    expect(cells().예산).toMatchObject({ A5: '내 메모', B4: '=SUM(B2:B3)*2 → 1840' })
  })

  it.each([
    ['is a reference by then', () => world.references.add('b.xlsx'), 'stop'],
    ['has unsaved text by then', () => world.states.set(path, 'dirty'), 'wait'],
  ] as const)('a document that %s stays as it is', async (_name, turn, status) => {
    during(() => void turn())
    expect(await land(book(), [at('B4', '=SUM(B2:B3)*2')])).toMatchObject({ status })
    expect(new Uint8Array(readFileSync(path))).toEqual(new Uint8Array(book()))
    expect(world.copies()).toEqual([])
  })

  it('a document that is saved again and again is waited for', async () => {
    const run = standIn().run
    let saves = 0
    world.runSheet = async (...args) => {
      await save(book({ A5: `메모 ${++saves}` }))
      return run(...args)
    }
    expect(await land(book(), [at('B4', '=SUM(B2:B3)*2')])).toEqual({
      status: 'wait',
      for: 'held',
    })
    expect(cells().예산!.A5).toBe(`메모 ${saves}`)
    expect(world.copies()).toEqual([])
  })
})

describe('after a crash and a save of the person', () => {
  const reviser = reviserOver(new SameThread(), { runSheet: standIn().run })
  const priced = (more: Record<string, Cell> = {}) =>
    withLooks(book({ B2: { value: 800, style: LOOK.price }, ...more }))
  const judge = async (...changes: Change[]) => {
    const copy = priced()
    const { made, after } = await changed(copy, changes)
    const run = { places: made, moved: [] } as unknown as StoredRun
    const edited = async (bytes: Uint8Array) => (await changed(bytes, [at('A1', '내 항목')])).after
    return [
      await wasWritten(reviser, 'xlsx', run, copy, await edited(after)),
      await wasWritten(reviser, 'xlsx', run, copy, await edited(copy)),
    ]
  }

  it('the cells tell whether the changes had been written', async () => {
    expect(await judge(at('B2', '900원'))).toEqual([true, false])
    expect(await judge(SNACKS)).toEqual([true, false])
    expect(await judge(at('B4', '=SUM(B2:B3)*2'))).toEqual([true, false])
  })
})
