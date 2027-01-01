import { chmodSync, linkSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { pathOnDisk, standing } from '../src/main/projects/bundle/standing'
import { PROJECT, World } from './bundle-align-world'

/** Whether a file may be written at this moment */

let world: World
beforeEach(() => {
  world = new World()
})
afterEach(() => world.dispose())

const ask = (relPath: string, needsRole = true) =>
  standing(world.deps, {
    projectId: PROJECT,
    root: world.root,
    document: world.document(relPath),
    needsRole,
  })

describe('a file that may be written', () => {
  it('is an ordinary document the person makes, also in a folder and open without changes', async () => {
    const path = world.write('sub/letter.txt', 'x')
    expect(await ask('sub/letter.txt')).toBeNull()
    world.states.set(path, 'clean')
    expect(await ask('sub/letter.txt')).toBeNull()
  })
})

describe('a file that may not', () => {
  it('is a reference document, unless something is taken back', async () => {
    world.write('a.txt', 'x')
    world.references.add('a.txt')
    expect(await ask('a.txt')).toBe('not-made')
    expect(await ask('a.txt', false)).toBeNull()
  })

  it('is a hidden or ignored one, and anything of the app', async () => {
    world.write('a.txt', 'x')
    world.write('.ieumoffice/bundle.json', '{}')
    world.hidden.add('a.txt')
    expect(await ask('a.txt')).toBe('hidden-file')
    expect(await ask('a.txt', false)).toBe('hidden-file')
    expect(await ask('.ieumoffice/bundle.json', false)).toBe('hidden-file')
    expect(await ask('.IEUMOFFICE/bundle.json', false)).not.toBeNull()
  })

  it('is outside the folder, however the path says so', async () => {
    writeFileSync(join(world.outside, 'a.txt'), 'x')
    world.write('b.txt', 'x')
    const at = (relPath: string, path: string) =>
      standing(world.deps, {
        projectId: PROJECT,
        root: world.root,
        document: { relPath, path, ext: 'txt' },
        needsRole: false,
      })
    expect(await at('../outside/a.txt', join(world.outside, 'a.txt'))).toBe('linked-file')
    expect(await at('b.txt', join(world.outside, 'a.txt'))).toBe('linked-file')
    expect(await at('a.txt', world.path('b.txt'))).toBe('linked-file')
    expect(await at('x/../b.txt', world.path('b.txt'))).toBe('linked-file')
  })

  it('is gone, or a folder', async () => {
    mkdirSync(world.path('folder.txt'))
    expect(await ask('none.txt')).toBe('gone')
    expect(await ask('no/such/none.txt')).toBe('gone')
    expect(await ask('folder.txt')).toBe('gone')
  })

  it('has a second hard link', async () => {
    writeFileSync(join(world.outside, 'a.txt'), 'x')
    linkSync(join(world.outside, 'a.txt'), world.path('a.txt'))
    expect(await ask('a.txt')).toBe('linked-file')
  })

  it('is a link, or lies behind one', async (context) => {
    writeFileSync(join(world.outside, 'a.txt'), 'x')
    mkdirSync(world.path('real'))
    world.write('real/b.txt', 'x')
    if (!world.link(world.outside, world.path('out'), 'junction')) return context.skip()
    world.link(world.path('real'), world.path('in'), 'junction')
    expect(await ask('out/a.txt')).toBe('linked-file')
    expect(await ask('in/b.txt')).toBe('linked-file')
    expect(await ask('real/b.txt')).toBeNull()
    if (world.link(join(world.outside, 'a.txt'), world.path('link.txt'), 'file')) {
      expect(await ask('link.txt')).toBe('linked-file')
    }
  })

  it('belongs to a project folder that became a link', async (context) => {
    world.write('a.txt', 'x')
    const elsewhere = join(world.base, 'moved')
    renameSync(world.root, elsewhere)
    if (!world.link(elsewhere, world.root, 'junction')) return context.skip()
    expect(await ask('a.txt')).toBe('linked-file')
  })

  it('is read-only', async () => {
    const path = world.write('a.txt', 'x')
    chmodSync(path, 0o444)
    try {
      expect(await ask('a.txt')).toBe('read-only')
    } finally {
      chmodSync(path, 0o666)
    }
  })

  it('is not on this PC; it is not opened to find out', async () => {
    const path = world.write('a.txt', 'x')
    world.cloudOnly.add(path)
    expect(await ask('a.txt')).toBe('cloud-only')
  })

  it('waits for an answer about a crash-recovery copy', async () => {
    world.leftovers.add(world.write('a.txt', 'x'))
    expect(await ask('a.txt')).toBe('recovery')
  })

  it('of a document that is open is no question, as long as there is something to save', async () => {
    const path = world.write('a.txt', 'x')
    world.leftovers.add(path)
    for (const [state, why] of [
      ['dirty', 'unsaved'],
      ['detached', 'detached'],
      ['busy', 'ai-busy'],
      ['clean', 'recovery'],
    ] as const) {
      world.states.set(path, state)
      expect(await ask('a.txt')).toBe(why)
    }
  })

  it.each([
    ['dirty', 'unsaved'],
    ['busy', 'ai-busy'],
    ['detached', 'detached'],
  ] as const)('is %s in a window', async (state, why) => {
    world.states.set(world.write('a.txt', 'x'), state)
    expect(await ask('a.txt')).toBe(why)
  })
})

describe('a document by its stored path', () => {
  it('is found under the spelling the disk has', async () => {
    const path = world.write('sub/a.txt', 'x')
    expect(await pathOnDisk(world.root, 'sub/a.txt')).toBe(path)
    expect(await pathOnDisk(world.root, 'sub/b.txt')).toBeNull()
    expect(await pathOnDisk(world.root, 'sub')).toBeNull()
    const decomposed = 'Cafe\u0301.txt'
    writeFileSync(join(world.root, decomposed), 'x')
    expect((await pathOnDisk(world.root, 'Caf\u00e9.txt'))?.normalize('NFC')).toBe(
      world.path('Caf\u00e9.txt'),
    )
  })
})
