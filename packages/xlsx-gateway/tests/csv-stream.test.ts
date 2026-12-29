import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import JSZip from 'jszip'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  csvRows,
  csvToXlsxBufferForOpen,
  decodeCsvBuffer,
  parseCsv,
} from '../src/gateway/csv-import'
import { writeCsvWorkbook, type CsvWorkbookOptions } from '../src/gateway/csv-stream'

let folder: string
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'csv-stream-'))
})
afterAll(() => rm(folder, { recursive: true, force: true }))

async function partsOf(archive: Buffer): Promise<Record<string, string>> {
  const zip = await JSZip.loadAsync(archive, { checkCRC32: true })
  const files = Object.values(zip.files).filter((entry) => !entry.dir)
  return Object.fromEntries(
    await Promise.all(files.map(async (entry) => [entry.name, await entry.async('string')])),
  )
}

async function written(text: string, options?: CsvWorkbookOptions) {
  const target = join(folder, 'book.xlsx')
  const { empty } = await writeCsvWorkbook(target, text, options)
  return { empty, parts: await partsOf(await readFile(target)) }
}

/** More rows than are turned into XML at a time. */
const long = Array.from(
  { length: 5_000 },
  (_, at) => `${at},"item, ${at}",${at / 4},${at % 3 ? '' : '007'},"a & <b>"`,
).join('\r\n')

describe('writeCsvWorkbook', () => {
  it.each([
    ['a few rows', 'name,amount\nkim,1\nlee,2.50\n'],
    ['thousands of rows', long],
    ['quoted breaks and an empty last column', 'a,"x\ny",\n"say ""hi""",,\n'],
    ['blank rows in between and at the end', 'a\n\n\nb\n\n\n'],
    ['Korean text', '이름,도시\n홍길동,서울\n'],
    ['one column of prose with semicolons', 'Title\nOne; two; three.\nFour; five.\n'],
    ['nothing', ''],
  ])('makes the same workbook of %s as in one piece', async (_, text) => {
    const { buffer, empty } = await csvToXlsxBufferForOpen(text, 'Sheet1')
    const streamed = await written(text)
    expect(streamed.parts).toEqual(await partsOf(buffer))
    expect(streamed.empty).toBe(empty)
  })

  it('splits by the delimiter it is given, and names the sheet', async () => {
    const text = 'gene\tnotes\nA1\tone, two, three\n'
    const { parts } = await written(text, { delimiter: '\t', sheetName: 'Genes & more' })
    expect(parts['xl/worksheets/sheet1.xml']).toContain('<dimension ref="A1:B2"/>')
    expect(parts['xl/worksheets/sheet1.xml']).toContain('one, two, three')
    expect(parts['xl/workbook.xml']).toContain('<sheet name="Genes &amp; more"')
  })

  it('packs what repeats', async () => {
    const target = join(folder, 'large.xlsx')
    await writeCsvWorkbook(target, 'the same text,1234567\n'.repeat(50_000))
    expect((await stat(target)).size).toBeLessThan(1_000_000)
  })
})

describe('csvRows', () => {
  it('gives the rows in batches, the same as all at once', () => {
    const batches = [...csvRows(long, ',', 1_000)]
    expect(batches.map((batch) => batch.length)).toEqual([1_000, 1_000, 1_000, 1_000, 1_000])
    expect(batches.flat()).toEqual(parseCsv(long, ','))
  })

  it('does not read on when the first rows are enough', () => {
    const rows = csvRows('a,b\n'.repeat(3) + '"never closed', ',', 1)
    expect(rows.next().value).toEqual([['a', 'b']])
  })

  it('keeps blank rows before others, and an empty cell in quotes at the end', () => {
    expect([...csvRows('a\n\nb\n\n\n', ',')].flat()).toEqual([['a'], [''], ['b']])
    expect([...csvRows('a\n\n""\n\n', ',')].flat()).toEqual([['a'], [''], ['']])
  })
})

describe('decodeCsvBuffer on a long file', () => {
  it('tells the charset by the first text that is not ASCII, wherever it begins', () => {
    // 홍길동,서울 / 김철수,부산 in code page 949
    const korean = Buffer.from('c8abb1e6b5bf2cbcadbfef0ab1e8c3b6bcf62cbacebbea0a', 'hex')
    const ascii = Buffer.from('plain,1\n'.repeat(200_000))
    const text = decodeCsvBuffer(Buffer.concat([ascii, korean, korean]))
    expect(text.endsWith('홍길동,서울\n김철수,부산\n')).toBe(true)
  })
})
