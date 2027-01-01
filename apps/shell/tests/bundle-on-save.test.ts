/** A person changes a shared value in one document, from opening it to answering the line */
import { mkdirSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoredSharedItem } from '@genoffice/project-store/bundle-api'
import type { OpenRefusal } from '../src/main/projects/bundle/files/types'
import { OnSave, type ShownDocument } from '../src/main/projects/bundle/on-save'
import { paragraphHash } from '../src/main/projects/bundle/paragraph'
import { ServiceWorld } from './helpers/bundle-service'
import { workbook } from './helpers/bundle-reader'

const DAY: StoredSharedItem = {
  id: 'day',
  name: '날짜',
  kind: 'date',
  value: '2027-03-13',
  was: [],
}
const HALL: StoredSharedItem = {
  id: 'hall',
  name: '장소',
  kind: 'text',
  value: '시민회관 2층 대강당',
  short: '시민회관',
  was: [],
}
const BUDGET: StoredSharedItem = {
  id: 'budget',
  name: '총예산',
  kind: 'amount',
  value: 1_250_000,
  currency: 'KRW',
  was: [],
  from: { path: '예산안.xlsx', sheet: '집계', cell: 'B1', label: '합계' },
}
const PLAN = ['일시: 3월 13일(토)', '장소: 시민회관 2층 대강당', '총예산 1,250,000원'].join('\n')

/** The app around it: tabs with documents, saved by an editor */
class Tabs {
  world = new ServiceWorld()
  opened: [string, string | undefined][] = []
  changes = 0
  onSave!: OnSave
  private shown = new Map<string, ShownDocument>()
  /** What was told of the project and is still being looked at */
  private told: Promise<void>[] = []
  private front = ''

  start(): void {
    this.world.start({
      changed: (id) => {
        this.world.changed.push(id)
        if (this.onSave) this.told.push(this.onSave.projectChanged(id))
      },
      fileWritten: (path) => this.onSave?.writtenByApp(path),
      openWorkspace: (id, view) => {
        this.opened.push([id, view])
        return { status: 'ok' }
      },
    })
    const { service, reader, guide } = this.world
    this.onSave = new OnSave({
      platform: process.platform,
      service,
      reader,
      guide,
      changed: () => void this.changes++,
      log: (message, error) => void this.world.logged.push(`${message} ${String(error ?? '')}`),
    })
  }

  private tell(): void {
    this.onSave.shown(
      [...this.shown].map(([tab, one]) => ({ ...one, isInFront: tab === this.front })),
    )
  }

  /** `tab` comes to the front; with a path, with that document */
  async open(tab: string, relPath?: string, more: Partial<ShownDocument> = {}): Promise<void> {
    if (relPath !== undefined) {
      const path = this.world.path(relPath)
      this.shown.set(tab, { path, tabId: tab, isInFront: true, isLoaded: true, ...more })
    }
    this.front = tab
    this.tell()
    await this.idle()
  }

  async closeTab(tab: string): Promise<void> {
    this.shown.delete(tab)
    this.tell()
    await this.idle()
  }

  /** What is known of the open documents is as new as they are */
  async idle(): Promise<void> {
    while (this.told.length > 0) await this.told.shift()
    const documents = (this.onSave as unknown as { documents: Map<string, { running: unknown }> })
      .documents
    for (let quiet = 0; quiet < 2;) {
      await new Promise((resolve) => setTimeout(resolve, 1))
      quiet = [...documents.values()].some(({ running }) => running) ? 0 : quiet + 1
    }
  }

  save(tab: string, text: string, { auto = false, relPath = 'a.txt' } = {}): void {
    this.world.write(relPath, text)
    this.onSave.written({ path: this.world.path(relPath), tabId: tab, auto })
  }

  async saved(tab: string, text: string, more: { auto?: boolean; relPath?: string } = {}) {
    this.save(tab, text, more)
    await this.idle()
  }

  get lines() {
    return this.onSave.notices().map(({ tabId, notice }) => {
      const { values, documents, places, link } = notice
      return [tabId, values.map(({ value }) => value), documents, places, ...(link ? [link] : [])]
    })
  }

  get number(): number {
    return this.onSave.notices()[0]!.notice.number
  }

  get differs() {
    return this.world.service.state.of(this.world.id).differs
  }
}

let tabs: Tabs
beforeEach(() => {
  tabs = new Tabs()
  tabs.start()
})
afterEach(() => {
  vi.useRealTimers()
  tabs.onSave.close()
  tabs.world.dispose()
})

/** a.txt open in front, b.txt and c.txt hold the same */
async function setUp(shared: StoredSharedItem[] = [DAY, HALL], text = PLAN): Promise<void> {
  const { world } = tabs
  for (const name of ['a.txt', 'b.txt']) world.write(name, text)
  world.write('c.txt', `${text}\n3월 13일에 만나요`)
  world.write('ref.txt', text)
  await world.add()
  world.writeBundle({
    shared,
    documents: [
      ...['a.txt', 'b.txt', 'c.txt'].map((path) => ({ path, role: 'made', by: 'person' }) as const),
      { path: 'ref.txt', role: 'reference', by: 'person' },
    ],
  })
  await tabs.open('t1', 'a.txt')
}
const NEW_DAY = PLAN.replace('3월 13일(토)', '3월 21일(일)')

describe('a value changed by hand', () => {
  it('is asked about when the person saves, with what the others still hold', async () => {
    await setUp()
    await tabs.saved('t1', NEW_DAY)
    expect(tabs.onSave.notices()).toEqual([
      {
        tabId: 't1',
        notice: {
          number: 1,
          project: 'project',
          values: [{ name: '날짜', kind: 'date', value: '2027-03-21' }],
          documents: 2,
          places: 3,
        },
      },
    ])
    expect(tabs.differs).toEqual([])
    // the same signal once more, and a save without a change
    tabs.onSave.written({ path: tabs.world.path('a.txt'), tabId: 't1', auto: false })
    await tabs.idle()
    await tabs.saved('t1', `${NEW_DAY}\n끝`)
    expect(tabs.number).toBe(1)
    expect(tabs.world.logged).toEqual([])
  })

  it('may be several at once', async () => {
    await setUp()
    await tabs.saved('t1', NEW_DAY.replace('시민회관 2층 대강당', '문화센터 3층'))
    expect(tabs.lines).toEqual([['t1', ['2027-03-21', '문화센터 3층'], 2, 5]])
    expect(await tabs.onSave.answer(tabs.number, 'align')).toBe(true)
    const [day, hall] = tabs.world.bundle().shared
    expect(day).toMatchObject({ value: '2027-03-21', was: [{ value: '2027-03-13' }] })
    expect(hall).toMatchObject({ value: '문화센터 3층', was: [{ value: '시민회관 2층 대강당' }] })
    // nobody said how the new one is called for short: the places ask
    expect(hall).not.toHaveProperty('short')
  })

  it('is no question when no other made document holds the old one', async () => {
    await setUp()
    tabs.world.write('b.txt', '빈 문서')
    tabs.world.write('c.txt', '빈 문서')
    await tabs.saved('t1', NEW_DAY)
    expect(tabs.lines).toEqual([])
    expect(tabs.differs).toEqual([])
  })

  it('is no question in a reference document, or when it is another shared value', async () => {
    await setUp([DAY, { ...DAY, id: 'due', name: '마감', value: '2027-03-05' }])
    await tabs.saved('t1', PLAN.replace('3월 13일(토)', '3월 5일(금)'))
    expect(tabs.lines).toEqual([])
    await tabs.open('t2', 'ref.txt')
    await tabs.saved('t2', NEW_DAY, { relPath: 'ref.txt' })
    expect(tabs.lines).toEqual([])
  })

  it('counts no place the person left as it is', async () => {
    await setUp([{ ...DAY, value: '2027-03-21', was: [{ value: '2027-03-13' }] }])
    const { world } = tabs
    const left = { id: 'day', value: '2027-03-13', against: '2027-03-21' }
    const text = paragraphHash('일시: 3월 13일(토)')
    world.writeBundle({ ...world.bundle(), kept: [{ path: 'b.txt', ...left, text }] })
    await tabs.saved('t1', PLAN.replace('3월 13일(토)', '3월 28일(일)'))
    expect(tabs.lines).toEqual([['t1', ['2027-03-28'], 1, 2]])
  })

  it('changes once more before the answer, or back', async () => {
    await setUp()
    await tabs.saved('t1', NEW_DAY)
    await tabs.saved('t1', PLAN.replace('3월 13일(토)', '3월 22일(월)'))
    expect(tabs.lines).toEqual([['t1', ['2027-03-22'], 2, 3]])
    expect(tabs.number).toBe(2)
    await tabs.saved('t1', PLAN)
    expect(tabs.lines).toEqual([])
    expect(tabs.differs).toEqual([])
  })
})

describe('what the app saves by itself', () => {
  it('says nothing of a date typed half, and is judged once the tab is left', async () => {
    await setUp()
    await tabs.open('t2', 'b.txt')
    await tabs.open('t1')
    const seen = tabs.world.thread.seen.length
    for (const day of ['2027. 3. 2', '2027. 3. 21', '2027. 3. 21.(일)']) {
      await tabs.saved('t1', PLAN.replace('3월 13일(토)', day), { auto: true })
      expect(tabs.lines).toEqual([])
    }
    // not even read
    expect(tabs.world.thread.seen.length).toBe(seen)
    await tabs.open('t2')
    expect(tabs.lines).toEqual([['t1', ['2027-03-21'], 2, 3]])
    // the line stays with its tab, and leaving it again asks nothing more
    await tabs.open('t1')
    await tabs.open('t2')
    expect(tabs.number).toBe(1)
  })

  it('is judged by the project’s tab when its own tab is closed', async () => {
    await setUp()
    await tabs.saved('t1', NEW_DAY, { auto: true })
    await tabs.closeTab('t1')
    expect(tabs.lines).toEqual([])
    expect(tabs.differs).toEqual([
      { path: 'a.txt', id: 'day', value: '2027-03-21', text: paragraphHash('일시: 3월 21일(일)') },
    ])
  })

  it('is judged at once when the person has left already', async () => {
    await setUp()
    await tabs.open('t2', 'b.txt')
    await tabs.saved('t1', NEW_DAY, { auto: true })
    expect(tabs.lines).toEqual([['t1', ['2027-03-21'], 2, 3]])
  })

  it('reaches it after the tab is gone: the save of the closing question', async () => {
    await setUp()
    await tabs.closeTab('t1')
    await tabs.saved('gone', NEW_DAY)
    expect(tabs.differs).toMatchObject([{ id: 'day', value: '2027-03-21' }])
  })

  it('is none of the person’s when the service wrote it', async () => {
    await setUp([{ ...DAY, value: '2027-03-21', was: [{ value: '2027-03-13' }] }])
    const { world } = tabs
    expect(await world.align()).toMatchObject({ status: 'ok' })
    expect(world.read('a.txt')).toContain('3월 21일(일)')
    await tabs.idle()
    expect(tabs.lines).toEqual([])
    expect(tabs.differs).toEqual([])
    // but what is written there now is known
    await tabs.saved('t1', PLAN.replace('3월 13일(토)', '3월 28일(일)'))
    expect(tabs.lines).toEqual([['t1', ['2027-03-28'], 2, 3]])
    await tabs.onSave.answer(tabs.number, 'close')
    expect(await world.service.revert(world.id, 'b.txt', false)).toMatchObject({ status: 'ok' })
    await tabs.idle()
    expect(tabs.lines).toEqual([])
  })
})

describe('the answers', () => {
  const state = async (path = 'a.txt') =>
    (await tabs.world.snapshot()).made.find((row) => row.path === path)!.state

  it('make it the shared value and open the places', async () => {
    await setUp()
    await tabs.saved('t1', NEW_DAY)
    const { number } = tabs
    const [first, second] = [
      tabs.onSave.answer(number, 'align'),
      tabs.onSave.answer(number, 'align'),
    ]
    // gone at once, and pressed only once
    expect(tabs.lines).toEqual([])
    expect(await Promise.all([first, second])).toEqual([true, false])
    expect(tabs.world.bundle().shared[0]!.value).toBe('2027-03-21')
    expect(tabs.opened).toEqual([[tabs.world.id, 'align']])
    expect(await state('c.txt')).toEqual({ kind: 'old', count: 2 })
    expect(tabs.world.read('b.txt')).toBe(PLAN)
    expect(tabs.differs).toEqual([])
  })

  it('leave this document as it is, for this item', async () => {
    await setUp()
    await tabs.saved('t1', NEW_DAY)
    await tabs.onSave.answer(tabs.number, 'keep')
    expect(tabs.world.bundle().kept).toEqual([
      {
        path: 'a.txt',
        id: 'day',
        value: '2027-03-21',
        against: '2027-03-13',
        text: paragraphHash('일시: 3월 21일(일)'),
      },
    ])
    expect(await state()).toMatchObject({ kind: 'idle' })
    // and nothing is asked about it again
    await tabs.idle()
    await tabs.saved('t1', PLAN.replace('3월 13일(토)', '3월 22일(월)'))
    expect(tabs.lines).toEqual([])
  })

  it('close the line only: the project’s tab goes on asking', async () => {
    await setUp()
    await tabs.saved('t1', NEW_DAY)
    await tabs.onSave.answer(tabs.number, 'close')
    expect(tabs.opened).toEqual([])
    expect(await state()).toEqual({ kind: 'differs', shared: ['day'] })
    // the paragraph is edited, and it still says so
    await tabs.saved('t1', NEW_DAY.replace('일시:', '일시(예정):'))
    expect(tabs.lines).toEqual([])
    expect(await state()).toEqual({ kind: 'differs', shared: ['day'] })
    const { service, id } = tabs.world
    expect(await service.answerDiffers(id, 'a.txt', 'keep')).toEqual({ status: 'ok' })
    expect(tabs.world.bundle().kept).toMatchObject([
      { text: paragraphHash('일시(예정): 3월 21일(일)') },
    ])
    expect(await state()).toMatchObject({ kind: 'idle' })
  })

  it('stop being asked for when the document agrees again', async () => {
    await setUp()
    await tabs.saved('t1', NEW_DAY)
    await tabs.onSave.answer(tabs.number, 'close')
    await tabs.saved('t1', PLAN)
    expect(tabs.differs).toEqual([])
    expect(await state()).toMatchObject({ kind: 'idle' })
  })

  it('are left to the project’s tab when the tab closes, or the app does', async () => {
    await setUp()
    await tabs.saved('t1', NEW_DAY)
    await tabs.closeTab('t1')
    expect(tabs.lines).toEqual([])
    expect(tabs.differs).toMatchObject([{ path: 'a.txt', id: 'day' }])
    tabs.world.service.state.change(tabs.world.id, (state) => void (state.differs = []))
    await tabs.open('t2', 'b.txt')
    await tabs.saved('t2', NEW_DAY, { relPath: 'b.txt' })
    expect(tabs.lines).toHaveLength(1)
    tabs.onSave.close()
    expect(tabs.differs).toMatchObject([{ path: 'b.txt', id: 'day' }])
  })

  it('go nowhere for a line that is gone or did not offer them', async () => {
    await setUp()
    await tabs.saved('t1', NEW_DAY)
    expect(await tabs.onSave.answer(99, 'close')).toBe(false)
    expect(await tabs.onSave.answer(tabs.number, 'open')).toBe(false)
    expect(tabs.lines).toHaveLength(1)
  })

  it('that cannot be written open the project’s tab, which says why', async () => {
    await setUp()
    await tabs.saved('t1', NEW_DAY)
    tabs.world.guide.updateBundle = async () => ({ status: 'unwritable' })
    await tabs.onSave.answer(tabs.number, 'align')
    expect(tabs.opened).toEqual([[tabs.world.id, 'documents']])
    expect(tabs.differs).toMatchObject([{ id: 'day' }])
  })
})

describe('a value that belongs to a cell', () => {
  beforeEach(async () => {
    tabs.world.write('예산안.xlsx', workbook({ 집계: { A1: '합계', B1: 1_250_000 } }))
    await setUp([DAY, BUDGET])
  })

  it('names the workbook in place of the places', async () => {
    await tabs.saved('t1', PLAN.replace('1,250,000원', '1,180,000원'))
    expect(tabs.lines).toEqual([['t1', [1_180_000], 2, 2, { file: '예산안.xlsx', label: '합계' }]])
    expect(await tabs.onSave.answer(tabs.number, 'align')).toBe(false)
    await tabs.onSave.answer(tabs.number, 'open')
    expect(tabs.world.opened).toEqual([tabs.world.path('예산안.xlsx')])
    expect(tabs.differs).toMatchObject([{ id: 'budget', value: 1_180_000, currency: 'KRW' }])
    expect(tabs.world.bundle().shared[1]!.value).toBe(1_250_000)
  })

  it('is like any other once the cell says the same', async () => {
    const { world } = tabs
    world.write('예산안.xlsx', workbook({ 집계: { A1: '합계', B1: 1_180_000 } }))
    await tabs.saved('t1', PLAN.replace('1,250,000원', '1,180,000원'))
    expect(tabs.lines).toEqual([['t1', [1_180_000], 2, 2]])
  })

  it('is left to the project’s tab beside others', async () => {
    await tabs.saved('t1', NEW_DAY.replace('1,250,000원', '1,180,000원'))
    expect(tabs.lines).toMatchObject([['t1', ['2027-03-21'], 2, 5]])
    expect(tabs.differs).toMatchObject([{ id: 'budget' }])
  })
})

describe('what was known before', () => {
  it('is nothing for a document that joined after it was opened', async () => {
    await setUp()
    const { world } = tabs
    world.write('d.txt', PLAN)
    await tabs.open('t4', 'd.txt')
    world.writeBundle({
      ...world.bundle(),
      documents: [...world.bundle().documents, { path: 'd.txt', role: 'made', by: 'person' }],
    })
    await tabs.saved('t4', NEW_DAY, { relPath: 'd.txt' })
    expect(tabs.lines).toEqual([])
    // from here on it is
    await tabs.saved('t4', PLAN.replace('3월 13일(토)', '3월 13일(토)').replace('총', '새 총'), {
      relPath: 'd.txt',
    })
    await tabs.saved('t4', NEW_DAY, { relPath: 'd.txt' })
    expect(tabs.lines).toHaveLength(1)
  })

  it('is read again when values are shared while it is open', async () => {
    await setUp([HALL])
    const { world } = tabs
    await world.snapshot()
    const before = world.changed.length
    expect(
      await world.service.saveShared(world.id, { kind: 'date', name: '날짜', raw: '2027-03-13' }),
    ).toMatchObject({ status: 'ok' })
    await expect.poll(() => world.changed.length).toBeGreaterThan(before)
    await tabs.idle()
    await tabs.saved('t1', NEW_DAY)
    expect(tabs.lines).toEqual([['t1', ['2027-03-21'], 2, 3]])
  })

  it('goes on after the shared content changed in between', async () => {
    await setUp()
    const { world } = tabs
    const bundle = world.bundle()
    // on another PC, or without a word to this window
    world.writeBundle({
      ...bundle,
      shared: [{ ...DAY, value: '2027-03-20', was: [{ value: '2027-03-13' }] }],
    })
    await tabs.saved('t1', NEW_DAY)
    expect(tabs.lines).toEqual([['t1', ['2027-03-21'], 2, 3]])
    // the person took the same value over in the project's tab
    world.writeBundle({ ...bundle, shared: [{ ...DAY, value: '2027-03-21' }] })
    await tabs.onSave.projectChanged(world.id)
    await tabs.idle()
    expect(tabs.lines).toEqual([])
  })

  it('goes with a document that is renamed before the save', async () => {
    await setUp()
    const { world } = tabs
    const [from, to] = [world.path('a.txt'), world.path('새/a2.txt')]
    world.rename('a.txt', '새/a2.txt')
    tabs.onSave.moved(from, to)
    await world.service.moved(from, to)
    await tabs.open('t1', '새/a2.txt')
    await tabs.saved('t1', NEW_DAY, { relPath: '새/a2.txt' })
    expect(tabs.lines).toEqual([['t1', ['2027-03-21'], 2, 3]])
    // and the line goes with one that is renamed after it
    const next = world.path('새/a3.txt')
    world.rename('새/a2.txt', '새/a3.txt')
    tabs.onSave.moved(to, next)
    await world.service.moved(to, next)
    await tabs.open('t1', '새/a3.txt')
    await tabs.onSave.answer(tabs.number, 'close')
    expect(tabs.differs).toMatchObject([{ path: '새/a3.txt' }])
  })

  it('is not that of the document it was saved from under another name', async () => {
    await setUp()
    tabs.world.write('copy.txt', NEW_DAY)
    await tabs.open('t1', 'copy.txt')
    await tabs.saved('t1', NEW_DAY, { relPath: 'copy.txt' })
    expect(tabs.lines).toEqual([])
    expect(tabs.differs).toEqual([])
  })

  it('stays while the file is held, and is nothing once it cannot be read', async () => {
    await setUp()
    const { world } = tabs
    const { compare } = world.reader
    const refuse = (why: OpenRefusal | 'locked') => {
      world.reader.compare = async () => ({ status: 'refused', why, version: null })
    }
    refuse('locked')
    await tabs.saved('t1', NEW_DAY)
    expect(tabs.lines).toEqual([])
    world.reader.compare = compare
    await tabs.saved('t1', NEW_DAY)
    expect(tabs.lines).toHaveLength(1)
    await tabs.onSave.answer(tabs.number, 'align')
    await tabs.idle()

    refuse('password')
    await tabs.saved('t1', PLAN)
    world.reader.compare = compare
    await tabs.saved('t1', PLAN.replace('3월 13일(토)', '3월 28일(일)'))
    expect(tabs.lines).toEqual([])
  })
})

describe('projects in projects, and windows', () => {
  it('asks the innermost project the document is made in, and only that', async () => {
    await setUp()
    const { world } = tabs
    const inner = world.path('안쪽')
    mkdirSync(inner)
    for (const name of ['x.txt', 'y.txt']) world.write(`안쪽/${name}`, PLAN)
    const innerId = await world.add(inner)
    const documents = (...paths: string[]) =>
      paths.map((path) => ({ path, role: 'made', by: 'person' }) as const)
    world.writeBundle(
      { ...world.bundle(), documents: documents('b.txt', 'c.txt', '안쪽/x.txt') },
      world.root,
    )
    world.writeBundle({ shared: [DAY], documents: documents('x.txt', 'y.txt') }, inner)
    await tabs.open('t5', '안쪽/x.txt')
    await tabs.saved('t5', NEW_DAY, { relPath: '안쪽/x.txt' })
    expect(tabs.lines).toEqual([['t5', ['2027-03-21'], 1, 1]])
    await tabs.onSave.answer(tabs.number, 'align')
    expect(tabs.opened).toEqual([[innerId, 'align']])
    expect(world.bundle(inner).shared[0]!.value).toBe('2027-03-21')
    expect(world.bundle().shared[0]!.value).toBe('2027-03-13')
  })

  it('shows no line in a window of its own', async () => {
    await setUp()
    await tabs.open('w', 'b.txt', { tabId: null })
    tabs.world.write('b.txt', NEW_DAY)
    tabs.onSave.written({ path: tabs.world.path('b.txt'), tabId: null, auto: false })
    await tabs.idle()
    expect(tabs.lines).toEqual([])
    expect(tabs.differs).toMatchObject([{ path: 'b.txt', value: '2027-03-21' }])
  })

  it('knows a tab that was not loaded yet from when it is', async () => {
    await setUp()
    tabs.world.thread.seen.length = 0
    await tabs.open('t2', 'b.txt', { isLoaded: false })
    expect(tabs.world.thread.seen).toEqual([])
    await tabs.open('t2', 'b.txt')
    await tabs.saved('t2', NEW_DAY, { relPath: 'b.txt' })
    expect(tabs.lines).toHaveLength(1)
  })
})

it('remembers the paths of open documents only', async () => {
  await setUp()
  const { keys } = tabs.onSave as unknown as { keys: Map<string, string> }
  const paths = (...names: string[]) => names.map((name) => tabs.world.path(name))
  expect([...keys.keys()]).toEqual(paths('a.txt'))
  // documents that no tab shows, saved by an editor and by the app itself
  for (let n = 0; n < 5; n++) tabs.save('t1', 'x', { relPath: `other ${n}.txt` })
  tabs.onSave.writtenByApp(tabs.world.path('b.txt'))
  expect([...keys.keys()]).toEqual(paths('a.txt'))
  await tabs.open('t2', 'b.txt')
  // a tab that was not loaded has no document, and goes without a trace
  await tabs.open('t3', 'c.txt', { isLoaded: false })
  expect([...keys.keys()]).toEqual(paths('a.txt', 'b.txt', 'c.txt'))
  await tabs.closeTab('t3')
  expect([...keys.keys()]).toEqual(paths('a.txt', 'b.txt'))
  // the last save of a closed tab may still be on its way
  await tabs.closeTab('t2')
  expect([...keys.keys()]).toEqual(paths('a.txt', 'b.txt'))
})

it('compares a document that is saved again and again once more at the end', async () => {
  await setUp()
  const { thread } = tabs.world
  const compared = () => thread.seen.filter(({ kind }) => kind === 'compare').length
  const before = compared()
  let go = (): void => {}
  const gate = new Promise<void>((resolve) => (go = resolve))
  thread.before = () => gate
  for (let day = 20; day < 30; day++) {
    tabs.save('t1', PLAN.replace('3월 13일(토)', `3월 ${day}일`))
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  expect(compared() - before).toBe(1)
  go()
  await tabs.idle()
  expect(compared() - before).toBe(2)
  expect(tabs.lines).toEqual([['t1', ['2027-03-29'], 2, 3]])
})
