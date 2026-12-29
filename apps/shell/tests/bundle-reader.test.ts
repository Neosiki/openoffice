/** Documents on disk, read and rewritten through the reader: what it answers, and from where */
import { mkdirSync, mkdtempSync, rmSync, truncateSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { REDACT_NS } from '@genoffice/agent-core/redact-range'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_BODY_CHARS } from '../src/main/file-index/extract'
import { editDocument, readDocument } from '../src/main/projects/bundle/files'
import type { BundleDocument, LookResult } from '../src/main/projects/bundle/types'
import { WorkFailed } from '../src/main/projects/bundle/worker-pool'
import { box, control, fixture, hangul5, list, para as hwpPara } from './helpers/bundle-hangul5'
import { packZip } from './helpers/bundle-files'
import { officeFile, para, run, textPara, wordPart, XML } from './helpers/bundle-office'
import {
  BUDGET,
  DAY,
  HALL,
  hangulX,
  lookFor,
  readerWithoutThreads,
  SameThread,
  workbook,
} from './helpers/bundle-reader'

/** Counts how often a file is opened, and fails instead when told to */
const files = vi.hoisted(() => ({ opened: [] as string[], fail: null as string | null }))
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  const open: typeof actual.open = async (path, ...rest) => {
    files.opened.push(String(path))
    if (files.fail) throw Object.assign(new Error(files.fail), { code: files.fail })
    return actual.open(path, ...rest)
  }
  return { ...actual, open, default: { ...actual, open } }
})

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bundle-reader-'))
  files.opened = []
  files.fail = null
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function save(relPath: string, data: string | Uint8Array): BundleDocument {
  const path = join(dir, relPath)
  writeFileSync(path, data)
  return { relPath, path, ext: relPath.split('.').pop()!.toLowerCase() }
}
const lookOf = (result: LookResult) => {
  if (result.status !== 'ok') throw new Error(result.why)
  return result.look
}

const WHAT = lookFor([DAY])
const word = (
  body: string,
  more: Record<string, string> = {},
  rels: [string, string, string][] = [],
) =>
  officeFile(
    { 'word/document.xml': wordPart('document', body), ...more },
    { 'word/document.xml': rels },
  )

describe('a look', () => {
  it('is about one version of the file', async () => {
    const reader = readerWithoutThreads()
    const document = save('a.txt', '2027-03-13')
    utimesSync(document.path, 1_800_000_000, 1_800_000_000)
    expect(lookOf(await reader.look(document, WHAT))).toMatchObject({
      version: { mtimeMs: 1_800_000_000_000, size: 10 },
      hash: await reader.hashOf(document.path),
      tracked: false,
      hides: false,
      places: [{ was: '2027-03-13' }],
    })
  })

  it('answers from memory until the file or the question changes', async () => {
    const thread = new SameThread()
    const reader = readerWithoutThreads({}, thread)
    const document = save('a.txt', '2027-03-13 시민회관')
    const [one, two] = await Promise.all([reader.look(document, WHAT), reader.look(document, WHAT)])
    expect(one).toBe(two)
    expect(await reader.look(document, structuredClone(WHAT))).toBe(one)
    expect([thread.seen.length, files.opened.length]).toEqual([1, 1])

    // another question: the text is known, so the file is opened for its version alone
    expect(lookOf(await reader.look(document, lookFor([DAY, HALL]))).places).toHaveLength(2)
    expect((await reader.values(document)).status).toBe('ok')
    expect(thread.seen.length).toBe(3)

    writeFileSync(document.path, '2027-03-13 2027-03-13')
    expect(lookOf(await reader.look(document, WHAT)).places).toHaveLength(2)
    expect(thread.seen.length).toBe(4)
  })

  it('shows change tracking', async () => {
    const reader = readerWithoutThreads()
    const inserted = `<w:p><w:ins w:id="1" w:author="a">${run('2027-03-13')}</w:ins></w:p>`
    expect(lookOf(await reader.look(save('a.docx', word(inserted)), WHAT)).tracked).toBe(true)
  })
})

describe('what a document hides', () => {
  const hides = async (relPath: string, data: string | Uint8Array) =>
    lookOf(await readerWithoutThreads().look(save(relPath, data), WHAT)).hides
  const memo = '[민감정보 가리기] 이름'
  const memoEdit = (text: string) => {
    const read = readDocument('hwp', fixture('memo-source.hwp'))
    const unit = 'units' in read && read.units.find(({ where }) => where.area === 'comment')
    if (!unit) throw new Error('no memo')
    return { unitId: unit.id, start: 0, end: unit.text.length, text }
  }

  it('is told by the memos of a Hangul file', async () => {
    expect(await hides('a.hwpx', hangulX(['첫 문단'], memo))).toBe(true)
    expect(await hides('b.hwpx', hangulX(['첫 문단'], '확인해 주세요'))).toBe(false)
    expect(await hides('c.hwpx', hangulX([memo]))).toBe(false)
    const noted = (text: string) =>
      hangul5([hwpPara(['첫 ', control(15, 'tcmt', Buffer.alloc(4), list([hwpPara(text)]))])])
    expect(await hides('a.hwp', noted(memo))).toBe(true)
    expect(await hides('b.hwp', noted('확인해 주세요'))).toBe(false)
    expect(await hides('c.hwp', hangul5([hwpPara([box([hwpPara(memo)])])]))).toBe(false)
    expect(await hides('memo.hwp', fixture('memo.hwp'))).toBe(false)
    // a memo as Hangul itself writes it, renamed to a mark
    const real = editDocument('hwp', fixture('memo-source.hwp'), [memoEdit(memo)], [])
    expect(await hides('real.hwp', real)).toBe(true)
  })

  it('is told by the marks of the other formats', async () => {
    const hidden = `<w:p><w:r><w:rPr><go:redact xmlns:go="${REDACT_NS}" w:label="이름"/></w:rPr><w:t>홍길동</w:t></w:r></w:p>`
    expect(await hides('a.docx', word(hidden))).toBe(true)
    expect(await hides('b.docx', word(textPara('홍길동')))).toBe(false)
    const span = '<span class="redact-span" data-redaction="" data-label="이름">홍길동</span>'
    expect(await hides('a.md', `가 ${span} 나`)).toBe(true)
    // a mark that cannot be read may hide anything
    expect(
      await hides('b.md', '가 <span class="redact-span" data-redaction="" data-label="이름">홍'),
    ).toBe(true)
    expect(await hides('c.md', '가나다')).toBe(false)
    expect(await hides('a.json', span)).toBe(true)
    expect(await hides('a.xlsx', workbook({ 집계: { A1: '이름' } }))).toBe(false)
  })
})

describe('a format the app does not change', () => {
  it('has places that are only shown', async () => {
    const document = save('명단.csv', '날짜,장소\n2027-03-13,시민회관\n')
    const look = lookOf(await readerWithoutThreads().look(document, lookFor([DAY, HALL])))
    expect(look.places.map(({ was, manual, edit }) => [was, manual, edit])).toEqual([
      ['2027-03-13', 'format', undefined],
      ['시민회관', 'format', undefined],
    ])
    expect(look.hash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('may be a Word file that takes in another one', async () => {
    const file = word(
      `${textPara('모임 2027-03-13')}<w:altChunk r:id="rAlt"/>`,
      { 'word/other.xml': `${XML}<x/>` },
      [['rAlt', 'aFChunk', 'other.xml']],
    )
    const look = lookOf(await readerWithoutThreads().look(save('a.docx', file), WHAT))
    expect(look.places).toMatchObject([{ was: '2027-03-13', manual: 'format' }])
    expect(look.hides).toBe(false)
  })

  it('is not opened when the search index has its text', async () => {
    const asked: unknown[] = []
    const texts: Record<string, string | null> = {
      pdf: '모임\n2027-03-13',
      json: '없음',
      csv: null,
    }
    const reader = readerWithoutThreads({
      indexedText: (path, version) => {
        asked.push([path.slice(-5), version.size])
        return texts[path.slice(-3)] ?? null
      },
    })
    const look = lookOf(await reader.look(save('a.pdf', 'no pdf at all'), WHAT))
    expect(look).toMatchObject({
      places: [{ manual: 'format' }],
      hides: false,
      version: { size: 13 },
    })
    expect(files.opened).toEqual([])
    expect((await reader.values(save('b.pdf', '-'))).status).toBe('ok')
    // the index has not read this one yet
    expect(lookOf(await reader.look(save('c.csv', '2027-03-13'), WHAT)).places).toHaveLength(1)
    expect(asked).toEqual([
      ['a.pdf', 13],
      ['b.pdf', 1],
      ['c.csv', 10],
    ])
    // what may hide something, and what the app changes, is read itself
    await reader.look(save('d.json', '{}'), WHAT)
    await reader.look(save('e.txt', ''), WHAT)
    expect(asked).toHaveLength(3)
  })

  it('is read when the index has only the beginning of its text, or fails', async () => {
    const document = save('a.csv', '2027-03-13')
    const cut = readerWithoutThreads({ indexedText: () => '가'.repeat(MAX_BODY_CHARS) })
    expect(lookOf(await cut.look(document, WHAT)).places).toHaveLength(1)
    const log = vi.fn()
    const broken = readerWithoutThreads({ indexedText: () => Promise.reject(new Error('db')), log })
    expect(lookOf(await broken.look(document, WHAT)).places).toHaveLength(1)
    expect(log).toHaveBeenCalledOnce()
  })

  it('says apart a broken file and a kind of file nobody can read', async () => {
    const reader = readerWithoutThreads()
    const refused = (why: string) => ({ status: 'refused', why, version: { size: 4 } })
    expect(await reader.look(save('a.pdf', 'text'), WHAT)).toMatchObject(refused('damaged'))
    expect(await reader.look(save('a.xyz', 'text'), WHAT)).toMatchObject(refused('unsupported'))
    expect(await reader.values(save('b.xyz', 'text'))).toMatchObject(refused('unsupported'))
  })
})

describe('a file that is not read', () => {
  it('is gone, held by another program, damaged or too large', async () => {
    const reader = readerWithoutThreads()
    const why = async (document: BundleDocument) => {
      const result = await reader.look(document, WHAT)
      return result.status === 'refused' ? [result.why, result.version?.size] : 'read'
    }
    expect(await why({ relPath: 'no.txt', path: join(dir, 'no.txt'), ext: 'txt' })).toEqual([
      'gone',
      undefined,
    ])
    mkdirSync(join(dir, 'folder.txt'))
    expect(await why({ relPath: 'folder.txt', path: join(dir, 'folder.txt'), ext: 'txt' })).toEqual(
      ['gone', undefined],
    )
    expect(await why(save('a.docx', 'no zip'))).toEqual(['damaged', 6])

    const held = save('held.txt', '2027-03-13')
    files.fail = 'EBUSY'
    expect(await why(held)).toEqual(['locked', 10])
    expect(await reader.rewrite(held, { hash: '', places: [] })).toEqual({
      status: 'refused',
      why: 'locked',
    })
    expect(await reader.hashOf(held.path)).toBeNull()
    files.fail = null
    // not remembered: it is let go without a change
    expect(await why(held)).toBe('read')

    const large = save('large.txt', '')
    truncateSync(large.path, 200 * 1024 * 1024 + 1)
    files.opened = []
    expect(await why(large)).toEqual(['too-large', 209_715_201])
    expect(files.opened).toEqual([])
  })

  it('holds more than a worker has the memory for, which is known before it is unpacked', async () => {
    const file = packZip([{ name: 'xl/worksheets/sheet1.xml', data: '<a/>', claims: 60_000_000 }])
    const result = await readerWithoutThreads().look(save('a.xlsx', file), WHAT)
    expect(result).toMatchObject({ status: 'refused', why: 'too-large' })
    // pictures do not count
    const picture = packZip([{ name: 'xl/media/image1.png', data: '-', claims: 60_000_000 }])
    const other = await readerWithoutThreads().look(save('b.xlsx', picture), WHAT)
    expect(other).toMatchObject({ status: 'refused', why: 'damaged' })
  })

  it('may be too much for the worker', async () => {
    const lost = (why: 'memory' | 'crashed') => {
      const log = vi.fn()
      let runs = 0
      const runner = {
        run: () => {
          runs++
          return Promise.reject(new WorkFailed(why))
        },
        close: () => {},
      }
      return { reader: readerWithoutThreads({ log }, runner), log, runs: () => runs }
    }
    const document = save('a.xlsx', workbook({ 표: { A1: 1 } }))
    const memory = lost('memory')
    expect(await memory.reader.look(document, WHAT)).toMatchObject({ why: 'too-large' })
    expect(await memory.reader.look(document, WHAT)).toMatchObject({ why: 'too-large' })
    expect(memory.runs()).toBe(1)
    // a worker that is gone says nothing about the file: it is tried again
    const crash = lost('crashed')
    expect(await crash.reader.look(document, WHAT)).toMatchObject({ why: 'locked' })
    expect(await crash.reader.look(document, WHAT)).toMatchObject({ why: 'locked' })
    expect([crash.runs(), crash.log.mock.calls.length]).toEqual([2, 2])
    expect(await crash.reader.values(document)).toMatchObject({ why: 'locked' })
    expect(await crash.reader.amountCells(document, [1])).toEqual([])
    expect(
      await crash.reader.readCells(document, [{ sheet: '표', cell: 'A1', label: '' }]),
    ).toBeNull()
    expect(await crash.reader.holdOld(['2027-03-13'], [DAY])).toEqual([false])
    expect(await crash.reader.hashOf(document.path)).toBeNull()
    expect(await crash.reader.rewrite(document, { hash: '', places: [] })).toEqual({
      status: 'refused',
      why: 'write-failed',
    })
  })
})

describe('the cells of a workbook', () => {
  const cells = { 집계: { A1: '합계', B1: { formula: 'SUM(B2:B9)', result: 1_250_000 } } }

  it('are asked for in workbooks only', async () => {
    const thread = new SameThread()
    const reader = readerWithoutThreads({}, thread)
    const book = save('a.xlsx', workbook(cells))
    const link = { sheet: '집계', cell: 'B1', label: '합계' }
    expect(await reader.amountCells(book, [1_250_000])).toEqual([{ value: 1_250_000, ...link }])
    expect(await reader.readCells(book, [link])).toMatchObject([{ value: 1_250_000, cell: 'B1' }])
    expect(thread.seen).toHaveLength(2)
    const text = save('a.txt', '1,250,000원')
    expect(await reader.amountCells(text, [1_250_000])).toEqual([])
    expect(await reader.readCells(text, [link])).toBeNull()
    expect(thread.seen).toHaveLength(2)
    expect(await reader.readCells(save('b.xlsx', 'no zip'), [link])).toBeNull()
  })
})

describe('texts of other documents', () => {
  it('hold an old value where an alignment would change it without asking', async () => {
    const thread = new SameThread()
    const reader = readerWithoutThreads({}, thread)
    const texts = [
      '첫 줄\n모임 2027-03-13',
      '모임 2027-03-21',
      '1,250,000',
      '작년 3월 13일',
      '총 1,250,000원',
      '',
    ]
    expect(await reader.holdOld(texts, [DAY, BUDGET])).toEqual([
      true,
      false,
      false,
      false,
      true,
      false,
    ])
    const long = '가나다라 '.repeat(300_000)
    expect(await reader.holdOld([long, long, `${long}\n2027-03-13`, long], [DAY])).toEqual([
      false,
      false,
      true,
      false,
    ])
    expect(thread.seen).toHaveLength(3)
  })
})

describe('a rewrite', () => {
  it('writes nothing, and refuses a file that changed since the look', async () => {
    const reader = readerWithoutThreads()
    const document = save('a.docx', word(para(run('모임 2027-03-13'))))
    const { hash, places } = lookOf(await reader.look(document, WHAT))
    const result = await reader.rewrite(document, { hash, places })
    expect(result).toMatchObject({ status: 'ok', changed: [{ now: '2027-03-21' }] })
    expect(await reader.hashOf(document.path)).toBe(hash)

    writeFileSync(document.path, word(para(run('모임 2027-03-13.'))))
    expect(await reader.rewrite(document, { hash, places })).toEqual({ status: 'changed-since' })
  })
})
