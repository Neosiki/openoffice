/** An alignment and its taking back, with real files read and changed by the real reader */
import { readFileSync, writeFileSync } from 'node:fs'
import type { StoredSharedItem } from '@genoffice/project-store/bundle-api'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createAligner, type Aligner } from '../src/main/projects/bundle/aligner'
import { readDocument } from '../src/main/projects/bundle/files'
import { lookForOf } from '../src/main/projects/bundle/preview'
import type { BundleReader } from '../src/main/projects/bundle/types'
import { PROJECT, World } from './bundle-align-world'
import { hangul5, para as hwpPara } from './helpers/bundle-hangul5'
import { officeFile, textPara, wordPart } from './helpers/bundle-office'
import {
  BUDGET,
  DAY,
  HALL,
  hangulX,
  readerWithoutThreads,
  STYLE,
  workbook,
} from './helpers/bundle-reader'

const named = (item: typeof DAY): StoredSharedItem => ({ ...item, name: item.id })
const LINES = ['일시: 2027년 3월 13일(토)', '시민회관은 3월 13일에 연다', '예산 125만 원', '끝']
const ALIGNED = ['일시: 2027년 3월 21일(일)', '문화센터는 3월 21일에 연다', '예산 118만 원', '끝']

const DOCUMENTS: Record<string, { bytes: () => Uint8Array; now: string[] }> = {
  docx: {
    bytes: () =>
      officeFile({ 'word/document.xml': wordPart('document', LINES.map(textPara).join('')) }),
    now: ALIGNED,
  },
  xlsx: {
    bytes: () =>
      workbook({
        집계: {
          A1: { shared: '시민회관' },
          B1: { value: 46_459, style: STYLE.date },
          A2: '125만 원',
        },
      }),
    now: ['집계', '문화센터', '2027-03-21', '118만 원'],
  },
  hwpx: { bytes: () => hangulX(LINES), now: ALIGNED },
  hwp: { bytes: () => hangul5(LINES.map((line) => hwpPara(line))), now: ALIGNED },
  md: { bytes: () => Buffer.from(LINES.join('\n')), now: ALIGNED },
}

let world: World
let reader: BundleReader
let aligner: Aligner
beforeEach(() => {
  world = new World()
  world.bundle.shared = [DAY, HALL, BUDGET].map(named)
  reader = readerWithoutThreads()
  aligner = createAligner({ ...world.deps, reader })
})
afterEach(() => {
  reader.close()
  world.dispose()
})

const textsIn = (ext: string, relPath: string) => {
  const read = readDocument(ext, new Uint8Array(readFileSync(world.path(relPath))))
  if ('refused' in read) throw new Error(read.refused)
  return read.units.map(({ text }) => text)
}

async function preview(relPath: string) {
  const document = world.document(relPath)
  const result = await reader.look(document, lookForOf(world.bundle, relPath))
  if (result.status !== 'ok') throw new Error(result.why)
  return aligner.preview(PROJECT, {
    sources: [{ document, look: result.look, open: false }],
    shared: world.bundle.shared,
    references: 0,
  })
}

describe('a document that is aligned and taken back', () => {
  it.each(Object.keys(DOCUMENTS))('may be .%s', async (ext) => {
    const { bytes, now } = DOCUMENTS[ext]!
    const relPath = `문서.${ext}`
    const before = Buffer.from(bytes())
    writeFileSync(world.path(relPath), before)

    const shown = await preview(relPath)
    const ids = shown.documents[0]!.places.filter(({ tier }) => tier === 'sure').map(({ id }) => id)
    const result = await aligner.apply(PROJECT, shown.previewId, ids)
    expect(result).toEqual({
      status: 'ok',
      documents: [
        {
          path: relPath,
          changed: ext === 'xlsx' ? 3 : 4,
          left: { old: [], check: 0, manual: 0, near: 0 },
        },
      ],
      kept: 0,
      references: 0,
    })
    expect(textsIn(ext, relPath)).toEqual(now)
    expect(await aligner.marksOf(world.path(relPath))).toHaveLength(ext === 'xlsx' ? 3 : 4)

    expect(await aligner.revert(PROJECT, relPath, { force: false })).toEqual({ status: 'ok' })
    expect(readFileSync(world.path(relPath)).equals(before)).toBe(true)
    expect(await aligner.undoRevert(PROJECT, relPath, { force: false })).toEqual({ status: 'ok' })
    expect(textsIn(ext, relPath)).toEqual(now)
    expect(world.logged).toEqual([])
  })

  it('keeps what was left in a paragraph that changed beside it', async () => {
    writeFileSync(world.path('a.md'), LINES[1]!)
    const shown = await preview('a.md')
    const [hall, day] = shown.documents[0]!.places
    expect([hall!.sharedId, day!.sharedId]).toEqual(['hall', 'day'])
    // the person leaves the hall as it is
    await aligner.keep(PROJECT, shown.previewId, [hall!.id])
    const again = await preview('a.md')
    const [left] = again.documents
    expect([left!.kept, left!.places.map(({ sharedId }) => sharedId)]).toEqual([1, ['day']])
    await aligner.apply(PROJECT, again.previewId, [left!.places[0]!.id])
    expect(readFileSync(world.path('a.md'), 'utf8')).toBe('시민회관은 3월 21일에 연다')
    const after = await preview('a.md')
    expect(after.documents[0]).toMatchObject({ kept: 1, places: [] })
  })
})
