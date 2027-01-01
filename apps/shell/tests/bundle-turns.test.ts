/** Changes of one document by the app at the same time, or just as somebody begins to write in it */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { withDocumentWriteLock } from '@genoffice/electron-utils/atomic-write'
import type { Change } from '../src/main/projects/bundle/revise/types'
import { PROJECT, World } from './bundle-align-world'

const TEXT = ['# Plan', 'Lunch is a box.', 'We meet on 2027-03-13 at Town Hall.', 'Ask us.']
const doc = (lines: readonly string[]) => `${lines.join('\n\n')}\n`
const BUFFET: Change = { at: 2, text: 'Lunch is a buffet.' }
const CUP: Change = { after: 4, add: ['Bring a cup.'] }
const HAT: Change = { after: 4, add: ['Bring a hat.'] }
const INNER = 'inner'
const WAIT = { status: 'wait', for: 'unsaved' }

let world: World
let path: string
let base: Uint8Array
beforeEach(() => {
  world = new World()
  path = world.write('sub/a.md', doc(TEXT))
  base = readFileSync(path)
})
afterEach(() => world.dispose())

const land = (workId: string, changes: Change[], projectId = PROJECT) =>
  world.aligner.revisions.land({
    projectId,
    path: projectId === INNER ? 'a.md' : 'sub/a.md',
    workId,
    base,
    changes,
    summary: workId,
  })
const nest = () => {
  world.projects = [...world.projects, { id: INNER, root: join(world.root, 'sub') }]
}
const text = () => readFileSync(path, 'utf8')
const runs = async (projectId = PROJECT) =>
  (await world.aligner.changes(projectId, projectId === INNER ? 'a.md' : 'sub/a.md'))?.runs ?? []
const times = (part: string) => text().split(part).length - 1
/** Runs `act` once, when the new bytes are about to take the place of the document */
const atWrite = (act: () => void) => {
  let isDone = false
  world.beforeReplace = (at) => {
    if (at !== path || isDone) return
    isDone = true
    act()
  }
}

describe('two changes of one document at once', () => {
  it('of two projects that hold it are both in it, each once', async () => {
    nest()
    const landed = await Promise.all([land('one', [CUP]), land('two', [HAT], INNER)])
    expect(landed).toMatchObject([
      { status: 'done', made: 1 },
      { status: 'done', made: 1 },
    ])
    expect([times('Bring a cup.'), times('Bring a hat.')]).toEqual([1, 1])
    expect([await runs(), await runs(INNER)]).toMatchObject([
      [{ places: [{}] }],
      [{ places: [{}] }],
    ])
  })

  it('are one when they are the same work', async () => {
    const landed = await Promise.all([land('one', [CUP]), land('one', [CUP])])
    expect(landed[0]).toMatchObject({ status: 'done', made: 1 })
    expect(landed[1]).toEqual(landed[0])
    expect(times('Bring a cup.')).toBe(1)
    expect(await runs()).toHaveLength(1)
  })

  it('may be a place that is taken after all and new changes', async () => {
    writeFileSync(path, doc(TEXT.with(1, 'Lunch is a sandwich.')))
    await land('one', [BUFFET])
    const [{ id }] = (await runs()) as [{ id: string }]
    base = readFileSync(path)
    const [landed, taken] = await Promise.all([
      land('two', [CUP]),
      world.aligner.revisions.takeLeft(PROJECT, 'sub/a.md', id, '1'),
    ])
    expect(landed).toMatchObject({ status: 'done', made: 1 })
    expect(taken).toEqual({ status: 'ok' })
    expect(text()).toBe(doc([...TEXT.with(1, 'Lunch is a buffet.'), 'Bring a cup.']))
    const places = (await runs()).flatMap((run) => run.places)
    expect(places).toHaveLength(2)
  })

  it('may be an alignment and changes that waited for it', async () => {
    const preview = await world.preview(['sub/a.md'])
    const ids = preview.documents.flatMap((d) => d.places.map((place) => place.id))
    let landing: ReturnType<typeof land> | undefined
    atWrite(() => (landing = land('one', [CUP])))
    const aligned = await world.aligner.apply(PROJECT, preview.previewId, ids)
    expect(aligned).toMatchObject({ status: 'ok', documents: [{ changed: 2 }] })
    expect(aligned).not.toMatchObject({ documents: [{ refused: expect.anything() }] })
    expect(await landing).toMatchObject({ status: 'done', made: 1 })
    expect(text()).toContain('2027-03-21 at Culture Center')
    expect(times('Bring a cup.')).toBe(1)
    // both can be taken back, one after the other
    for (let n = 0; n < 2; n++) {
      const back = await world.aligner.revert(PROJECT, 'sub/a.md', { force: false })
      expect(back).toEqual({ status: 'ok' })
    }
    expect(text()).toBe(doc(TEXT))
  })

  it('may be a taking back and changes that waited for it', async () => {
    await land('one', [BUFFET])
    let landing: ReturnType<typeof land> | undefined
    atWrite(() => (landing = land('two', [CUP])))
    expect(await world.aligner.revert(PROJECT, 'sub/a.md', { force: false })).toEqual({
      status: 'ok',
    })
    expect(await landing).toMatchObject({ status: 'done', made: 1 })
    expect(text()).toBe(doc([...TEXT, 'Bring a cup.']))
    expect(await runs()).toMatchObject([{ byAi: { summary: 'two' } }])
  })
})

describe('an editor among two changes of the app', () => {
  it('saved the text of before between them: all three are there in the end', async () => {
    nest()
    world.states.set(path, 'clean')
    let other: ReturnType<typeof land> | undefined
    atWrite(() => {
      void withDocumentWriteLock(path, async () => writeFileSync(path, doc([...TEXT, 'Mine.'])))
      other = land('two', [HAT], INNER)
    })
    expect(await land('one', [CUP])).toMatchObject({ status: 'done', made: 1 })
    expect(await other).toMatchObject({ status: 'done', made: 1 })
    expect(['Mine.', 'Bring a cup.', 'Bring a hat.'].map(times)).toEqual([1, 1, 1])
    expect([await runs(), await runs(INNER)]).toMatchObject([[{}], [{}]])
  })

  it('holds unsaved text: neither change is in the document until that is saved', async () => {
    nest()
    world.states.set(path, 'clean')
    world.onReopen = () => {
      world.states.set(path, 'dirty')
      return 'stuck'
    }
    const both = () => Promise.all([land('one', [CUP]), land('two', [HAT], INNER)])
    expect(await both()).toEqual([WAIT, WAIT])
    expect(text()).toBe(doc(TEXT))
    world.states.set(path, 'clean')
    world.onReopen = null
    expect(await both()).toMatchObject([{ status: 'done' }, { status: 'done' }])
    expect([times('Bring a cup.'), times('Bring a hat.')]).toEqual([1, 1])
  })
})

describe('somebody begins to write in a tab just as the app writes the document', () => {
  const kinds = ['an alignment', 'a place taken after all', 'a taking back', 'its undoing'] as const
  type Kind = (typeof kinds)[number]
  const REFUSED = (why: string) => ({ status: 'refused', why })
  const revert = () => world.aligner.revert(PROJECT, 'sub/a.md', { force: false })
  const aligned = async () => {
    const result = await world.align(['sub/a.md'])
    if (result.status !== 'ok') return result
    const [{ refused }] = result.documents as [{ refused?: string }]
    return refused ? REFUSED(refused) : { status: 'ok' }
  }

  /** What has to be there first; answers with the press of the button */
  const ready: Record<Kind, () => Promise<() => Promise<unknown>>> = {
    'an alignment': async () => {
      await aligned()
      await revert()
      return aligned
    },
    'a place taken after all': async () => {
      writeFileSync(path, doc(TEXT.with(1, 'Lunch is a sandwich.')))
      await land('one', [BUFFET, CUP])
      const [{ id }] = (await runs()) as [{ id: string }]
      return () => world.aligner.revisions.takeLeft(PROJECT, 'sub/a.md', id, '1')
    },
    'a taking back': async () => {
      await land('one', [BUFFET])
      await aligned()
      await revert()
      return revert
    },
    'its undoing': async () => {
      await land('one', [BUFFET])
      await revert()
      return () => world.aligner.undoRevert(PROJECT, 'sub/a.md', { force: false })
    },
  }
  const begins = () => {
    world.states.set(path, 'clean')
    world.onReopen = () => {
      world.states.set(path, 'dirty')
      return 'stuck'
    }
  }
  const saves = (own: string) => {
    writeFileSync(path, own)
    world.states.set(path, 'clean')
    world.onReopen = null
  }
  const all = async () => ({
    text: text(),
    changes: await world.aligner.changes(PROJECT, 'sub/a.md'),
    copies: world.copies(),
    marks: await world.aligner.marksOf(path),
  })

  it.each(kinds)('%s is refused, and everything is as it was', async (kind) => {
    const press = await ready[kind]()
    world.states.set(path, 'clean')
    const before = await all()
    begins()
    // a list that is drawn meanwhile settles nothing
    const reopen = world.onReopen!
    world.onReopen = async (at) => {
      await all()
      return reopen(at)
    }
    expect(await press()).toEqual(REFUSED('unsaved'))
    world.states.set(path, 'clean')
    expect(await all()).toEqual(before)
    world.onReopen = null
    expect(await press()).toEqual({ status: 'ok' })
    expect(text()).not.toBe(before.text)
  })

  it.each(kinds)('%s: the records are right after the tab saved as well', async (kind) => {
    const press = await ready[kind]()
    const mine = `${text()}\nMine.\n`
    world.states.set(path, 'clean')
    const { changes, marks } = await all()
    begins()
    await press()
    saves(mine)
    expect(await all()).toMatchObject({ text: mine, changes, marks })
  })

  it.each(kinds)('%s did not last when that was saved at once', async (kind) => {
    const press = await ready[kind]()
    const mine = `${text()}\nMine.\n`
    begins()
    const { visibility } = world.deps
    world.deps.visibility = (...about) => {
      if (world.states.get(path) === 'dirty') saves(mine)
      return visibility(...about)
    }
    expect(await press()).toEqual(REFUSED('changed-since'))
    expect(text()).toBe(mine)
  })

  it('and the documents written from it hear of an alignment that is taken out again', async () => {
    const heard: string[] = []
    world.deps.aligning = async () => {
      const was = text()
      return async () => void heard.push(`${was.includes('03-13')} ${text().includes('03-13')}`)
    }
    begins()
    expect(await aligned()).toEqual(REFUSED('unsaved'))
    expect(heard).toEqual(['true false', 'false true'])
  })
})
