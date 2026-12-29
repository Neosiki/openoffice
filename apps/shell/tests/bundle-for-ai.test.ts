/** What of the shared content an AI request carries: every case in which something stays here */
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { REDACT_NS } from '@genoffice/agent-core/redact-range'
import { parseFileToText } from '@genoffice/file-parse'
import type { StoredSharedItem } from '@genoffice/project-store/bundle-api'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WorkFailed } from '../src/main/projects/bundle/worker-pool'
import type { ContextAsking } from '../src/main/projects/project-guide'
import { hangul5, para as hwpPara } from './helpers/bundle-hangul5'
import { officeFile, textPara, wordPart } from './helpers/bundle-office'
import { hangulX, workbook } from './helpers/bundle-reader'
import { ServiceWorld, TAB } from './helpers/bundle-service'

let world: ServiceWorld
beforeEach(() => {
  world = new ServiceWorld()
})
afterEach(() => world.dispose())

const DAY: StoredSharedItem = {
  id: 'day',
  name: '날짜',
  kind: 'date',
  value: '2027-03-21',
  was: [{ value: '2027-03-13' }],
}
const HALL: StoredSharedItem = {
  id: 'hall',
  name: '장소',
  kind: 'text',
  value: '문화센터 3층 회의실',
  short: '문화센터',
  was: [{ value: '시민회관 2층 대강당', short: '시민회관' }],
}
const BUDGET: StoredSharedItem = {
  id: 'budget',
  name: '총예산',
  kind: 'amount',
  value: 1_180_000,
  currency: 'KRW',
  was: [{ value: 1_250_000, currency: 'KRW' }],
}
const ALL = [DAY, HALL, BUDGET]
const WITHHELD = { items: [], withheld: true }

const MARK = '<span class="redact-span" data-redaction="" data-label="이름">홍길동</span>'
/** A document that hides a name, and says something else besides */
const hiding = (...lines: string[]) => [MARK, ...lines].join('\n\n')

/** A project of these documents, all made ones, that nobody has read yet */
async function project(
  documents: Record<string, string | Uint8Array>,
  shared: StoredSharedItem[] = ALL,
): Promise<void> {
  for (const [path, data] of Object.entries(documents)) world.write(path, data)
  world.writeBundle({
    shared,
    documents: Object.keys(documents).map((path) => ({ path, role: 'made', by: 'person' })),
  })
  await world.add()
}

/** The shared content as a request gets it, through the project guide */
async function context(asking: ContextAsking = TAB) {
  const result = await world.guide.readContext(world.id, asking)
  if (result.status !== 'ok') throw new Error(result.status)
  return result.context.shared
}
const names = async (asking?: ContextAsking) =>
  (await context(asking))?.items.map(({ name }) => name)

/** Nothing the AI gets, in the request or in the answer of the tool, holds one of these */
async function expectNoneOf(values: string[], asking?: ContextAsking): Promise<void> {
  const proposals = await Promise.all(
    ALL.map(({ name, kind }) =>
      world.service.propose(world.id, [
        {
          name,
          kind,
          raw: { date: '2030-01-02', time: '10:00', amount: '7', text: '새 곳' }[kind],
        },
      ]),
    ),
  )
  // An id holds the time it was made at, and those digits can happen to read like a year.
  const said = JSON.stringify([await context(asking), proposals], (key, value) =>
    key === 'proposalId' ? undefined : value,
  )
  for (const value of values) expect(said).not.toContain(value)
}

describe('what an AI gets', () => {
  it('is the names and the values of now, in words, and nothing of the old ones', async () => {
    await project({ 'a.txt': '2027-03-13 시민회관' })
    expect(await context()).toEqual({
      items: [
        { name: '날짜', kind: 'date', text: '2027-03-21' },
        { name: '장소', kind: 'text', text: '문화센터 3층 회의실', short: '문화센터' },
        { name: '총예산', kind: 'amount', text: '1,180,000 KRW' },
      ],
      withheld: false,
    })
    await expectNoneOf(['2027-03-13', '시민회관', '1,250,000'])
  })

  it('leaves out what the person keeps from it', async () => {
    await project({ 'a.txt': '' }, [DAY, { ...HALL, ai: false }])
    expect(await names()).toEqual(['날짜'])
    await expectNoneOf(['문화센터', '시민회관'])
    // with nothing to send there is nothing to withhold
    world.writeBundle({ shared: [{ ...HALL, ai: false }] })
    expect(await context()).toBeUndefined()
  })

  it('is nothing at all for a project used without its instructions', async () => {
    world.writeBundle({ shared: ALL })
    await world.add(world.root, 'without')
    expect(await context()).toBeUndefined()
    await expectNoneOf(['2027', '문화센터', '1,180,000'])
  })
})

describe('a value in a document that hides something', () => {
  it.each<[string, string, string]>([
    ['the current one', '3월 21일(일)', '날짜'],
    ['an old one', '2027. 3. 13.(토)에', '날짜'],
    ['one in a place to check', '작년 3월 13일', '날짜'],
    ['one that only looks like it', '3월중순(13일)', '날짜'],
    ['one that only looks like the current one', '3월하순(21일)', '날짜'],
    ['a short form', '문화센터 앞', '장소'],
    ['an old short form', '시민회관역', '장소'],
    ['in a place nobody changes', '`시민회관 2층 대강당`', '장소'],
    ['an amount in words', '일백십팔만원', '총예산'],
  ])('is left out with its name: %s', async (_what, line, name) => {
    await project({ 'a.md': '모임', 'b.md': hiding(line) })
    expect(await names()).toEqual(ALL.map((item) => item.name).filter((each) => each !== name))
    const item = ALL.find((each) => each.name === name)!
    const values = [item, ...item.was].flatMap(({ value, short }) => [value, short ?? value])
    await expectNoneOf(values.map((value) => value.toLocaleString('en-US')))
    const row = (await world.snapshot()).shared.find((each) => each.name === name)
    expect(row?.heldBack).toEqual({ path: 'b.md' })
  })

  it('is left out when its letters are written in parts', async () => {
    const apart = (text: string) => text.normalize('NFD')
    await project({ 'a.md': '모임', 'b.md': hiding(apart('시민회관 2층 대강당, 3월 13일')) }, [
      DAY,
      HALL,
      { ...BUDGET, id: 'name', kind: 'text', name: '담당', value: apart('이순신'), was: [] },
    ])
    expect(await names()).toEqual(['담당'])
    const { shared } = await world.snapshot()
    expect(shared.map(({ heldBack }) => heldBack?.path)).toEqual(['b.md', 'b.md', undefined])
    // the value itself may have come in parts
    world.write('b.md', hiding('이순신'))
    expect(await names()).toEqual(['날짜', '장소'])
    // an alignment writes no other letters than there were, so it does not find them
    world.write('b.md', apart('시민회관'))
    expect((await world.preview()).documents).toEqual([])
  })

  it('is left out when it stands inside the longer value of another item', async () => {
    const short: StoredSharedItem = {
      id: 'x',
      name: '건물',
      kind: 'text',
      value: '시민회관',
      was: [],
    }
    await project({ 'b.md': hiding('시민회관 2층 대강당') }, [HALL, short, DAY])
    expect(await names()).toEqual(['날짜'])
  })

  it('is left out in a cell it is linked to, and where the person left it', async () => {
    const book = { from: { path: '예산.xlsx', sheet: '집계', cell: 'B1', label: '합계' } }
    const cells = { A1: '합계', B1: 1_180_000, A2: '홍길동' }
    await project({ '예산.xlsx': workbook({ 집계: cells }), 'b.md': hiding('3월 13일') }, [
      DAY,
      { ...BUDGET, ...book },
    ])
    expect(await names()).toEqual(['총예산'])
    const { documents } = await world.preview()
    expect(documents.map(({ path }) => path)).toEqual(['b.md'])
    const preview = await world.preview()
    await world.service.keep(
      world.id,
      preview.previewId,
      preview.documents[0]!.places.map(({ id }) => id),
    )
    expect(world.bundle().kept).toHaveLength(1)
    expect(await names()).toEqual(['총예산'])
  })

  it('is left out for a linked cell in a workbook that hides', async () => {
    const from = { path: '명단.xlsx', sheet: '집계', cell: 'B1', label: '합계' }
    await project({ 'b.md': '모임' }, [DAY, { ...BUDGET, from }])
    world.write('명단.xlsx', workbook({ 집계: { A1: '합계', B1: 1_180_000 } }))
    await world.make('명단.xlsx')
    // the reader says that it hides; how a workbook says so is told by its own tests
    const { look } = world.reader
    world.reader.look = async (document, what) => {
      const result = await look(document, what)
      if (document.ext !== 'xlsx' || result.status !== 'ok') return result
      return { status: 'ok', look: { ...result.look, hides: true } }
    }
    expect(await names()).toEqual(['날짜'])
  })

  it('is told by the memo of a Hangul document and the mark of a Word one', async () => {
    const memo = '[민감정보 가리기] 이름'
    const hidden = `<w:p><w:r><w:rPr><go:redact xmlns:go="${REDACT_NS}" w:label="이름"/></w:rPr><w:t>홍길동</w:t></w:r></w:p>`
    const body = hidden + textPara('시민회관')
    await project({
      'a.hwpx': hangulX(['3월 13일'], memo),
      'b.docx': officeFile({ 'word/document.xml': wordPart('document', body) }),
      'c.hwp': hangul5([hwpPara('총예산 118만원')]),
    })
    expect(await names()).toEqual(['총예산'])
  })

  it('is left out for a document of a project folder inside this one', async () => {
    await project({ '안쪽/b.md': hiding('3월 13일'), 'a.md': '모임' })
    const inner = await world.add(world.path('안쪽'))
    expect(inner).not.toBe(world.id)
    expect(await names()).toEqual(['장소', '총예산'])
  })

  it('is left out for a made document that `ignore` keeps from the AI', async () => {
    await project({ 'b.md': hiding('3월 13일'), 'a.md': '모임' })
    await world.guide.addIgnore(world.id, 'b.md')
    expect((await world.snapshot()).made.map(({ path }) => path)).toEqual(['a.md'])
    expect(await names()).toEqual(['장소', '총예산'])
  })

  it('is left out after the document was renamed outside the app', async () => {
    await project({ 'b.md': hiding('3월 13일'), 'a.md': '모임' })
    expect(await names()).toEqual(['장소', '총예산'])
    world.rename('b.md', '다른 이름.md')
    expect(await names()).toEqual(['장소', '총예산'])
  })

  it('goes out when only a reference document hides it', async () => {
    await project({ 'a.md': '모임', 'b.md': hiding('3월 13일') })
    await world.service.setRoles(world.id, [{ path: 'b.md', role: 'reference' }])
    expect(await names()).toEqual(['날짜', '장소', '총예산'])
  })

  it('is judged by the shared content of now, whoever changed it', async () => {
    await project({ 'b.md': hiding('3월 28일') })
    expect(await names()).toEqual(['날짜', '장소', '총예산'])
    // the value changed, and the document that hides still holds the old one
    const input = { id: 'day', kind: 'date', name: '날짜', raw: '2027-03-28' } as const
    await world.service.saveShared(world.id, input)
    expect(await names()).toEqual(['장소', '총예산'])
    await world.service.saveShared(world.id, { ...input, raw: '2027-04-04' })
    expect(await names()).toEqual(['장소', '총예산'])
    // written outside the app
    world.writeBundle({
      ...world.bundle(),
      shared: [{ ...DAY, value: '2028-01-01', was: [{ value: '2027-03-28' }] }, HALL],
    })
    expect(await names()).toEqual(['장소'])
    await expectNoneOf(['2028-01-01', '2027-03-28'])
  })
})

describe('no shared content goes out at all', () => {
  const docs = (more: Partial<ContextAsking> = {}): ContextAsking => ({
    kind: 'docs',
    docPath: null,
    hiding: false,
    ...more,
  })

  it('while the window that asks hides something, or cannot say', async () => {
    await project({ 'a.md': '모임' })
    const path = world.path('a.md')
    // marked and not saved yet, never saved at all, and outside the folder
    for (const docPath of [path, null, join(world.base, '밖.docx')]) {
      expect(await context(docs({ docPath, hiding: true }))).toEqual(WITHHELD)
      expect(await context(docs({ docPath, hiding: null }))).toEqual(WITHHELD)
    }
    expect(await context(docs())).toMatchObject({ withheld: false })
    await expectNoneOf(['2027', '문화센터', '1,180,000'], docs({ hiding: true }))
  })

  it('when the file of that window has a mark its editor did not tell', async () => {
    await project({ 'a.md': '모임' })
    const outside = join(world.base, '밖.md')
    const asking = docs({ kind: 'markdown', docPath: outside })
    writeFileSync(outside, '모임')
    expect(await context(asking)).toMatchObject({ withheld: false })
    writeFileSync(outside, hiding('다른 말'))
    expect(await context(asking)).toEqual(WITHHELD)
    // a mark that nobody can make out, and a file that cannot be read
    writeFileSync(outside, '<span class="redact-span" data-redaction="" data-label="이름">홍')
    expect(await context(asking)).toEqual(WITHHELD)
    rmSync(outside)
    expect(await context(asking)).toEqual(WITHHELD)
    // a kind of file that has no such marks is not opened for them
    const seen = world.thread.seen.length
    const pdf = docs({ kind: 'pdf', docPath: join(world.base, '밖.pdf') })
    expect(await context(pdf)).toMatchObject({ withheld: false })
    expect(world.thread.seen.length).toBe(seen)
  })

  it('while another made document has unsaved changes, or nobody can say', async () => {
    await project({ 'a.md': '모임', 'b.md': '모임' })
    const [a, b] = [world.path('a.md'), world.path('b.md')]
    world.unsaved = [b]
    expect(await context()).toEqual(WITHHELD)
    expect(await context(docs({ kind: 'markdown', docPath: a }))).toEqual(WITHHELD)
    // its own unsaved changes the asking window knows
    expect(await context(docs({ kind: 'markdown', docPath: b }))).toMatchObject({ withheld: false })
    world.unsaved = 'unknown'
    expect(await context()).toEqual(WITHHELD)
    world.unsaved = [world.path('c.md')]
    expect(await context()).toMatchObject({ withheld: false })
    await expectNoneOf(['2027-03-13'])
  })

  it('while a made document was not read as it is now', async () => {
    await project({ 'a.md': '모임', 'b.md': '모임' })
    const path = world.path('b.md')
    world.cloudOnly.add(path)
    expect(await context()).toEqual(WITHHELD)
    world.cloudOnly.clear()
    world.time += 60_000
    const { look } = world.reader
    for (const why of ['locked', 'too-large', 'distribution', 'signed'] as const) {
      world.reader.look = async (document, what) =>
        document.path === path ? { status: 'refused', why, version: null } : look(document, what)
      expect([why, await context()]).toEqual([why, WITHHELD])
    }
    for (const why of ['password', 'damaged', 'unsupported'] as const) {
      world.reader.look = async (document, what) =>
        document.path === path ? { status: 'refused', why, version: null } : look(document, what)
      expect([why, (await context())?.withheld]).toEqual([why, false])
    }
  })

  it('while no worker got through a made document, and it is tried again', async () => {
    await project({ 'a.md': '모임', 'b.md': hiding('3월 13일') })
    for (const why of ['crashed', 'late', 'failed', 'memory'] as const) {
      world.thread.before = (work) => {
        if ('document' in work && work.document.relPath === 'b.md') throw new WorkFailed(why)
      }
      world.write('b.md', hiding('3월 13일', why))
      expect([why, await context()]).toEqual([why, WITHHELD])
      if (why === 'memory') continue
      world.thread.before = null
      expect([why, await names()]).toEqual([why, ['장소', '총예산']])
    }
  })

  it('while a made document has a mark that only this reader is too strict for', async () => {
    const hidden = `<w:p><w:r><w:rPr><go:redact xmlns:go="${REDACT_NS}" w:label="이름"/></w:rPr><w:t>문화센터 3층 회의실</w:t></w:r></w:p>`
    const file = (body: string) => {
      const bytes = Buffer.from(
        officeFile({ 'word/document.xml': wordPart('document', textPara('안내') + body) }),
      )
      // another checksum in both headers of the part
      const name = 'word/document.xml'
      for (let at = 0; (at = bytes.indexOf(name, at)) >= 0; at += name.length) {
        if (at >= 30 && bytes.readUInt32LE(at - 30) === 0x04034b50) bytes.writeUInt32LE(1, at - 16)
        if (at >= 46 && bytes.readUInt32LE(at - 46) === 0x02014b50) bytes.writeUInt32LE(1, at - 30)
      }
      return bytes
    }
    await project({ 'a.md': '모임', 'b.docx': file(hidden) })
    const [row] = (await world.snapshot()).made.filter(({ path }) => path === 'b.docx')
    expect(row!.state).toEqual({ kind: 'blocked', why: 'damaged' })
    expect(await parseFileToText(world.path('b.docx'))).toMatchObject({ ok: true })
    expect(await context()).toEqual(WITHHELD)
    // one that hides nothing keeps nothing back
    world.write('b.docx', file(''))
    expect(await names()).toEqual(['날짜', '장소', '총예산'])
  })

  it('when the reading takes longer than three seconds, and the next request has it', async () => {
    await project({ 'a.md': '모임', 'b.md': hiding('3월 13일') })
    let go = (): void => {}
    const gate = new Promise<void>((resolve) => (go = resolve))
    world.thread.before = () => gate
    const started = Date.now()
    expect(await context()).toEqual(WITHHELD)
    const took = Date.now() - started
    expect(took).toBeGreaterThanOrEqual(2_900)
    expect(took).toBeLessThan(4_500)
    go()
    world.thread.before = null
    expect(await names()).toEqual(['장소', '총예산'])
  })

  it('when a mark is saved while the request is decided', async () => {
    await project({ 'a.md': '모임', 'b.md': '3월 13일' })
    world.deps.areSaved = async () => true
    let asked = 0
    world.start({
      areSaved: async () => {
        // marked and saved after the documents were read
        if (++asked === 2) world.write('b.md', hiding('3월 13일'))
        return true
      },
    })
    expect(await context()).toEqual(WITHHELD)
    expect(await names()).toEqual(['장소', '총예산'])
  })

  it('when anything goes wrong', async () => {
    await project({ 'a.md': '모임' })
    world.start({
      areSaved: async () => {
        throw new Error('no windows')
      },
    })
    expect(await context()).toEqual(WITHHELD)
    world.start()
    world.reader.look = async () => {
      throw new Error('no reader')
    }
    expect(await context()).toEqual(WITHHELD)
    await expectNoneOf(['2027', '문화센터', '1,180,000'])
  })
})

describe('what a document hides', () => {
  it('is remembered for its version after the app ended', async () => {
    await project({ 'a.md': '모임', 'b.md': hiding('3월 13일') })
    expect(await names()).toEqual(['장소', '총예산'])
    world.start()
    world.thread.seen.length = 0
    expect(await names()).toEqual(['장소', '총예산'])
    // only the one that hides is looked through again, for the shared content of now
    const read = world.thread.seen.flatMap((work) =>
      'document' in work ? [work.document.relPath] : [],
    )
    expect(new Set(read)).toEqual(new Set(['b.md']))
    world.write('a.md', hiding('문화센터'))
    expect(await names()).toEqual(['총예산'])
  })
})
