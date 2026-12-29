/** Which documents are made ones: what the person decides, what the app adds, and renames */
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ServiceWorld } from './helpers/bundle-service'

let world: ServiceWorld
beforeEach(() => {
  world = new ServiceWorld()
})
afterEach(() => world.dispose())

const rolesNow = () =>
  Object.fromEntries(world.bundle().documents.map(({ path, role, by }) => [path, `${role} ${by}`]))
const row = async (path: string) => {
  const { made, reference } = await world.snapshot()
  return [...made, ...reference].find((each) => each.path === path)
}

describe('the list to pick from', () => {
  it('ticks what the app made, and what is recent and was edited this month', async () => {
    world.write('만든 것.docx', '', 90)
    world.write('최근.md', '', 3)
    world.write('오래된 최근.md', '', 40)
    world.write('그냥.md', '', 1)
    world.write('그림.pdf', '', 0)
    world.sources.set(world.path('만든 것.docx'), [join(world.base, '밖.md')])
    world.recent = ['최근.md', '오래된 최근.md', '그림.pdf'].map((path) => world.path(path))
    await world.add()
    const list = async () =>
      (await world.service.pickable(world.id)).map(({ path, picked }) => [path, picked])
    // only what the app can keep in line, the newest first
    expect(await list()).toEqual([
      ['그냥.md', false],
      ['최근.md', true],
      ['오래된 최근.md', false],
      ['만든 것.docx', true],
    ])
    await world.make('그냥.md')
    // once the person picked, only their picks are ticked
    expect(await list()).toEqual([
      ['그냥.md', true],
      ['최근.md', false],
      ['오래된 최근.md', false],
      ['만든 것.docx', false],
    ])
  })

  it('has no documents that are hidden, ignored or not there', async () => {
    world.write('.숨김/a.md', '')
    world.write('b.md', '')
    await world.add()
    await world.guide.addIgnore(world.id, 'b.md')
    expect(await world.service.pickable(world.id)).toEqual([])
    const made = (path: string) =>
      world.service.setRoles(world.id, [{ path, role: 'made' as const }])
    for (const path of ['.숨김/a.md', 'b.md', 'c.md']) {
      expect([path, await made(path)]).toEqual([path, { status: 'invalid' }])
    }
  })
})

describe('a document that is edited here and saved', () => {
  beforeEach(async () => {
    for (const path of ['a.md', 'b.md', 'c.md', 'd.csv']) world.write(path, '')
    await world.add()
  })
  const save = (path: string) => world.service.documentSaved(world.path(path))

  it('changes nothing in a folder whose documents nobody picked yet', async () => {
    await save('a.md')
    expect((await world.snapshot()).firstTime).toBe(true)
    expect(() => world.bundle()).toThrow()
  })

  it('becomes a made one, and that is told once', async () => {
    await world.make('a.md')
    await save('b.md')
    await save('d.csv')
    expect(rolesNow()).toEqual({ 'a.md': 'made person', 'b.md': 'made app' })
    expect(await row('b.md')).toMatchObject({ movedByApp: true })
    world.start()
    expect(await row('b.md')).toMatchObject({ movedByApp: true })
    expect(world.service.seenMove(world.id, 'b.md')).toEqual({ status: 'ok' })
    expect(await row('b.md')).toMatchObject({ movedByApp: false })
    expect(await row('a.md')).toMatchObject({ movedByApp: false })
  })

  it('stays a reference document when the person said so', async () => {
    await world.make('a.md')
    await world.service.setRoles(world.id, [{ path: 'b.md', role: 'reference' }])
    await save('b.md')
    await world.service.documentMade(world.path('b.md'), [world.path('a.md')])
    expect(rolesNow()['b.md']).toBe('reference person')
    // moved by the app and put back by the person
    await save('c.md')
    await world.service.setRoles(world.id, [{ path: 'c.md', role: 'reference' }])
    expect(await row('c.md')).toMatchObject({ movedByApp: false })
    await save('c.md')
    expect(rolesNow()['c.md']).toBe('reference person')
  })

  it('belongs to the innermost project that uses its documents', async () => {
    await world.make('a.md')
    world.write('안/x.md', '')
    world.write('안/y.md', '')
    world.write('안/z.md', '')
    const inner = world.path('안')
    const id = await world.add(inner)
    await save('안/x.md')
    expect(rolesNow()['안/x.md']).toBe('made app')
    await world.service.setRoles(id, [{ path: 'y.md', role: 'made' }])
    await save('안/z.md')
    expect(rolesNow()).not.toHaveProperty('안/z.md')
    expect(world.bundle(inner).documents.map(({ path }) => path)).toEqual(['y.md', 'z.md'])
  })
})

describe('what a document was made from', () => {
  it('goes into the folder when all of it lies there, without a word about a move', async () => {
    for (const path of ['계획.hwp', '자료/생각.md', '안내.md', '표.md']) world.write(path, '')
    const outside = join(world.base, '밖.md')
    writeFileSync(outside, '')
    await world.add()
    await world.make('계획.hwp')
    const made = async (path: string, ...sources: string[]) => {
      world.sources.set(world.path(path), sources)
      await world.service.documentSaved(world.path(path))
      await world.service.documentMade(world.path(path), sources)
    }
    await made('안내.md', world.path('자료/생각.md'), world.path('계획.hwp'))
    await made('표.md', world.path('계획.hwp'), outside)
    expect(world.bundle().documents.slice(1)).toEqual([
      { path: '안내.md', role: 'made', by: 'app', madeFrom: ['자료/생각.md', '계획.hwp'] },
      { path: '표.md', role: 'made', by: 'app' },
    ])
    expect(await row('안내.md')).toMatchObject({
      movedByApp: false,
      madeFrom: ['생각.md', '계획.hwp'],
    })
    // this PC knows more than the folder says
    expect(await row('표.md')).toMatchObject({ madeFrom: ['계획.hwp', '밖.md'] })
    // another PC knows what the folder says
    world.sources.clear()
    expect(await row('안내.md')).toMatchObject({ madeFrom: ['생각.md', '계획.hwp'] })
    expect(await row('표.md')).toMatchObject({ madeFrom: [] })
  })
})

describe('a document with another name', () => {
  beforeEach(async () => {
    world.write('자료/a.md', '2027-03-13\n2027-03-13 둘째')
    world.write('b.md', '2027-03-13')
    world.write('c.md', '2027-03-13')
    await world.add()
    await world.make('자료/a.md', 'b.md')
    world.writeBundle({
      ...world.bundle(),
      shared: [
        { id: 'day', name: '', kind: 'date', value: '2027-03-21', was: [{ value: '2027-03-13' }] },
      ],
      documents: world
        .bundle()
        .documents.map((entry) =>
          entry.path === 'b.md' ? { ...entry, madeFrom: ['자료/a.md'] } : entry,
        ),
    })
    // one place of a.md stays, the others are aligned
    const { documents, previewId } = await world.preview()
    const [first, ...others] = documents.flatMap(({ places }) => places.map(({ id }) => id))
    await world.service.apply(world.id, previewId, others)
    expect(first).toBeDefined()
    await world.snapshot()
  })
  const stands = async (path: string) => {
    expect(await row(path)).toMatchObject({ changed: 1, state: { kind: 'changed' } })
    expect((await row('b.md'))!.madeFrom).toEqual([path.split('/').at(-1)])
    const changes = await world.service.changes(world.id, path)
    expect(changes).toMatchObject({ exists: true, runs: [{ places: [{ was: '2027-03-13' }] }] })
    expect(await world.service.revert(world.id, path, false)).toEqual({ status: 'ok' })
    expect(world.read(path)).toBe('2027-03-13\n2027-03-13 둘째')
  }

  it('keeps everything when the app renamed its folder', async () => {
    world.rename('자료', '새 자료')
    await world.service.moved(world.path('자료'), world.path('새 자료'))
    expect(world.bundle().documents[0]!.path).toBe('새 자료/a.md')
    expect(world.bundle().kept[0]!.path).toBe('새 자료/a.md')
    await stands('새 자료/a.md')
  })

  it('takes the place of another one it replaced', async () => {
    world.rename('자료/a.md', 'c.md')
    await world.service.setRoles(world.id, [{ path: 'c.md', role: 'reference' }])
    await world.service.moved(world.path('자료/a.md'), world.path('c.md'))
    expect(rolesNow()).toEqual({ 'c.md': 'made person', 'b.md': 'made person' })
    await stands('c.md')
  })

  it('is found again by what it holds when it was renamed outside the app', async () => {
    world.rename('자료/a.md', '이름을 바꾼 것.md')
    await stands('이름을 바꾼 것.md')
    expect(rolesNow()).toHaveProperty('이름을 바꾼 것.md', 'made person')
  })

  it('is lost when two files hold the same, or none does', async () => {
    const text = world.read('자료/a.md')
    rmSync(world.path('자료/a.md'))
    world.write('x.md', text)
    world.write('y.md', text)
    expect(await row('자료/a.md')).toMatchObject({ state: { kind: 'blocked', why: 'gone' } })
    rmSync(world.path('x.md'))
    // edited since: nobody can say that it is the same document
    world.write('y.md', text.replace('둘', '첫'))
    expect(await row('자료/a.md')).toMatchObject({ state: { kind: 'blocked', why: 'gone' } })
    expect(await row('y.md')).toMatchObject({ changed: 0 })
    expect(rolesNow()).not.toHaveProperty('y.md')
  })
})

describe('a document that has a password now', () => {
  it('has no copies any more once it was saved, with its tab closed', async () => {
    world.write('a.md', '2027-03-13')
    await world.add()
    await world.make('a.md')
    const save = { kind: 'date', name: '', raw: '2027-03-13' } as const
    const saved = await world.service.saveShared(world.id, save)
    if (saved.status !== 'ok') throw new Error(saved.status)
    await world.service.saveShared(world.id, { ...save, id: saved.id, raw: '2027-03-21' })
    await world.align()
    expect(await world.service.aligner.unconfirmed(world.id)).toEqual({ 'a.md': 1 })
    world.start()
    const { look } = world.reader
    world.reader.look = async (document, what) => {
      const answer = await look(document, what)
      const version = answer.status === 'ok' ? answer.look.version : answer.version
      return { status: 'refused', why: 'password', version }
    }
    await world.service.documentSaved(world.path('a.md'))
    expect(await world.service.aligner.unconfirmed(world.id)).toEqual({})
  })
})

describe('a document the person asked the AI for', () => {
  it('is a made one at once, and lets no other document join by itself', async () => {
    world.write('자료.md', 'x')
    await world.add()
    const plan = world.write('계획.md', 'x')
    await world.service.documentMade(plan, [world.path('자료.md')], true)
    expect(world.bundle().documents).toEqual([
      { path: '계획.md', role: 'made', by: 'app', madeFrom: ['자료.md'] },
    ])
    await world.service.documentSaved(world.path('자료.md'))
    await world.service.documentMade(world.write('다른.md', ''), [])
    expect(rolesNow()).toEqual({ '계획.md': 'made app' })
    await world.make('자료.md')
    await world.service.documentSaved(world.path('다른.md'))
    expect(rolesNow()).toHaveProperty(['다른.md'], 'made app')
  })

  it('takes the place of what stood for an earlier document of that name', async () => {
    world.write('계획.md', 'x')
    await world.add()
    const role = { path: '계획.md', role: 'reference' } as const
    await world.service.setRoles(world.id, [role])
    rmSync(world.path('계획.md'))
    await world.service.documentMade(world.write('계획.md', 'new'), [], true)
    expect(rolesNow()).toEqual({ '계획.md': 'made app' })
  })
})
