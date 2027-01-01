import { existsSync, mkdirSync, readFileSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { StoredRun } from '../src/main/projects/bundle/copy-records'
import { COPIES_KEPT_DAYS, CopyStore, type NewRun } from '../src/main/projects/bundle/copies'
import { PROJECT, sha, World } from './bundle-align-world'

/** The bytes of before and what was changed, kept on this PC */

const DAY = 86_400_000

let world: World
let copies: CopyStore
beforeEach(() => {
  world = new World()
  copies = new CopyStore(world.deps)
})
afterEach(() => world.dispose())

const again = () => (copies = new CopyStore(world.deps))
const run = (over: Partial<NewRun> = {}): NewRun => ({
  path: 'a.txt',
  before: Buffer.from('old'),
  beforeHash: sha('old'),
  afterHash: sha('new'),
  shared: [{ id: 'date', name: 'Date' }],
  places: [
    {
      sharedId: 'date',
      where: { area: 'cell', sheet: 'S', cell: 'B2' },
      before: 'On ',
      was: 'old',
      now: 'new',
      after: '',
      mark: { now: 'new', before: 'On', after: '', sheet: 'S', cell: 'B2' },
    },
  ],
  moved: [{ from: '0'.repeat(16), to: '1'.repeat(16) }],
  ...over,
})
async function made(over: Partial<NewRun> = {}): Promise<StoredRun> {
  const begun = await copies.begin(PROJECT, run(over))
  await copies.finish(PROJECT, begun!)
  return begun!
}
const file = (name: string) => join(world.copiesDir(), name)

describe('a record and its copy', () => {
  it('are on disk before the document changes, and read again after a restart', async () => {
    const begun = (await copies.begin(PROJECT, run()))!
    expect(readFileSync(file(`${begun.id}.copy`), 'utf8')).toBe('old')
    expect(JSON.parse(readFileSync(file(`${begun.id}.json`), 'utf8'))).toMatchObject({
      path: 'a.txt',
      finished: false,
    })
    // not shown while the document is being written
    expect(await copies.runsOf(PROJECT, 'a.txt')).toEqual([])
    await copies.finish(PROJECT, begun)

    again()
    const [read] = await copies.runsOf(PROJECT, 'a.txt')
    expect(read).toEqual({ ...begun, finished: true })
    expect(Buffer.from((await copies.bytesOf(PROJECT, read!))!).toString()).toBe('old')
    expect(await copies.unconfirmed(PROJECT)).toEqual({ 'a.txt': 1 })
  })

  it('are taken away together when the document was not written', async () => {
    const begun = (await copies.begin(PROJECT, run()))!
    await copies.drop(PROJECT, begun)
    expect(world.copies()).toEqual([])
  })

  it('are not made when either cannot be written, and leave nothing behind', async () => {
    for (const ending of ['.copy', '.json']) {
      world.onWrite = (path) => {
        if (path.endsWith(ending)) throw Object.assign(new Error('full'), { code: 'ENOSPC' })
      }
      expect(await copies.begin(PROJECT, run())).toBeNull()
      expect(world.copies()).toEqual([])
      expect(await copies.runsOf(PROJECT, 'a.txt')).toEqual([])
    }
  })

  it('are not made when the copy does not hold the bytes that were read', async () => {
    expect(await copies.begin(PROJECT, run({ beforeHash: sha('other') }))).toBeNull()
    expect(world.copies()).toEqual([])
  })

  it('come newest first, also when the clock was set back', async () => {
    const first = await made()
    world.time -= DAY
    const second = await made()
    again()
    expect((await copies.runsOf(PROJECT, 'a.txt')).map(({ id }) => id)).toEqual([
      second.id,
      first.id,
    ])
  })

  it('are skipped when they cannot be read, and nothing is guessed', async () => {
    const good = await made()
    const broken = await made()
    const uncopied = await made()
    const climbing = await made()
    writeFileSync(file(`${broken.id}.json`), '{ "path": ')
    unlinkSync(file(`${uncopied.id}.copy`))
    const text = readFileSync(file(`${climbing.id}.json`), 'utf8')
    writeFileSync(file(`${climbing.id}.json`), text.replace('"a.txt"', '"../outside/a.txt"'))
    again()
    expect((await copies.runsOf(PROJECT, 'a.txt')).map(({ id }) => id)).toEqual([good.id])
    expect(Object.keys(await copies.unconfirmed(PROJECT))).toEqual(['a.txt'])
  })

  it('give no bytes that are not those of before', async () => {
    const begun = await made()
    writeFileSync(file(`${begun.id}.copy`), 'someone else')
    expect(await copies.bytesOf(PROJECT, begun)).toBeNull()
  })
})

describe('a record left half done', () => {
  const unfinished = async () => {
    await copies.begin(PROJECT, run())
    again()
  }

  it('is finished when the document has the new bytes', async () => {
    await unfinished()
    await copies.settle(PROJECT, 'a.txt', sha('new'))
    again()
    expect((await copies.runsOf(PROJECT, 'a.txt'))[0]!.finished).toBe(true)
  })

  it('goes with its copy when the document has the old ones', async () => {
    await unfinished()
    await copies.settle(PROJECT, 'a.txt', sha('old'))
    expect(world.copies()).toEqual([])
  })

  it('stays when the document has neither, or cannot be read', async () => {
    await unfinished()
    await copies.settle(PROJECT, 'a.txt', null)
    expect((await copies.runsOf(PROJECT, 'a.txt'))[0]!.finished).toBe(false)
    await copies.settle(PROJECT, 'a.txt', sha('edited'))
    expect((await copies.runsOf(PROJECT, 'a.txt'))[0]!.finished).toBe(true)
  })
})

describe('a taking back that is undone', () => {
  it('leaves the run or the way back, whoever looked at the document meanwhile', async () => {
    const begun = await made()
    const now = { bytes: Buffer.from('new'), hash: sha('new') }
    const undo = (await copies.beginTakingBack(PROJECT, begun, now))!
    await copies.finishTakingBack(PROJECT, undo)
    expect(await copies.runsOf(PROJECT, 'a.txt')).toEqual([])

    // written, but the hash somebody settles by was taken before
    expect(await copies.beginUndo(PROJECT, undo)).toBe(true)
    copies.leaveUndo(undo)
    await copies.settle(PROJECT, 'a.txt', sha('old'))
    await copies.finishUndo(PROJECT, undo)
    expect(await copies.runsOf(PROJECT, 'a.txt')).toEqual([begun])

    // written, settled, and then a save was faster
    const again = (await copies.beginTakingBack(PROJECT, begun, now))!
    await copies.finishTakingBack(PROJECT, again)
    await copies.beginUndo(PROJECT, again)
    copies.leaveUndo(again)
    await copies.settle(PROJECT, 'a.txt', sha('new'))
    await copies.abandonUndo(PROJECT, again)
    expect(await copies.runsOf(PROJECT, 'a.txt')).toEqual([begun])
    expect(world.copies()).toEqual([`${begun.id}.copy`, `${begun.id}.json`])
  })
})

describe('old ones', () => {
  it('go after thirty days, also those of a project that left the list', async () => {
    await made()
    world.time += (COPIES_KEPT_DAYS - 1) * DAY
    await made({ path: 'b.txt' })
    world.projects = []
    again()
    await copies.cleanUp()
    expect(Object.keys(await copies.unconfirmed(PROJECT)).sort()).toEqual(['a.txt', 'b.txt'])

    world.time += 1 * DAY + 1
    again()
    await copies.cleanUp()
    expect(Object.keys(await copies.unconfirmed(PROJECT))).toEqual(['b.txt'])
    expect(world.copies()).toHaveLength(2)

    world.time += COPIES_KEPT_DAYS * DAY
    again()
    await copies.cleanUp()
    expect(existsSync(world.copiesDir())).toBe(false)
  })

  it('go by the time of the file when they cannot be read', async () => {
    const broken = await made()
    writeFileSync(file(`${broken.id}.json`), 'broken')
    for (const name of world.copies()) utimesSync(file(name), world.time / 1000, world.time / 1000)
    again()
    await copies.cleanUp()
    expect(world.copies()).toHaveLength(2)
    world.time += (COPIES_KEPT_DAYS + 1) * DAY
    again()
    await copies.cleanUp()
    expect(world.copies()).toEqual([])
  })

  it('go at once when a crash left a copy without a record, or half a file', async () => {
    const kept = await made()
    writeFileSync(file('lonely.copy'), 'text of a person')
    writeFileSync(file('.id-9.copy.0123456789ab.tmp'), 'text of a person')
    again()
    await copies.cleanUp()
    expect(world.copies()).toEqual([`${kept.id}.copy`, `${kept.id}.json`])
  })

  it('leave a folder alone that is none of a project', async () => {
    const strange = join(world.dataDir, 'project-copies', 'not a project')
    writeFileSync(join(world.dataDir, 'keep.txt'), 'x')
    await made()
    mkdirSync(strange)
    writeFileSync(join(strange, 'x.copy'), 'x')
    world.time += 90 * DAY
    again()
    await copies.cleanUp()
    expect(existsSync(join(strange, 'x.copy'))).toBe(true)
    expect(existsSync(join(world.dataDir, 'keep.txt'))).toBe(true)
  })
})

describe('a document with another name', () => {
  it('keeps its records, one by one or with its folder', async () => {
    await made({ path: 'old/a.txt' })
    await made({ path: 'old/deep/b.txt' })
    await made({ path: 'older/c.txt' })
    await copies.moved(PROJECT, 'old/a.txt', 'old/z.txt')
    await copies.moved(PROJECT, 'old', 'new')
    again()
    expect(Object.keys(await copies.unconfirmed(PROJECT)).sort()).toEqual([
      'new/deep/b.txt',
      'new/z.txt',
      'older/c.txt',
    ])
  })
})
