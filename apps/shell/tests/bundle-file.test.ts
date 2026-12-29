import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BUNDLE_LIMITS,
  SHARED_LIMITS,
  type HeldValue,
  type StoredBundle,
  type StoredSharedItem,
} from '@genoffice/project-store/bundle-api'
import {
  bundlePath,
  parseBundle,
  readBundle,
  withNewValue,
  withOldValue,
} from '../src/main/projects/bundle/file'
import { ProjectGuide } from '../src/main/projects/project-guide'

/** `.ieumoffice/bundle.json`: shared content, document roles and what the person left as it is */

const DATE = {
  id: 'k3v9',
  name: '날짜',
  kind: 'date',
  value: '2027-03-21',
  was: [{ value: '2027-03-13' }],
}
const PLACE = {
  id: 'p1ace',
  name: '장소',
  kind: 'text',
  value: '문화센터 3층 회의실',
  short: '문화센터',
  was: [{ value: '시민회관 2층 대강당', short: '시민회관' }],
}
const BUDGET = {
  id: 'budget',
  name: '총예산',
  kind: 'amount',
  value: 1180000,
  currency: 'KRW',
  was: [{ value: 1250000, currency: 'KRW' }],
  from: { path: '예산안.xlsx', sheet: '집계', cell: 'B6', label: '합계' },
  ai: false,
}
const FULL = {
  version: 1,
  shared: [
    DATE,
    { id: 'start', name: '시작', kind: 'time', value: '13:30', was: [] },
    PLACE,
    BUDGET,
  ],
  documents: [
    { path: '참가 안내문.docx', role: 'made', by: 'person', madeFrom: ['운영 계획서.hwp'] },
    { path: '자료/작년 결과.hwp', role: 'reference', by: 'app' },
  ],
  kept: [
    {
      path: '참가 안내문.docx',
      id: 'k3v9',
      value: '2027-03-13',
      against: '2027-03-21',
      text: '9f2c0011aabbccdd',
    },
  ],
  dismissed: ['date:2027-02-10'],
}

const parse = (value: unknown) => parseBundle(JSON.stringify(value))
/** `count` shared texts with ids and values of their own */
const texts = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `t${i}`,
    name: `n${i}`,
    kind: 'text',
    value: `v${i}`,
    was: [],
  }))

describe('reading the file', () => {
  it('reads everything the format has', () => {
    expect(parse(FULL)).toMatchObject({ bundle: FULL, newer: false, broken: false })
  })

  it('is empty without a file, and a blank one is no broken one', () => {
    const empty = { version: 1, shared: [], documents: [], kept: [], dismissed: [] }
    expect(parseBundle(null)).toMatchObject({ bundle: empty, newer: false, broken: false })
    expect(parseBundle(' \n')).toMatchObject({ bundle: empty, broken: false })
    expect(parse({})).toMatchObject({ bundle: empty, broken: false })
  })

  it('leaves out entries with a value it does not know', () => {
    const { bundle } = parse({
      ...FULL,
      shared: [
        { ...DATE, kind: 'duration' },
        { ...DATE, value: '2027-02-30' },
        { ...DATE, value: 20270321 },
        { ...DATE, was: [{ value: 'last year' }] },
        { ...DATE, id: '../x' },
        { ...DATE, id: undefined },
        { ...DATE, name: 'two\nlines' },
        { ...DATE, name: 'n'.repeat(SHARED_LIMITS.nameChars + 1) },
        { ...DATE, ai: 'no' },
        { ...DATE, id: 'late', kind: 'time', value: '24:00', was: [] },
        { ...BUDGET, value: 0 },
        { ...BUDGET, value: 12.5 },
        { ...BUDGET, currency: 'won' },
        { ...BUDGET, currency: ['KRW'] },
        { ...BUDGET, from: 'B6' },
        { ...PLACE, value: 'x'.repeat(SHARED_LIMITS.textChars + 1) },
        { ...PLACE, short: 'x' },
        'not an object',
        DATE,
        { ...DATE, value: '2027-04-01' },
      ],
      documents: [
        { path: 'a.docx', role: 'draft', by: 'person' },
        { path: 'a.docx', role: 'made', by: 'someone' },
        { path: 'b.docx', role: 'made', by: 'app' },
      ],
      kept: [{ ...FULL.kept[0], text: 'xyz' }, { ...FULL.kept[0], value: null }, FULL.kept[0]],
      dismissed: [5, 'date:2027-02-10'],
    })
    expect(bundle.shared).toEqual([DATE])
    expect(bundle.documents.map((doc) => doc.path)).toEqual(['b.docx'])
    expect(bundle.kept).toEqual(FULL.kept)
    expect(bundle.dismissed).toEqual(FULL.dismissed)
  })

  it('drops every path that does not stay in the folder', () => {
    const paths = [
      '../secret.docx',
      'a/../../secret.docx',
      '/etc/passwd',
      '//server/share/a.docx',
      'C:/Users/me/a.docx',
      'C:a.docx',
      'a\\b.docx',
      './a.docx',
      'a//b.docx',
      'a.docx:stream',
      'a.docx ',
      '',
    ]
    const { bundle } = parse({
      documents: [
        ...paths.map((path) => ({ path, role: 'made', by: 'person' })),
        { path: 'sub/ok.docx', role: 'made', by: 'person', madeFrom: [...paths, 'plan.hwp', 7] },
      ],
      kept: paths.map((path) => ({ ...FULL.kept[0], path })),
      shared: [{ ...BUDGET, from: { ...BUDGET.from, path: '../예산안.xlsx' } }],
    })
    expect(bundle.documents).toEqual([
      { path: 'sub/ok.docx', role: 'made', by: 'person', madeFrom: ['plan.hwp'] },
    ])
    expect(bundle.kept).toEqual([])
    // the amount stays, its link does not
    expect(bundle.shared).toHaveLength(1)
    expect(bundle.shared[0]!.from).toBeUndefined()
    expect(paths.map(bundlePath)).toEqual(paths.map(() => null))
    expect(bundlePath('자료/작년 결과.hwp'.normalize('NFD'))).toBe('자료/작년 결과.hwp')
  })

  it('says won for an amount without a currency', () => {
    const { bundle } = parse({
      shared: [{ ...BUDGET, currency: undefined, was: [{ value: 5 }] }],
    })
    expect(bundle.shared[0]).toMatchObject({
      currency: 'KRW',
      was: [{ value: 5, currency: 'KRW' }],
    })
  })

  it('keeps ten old values and never the current one', () => {
    const was = Array.from({ length: 12 }, (_, i) => ({ value: `2026-01-${10 + i}` }))
    const { bundle } = parse({ shared: [{ ...DATE, was: [{ value: DATE.value }, ...was] }] })
    expect(bundle.shared[0]!.was).toEqual(was.slice(0, SHARED_LIMITS.oldValues))
  })

  it('stops at the limits', () => {
    const { bundle } = parse({
      shared: texts(SHARED_LIMITS.items + 5),
      documents: Array.from({ length: BUNDLE_LIMITS.documents + 5 }, (_, i) => ({
        path: `${i}.docx`,
        role: 'made',
        by: 'person',
      })),
      dismissed: Array.from({ length: BUNDLE_LIMITS.dismissed + 5 }, (_, i) => `date:${i}`),
    })
    expect(bundle.shared).toHaveLength(SHARED_LIMITS.items)
    expect(bundle.documents).toHaveLength(BUNDLE_LIMITS.documents)
    expect(bundle.dismissed).toHaveLength(BUNDLE_LIMITS.dismissed)
  })

  it('reads a newer file as far as it can, and nothing from a broken one', () => {
    const newer = parse({ ...FULL, version: 2, documents: { byPath: {} } })
    expect(newer).toMatchObject({ newer: true, broken: false })
    expect(newer.bundle.shared).toHaveLength(4)
    expect(newer.bundle.documents).toEqual([])
    for (const text of [
      '{"version": 1, "shared": [',
      '[]',
      '"text"',
      'null',
      JSON.stringify({ ...FULL, version: 'one' }),
      JSON.stringify({ ...FULL, shared: { k3v9: DATE } }),
    ]) {
      expect(parseBundle(text), text).toMatchObject({ broken: true, newer: false })
      expect(parseBundle(text).bundle.shared, text).toEqual([])
    }
  })

  it('reads a file with a byte order mark', () => {
    expect(parseBundle(`\ufeff${JSON.stringify(FULL)}`).bundle.shared).toHaveLength(4)
  })
})

describe('the file in a project folder', () => {
  let base: string
  let root: string
  let guide: ProjectGuide
  let id: string

  const path = (name = 'bundle.json') => join(root, '.ieumoffice', name)
  const put = (value: unknown) => {
    mkdirSync(join(root, '.ieumoffice'), { recursive: true })
    writeFileSync(path(), typeof value === 'string' ? value : JSON.stringify(value))
  }
  const onDisk = () => JSON.parse(readFileSync(path(), 'utf8')) as Record<string, never>
  const add =
    (item: object) =>
    (bundle: StoredBundle): StoredBundle => ({
      ...bundle,
      shared: [...bundle.shared, item as StoredSharedItem],
    })

  beforeEach(async () => {
    base = realpathSync.native(mkdtempSync(join(tmpdir(), 'bundle-file-')))
    root = join(base, 'workshop')
    mkdirSync(root)
    mkdirSync(join(base, 'data'))
    guide = new ProjectGuide({
      settingsPath: join(base, 'data', 'app-settings.json'),
      homeDir: join(base, 'home'),
      userData: join(base, 'data'),
      defaultParentDir: () => base,
      env: {},
    })
    const added = await guide.addFolder(root, async () => 'use')
    if (added.status !== 'added') throw new Error('not added')
    id = added.project.id
  })

  afterEach(() => {
    rmSync(base, { recursive: true, force: true })
  })

  it('is made by the first change, not by looking', async () => {
    expect((await guide.readBundle(id))?.bundle.shared).toEqual([])
    expect(await guide.updateBundle(id, () => null)).toMatchObject({ status: 'ok' })
    expect(existsSync(join(root, '.ieumoffice'))).toBe(false)
    const done = await guide.updateBundle(id, add(DATE))
    expect(done).toEqual({
      status: 'ok',
      bundle: { version: 1, shared: [DATE], documents: [], kept: [], dismissed: [] },
    })
    expect(onDisk()).toEqual({ version: 1, shared: [DATE], documents: [], kept: [], dismissed: [] })
    // the folder now carries who it is, as with every first write
    expect(existsSync(path('project.json'))).toBe(true)
    expect((await readBundle(root)).bundle.shared).toEqual([DATE])
  })

  it('keeps keys and entries it does not know, each where it was', async () => {
    const strange = { id: 'dur', name: '기간', kind: 'duration', value: 'P3D' }
    const draft = { path: 'draft.docx', role: 'draft', by: 'person' }
    put({
      $schema: 'later',
      version: 1,
      shared: [{ ...DATE, color: 'red', was: [{ value: '2027-03-13', seen: 3 }] }, strange, PLACE],
      documents: [draft, { path: 'a.docx', role: 'made', by: 'app', note: 'x' }],
      dismissed: [{ key: 'new shape' }],
      views: { open: ['a'] },
    })
    await guide.updateBundle(id, (bundle) => ({
      ...bundle,
      shared: [
        ...bundle.shared.map((item) => ({ ...item, name: `${item.name}!` })),
        BUDGET as never,
      ],
      documents: bundle.documents.map((doc) => ({ ...doc, path: 'b.docx' })),
    }))
    expect(onDisk()).toEqual({
      $schema: 'later',
      version: 1,
      shared: [
        { ...DATE, name: '날짜!', color: 'red', was: [{ value: '2027-03-13', seen: 3 }] },
        strange,
        { ...PLACE, name: '장소!' },
        BUDGET,
      ],
      documents: [draft, { path: 'b.docx', role: 'made', by: 'app', note: 'x' }],
      kept: [],
      dismissed: [{ key: 'new shape' }],
      views: { open: ['a'] },
    })
  })

  it('drops a path that leads out of the folder with the next write', async () => {
    put({ documents: [{ path: '../out.docx', role: 'made', by: 'person' }] })
    await guide.updateBundle(id, add(DATE))
    expect(onDisk().documents).toEqual([])
  })

  it('loses neither of two changes made together', async () => {
    const all = texts(12)
    const results = await Promise.all(all.map((item) => guide.updateBundle(id, add(item))))
    expect(results.every((result) => result.status === 'ok')).toBe(true)
    expect(onDisk().shared).toEqual(all)
  })

  it('builds on what the file holds right before the write', async () => {
    put(FULL)
    await guide.readBundle(id)
    put({ ...FULL, shared: [PLACE] })
    await guide.updateBundle(id, add(DATE))
    expect(onDisk().shared).toEqual([PLACE, DATE])
  })

  it('keeps a file it cannot read under another name when it first writes', async () => {
    const broken = Buffer.from([0x7b, 0xff, 0xfe, 0x22, 0x0a])
    mkdirSync(join(root, '.ieumoffice'))
    writeFileSync(path(), broken)
    expect(await guide.readBundle(id)).toMatchObject({ broken: true, bundle: { shared: [] } })
    await guide.updateBundle(id, () => null)
    expect(readFileSync(path()).equals(broken)).toBe(true)
    expect(await guide.updateBundle(id, add(DATE))).toMatchObject({ status: 'ok' })
    expect(readFileSync(path('bundle.json.broken')).equals(broken)).toBe(true)
    expect(onDisk().shared).toEqual([DATE])
  })

  it('does not read a file over the size it takes, and keeps that one too', async () => {
    const huge = JSON.stringify({ ...FULL, padding: 'x'.repeat(BUNDLE_LIMITS.fileBytes) })
    put(huge)
    expect(await guide.readBundle(id)).toMatchObject({ broken: true, bundle: { shared: [] } })
    expect(await guide.updateBundle(id, add(DATE))).toMatchObject({ status: 'ok' })
    expect(readFileSync(path('bundle.json.broken'), 'utf8')).toBe(huge)
    expect(onDisk().shared).toEqual([DATE])
  })

  it('takes a file with a second name for none, when reading and when writing', async () => {
    mkdirSync(join(root, '.ieumoffice'))
    const elsewhere = join(base, 'elsewhere.json')
    writeFileSync(elsewhere, JSON.stringify(FULL))
    try {
      linkSync(elsewhere, path())
    } catch {
      return
    }
    expect((await guide.readBundle(id))?.bundle.shared).toEqual([])
    await guide.updateBundle(id, add(DATE))
    expect(onDisk().shared).toEqual([DATE])
    expect(JSON.parse(readFileSync(elsewhere, 'utf8'))).toEqual(FULL)
  })

  it('shows a newer app’s file and never writes it', async () => {
    const text = JSON.stringify({ ...FULL, version: 2 })
    put(text)
    expect(await guide.readBundle(id)).toMatchObject({ newer: true })
    expect((await guide.readBundle(id))?.bundle.shared).toHaveLength(4)
    const change = vi.fn(add(DATE))
    expect(await guide.updateBundle(id, change)).toEqual({ status: 'newer' })
    expect(change).not.toHaveBeenCalled()
    expect(readFileSync(path(), 'utf8')).toBe(text)
    expect(readdirSync(join(root, '.ieumoffice'))).toEqual(['bundle.json'])
  })

  it('refuses one entry too many, and a file too large to be read again', async () => {
    put({ shared: texts(SHARED_LIMITS.items) })
    expect(await guide.updateBundle(id, add(DATE))).toEqual({ status: 'full' })
    expect(onDisk().shared).toHaveLength(SHARED_LIMITS.items)
    // taking one off a full list goes through
    expect(
      await guide.updateBundle(id, (bundle) => ({ ...bundle, shared: bundle.shared.slice(1) })),
    ).toMatchObject({ status: 'ok' })
    const long = 'x'.repeat(600)
    const documents = Array.from({ length: BUNDLE_LIMITS.documents }, (_, i) => ({
      path: `${long}${i}.docx`,
      role: 'made' as const,
      by: 'app' as const,
    }))
    expect(await guide.updateBundle(id, (bundle) => ({ ...bundle, documents }))).toEqual({
      status: 'full',
    })
    expect(guide.isUnwritable(id)).toBe(false)
  })

  it('does not write what it would not read back', async () => {
    const outside = { path: '../out.docx', role: 'made', by: 'app' } as const
    expect(await guide.updateBundle(id, (bundle) => ({ ...bundle, documents: [outside] }))).toEqual(
      { status: 'invalid' },
    )
    expect(await guide.updateBundle(id, add({ ...DATE, value: 'soon' }))).toEqual({
      status: 'invalid',
    })
    expect(existsSync(path())).toBe(false)
  })

  it('says when the project is not listed, or its folder is gone or cannot be written', async () => {
    expect(await guide.readBundle('other')).toBeNull()
    expect(await guide.updateBundle('other', add(DATE))).toEqual({ status: 'missing' })
    writeFileSync(join(root, '.ieumoffice'), 'a file in the way')
    expect(await guide.updateBundle(id, add(DATE))).toEqual({ status: 'unwritable' })
    expect(guide.isUnwritable(id)).toBe(true)
    rmSync(root, { recursive: true })
    expect(await guide.readBundle(id)).toBeNull()
    expect(await guide.updateBundle(id, add(DATE))).toEqual({ status: 'missing' })
  })

  it('hands a mistake of the caller back and does not blame the folder', async () => {
    const mistake = () => {
      throw new Error('a mistake')
    }
    await expect(guide.updateBundle(id, mistake)).rejects.toThrow('a mistake')
    expect(guide.isUnwritable(id)).toBe(false)
    expect(await guide.updateBundle(id, add(DATE))).toMatchObject({ status: 'ok' })
  })
})

describe('old values', () => {
  const FOUND = { found: true, unread: false }
  const NOWHERE = { found: false, unread: false }
  const item = (over: Partial<StoredSharedItem>): StoredSharedItem => ({
    id: 'a',
    name: 'A',
    kind: 'date',
    value: '2027-03-13',
    was: [],
    ...over,
  })
  const day = (value: string): HeldValue => ({ value })

  it('puts the value before the change in front', () => {
    const b = withNewValue(item({}), day('2027-03-21'), FOUND)
    expect(b).toEqual(item({ value: '2027-03-21', was: [day('2027-03-13')] }))
    const c = withNewValue(b, day('2027-03-28'), FOUND)
    expect(c.value).toBe('2027-03-28')
    expect(c.was).toEqual([day('2027-03-21'), day('2027-03-13')])
  })

  it('takes a value that comes back off the old ones', () => {
    const b = withNewValue(item({}), day('2027-03-21'), FOUND)
    const a = withNewValue(b, day('2027-03-13'), FOUND)
    expect(a).toEqual(item({ was: [day('2027-03-21')] }))
    expect(withNewValue(a, day('2027-03-13'), FOUND)).toEqual(a)
  })

  it('forgets a value no document ever held, unless a document could not be read', () => {
    const typo = withNewValue(item({}), day('2072-03-21'), FOUND)
    const fixed = day('2027-03-21')
    expect(withNewValue(typo, fixed, NOWHERE).was).toEqual([day('2027-03-13')])
    expect(withNewValue(typo, fixed, { found: false, unread: true }).was).toEqual([
      day('2072-03-21'),
      day('2027-03-13'),
    ])
  })

  it('keeps the ten newest', () => {
    let now = item({ value: '2027-01-01' })
    for (let i = 2; i <= 14; i++) {
      now = withNewValue(now, day(`2027-01-${String(i).padStart(2, '0')}`), FOUND)
    }
    expect(now.was).toHaveLength(SHARED_LIMITS.oldValues)
    expect(now.was[0]).toEqual(day('2027-01-13'))
    expect(now.was.at(-1)).toEqual(day('2027-01-04'))
  })

  it('lets every old amount keep its own currency', () => {
    const won = item({ kind: 'amount', value: 1000, currency: 'KRW' })
    const dollars = withNewValue(won, { value: 1000, currency: 'USD' }, FOUND)
    expect(dollars).toMatchObject({ value: 1000, currency: 'USD' })
    expect(dollars.was).toEqual([{ value: 1000, currency: 'KRW' }])
    expect(withNewValue(dollars, { value: 1000, currency: 'KRW' }, FOUND).was).toEqual([
      { value: 1000, currency: 'USD' },
    ])
  })

  it('keeps an old short form with its text, and the short form that changed', () => {
    const hall = item({ kind: 'text', value: '시민회관 2층 대강당', short: '시민회관' })
    const center = withNewValue(hall, { value: '문화센터 3층 회의실' }, FOUND)
    expect(center).not.toHaveProperty('short')
    expect(center.was).toEqual([{ value: '시민회관 2층 대강당', short: '시민회관' }])
    const renamed = withNewValue(hall, { value: '시민회관 2층 대강당', short: '대강당' }, FOUND)
    expect(renamed.was).toEqual([{ value: '시민회관 2층 대강당', short: '시민회관' }])
    // the same text again, its short form not said: nothing old about it
    expect(withNewValue(center, { value: '시민회관 2층 대강당' }, FOUND).was).toEqual([
      { value: '문화센터 3층 회의실' },
    ])
    expect(withNewValue(hall, { value: '문화센터', short: '' }, FOUND)).not.toHaveProperty('short')
  })

  it('leaves the rest of the item as it is', () => {
    const from = { path: '예산안.xlsx', sheet: '집계', cell: 'B6', label: '합계' }
    const before = { ...item({ kind: 'amount', value: 5, currency: 'KRW', from, ai: false }), x: 1 }
    expect(withNewValue(before, { value: 6, currency: 'KRW' }, FOUND)).toEqual({
      ...before,
      value: 6,
      was: [{ value: 5, currency: 'KRW' }],
    })
  })

  it('takes what the person says the documents hold now as the newest old value', () => {
    const now = item({ value: '2027-03-21', was: [day('2027-03-01')] })
    expect(withOldValue(now, day('2027-03-13')).was).toEqual([day('2027-03-13'), day('2027-03-01')])
    expect(withOldValue(now, day('2027-03-01')).was).toEqual([day('2027-03-01')])
    expect(withOldValue(now, day('2027-03-21'))).toEqual(now)
  })
})
