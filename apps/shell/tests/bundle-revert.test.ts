import {
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { withDocumentWriteLock } from '@genoffice/electron-utils/atomic-write'
import { PROJECT, World } from './bundle-align-world'

/** Confirming changed places, and giving back the exact bytes of before */

const OLD = '\uFEFFOn 2027-03-13 at Town Hall\r\nthe end \n\n'
const DATED = OLD.replace('13', '21')
const BOTH = DATED.replace('Town Hall', 'Culture Center')

const DAY = 86_400_000

let world: World
let path: string
beforeEach(() => {
  world = new World()
  path = world.write('a.txt', OLD)
})
afterEach(() => world.dispose())

const alignDate = () => world.align(['a.txt'], ({ sharedId }) => sharedId === 'date')
const alignHall = () => world.align(['a.txt'], ({ sharedId }) => sharedId === 'hall')
const revert = (force = false) => world.aligner.revert(PROJECT, 'a.txt', { force })
const undo = (force = false) => world.aligner.undoRevert(PROJECT, 'a.txt', { force })
const changes = () => world.aligner.changes(PROJECT, 'a.txt')
const bytes = () => readFileSync(path)
const failed = (code: string) => Object.assign(new Error(code), { code })
const OK = { status: 'ok' }
const ASK = { status: 'ask', reason: 'changed-since' }

describe('the changed places of a document', () => {
  it('are told run by run, newest first, with their names of that time', async () => {
    expect(await changes()).toBeNull()
    await alignDate()
    world.time += DAY
    await alignHall()
    world.bundle.shared = []
    expect(await changes()).toEqual({
      path: 'a.txt',
      exists: true,
      open: false,
      runs: [
        {
          id: expect.any(String),
          at: '2027-03-02T09:00:00.000Z',
          shared: [{ id: 'hall', name: 'Place' }],
          places: [
            {
              where: { area: 'body' },
              before: '\uFEFFOn 2027-03-21 at ',
              was: 'Town Hall',
              now: 'Culture Center',
              after: '\r',
            },
          ],
        },
        expect.objectContaining({
          at: '2027-03-01T09:00:00.000Z',
          shared: [{ id: 'date', name: 'Date' }],
        }),
      ],
    })
    expect(await world.aligner.unconfirmed(PROJECT)).toEqual({ 'a.txt': 2 })
  })

  it('say whether taking them back opens the document again', async () => {
    await alignDate()
    world.states.set(path, 'clean')
    expect(await changes()).toMatchObject({ exists: true, open: true })
    unlinkSync(path)
    expect(await changes()).toMatchObject({ exists: false, open: false })
  })

  it('go with every copy when they are confirmed', async () => {
    world.write('b.txt', OLD)
    await world.align(['b.txt'])
    const others = world.copies()
    await alignDate()
    await revert()
    await alignHall()
    expect(await world.aligner.confirm(PROJECT, 'a.txt')).toEqual(OK)
    expect(await changes()).toBeNull()
    expect(world.copies()).toEqual(others)
    expect(bytes().toString()).toBe(OLD.replace('Town Hall', 'Culture Center'))
    expect(await revert(true)).toEqual({ status: 'nothing' })
    // nothing to confirm is confirmed, and a path that is none is not looked for
    expect(await world.aligner.confirm(PROJECT, 'a.txt')).toEqual(OK)
    expect(await world.aligner.confirm(PROJECT, '../a.txt')).toEqual({ status: 'invalid' })
  })
})

describe('taking back', () => {
  it('gives the bytes of before, one run after the other', async () => {
    await alignDate()
    await alignHall()
    expect(bytes()).toEqual(Buffer.from(BOTH))
    expect(await revert()).toEqual(OK)
    expect(bytes()).toEqual(Buffer.from(DATED))
    expect((await changes())!.runs).toMatchObject([{ shared: [{ id: 'date' }] }])
    expect(await revert()).toEqual(OK)
    expect(bytes()).toEqual(Buffer.from(OLD))
    expect(await revert()).toEqual({ status: 'nothing' })
    expect(world.bundle.shared[0]!.value).toBe('2027-03-21')
  })

  it('works after the app was started anew, and for a document that is a reference now', async () => {
    await alignDate()
    world.references.add('a.txt')
    world.start()
    expect(await revert()).toEqual(OK)
    expect(bytes()).toEqual(Buffer.from(OLD))
  })

  it('asks when the document was edited since; the edits come back byte for byte', async () => {
    await alignDate()
    await alignHall()
    world.time += 2 * DAY
    const edited = Buffer.from([...Buffer.from(`${BOTH}Two days of work.\r\n`), 0xff, 0x00, 0xfe])
    writeFileSync(path, edited)
    expect(await revert()).toEqual(ASK)
    expect(bytes()).toEqual(edited)
    expect(await revert(true)).toEqual(OK)
    expect(bytes()).toEqual(Buffer.from(DATED))
    expect(await changes()).toMatchObject({ runs: [{ shared: [{ id: 'date' }] }], undo: {} })

    world.start()
    expect(await undo()).toEqual(OK)
    expect(bytes()).toEqual(edited)
    // the record came back with the file, and can be used again
    expect((await changes())!.runs).toHaveLength(2)
    expect(await changes()).not.toHaveProperty('undo')
    expect(await revert(true)).toEqual(OK)
    expect(bytes()).toEqual(Buffer.from(DATED))
  })

  it('is undone only after asking when the document was edited since', async () => {
    await alignDate()
    await revert()
    writeFileSync(path, `${OLD}later`)
    expect(await undo()).toEqual(ASK)
    expect(bytes().toString()).toBe(`${OLD}later`)
    expect(await undo(true)).toEqual(OK)
    expect(bytes()).toEqual(Buffer.from(DATED))
    expect(await undo()).toEqual({ status: 'nothing' })
  })

  it('cannot be undone once the document was aligned or taken back again', async () => {
    await alignDate()
    await alignHall()
    await revert()
    await revert()
    expect(await undo()).toEqual(OK)
    expect(bytes()).toEqual(Buffer.from(DATED))
    expect(await undo()).toEqual({ status: 'nothing' })

    await revert()
    await alignHall()
    expect(await undo()).toEqual({ status: 'nothing' })
    // one run, its record and its copy
    expect(world.copies()).toHaveLength(2)
  })

  it('opens the document anew and tells the lists, and says when a tab could not', async () => {
    world.states.set(path, 'clean')
    await alignDate()
    world.reopened.length = 0
    world.noted.length = 0
    world.onReopen = () => {
      expect(bytes()).toEqual(Buffer.from(OLD))
      return 'stuck'
    }
    expect(await revert()).toEqual({ status: 'ok', reopen: 'stuck' })
    expect([world.reopened, world.noted]).toEqual([[path], [path]])
  })
})

describe('a document that cannot be taken back now', () => {
  it.each([
    ['unsaved', () => world.states.set(path, 'dirty')],
    ['ai-busy', () => world.states.set(path, 'busy')],
    ['detached', () => world.states.set(path, 'detached')],
    ['recovery', () => world.leftovers.add(path)],
    ['hidden-file', () => world.hidden.add('a.txt')],
    ['cloud-only', () => world.cloudOnly.add(path)],
    ['linked-file', () => linkSync(path, join(world.outside, 'a.txt'))],
  ] as [string, () => void][])('is %s, before or at the last moment', async (why, turn) => {
    await alignDate()
    const before = world.copies()
    world.beforeReplace = (at) => {
      if (at === path) turn()
    }
    expect(await revert(true)).toEqual({ status: 'refused', why })
    expect(world.copies()).toEqual(before)
    world.beforeReplace = null
    expect(await revert(true)).toEqual({ status: 'refused', why })
    expect(bytes()).toEqual(Buffer.from(DATED))
    expect((await changes())!.runs).toHaveLength(1)
    expect(world.copies()).toEqual(before)
  })

  it('is one that is saved in the last moment', async () => {
    await alignDate()
    world.beforeReplace = (at) => {
      if (at === path) writeFileSync(path, 'saved just now')
    }
    expect(await revert()).toEqual({ status: 'refused', why: 'changed-since' })
    expect(bytes().toString()).toBe('saved just now')
    expect(await changes()).not.toHaveProperty('undo')
  })

  it('keeps everything when the present file cannot be copied, or the copy is not whole', async () => {
    await alignDate()
    const before = world.copies()
    world.onWrite = (at) => {
      if (at.startsWith(world.copiesDir())) throw failed('ENOSPC')
    }
    expect(await revert()).toEqual({ status: 'refused', why: 'no-copy' })
    expect(world.copies()).toEqual(before)
    world.onWrite = null
    writeFileSync(
      join(
        world.copiesDir(),
        before.find((name) => name.endsWith('.copy'))!,
      ),
      'half',
    )
    expect(await revert()).toEqual({ status: 'refused', why: 'no-copy' })
    expect(bytes()).toEqual(Buffer.from(DATED))
  })

  it('keeps everything when the file cannot be written', async () => {
    await alignDate()
    const before = world.copies()
    world.onWrite = (at) => {
      if (at === path) throw failed('ENOSPC')
    }
    expect(await revert()).toEqual({ status: 'refused', why: 'write-failed' })
    expect([bytes(), world.copies()]).toEqual([Buffer.from(DATED), before])
    world.onWrite = null
    await revert()
    const taken = world.copies()
    world.onWrite = (at) => {
      if (at === path) throw failed('EBUSY')
    }
    expect(await undo()).toEqual({ status: 'refused', why: 'locked' })
    expect([bytes(), world.copies()]).toEqual([Buffer.from(OLD), taken])
    world.onWrite = null
    expect(await undo()).toEqual(OK)
    expect(bytes()).toEqual(Buffer.from(DATED))
  })

  it('has a waiting save that wins', async () => {
    await alignDate()
    world.states.set(path, 'clean')
    let save: Promise<void> | null = null
    const saveMeanwhile = (text: string) => {
      save = null
      world.beforeReplace = (at) => {
        if (at !== path) return
        save ??= withDocumentWriteLock(path, async () => writeFileSync(path, text))
      }
    }
    saveMeanwhile(`${DATED}typed`)
    expect(await revert()).toEqual({ status: 'refused', why: 'changed-since' })
    expect(bytes().toString()).toBe(`${DATED}typed`)
    expect(await changes()).toMatchObject({ runs: [{}] })
    expect(await changes()).not.toHaveProperty('undo')

    world.beforeReplace = null
    expect(await revert(true)).toEqual(OK)
    saveMeanwhile(`${OLD}typed`)
    expect(await undo()).toEqual({ status: 'refused', why: 'changed-since' })
    expect(await changes()).toMatchObject({ runs: [], undo: {} })
    world.beforeReplace = null
    expect(await undo(true)).toEqual(OK)
    expect(bytes().toString()).toBe(`${DATED}typed`)
  })
})

describe('the app ends while it takes back', () => {
  /** What is on disk when the app ends at its write of the document, and a new start on it */
  const dieAt = async (after: boolean, act: () => Promise<unknown>) => {
    const { writeFile } = world.deps
    const saved = join(world.base, 'saved')
    world.deps.writeFile = async (at, data, last) => {
      if (at !== path) return writeFile(at, data, last)
      if (after) await writeFile(at, data, last)
      cpSync(world.dataDir, join(saved, 'data'), { recursive: true })
      cpSync(path, join(saved, 'a.txt'))
      throw new Error('the end')
    }
    world.start()
    await act()
    rmSync(world.dataDir, { recursive: true })
    cpSync(join(saved, 'data'), world.dataDir, { recursive: true })
    cpSync(join(saved, 'a.txt'), path)
    rmSync(saved, { recursive: true })
    world.deps.writeFile = writeFile
    world.start()
  }

  it('before the file was replaced: the run is there as it was', async () => {
    await alignDate()
    const before = world.copies()
    await dieAt(false, revert)
    expect(await changes()).toMatchObject({ runs: [{}] })
    expect(await changes()).not.toHaveProperty('undo')
    expect(world.copies()).toEqual(before)
    expect(await revert()).toEqual(OK)
    expect(bytes()).toEqual(Buffer.from(OLD))
  })

  it('after it was replaced: it is taken back, and that can be undone', async () => {
    await alignDate()
    await dieAt(true, revert)
    expect(await changes()).toMatchObject({ runs: [], undo: {} })
    expect(await undo()).toEqual(OK)
    expect(bytes()).toEqual(Buffer.from(DATED))
  })

  it('while that is undone, before and after the file was replaced', async () => {
    await alignDate()
    await revert()
    await dieAt(false, undo)
    expect(await changes()).toMatchObject({ runs: [], undo: {} })
    await dieAt(true, undo)
    expect(await changes()).toMatchObject({ runs: [{}] })
    expect(await changes()).not.toHaveProperty('undo')
    expect(await revert()).toEqual(OK)
    expect(bytes()).toEqual(Buffer.from(OLD))
  })
})

describe('a document with a password now', () => {
  it('leaves no readable copy when it is taken back', async () => {
    await alignDate()
    writeFileSync(path, 'PASSWORD and noise')
    expect(await revert(true)).toEqual({ status: 'refused', why: 'password' })
    expect(world.copies()).toEqual([])
    expect(bytes().toString()).toBe('PASSWORD and noise')
    expect(await changes()).toBeNull()
  })

  it('leaves none in any project that holds it when a caller finds out', async () => {
    const inner = world.path('inner')
    mkdirSync(inner)
    world.projects.push({ id: 'inner', root: inner })
    const document = world.write('inner/c.txt', OLD)
    await world.align(['inner/c.txt'])
    const look = await world.reader.look(world.document('inner/c.txt'), {
      shared: world.bundle.shared.map((item) => ({
        ...item,
        value: item.was[0]!.value,
        was: [item],
      })),
      kept: [],
      linked: [],
    })
    if (look.status !== 'ok') throw new Error('unreadable')
    const preview = world.aligner.preview('inner', {
      sources: [
        {
          document: { relPath: 'c.txt', path: document, ext: 'txt' },
          look: look.look,
          open: false,
        },
      ],
      shared: world.bundle.shared,
      references: 0,
    })
    const ids = preview.documents[0]!.places.map(({ id }) => id)
    await world.aligner.apply('inner', preview.previewId, ids)
    expect(readFileSync(document, 'utf8')).toBe(OLD)
    expect(await world.aligner.unconfirmed('inner')).toEqual({ 'c.txt': 2 })

    await world.aligner.forgetProtected(document)
    expect(await world.aligner.unconfirmed('inner')).toEqual({})
    expect(await world.aligner.unconfirmed(PROJECT)).toEqual({})
    expect(world.copies()).toEqual([])
  })
})

describe('a document that is not where it was', () => {
  it('keeps its copy under the old name when it was renamed outside the app', async () => {
    await alignDate()
    renameSync(path, world.path('renamed.txt'))
    expect(await changes()).toMatchObject({ path: 'a.txt', exists: false, runs: [{}] })
    expect(await revert()).toEqual({ status: 'refused', why: 'gone' })
    expect(existsSync(path)).toBe(false)

    const target = join(world.outside, 'saved.txt')
    world.exportTo = target
    expect(await world.aligner.exportCopy(PROJECT, 'a.txt')).toEqual(OK)
    expect(readFileSync(target)).toEqual(Buffer.from(OLD))
  })

  it('is not saved over a document that is open, nor where the disk refuses', async () => {
    await alignDate()
    const open = world.write('open.txt', 'x')
    world.states.set(open, 'clean')
    world.exportTo = open
    const unwritable = { status: 'unwritable' }
    expect(await world.aligner.exportCopy(PROJECT, 'a.txt')).toEqual(unwritable)
    expect(world.read('open.txt')).toBe('x')
    world.exportTo = join(world.outside, 'none', 'a.txt')
    expect(await world.aligner.exportCopy(PROJECT, 'a.txt')).toEqual(unwritable)
    world.exportTo = null
    expect(await world.aligner.exportCopy(PROJECT, 'a.txt')).toEqual(OK)
    expect(await world.aligner.exportCopy(PROJECT, 'b.txt')).toEqual({ status: 'missing' })
  })

  it('takes its records along when the app renames it, or a folder above it', async () => {
    const deep = world.write('old/deep.txt', OLD)
    await world.align(['a.txt', 'old/deep.txt'])
    const renamed = world.path('z.txt')
    renameSync(path, renamed)
    await world.aligner.moved(path, renamed)
    renameSync(world.path('old'), world.path('new'))
    await world.aligner.moved(world.path('old'), world.path('new'))
    world.start()
    expect(await world.aligner.revert(PROJECT, 'z.txt', { force: false })).toEqual(OK)
    expect(await world.aligner.revert(PROJECT, 'new/deep.txt', { force: false })).toEqual(OK)
    expect(world.read('z.txt')).toBe(OLD)
    expect(world.read('new/deep.txt')).toBe(OLD)
    expect(existsSync(deep)).toBe(false)
  })
})

describe('links', () => {
  it('that appear between showing and writing are never written through', async (context) => {
    mkdirSync(world.path('real'))
    world.write('real/b.txt', OLD)
    world.write('sub/b.txt', OLD)
    const preview = await world.preview(['sub/b.txt'])
    const ids = preview.documents[0]!.places.map(({ id }) => id)
    rmSync(world.path('sub'), { recursive: true })
    if (!world.link(world.path('real'), world.path('sub'), 'junction')) return context.skip()
    expect(await world.aligner.apply(PROJECT, preview.previewId, ids)).toMatchObject({
      documents: [{ refused: 'linked-file' }],
    })
    expect(world.read('real/b.txt')).toBe(OLD)
  })

  it('that appear while the new bytes are ready are not either', async (context) => {
    writeFileSync(join(world.outside, 'b.txt'), OLD)
    world.write('sub/b.txt', OLD)
    let isLinked = true
    world.beforeReplace = (at) => {
      if (at !== world.path('sub/b.txt') || world.projects.length === 0) return
      renameSync(world.path('sub'), world.path('aside'))
      isLinked = world.link(world.outside, world.path('sub'), 'junction')
    }
    const result = await world.align(['sub/b.txt'])
    if (!isLinked) return context.skip()
    expect(result).toMatchObject({ documents: [{ refused: 'linked-file' }] })
    expect(readFileSync(join(world.outside, 'b.txt'), 'utf8')).toBe(OLD)
    expect(world.read('aside/b.txt')).toBe(OLD)
    unlinkSync(join(world.outside, 'b.txt'))
  })

  it('and a second name of the file keep it from being aligned', async () => {
    linkSync(path, join(world.outside, 'other.txt'))
    expect(await alignDate()).toMatchObject({ documents: [{ refused: 'linked-file' }] })
    expect(bytes()).toEqual(Buffer.from(OLD))
  })
})
