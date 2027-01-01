/** Putting a text of an AI in after all, where the person's own had stayed */
import { cpSync, linkSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { withDocumentWriteLock } from '@genoffice/electron-utils/atomic-write'
import type { Change } from '../src/main/projects/bundle/revise/types'
import { PROJECT, World } from './bundle-align-world'

const TEXT = ['# Plan', 'Lunch is a box.', 'We meet on 2027-03-13.', 'Ask us.']
const MINE = ['# Plan', 'Lunch is a sandwich.', 'We meet on 2027-03-13.', 'Ask us.']
const doc = (lines: readonly string[]) => `${lines.join('\n\n')}\n`
const BUFFET: Change = { at: 2, text: 'Lunch is a buffet.' }
const CALL: Change = { at: 4, text: 'Call us.' }
const OK = { status: 'ok' }
const SINCE = { status: 'refused', why: 'changed-since' }

let world: World
let path: string
beforeEach(() => {
  world = new World()
  path = world.write('a.md', doc(TEXT))
})
afterEach(() => world.dispose())

/** The AI read `TEXT`, and the person wrote `now` before its changes came */
async function land(changes: Change[], now: readonly string[] = MINE): Promise<string> {
  const base = Buffer.from(doc(TEXT))
  writeFileSync(path, doc(now))
  const ask = { projectId: PROJECT, path: 'a.md', workId: 'job-1', summary: 'A buffet' }
  await world.aligner.revisions.land({ ...ask, base, changes })
  return (await runs())[0]!.id
}
/** What is kept of the document */
const copies = () => world.copies().filter((name) => !name.endsWith('.work.json'))
const text = () => readFileSync(path, 'utf8')
const runs = async () => (await world.aligner.changes(PROJECT, 'a.md'))?.runs ?? []
const take = (run: string, left = '1') =>
  world.aligner.revisions.takeLeft(PROJECT, 'a.md', run, left)
const revert = (force = false) => world.aligner.revert(PROJECT, 'a.md', { force })

describe('a left text that is taken', () => {
  it('becomes a part of its run, and goes with it when that is taken back', async () => {
    const run = await land([BUFFET, CALL])
    expect(await take(run)).toEqual(OK)
    expect(text()).toBe(doc(['# Plan', 'Lunch is a buffet.', TEXT[2]!, 'Call us.']))
    expect(await runs()).toMatchObject([
      {
        id: run,
        places: [{ now: 'Call' }, { was: 'sandwich', now: 'buffet' }],
        byAi: { left: [] },
      },
    ])
    expect(await world.aligner.unconfirmed(PROJECT)).toEqual({ 'a.md': 2 })
    expect(await world.aligner.marksOf(path)).toHaveLength(2)
    expect(copies()).toHaveLength(2)
    expect(await take(run)).toEqual({ status: 'nothing' })

    world.start()
    expect(await revert()).toEqual(OK)
    expect(text()).toBe(doc(MINE))
    expect(await world.aligner.undoRevert(PROJECT, 'a.md', { force: false })).toEqual(OK)
    expect(text()).toContain('buffet')
  })

  it('makes a run that had left everything one to take back', async () => {
    const run = await land(
      [BUFFET, { at: 3, text: 'We meet.' }],
      ['# Plan', 'Lunch is a sandwich.', 'We meet on 2027-04-01.', 'Ask us.'],
    )
    expect(await runs()).toMatchObject([{ places: [], byAi: { left: [{}, {}] } }])
    const before = text()
    expect(await take(run, '2')).toEqual(OK)
    expect(text()).toContain('We meet.')
    expect(await runs()).toMatchObject([{ id: run, byAi: { left: [{ id: '1' }] } }])
    expect(await take(run, '1')).toEqual(OK)
    expect(await revert()).toEqual(OK)
    expect(text()).toBe(before)
  })

  it('never takes later edits of the person back without asking', async () => {
    const run = await land([BUFFET, CALL])
    writeFileSync(path, `${text()}\nWork of two days.\n`)
    expect(await take(run)).toEqual(OK)
    expect(text()).toContain('buffet')
    expect(text()).toContain('Work of two days.')
    expect(await revert()).toEqual({ status: 'ask', reason: 'changed-since' })
    expect(text()).toContain('Work of two days.')
  })

  it('is a run of its own when something else changed the document since', async () => {
    const run = await land([BUFFET, CALL])
    await world.align(['a.md'])
    const aligned = text()
    expect(await take(run)).toEqual(OK)
    expect(text()).toBe(aligned.replace('sandwich', 'buffet'))
    expect(await runs()).toMatchObject([
      { places: [{ now: 'buffet' }], byAi: { summary: 'A buffet', left: [] } },
      { shared: [{ id: 'date' }] },
      { id: run, places: [{ now: 'Call' }], byAi: { left: [] } },
    ])
    expect(await revert()).toEqual(OK)
    expect(text()).toBe(aligned)
    expect(await revert()).toEqual(OK)
    expect(await revert()).toEqual(OK)
    expect(text()).toBe(doc(MINE))
  })

  it('leaves no run behind that has nothing to show any more', async () => {
    const run = await land([BUFFET])
    await world.align(['a.md'])
    expect(await take(run)).toEqual(OK)
    expect(await runs()).toMatchObject([{ byAi: {} }, { shared: [{ id: 'date' }] }])
    expect(copies()).toHaveLength(4)
  })

  it('takes a line away that the person had rewritten', async () => {
    const run = await land([{ remove: 2 }])
    expect((await runs())[0]!.byAi!.left).toMatchObject([
      { now: 'Lunch is a sandwich.', wanted: '' },
    ])
    expect(await take(run)).toEqual(OK)
    expect(text()).toBe(doc(['# Plan', TEXT[2]!, 'Ask us.']))
  })
})

describe('a left text that is not taken', () => {
  it('has other text in its place now, which is shown first', async () => {
    const run = await land([BUFFET, CALL])
    writeFileSync(path, text().replace('a sandwich', 'two sandwiches'))
    const now = text()
    expect(await take(run)).toEqual(SINCE)
    expect(text()).toBe(now)
    expect((await runs())[0]!.byAi!.left).toMatchObject([{ now: 'Lunch is two sandwiches.' }])
    // it was shown now
    world.start()
    expect(await take(run)).toEqual(OK)
    expect(text()).toBe(now.replace('two sandwiches', 'a buffet'))
  })

  it('was shown as something it is no more, though it is what it was at first', async () => {
    const run = await land([BUFFET])
    const first = text()
    writeFileSync(path, first.replace('a sandwich', 'two sandwiches'))
    await take(run)
    writeFileSync(path, first)
    expect(await take(run)).toEqual(SINCE)
    expect((await runs())[0]!.byAi!.left).toMatchObject([{ now: 'Lunch is a sandwich.' }])
    expect(text()).toBe(first)
    expect(await take(run)).toEqual(OK)
  })

  it('has no place any more', async () => {
    const run = await land([BUFFET, CALL])
    writeFileSync(path, doc(['# Plan', TEXT[2]!, 'Call us.']))
    expect(await take(run)).toEqual(SINCE)
    expect((await runs())[0]!.byAi!.left).toEqual([
      { id: '1', where: { area: 'body' }, now: '', wanted: 'Lunch is a buffet.', byHand: true },
    ])
    expect(await take(run)).toEqual({ status: 'nothing' })
  })

  it('never had one: a line to add after one that is gone', async () => {
    const run = await land([{ after: 2, add: ['And tea.'] }], ['# Plan', 'Ask us.'])
    expect((await runs())[0]!.byAi!.left).toMatchObject([
      { now: '', wanted: 'And tea.', byHand: true },
    ])
    expect(await take(run)).toEqual({ status: 'nothing' })
  })

  it('is there already, because the person wrote the same', async () => {
    const run = await land([BUFFET, CALL])
    writeFileSync(path, text().replace('sandwich', 'buffet'))
    const now = text()
    expect(await take(run)).toEqual(OK)
    expect(text()).toBe(now)
    expect((await runs())[0]!.byAi!.left).toEqual([])
  })

  it.each([
    ['not-made', () => world.references.add('a.md')],
    ['unsaved', () => world.states.set(path, 'dirty')],
    ['linked-file', () => linkSync(path, join(world.outside, 'a.md'))],
  ] as [string, () => void][])('stands in a document that is %s', async (why, turn) => {
    const run = await land([BUFFET, CALL])
    const [before, kept] = [text(), world.copies()]
    world.beforeReplace = (at) => {
      if (at === path) turn()
    }
    expect(await take(run)).toEqual({ status: 'refused', why })
    world.beforeReplace = null
    expect(await take(run)).toEqual({ status: 'refused', why })
    expect([text(), world.copies()]).toEqual([before, kept])
    expect((await runs())[0]!.byAi!.left).toHaveLength(1)
  })

  it('is of no such run, document or project', async () => {
    const run = await land([BUFFET])
    const { revisions } = world.aligner
    expect(await take('x')).toEqual({ status: 'nothing' })
    expect(await take(run, '7')).toEqual({ status: 'nothing' })
    expect(await revisions.takeLeft('x', 'a.md', run, '1')).toEqual({ status: 'missing' })
    expect(await revisions.takeLeft(PROJECT, 'b.md', run, '1')).toMatchObject({ why: 'gone' })
    expect(await revisions.takeLeft(PROJECT, '../a.md', run, '1')).toMatchObject({ why: 'gone' })
  })

  it('stays left when there is no room for the copy', async () => {
    const run = await land([BUFFET, CALL])
    world.onWrite = (at) => {
      if (at.endsWith('.copy')) throw Object.assign(new Error('full'), { code: 'ENOSPC' })
    }
    expect(await take(run)).toEqual({ status: 'refused', why: 'no-copy' })
    expect(text()).toContain('sandwich')
    expect((await runs())[0]!.byAi!.left).toHaveLength(1)
  })

  it("is written over by an editor's save that waited for its turn", async () => {
    const run = await land([BUFFET, CALL])
    world.states.set(path, 'clean')
    const typed = `${text()}\nTyped.\n`
    let save: Promise<void> | null = null
    world.beforeReplace = (at) => {
      if (at === path) save ??= withDocumentWriteLock(path, async () => writeFileSync(path, typed))
    }
    expect(await take(run)).toEqual(SINCE)
    expect(text()).toBe(typed)
    expect(await runs()).toMatchObject([{ id: run, places: [{}], byAi: { left: [{}] } }])
    expect(copies()).toHaveLength(2)
  })
})

describe('the app ends while a text is taken', () => {
  /** With everything on disk as it is at the first write that `isMoment` names */
  const dieAt = async (isMoment: (at: string, isDone: boolean) => boolean, run: string) => {
    const { writeFile } = world.deps
    const saved = join(world.base, 'saved')
    let isDead = false
    const look = (at: string, isDone: boolean) => {
      if (isDead || !isMoment(at, isDone)) return
      isDead = true
      cpSync(world.dataDir, join(saved, 'data'), { recursive: true })
      cpSync(path, join(saved, 'a.md'))
    }
    world.deps.writeFile = async (at, data, last) => {
      look(at, false)
      await writeFile(at, data, last)
      look(at, true)
    }
    world.start()
    await take(run)
    expect(isDead).toBe(true)
    rmSync(world.dataDir, { recursive: true })
    cpSync(join(saved, 'data'), world.dataDir, { recursive: true })
    cpSync(join(saved, 'a.md'), path)
    world.deps.writeFile = writeFile
    world.start()
  }

  it('before the document was written: it is left as before', async () => {
    const run = await land([BUFFET, CALL])
    await dieAt((at, isDone) => at === path && !isDone, run)
    expect(await runs()).toMatchObject([{ id: run, places: [{}], byAi: { left: [{}] } }])
    expect(copies()).toHaveLength(2)
    expect(await take(run)).toEqual(OK)
  })

  it.each([
    ['after it was written', (at: string, isDone: boolean) => at === path && isDone],
    [
      'after its run took it in',
      (at: string, isDone: boolean) =>
        isDone &&
        at.endsWith('.json') &&
        readFileSync(at, 'utf8').includes('"now":"buffet"') &&
        readFileSync(at, 'utf8').includes('"work"'),
    ],
  ])('%s: it is a part of its run, once', async (_name, isMoment) => {
    const run = await land([BUFFET, CALL])
    await dieAt(isMoment, run)
    expect(await runs()).toMatchObject([
      { id: run, places: [{ now: 'Call' }, { now: 'buffet' }], byAi: { left: [] } },
    ])
    expect((await runs())[0]!.places).toHaveLength(2)
    expect(copies()).toHaveLength(2)
    expect(await revert()).toEqual(OK)
    expect(text()).toBe(doc(MINE))
  })
})
