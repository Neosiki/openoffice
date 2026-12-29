import { mkdirSync, renameSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PROJECT, World } from './bundle-align-world'

/** The changed places an editor shows in yellow until the person confirms them */

const TEXT = 'On 2027-03-13 at Town Hall'

let world: World
let path: string
beforeEach(() => {
  world = new World()
  path = world.write('sub/a.txt', TEXT)
})
afterEach(() => world.dispose())

const texts = async () => (await world.aligner.marksOf(path)).map(({ now }) => now)

describe('the marks of a document', () => {
  it('are those of every alignment that was not confirmed', async () => {
    expect(await texts()).toEqual([])
    await world.align(['sub/a.txt'], ({ sharedId }) => sharedId === 'date')
    await world.align(['sub/a.txt'])
    expect((await texts()).sort()).toEqual(['2027-03-21', 'Culture Center'])
    const [newest] = await world.aligner.marksOf(path)
    expect(newest).toEqual({ now: 'Culture Center', before: 'On20270321at', after: '' })

    await world.aligner.revert(PROJECT, 'sub/a.txt', { force: false })
    expect(await texts()).toEqual(['2027-03-21'])
    await world.aligner.undoRevert(PROJECT, 'sub/a.txt', { force: false })
    expect(await texts()).toHaveLength(2)
    await world.aligner.confirm(PROJECT, 'sub/a.txt')
    expect(await texts()).toEqual([])
  })

  it('come from every project that holds it', async () => {
    const inner = { id: 'inner', root: world.path('sub') }
    world.projects.push(inner)
    await world.align(['sub/a.txt'])
    expect(await texts()).toHaveLength(2)
    world.projects = [inner]
    expect(await texts()).toEqual([])
    world.projects = [inner, { id: PROJECT, root: world.root }]
    expect(await texts()).toHaveLength(2)
  })

  it('go with the document when the app renames it', async () => {
    await world.align(['sub/a.txt'])
    const next = world.path('b.txt')
    renameSync(path, next)
    await world.aligner.moved(path, next)
    expect(await texts()).toEqual([])
    path = next
    expect(await texts()).toHaveLength(2)
  })

  it('are none for a file outside every project', async () => {
    mkdirSync(world.path('x'))
    expect(await world.aligner.marksOf(world.outside)).toEqual([])
    expect(await world.aligner.marksOf(world.root)).toEqual([])
  })
})

describe('the signal', () => {
  it('comes when a document is aligned, taken back, brought back and confirmed', async () => {
    await world.align(['sub/a.txt'])
    expect(world.marksChanged).toEqual([path])
    await world.aligner.revert(PROJECT, 'sub/a.txt', { force: false })
    await world.aligner.undoRevert(PROJECT, 'sub/a.txt', { force: false })
    await world.aligner.confirm(PROJECT, 'sub/a.txt')
    expect(world.marksChanged).toEqual([path, path, path, path])
    // nothing was left to confirm
    await world.aligner.confirm(PROJECT, 'sub/a.txt')
    expect(world.marksChanged).toHaveLength(4)
  })

  it('stops for one that does not listen any more, and survives one that throws', async () => {
    const heard: string[] = []
    world.aligner.onMarksChanged(() => {
      throw new Error('closed')
    })
    const stop = world.aligner.onMarksChanged((at) => heard.push(at))
    await world.align(['sub/a.txt'], ({ sharedId }) => sharedId === 'date')
    stop()
    await world.align(['sub/a.txt'])
    expect(heard).toEqual([path])
  })
})
