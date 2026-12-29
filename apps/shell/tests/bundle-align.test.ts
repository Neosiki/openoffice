import { cpSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { withDocumentWriteLock } from '@genoffice/electron-utils/atomic-write'
import type { AlignResult } from '@genoffice/project-store/bundle-api'
import { lineHash, PROJECT, World } from './bundle-align-world'

/** Writing the places a person ticked, into real files */

const OLD = 'Meet on 2027-03-13.\nBring a friend.'
const NEW = 'Meet on 2027-03-21.\nBring a friend.'

let world: World
beforeEach(() => {
  world = new World()
})
afterEach(() => world.dispose())

type Done = Extract<AlignResult, { status: 'ok' }>
const ok = (result: AlignResult): Done => {
  if (result.status !== 'ok') throw new Error(`not ok: ${result.status}`)
  return result
}
const failed = (code: string) => Object.assign(new Error(code), { code })
const ids = (preview: Awaited<ReturnType<World['preview']>>) =>
  preview.documents.flatMap(({ places }) => places.map(({ id }) => id))
const runs = async (relPath: string) => (await world.aligner.changes(PROJECT, relPath))?.runs ?? []

describe('an alignment', () => {
  it('writes the ticked places and nothing else, byte for byte', async () => {
    world.write('a.txt', '\uFEFFOn 2027-03-13 at Town Hall\r\n\t2027-03-13 \n')
    world.write('sub/b.txt', OLD)
    const result = ok(await world.align(['a.txt', 'sub/b.txt']))
    expect(readFileSync(world.path('a.txt'))).toEqual(
      Buffer.from('\uFEFFOn 2027-03-21 at Culture Center\r\n\t2027-03-21 \n'),
    )
    expect(world.read('sub/b.txt')).toBe(NEW)
    const left = { old: [], check: 0, manual: 0, near: 0 }
    expect(result).toEqual({
      status: 'ok',
      documents: [
        { path: 'a.txt', changed: 3, left },
        { path: 'sub/b.txt', changed: 1, left },
      ],
      kept: 0,
      references: 0,
    })
    expect(world.noted).toEqual([world.path('a.txt'), world.path('sub/b.txt')])
  })

  it('leaves what was not ticked, and says where it is', async () => {
    world.write('a.txt', 'On 2027-03-13\nAt Town Hall\n=2027-03-13')
    const [aligned] = ok(await world.align(['a.txt'], (p) => p.sharedId === 'date')).documents
    expect(world.read('a.txt')).toBe('On 2027-03-21\nAt Town Hall\n=2027-03-13')
    expect(aligned!.left).toMatchObject({
      old: [{ sharedId: 'hall', was: 'Town Hall', where: { area: 'body' } }],
      manual: 1,
    })
  })

  it('refuses places it did not show, none at all, and two that exclude each other', async () => {
    // one old value of two items that both changed
    world.bundle.shared = [
      {
        id: 'date',
        name: 'Date',
        kind: 'date',
        value: '2027-03-21',
        was: [{ value: '2027-03-13' }],
      },
      { id: 'end', name: 'End', kind: 'date', value: '2027-03-22', was: [{ value: '2027-03-13' }] },
    ]
    world.write('a.txt', OLD)
    const preview = await world.preview(['a.txt'])
    const { apply } = world.aligner
    expect(preview.documents[0]!.places).toHaveLength(2)
    expect(await apply(PROJECT, preview.previewId, ids(preview))).toEqual({ status: 'invalid' })
    expect(await apply(PROJECT, preview.previewId, [])).toEqual({ status: 'invalid' })
    expect(await apply(PROJECT, preview.previewId, ['id-0'])).toEqual({ status: 'invalid' })
    expect(world.read('a.txt')).toBe(OLD)
    ok(await apply(PROJECT, preview.previewId, [ids(preview)[1]!]))
    expect(world.read('a.txt')).toBe(OLD.replace('13', '22'))
  })

  it('knows only previews of the project that show the shared content of now', async () => {
    world.write('a.txt', OLD)
    const preview = await world.preview(['a.txt'])
    const { apply } = world.aligner
    expect(await apply(PROJECT, 'id-0', ids(preview))).toEqual({ status: 'stale' })
    expect(await apply('other', preview.previewId, ids(preview))).toEqual({ status: 'missing' })
    world.setShared('date', '2027-03-28')
    expect(await apply(PROJECT, preview.previewId, ids(preview))).toEqual({ status: 'stale' })
    world.projects = []
    expect(await apply(PROJECT, preview.previewId, ids(preview))).toEqual({ status: 'missing' })
    expect(world.read('a.txt')).toBe(OLD)
  })

  it('runs once at a time in a project', async () => {
    world.write('a.txt', OLD)
    const preview = await world.preview(['a.txt'])
    const press = () => world.aligner.apply(PROJECT, preview.previewId, ids(preview))
    const [first, second] = await Promise.all([press(), press()])
    expect([first.status, second.status]).toEqual(['ok', 'busy'])
    // the same preview again: the document is another one now
    expect(ok(await press()).documents[0]!.refused).toBe('changed-since')
    expect(world.read('a.txt')).toBe(NEW)
  })

  it('goes on after a document in the middle that cannot be written', async () => {
    for (const name of ['a', 'b', 'c', 'd']) world.write(`${name}.txt`, OLD)
    world.onWrite = (path) => {
      if (path === world.path('b.txt')) throw failed('ENOSPC')
    }
    const { documents } = ok(await world.align(['a.txt', 'b.txt', 'c.txt', 'd.txt']))
    expect(documents.map(({ refused, changed }) => [refused, changed])).toEqual([
      [undefined, 1],
      ['write-failed', 0],
      [undefined, 1],
      [undefined, 1],
    ])
    expect(world.read('b.txt')).toBe(OLD)
    expect(world.read('d.txt')).toBe(NEW)
    expect(await runs('b.txt')).toEqual([])
    expect(world.copies()).toHaveLength(6)
  })

  it('writes a document with change tracking when a place of it is ticked', async () => {
    world.write('a.txt', '#tracked\n2027-03-13\nTown Hall, 2027-03-13')
    const preview = await world.preview(['a.txt'])
    expect(preview.documents[0]!.tracked).toBe(true)
    const { kept } = ok(await world.aligner.apply(PROJECT, preview.previewId, [ids(preview)[0]!]))
    expect(world.read('a.txt')).toBe('#tracked\n2027-03-21\nTown Hall, 2027-03-13')
    expect([kept, world.bundle.kept]).toEqual([0, []])
  })
})

describe('a document that cannot be written any more', () => {
  const cases: [string, () => void][] = [
    ['unsaved', () => world.states.set(world.path('a.txt'), 'dirty')],
    ['ai-busy', () => world.states.set(world.path('a.txt'), 'busy')],
    ['detached', () => world.states.set(world.path('a.txt'), 'detached')],
    ['recovery', () => world.leftovers.add(world.path('a.txt'))],
    ['not-made', () => world.references.add('a.txt')],
    ['hidden-file', () => world.hidden.add('a.txt')],
    ['cloud-only', () => world.cloudOnly.add(world.path('a.txt'))],
    ['gone', () => unlinkSync(world.path('a.txt'))],
    ['changed-since', () => writeFileSync(world.path('a.txt'), `${OLD}!`)],
  ]

  it.each(cases)('is refused when it turned %s since it was shown', async (why, turn) => {
    world.write('a.txt', OLD)
    world.write('b.txt', OLD)
    const preview = await world.preview(['a.txt', 'b.txt'])
    turn()
    const before = why === 'gone' ? null : readFileSync(world.path('a.txt'))
    const { documents } = ok(await world.aligner.apply(PROJECT, preview.previewId, ids(preview)))
    expect(documents.map(({ refused }) => refused)).toEqual([why, undefined])
    if (before) expect(readFileSync(world.path('a.txt'))).toEqual(before)
    expect(world.copies()).toHaveLength(2)
    expect(world.reopened).toEqual([world.path('b.txt')])
  })

  it.each(cases)('is refused when it turns %s right before it is replaced', async (why, turn) => {
    world.write('a.txt', OLD)
    let before: Buffer | null = null
    world.beforeReplace = (path) => {
      if (path !== world.path('a.txt')) return
      // copy and record are there by now
      expect(world.copies()).toHaveLength(2)
      turn()
      before = why === 'gone' ? null : readFileSync(path)
    }
    const [aligned] = ok(await world.align(['a.txt'])).documents
    expect(aligned).toMatchObject({ refused: why, changed: 0 })
    if (before) expect(readFileSync(world.path('a.txt'))).toEqual(before)
    expect(world.copies()).toEqual([])
    expect(world.reopened).toEqual([])
  })

  it('is written when only the preview refused it', async () => {
    const path = world.write('a.txt', OLD)
    world.states.set(path, 'dirty')
    const preview = await world.preview(['a.txt'])
    expect(preview.documents[0]!.refused).toBe('unsaved')
    world.states.set(path, 'clean')
    ok(await world.aligner.apply(PROJECT, preview.previewId, ids(preview)))
    expect(world.read('a.txt')).toBe(NEW)
  })

  it('is refused when it changes while the new bytes are made', async () => {
    world.write('a.txt', OLD)
    world.reader.duringRewrite = () => writeFileSync(world.path('a.txt'), 'my own words')
    const [aligned] = ok(await world.align(['a.txt'])).documents
    expect(aligned!.refused).toBe('changed-since')
    expect(world.read('a.txt')).toBe('my own words')
    expect(world.copies()).toEqual([])
  })

  it('is refused with the reason of the reader', async () => {
    world.write('a.txt', OLD)
    for (const [answer, why] of [
      [{ status: 'check-failed', why: 'x' }, 'check-failed'],
      [{ status: 'refused', why: 'locked' }, 'locked'],
    ] as const) {
      world.reader.rewriteAnswer = answer
      expect(ok(await world.align(['a.txt'])).documents[0]!.refused).toBe(why)
    }
    world.reader.rewriteAnswer = null
    world.reader.duringRewrite = () => {
      throw new Error('crashed')
    }
    expect(ok(await world.align(['a.txt'])).documents[0]!.refused).toBe('write-failed')
    expect(world.read('a.txt')).toBe(OLD)
  })

  it('stays as it is when no copy or no record of it can be made', async () => {
    world.write('a.txt', OLD)
    for (const ending of ['.copy', '.json']) {
      world.onWrite = (path) => {
        if (path.endsWith(ending)) throw failed('ENOSPC')
      }
      expect(ok(await world.align(['a.txt'])).documents[0]!.refused).toBe('no-copy')
      expect(world.read('a.txt')).toBe(OLD)
      expect(world.copies()).toEqual([])
    }
  })

  it('stays as it is when another program holds it', async () => {
    world.write('a.txt', OLD)
    world.beforeReplace = (path) => {
      if (path === world.path('a.txt')) throw failed('EPERM')
    }
    expect(ok(await world.align(['a.txt'])).documents[0]!.refused).toBe('locked')
    expect(world.read('a.txt')).toBe(OLD)
    expect(world.copies()).toEqual([])
  })

  it('keeps what another program saves while the write waits for it', async () => {
    const path = world.write('a.txt', OLD)
    let looks = 0
    world.beforeReplace = (at) => {
      if (at !== path) return
      if (++looks === 1) throw failed('EPERM')
      writeFileSync(path, 'two hours of work')
    }
    expect(ok(await world.align(['a.txt'])).documents[0]!.refused).toBe('changed-since')
    expect(world.read('a.txt')).toBe('two hours of work')
    expect(world.copies()).toEqual([])
  })

  it('waits a moment for a program that lets nobody read it', async () => {
    const path = world.write('a.txt', OLD)
    const { hashOf } = world.reader
    let asked = 0
    world.reader.hashOf = async (at) =>
      at === path && ++asked === 1 ? null : hashOf.call(world.reader, at)
    expect(ok(await world.align(['a.txt'])).documents[0]).toMatchObject({ changed: 1 })
    world.write('a.txt', OLD)
    world.reader.hashOf = async (at) => (at === path ? null : hashOf.call(world.reader, at))
    expect(ok(await world.align(['a.txt'])).documents[0]!.refused).toBe('locked')
    expect(world.read('a.txt')).toBe(OLD)
  })

  it('counts as written when the write reports a failure after it was done', async () => {
    world.write('a.txt', OLD)
    const { writeFile } = world.deps
    world.deps.writeFile = async (path, data, last) => {
      await writeFile(path, data, last)
      if (path === world.path('a.txt')) throw failed('EIO')
    }
    world.start()
    expect(ok(await world.align(['a.txt'])).documents[0]).toMatchObject({ changed: 1 })
    expect(await runs('a.txt')).toHaveLength(1)
  })
})

describe('the app ends in the middle', () => {
  /** What is on disk when the app ends at a write, and an app started anew on that */
  const dieAt = async (isIt: (path: string) => boolean, after: boolean) => {
    const { writeFile } = world.deps
    const saved = join(world.base, 'saved')
    world.deps.writeFile = async (path, data, last) => {
      if (!isIt(path)) return writeFile(path, data, last)
      if (after) await writeFile(path, data, last)
      cpSync(world.dataDir, join(saved, 'data'), { recursive: true })
      cpSync(world.root, join(saved, 'project'), { recursive: true })
      throw new Error('the end')
    }
    world.start()
    await world.align(['a.txt'])
    // whatever the ending app still did is undone: it never happened
    for (const [from, to] of [
      ['data', world.dataDir],
      ['project', world.root],
    ] as const) {
      rmSync(to, { recursive: true })
      cpSync(join(saved, from), to, { recursive: true })
    }
    world.deps.writeFile = writeFile
    world.start()
  }

  it('after the record: nothing was changed and nothing stays', async () => {
    world.write('a.txt', OLD)
    await dieAt((path) => path === world.path('a.txt'), false)
    expect(world.copies()).toHaveLength(2)
    expect(await world.aligner.changes(PROJECT, 'a.txt')).toBeNull()
    expect(world.read('a.txt')).toBe(OLD)
    expect(world.copies()).toEqual([])
  })

  it('after the document was replaced: it can be taken back', async () => {
    const path = world.write('a.txt', OLD)
    await dieAt((at) => at === path, true)
    expect(world.read('a.txt')).toBe(NEW)
    expect(await world.aligner.marksOf(path)).toHaveLength(1)
    expect(await runs('a.txt')).toHaveLength(1)
    expect(await world.aligner.revert(PROJECT, 'a.txt', { force: false })).toEqual({ status: 'ok' })
    expect(world.read('a.txt')).toBe(OLD)
  })

  it('and the document was edited before the next start: the edits are asked about', async () => {
    const path = world.write('a.txt', OLD)
    await dieAt((at) => at === path, true)
    writeFileSync(path, `${NEW} More.`)
    await world.aligner.cleanUp()
    expect(await runs('a.txt')).toHaveLength(1)
    expect(await world.aligner.revert(PROJECT, 'a.txt', { force: false })).toEqual({
      status: 'ask',
      reason: 'changed-since',
    })
  })

  it('leaves a new alignment of the document right', async () => {
    const path = world.write('a.txt', OLD)
    await dieAt((at) => at === path, false)
    ok(await world.align(['a.txt']))
    expect(await runs('a.txt')).toHaveLength(1)
    expect(world.copies()).toHaveLength(2)
    expect(world.read('a.txt')).toBe(NEW)
  })
})

describe('a document that is open', () => {
  it('is opened anew right after it was written, before it is read again', async () => {
    const path = world.write('a.txt', OLD)
    world.states.set(path, 'clean')
    const preview = await world.preview(['a.txt'])
    const looks = world.reader.looks
    world.onReopen = () => {
      expect(world.read('a.txt')).toBe(NEW)
      expect(world.reader.looks).toBe(looks)
      return 'ok'
    }
    const [aligned] = ok(
      await world.aligner.apply(PROJECT, preview.previewId, ids(preview)),
    ).documents
    expect(world.reopened).toEqual([path])
    expect(aligned).not.toHaveProperty('reopen')
  })

  it('stays written when its tab cannot be opened anew, and says so', async () => {
    const path = world.write('a.txt', OLD)
    world.states.set(path, 'clean')
    for (const answer of [
      () => 'stuck' as const,
      () => {
        throw new Error('gone')
      },
    ]) {
      world.write('a.txt', OLD)
      world.onReopen = answer
      const [aligned] = ok(await world.align(['a.txt'])).documents
      expect(aligned).toMatchObject({ changed: 1, reopen: 'stuck' })
      expect(world.read('a.txt')).toBe(NEW)
    }
  })

  it('keeps what a save wrote that was already waiting for its turn', async () => {
    const path = world.write('a.txt', OLD)
    world.states.set(path, 'clean')
    // the editor looked at the file before it asked for the lock
    let save: Promise<void> | null = null
    world.beforeReplace = (at) => {
      if (at !== path) return
      save ??= withDocumentWriteLock(path, async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
        writeFileSync(path, `${OLD} A line I typed.`)
      })
    }
    const result = ok(await world.align(['a.txt']))
    await save
    expect(world.read('a.txt')).toBe(`${OLD} A line I typed.`)
    expect(result.documents[0]).toMatchObject({
      refused: 'changed-since',
      changed: 0,
      left: { old: [{ was: '2027-03-13' }] },
    })
    expect(result.kept).toBe(0)
    // the tab shows what is on disk, in which nothing was changed that could be taken back
    expect(world.reopened).toEqual([path, path])
    expect(await runs('a.txt')).toEqual([])
    expect(world.copies()).toEqual([])
    expect(await world.aligner.unconfirmed(PROJECT)).toEqual({})
    expect(world.marksChanged).toEqual([path])
    expect(await world.aligner.marksOf(path)).toEqual([])
  })

  it('waits for a save under the way a tab spells the path', async () => {
    const path = world.write('a.txt', OLD)
    const spelling = join(world.root, 'A-long-name.txt')
    world.spellings.set(path, [spelling, path])
    let finish!: () => void
    const saving = withDocumentWriteLock(
      spelling,
      () => new Promise<void>((resolve) => (finish = resolve)),
    )
    const aligning = world.align(['a.txt'])
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(world.read('a.txt')).toBe(OLD)
    finish()
    await saving
    ok(await aligning)
    expect(world.read('a.txt')).toBe(NEW)
  })
})

describe('places left as they are', () => {
  const LINES = 'On 2027-03-13 at Town Hall\n2027-03-13 again\n2027-03-13 last'
  const kept = () => world.bundle.kept.map(({ id, text }) => [id, text])

  it('are the sure ones of the ticked items that lost their tick, with their new paragraph', async () => {
    world.write('a.txt', LINES)
    world.write('b.txt', OLD)
    const preview = await world.preview(['a.txt', 'b.txt'])
    const [date, , second] = preview.documents[0]!.places
    expect(second!.before).toBe('')
    const hall = preview.documents[0]!.places.find(({ sharedId }) => sharedId === 'hall')!
    const last = preview.documents[0]!.places.at(-1)!
    // the date of the first line keeps its old value, while the place beside it changes
    const result = ok(await world.aligner.apply(PROJECT, preview.previewId, [hall.id, last.id]))
    expect(date!.sharedId).toBe('date')
    expect(world.read('a.txt')).toBe(
      'On 2027-03-13 at Culture Center\n2027-03-13 again\n2027-03-21 last',
    )
    expect(result.kept).toBe(3)
    expect(world.bundle.kept).toEqual([
      {
        path: 'a.txt',
        id: 'date',
        value: '2027-03-13',
        against: '2027-03-21',
        text: lineHash('On 2027-03-13 at Culture Center'),
      },
      expect.objectContaining({ path: 'a.txt', text: lineHash('2027-03-13 again') }),
      // shown and unticked as a whole
      expect.objectContaining({ path: 'b.txt', text: lineHash('Meet on 2027-03-13.') }),
    ])
    expect(result.documents[0]!.left.old).toEqual([])
    const again = await world.preview(['a.txt', 'b.txt'])
    expect(again.documents.map(({ places, kept }) => [places.length, kept])).toEqual([
      [0, 2],
      [0, 1],
    ])
  })

  it('are not those of an item nobody ticked, of a check place, or of a refused document', async () => {
    world.write('a.txt', 'On 2027-03-13\nTown Hall')
    world.write('busy.txt', OLD)
    world.write('maybe.txt', 'last year on March 13\nthis is 03/13')
    world.states.set(world.path('busy.txt'), 'busy')
    const result = ok(
      await world.align(
        ['a.txt', 'busy.txt', 'maybe.txt'],
        ({ sharedId, before }) => sharedId === 'date' && before === 'On ',
      ),
    )
    expect(result).toMatchObject({ kept: 0 })
    expect(world.bundle.kept).toEqual([])
  })

  it('go with their paragraph when something else in it changes, and only there', async () => {
    world.write('a.txt', 'On 2027-03-13 at Town Hall\nOn 2027-03-13 at Town Hall')
    const first = await world.preview(['a.txt'])
    const dates = first.documents[0]!.places.filter(({ sharedId }) => sharedId === 'date')
    expect(await world.aligner.keep(PROJECT, first.previewId, [dates[0]!.id])).toEqual({
      status: 'ok',
    })
    const was = lineHash('On 2027-03-13 at Town Hall')
    expect(kept()).toEqual([['date', was]])

    // two equal paragraphs, of which one gets the new place
    const second = await world.preview(['a.txt'])
    expect(second.documents[0]!.places).toHaveLength(2)
    ok(await world.aligner.apply(PROJECT, second.previewId, [second.documents[0]!.places[1]!.id]))
    const now = lineHash('On 2027-03-13 at Culture Center')
    expect(kept()).toEqual([
      ['date', was],
      ['date', now],
      ['hall', was],
    ])
    expect((await world.preview(['a.txt'])).documents[0]).toMatchObject({ places: [], kept: 3 })

    // back again, and they are still kept
    expect(await world.aligner.revert(PROJECT, 'a.txt', { force: false })).toEqual({ status: 'ok' })
    expect((await world.preview(['a.txt'])).documents[0]!.kept).toBe(4)
  })

  it('are forgotten once their paragraph is nowhere any more, when others are kept', async () => {
    const line = (n: number) => `Day ${n}: 2027-03-13`
    const keepAll = async () => {
      const preview = await world.preview(['a.txt', 'b.txt'])
      await world.aligner.keep(PROJECT, preview.previewId, ids(preview))
    }
    world.write('b.txt', `${line(100)}\nfree`)
    for (let n = 1; n < 6; n++) {
      // the person writes the line anew each time
      world.write('a.txt', line(n))
      await keepAll()
    }
    expect(kept()).toHaveLength(2)
    expect(kept()).toContainEqual(['date', lineHash(line(5))])
    expect(kept()).toContainEqual(['date', lineHash(line(100))])
    // another document that cannot be read, or is on another PC still, says nothing of its own
    for (const [n, turn] of [
      () => world.write('b.txt', 'PASSWORD'),
      () => unlinkSync(world.path('b.txt')),
    ].entries()) {
      turn()
      world.write('a.txt', line(6 + n))
      await keepAll()
      expect(kept()).toContainEqual(['date', lineHash(line(100))])
      expect(kept()).toHaveLength(2)
    }
  })

  it('are remembered while an alignment can be taken back that brings them back', async () => {
    const both = 'On 2027-03-13 at Town Hall'
    world.write('a.txt', both)
    const first = await world.preview(['a.txt'])
    await world.aligner.keep(PROJECT, first.previewId, ids(first))
    await world.aligner.forgetKept(PROJECT, { shared: 'hall' })
    ok(await world.align(['a.txt'], ({ sharedId }) => sharedId === 'hall'))
    await world.aligner.revert(PROJECT, 'a.txt', { force: false })
    const now = 'On 2027-03-13 at Culture Center'
    const all = [both, now].map((text) => lineHash(text)).sort()
    const dates = () =>
      kept()
        .flatMap(([id, text]) => (id === 'date' ? [text] : []))
        .sort()
    expect(dates()).toEqual(all)
    const keepHall = async () => {
      const preview = await world.preview(['a.txt'])
      await world.aligner.keep(PROJECT, preview.previewId, ids(preview))
    }
    await keepHall()
    expect(dates()).toEqual(all)
    // nothing can bring the other paragraph back after this
    await world.aligner.confirm(PROJECT, 'a.txt')
    await world.aligner.forgetKept(PROJECT, { shared: 'hall' })
    await keepHall()
    expect(dates()).toEqual([lineHash(both)])
  })

  it('come back when they were made by an alignment that is taken back', async () => {
    world.write('a.txt', 'On 2027-03-13 at Town Hall')
    ok(await world.align(['a.txt'], ({ sharedId }) => sharedId === 'date'))
    // another item was not ticked: its place is not kept by itself
    expect(kept()).toEqual([])
    const preview = await world.preview(['a.txt'])
    await world.aligner.keep(PROJECT, preview.previewId, ids(preview))
    expect(kept()).toEqual([['hall', lineHash('On 2027-03-21 at Town Hall')]])
    await world.aligner.revert(PROJECT, 'a.txt', { force: false })
    const back = (await world.preview(['a.txt'])).documents[0]!
    expect(back).toMatchObject({ kept: 1, places: [{ sharedId: 'date' }] })
  })

  it('are asked about again after another change, and kept anew against that value', async () => {
    world.write('a.txt', OLD)
    let preview = await world.preview(['a.txt'])
    await world.aligner.keep(PROJECT, preview.previewId, ids(preview))
    world.setShared('date', '2027-03-28')
    preview = await world.preview(['a.txt'])
    expect(preview.documents[0]!.places).toMatchObject([{ tier: 'check', reason: 'kept-before' }])
    await world.aligner.keep(PROJECT, preview.previewId, ids(preview))
    expect(world.bundle.kept).toMatchObject([{ value: '2027-03-13', against: '2027-03-28' }])
    expect(world.bundle.kept).toHaveLength(1)
  })

  it('are let go by item, by document, or all', async () => {
    world.write('a.txt', LINES)
    world.write('b.txt', OLD)
    const keepAll = async () => {
      const preview = await world.preview(['a.txt', 'b.txt'])
      if (ids(preview).length > 0) {
        await world.aligner.keep(PROJECT, preview.previewId, ids(preview))
      }
      return world.bundle.kept.length
    }
    const all = await keepAll()
    expect(all).toBe(5)
    await world.aligner.forgetKept(PROJECT, { shared: 'hall' })
    expect(world.bundle.kept).toHaveLength(4)
    await world.aligner.forgetKept(PROJECT, { path: 'b.txt' })
    expect(world.bundle.kept).toHaveLength(3)
    await world.aligner.forgetKept(PROJECT, {})
    expect(world.bundle.kept).toEqual([])
    expect(await world.aligner.forgetKept(PROJECT, { path: '../b.txt' })).toEqual({
      status: 'invalid',
    })
  })

  it('need a preview that is known and says what the shared content says now', async () => {
    world.write('a.txt', OLD)
    const preview = await world.preview(['a.txt'])
    const { keep } = world.aligner
    expect(await keep(PROJECT, 'id-0', ids(preview))).toEqual({ status: 'invalid' })
    expect(await keep(PROJECT, preview.previewId, ['id-0'])).toEqual({ status: 'invalid' })
    world.setShared('date', '2027-03-28')
    expect(await keep(PROJECT, preview.previewId, ids(preview))).toEqual({ status: 'invalid' })
    expect(world.bundle.kept).toEqual([])
  })

  it('do not undo the alignment when the folder does not take them', async () => {
    world.write('a.txt', LINES)
    world.deps.updateBundle = async () => ({ status: 'unwritable' })
    world.start()
    const result = ok(await world.align(['a.txt'], ({ after }) => after === ' last'))
    expect(result).toMatchObject({ kept: 0, documents: [{ changed: 1 }] })
    expect(result.documents[0]!.left.old).toHaveLength(3)
  })
})
