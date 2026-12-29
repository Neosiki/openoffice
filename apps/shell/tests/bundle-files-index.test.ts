/** One way in for every kind of document, and the check of the text whatever wrote it */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ALIGNABLE_EXTS, editDocument, readDocument } from '../src/main/projects/bundle/files/index'
import type { DocumentText, TextEdit } from '../src/main/projects/bundle/files/types'
import { editsOf } from './helpers/bundle-edits'
import { packZip } from './helpers/bundle-files'
import { drawn, officeFile, textPara, wordPart, XML, xmlns } from './helpers/bundle-office'

const spoil = vi.hoisted(() => ({ with: null as ((bytes: Uint8Array) => Uint8Array) | null }))

vi.mock('../src/main/projects/bundle/files/plain', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/main/projects/bundle/files/plain')>()
  const editPlain: typeof actual.editPlain = (...args) => {
    const written = actual.editPlain(...args)
    return spoil.with ? spoil.with(written) : written
  }
  return { ...actual, editPlain }
})
afterEach(() => (spoil.with = null))

const WAS = '3월 13일'
const NOW = '3월 21일'
const read = (ext: string, bytes: Uint8Array): DocumentText => {
  const text = readDocument(ext, bytes)
  if ('refused' in text) throw new Error(`${ext}: ${text.refused}`)
  return text
}
const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(__dirname, '../../hwp/tests/fixtures', name)))

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const workbook = () =>
  officeFile(
    {
      'xl/workbook.xml': `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="집계" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      'xl/worksheets/sheet1.xml': `${XML}<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${WAS}</t></is></c><c r="B1" s="1"><v>46459</v></c><c r="C1" s="2"><v>46459.5</v></c><c r="D1"><v>1250000</v></c></row></sheetData></worksheet>`,
      'xl/styles.xml': `${XML}<styleSheet xmlns="${MAIN}"><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="22"/></cellXfs></styleSheet>`,
    },
    {
      'xl/workbook.xml': [
        ['rId1', 'worksheet', 'worksheets/sheet1.xml'],
        ['rId2', 'styles', 'styles.xml'],
      ],
    },
  )

const DOCUMENTS: Record<string, () => Uint8Array> = {
  docx: () =>
    officeFile({ 'word/document.xml': wordPart('document', `<w:body>${textPara(WAS)}</w:body>`) }),
  pptx: () =>
    officeFile(
      {
        'ppt/presentation.xml': `${XML}<p:presentation${xmlns('p', 'r')}><p:sldIdLst><p:sldId id="256" r:id="rA"/></p:sldIdLst></p:presentation>`,
        'ppt/slides/slide1.xml': `${XML}<p:sld${xmlns('p', 'a')}><p:cSld><p:spTree><p:sp><p:txBody>${drawn(WAS)}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
      },
      { 'ppt/presentation.xml': [['rA', 'slide', 'slides/slide1.xml']] },
    ),
  xlsx: workbook,
  xlsm: workbook,
  md: () => Buffer.from(`# ${WAS}\n`),
  markdown: () => Buffer.from(`# ${WAS}\n`),
  txt: () => Buffer.from(`${WAS}\n둘째 ${WAS}\n`),
  html: () => Buffer.from(`<p>${WAS}</p>`),
  htm: () => Buffer.from(`<p>${WAS}</p>`),
  xmind: () =>
    packZip([
      { name: 'content.json', data: `[{"id":"s","rootTopic":{"id":"r","title":"${WAS}"}}]` },
    ]),
}

describe('a document by its extension', () => {
  it('is of one of the kinds whose text can be changed', () => {
    expect([...ALIGNABLE_EXTS].sort()).toEqual(
      'docx htm html hwp hwpx markdown md pptx txt xlsm xlsx xmind'.split(' '),
    )
    for (const ext of ['docm', 'odt', 'pdf', 'epub', '', 'HWP', '__proto__']) {
      expect(readDocument(ext, new Uint8Array()), ext).toEqual({ refused: 'unsupported' })
      expect(() => editDocument(ext, new Uint8Array(), [], [])).toThrow()
    }
  })

  it('is read and changed by the format it has', () => {
    for (const [ext, make] of Object.entries(DOCUMENTS)) {
      const before = make()
      const { units, hash } = read(ext, before)
      expect(units.length, ext).toBeGreaterThan(0)
      const after = editDocument(ext, before, editsOf(units, WAS, NOW), [])
      const now = read(ext, after)
      expect(hash).toMatch(/^[0-9a-f]{64}$/)
      expect(now.hash).not.toBe(hash)
      expect(now.units, ext).toEqual(
        units.map((unit) => ({
          ...unit,
          text: unit.text.replaceAll(WAS, NOW),
          ...(unit.rowLabel && { rowLabel: unit.rowLabel.replaceAll(WAS, NOW) }),
        })),
      )
    }
    for (const name of ['memo.hwp', 'memo.hwpx']) {
      const before = fixture(name)
      const ext = name.slice(5)
      const edits = editsOf(read(ext, before).units, '메모', '쪽지')
      expect(edits.length).toBeGreaterThan(2)
      const now = read(ext, editDocument(ext, before, edits, []))
      expect(now.units.some(({ text }) => text.includes('메모'))).toBe(false)
    }
  })

  it('takes typed values, and keeps the part of one that is not given', () => {
    const before = workbook()
    const { units } = read('xlsx', before)
    const unit = (cell: string) => units.find(({ where }) => where.cell === cell)!.id
    const after = editDocument(
      'xlsx',
      before,
      [],
      [
        { unitId: unit('B1'), date: '2027-03-21' },
        { unitId: unit('C1'), time: '13:30' },
        { unitId: unit('D1'), number: 1180000 },
      ],
    )
    expect(read('xlsx', after).units.map(({ typed }) => typed?.value)).toEqual([
      undefined,
      undefined,
      '2027-03-21',
      '2027-03-13 13:30',
      1180000,
    ])
  })

  it('stays the same bytes when there is nothing to change', () => {
    const before = fixture('memo.hwp')
    expect(editDocument('hwp', before, [], [])).toBe(before)
  })
})

describe('the new bytes are read again, and refused when', () => {
  const before = Buffer.from(`${WAS}\n둘째 ${WAS}\n셋째`)
  const edits = () => {
    const [first] = read('txt', before).units
    return editsOf([first!], WAS, NOW) as TextEdit[]
  }
  const after = (change: (text: string) => string) => () => {
    spoil.with = (bytes) => Buffer.from(change(Buffer.from(bytes).toString()))
    return editDocument('txt', before, edits(), [])
  }

  it('the change is not there, or is another one', () => {
    expect(after((text) => text)).not.toThrow()
    expect(after((text) => text.replace(NOW, WAS))).toThrow()
    expect(after((text) => text.replace(NOW, '3월 22일'))).toThrow()
  })

  it('another text changed, came, went or moved', () => {
    expect(after((text) => text.replace(`둘째 ${WAS}`, `둘째 ${NOW}`))).toThrow()
    expect(after((text) => `${text}\n넷째`)).toThrow()
    expect(after((text) => text.replace('\n셋째', ''))).toThrow()
    expect(after((text) => text.split('\n').reverse().join('\n'))).toThrow()
  })
})
