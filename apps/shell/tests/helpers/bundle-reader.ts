/** A reader that does the work of the threads in this one, and small documents to read */
import {
  DocumentWork,
  type Work,
  type WorkAnswers,
} from '../../src/main/projects/bundle/document-work'
import { readerOver, type ReaderDeps } from '../../src/main/projects/bundle/reader'
import type { TextUnit } from '../../src/main/projects/bundle/files/types'
import type { BundleReader, LookFor } from '../../src/main/projects/bundle/types'
import type { SharedValue } from '../../src/main/projects/bundle/values/types'
import type { WorkRunner } from '../../src/main/projects/bundle/worker-pool'
import { officeFile, XML, type Rel } from './bundle-office'
import { packZip } from './bundle-files'

/** Runs every request at once, in the order they come; `seen` tells what was asked */
export class SameThread implements WorkRunner {
  readonly seen: Work[] = []
  /** Runs before a request is answered; throws in its place */
  before: ((work: Work) => void | Promise<void>) | null = null
  private readonly documents = new DocumentWork()
  private last: Promise<unknown> = Promise.resolve()

  run(work: Work): Promise<never> {
    this.seen.push(work)
    const answer = this.last.then(async () => {
      await this.before?.(work)
      return (await this.documents.answer(work)) as WorkAnswers[Work['kind']]
    })
    this.last = answer.catch(() => {})
    return answer as Promise<never>
  }

  close(): void {}
}

/** The reader without threads: the same work, the same answers */
export function readerWithoutThreads(
  deps: ReaderDeps = {},
  runner: WorkRunner = new SameThread(),
): BundleReader {
  // the reading of other formats must not start the native helper
  process.env.GENOFFICE_PARSE_SIDECAR = '0'
  return readerOver(runner, deps)
}

export const DAY: SharedValue = {
  id: 'day',
  kind: 'date',
  value: '2027-03-21',
  was: [{ value: '2027-03-13' }],
}
export const START: SharedValue = {
  id: 'start',
  kind: 'time',
  value: '13:30',
  was: [{ value: '14:00' }],
}
export const BUDGET: SharedValue = {
  id: 'budget',
  kind: 'amount',
  value: 1_180_000,
  currency: 'KRW',
  was: [{ value: 1_250_000, currency: 'KRW' }],
}
export const HALL: SharedValue = {
  id: 'hall',
  kind: 'text',
  value: '문화센터',
  was: [{ value: '시민회관' }],
}

export const lookFor = (shared: readonly SharedValue[], more: Partial<LookFor> = {}): LookFor => ({
  shared,
  kept: [],
  linked: [],
  ...more,
})

/** Units as a reader of files would give them */
export function units(...given: (string | (Partial<TextUnit> & { text: string }))[]): TextUnit[] {
  return given.map((one, n) => ({
    id: String(n),
    where: { area: 'body' },
    editable: true,
    ...(typeof one === 'string' ? { text: one } : one),
  }))
}

/** A cell unit with a typed value */
export function typedCell(
  cell: string,
  kind: 'date' | 'time' | 'datetime' | 'number',
  value: string | number,
  more: Partial<TextUnit> = {},
): Partial<TextUnit> & { text: string } {
  return {
    where: { area: 'cell', sheet: '집계', cell },
    text: String(value),
    typed: { kind, value },
    ...more,
  }
}

// ---------------------------------------------------------------------------
// Files

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
/** Cell styles of `workbook`: general, a short date, h:mm, both */
export const STYLE = { date: 1, time: 2, both: 3 }
const STYLES = `${XML}<styleSheet xmlns="${MAIN}"><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="20"/><xf numFmtId="22"/></cellXfs></styleSheet>`

/** A number (with a style), a text, a text all cells with it share, or a formula with its result */
export type Cell =
  | number
  | string
  | { shared: string }
  | { value: number; style: number }
  | { formula: string; result?: number | string }

/** A workbook of these cells, by sheet and address, in the order of rows */
export function workbook(sheets: Record<string, Record<string, Cell>>): Uint8Array {
  const strings: string[] = []
  const cellXml = (address: string, cell: Cell): string => {
    if (typeof cell === 'number') return `<c r="${address}"><v>${cell}</v></c>`
    if (typeof cell === 'string') {
      return `<c r="${address}" t="inlineStr"><is><t>${cell}</t></is></c>`
    }
    if ('shared' in cell) {
      if (!strings.includes(cell.shared)) strings.push(cell.shared)
      return `<c r="${address}" t="s"><v>${strings.indexOf(cell.shared)}</v></c>`
    }
    if ('style' in cell) return `<c r="${address}" s="${cell.style}"><v>${cell.value}</v></c>`
    const { formula, result } = cell
    const type = typeof result === 'string' ? ' t="str"' : ''
    const value = result === undefined ? '' : `<v>${result}</v>`
    return `<c r="${address}"${type}><f>${formula}</f>${value}</c>`
  }
  const names = Object.keys(sheets)
  const parts = names.map((name) => {
    const rows = new Map<string, string[]>()
    for (const [address, cell] of Object.entries(sheets[name]!)) {
      const row = address.replace(/\D/g, '')
      rows.set(row, [...(rows.get(row) ?? []), cellXml(address, cell)])
    }
    return [...rows].map(([row, cells]) => `<row r="${row}">${cells.join('')}</row>`).join('')
  })
  const list = names.map(
    (name, n) => `<sheet name="${name}" sheetId="${n + 1}" r:id="rId${n + 1}"/>`,
  )
  return officeFile(
    {
      'xl/workbook.xml': `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${list.join('')}</sheets></workbook>`,
      ...Object.fromEntries(
        parts.map((rows, n) => [
          `xl/worksheets/sheet${n + 1}.xml`,
          `${XML}<worksheet xmlns="${MAIN}"><sheetData>${rows}</sheetData></worksheet>`,
        ]),
      ),
      'xl/sharedStrings.xml': `${XML}<sst xmlns="${MAIN}" uniqueCount="${strings.length}">${strings.map((text) => `<si><t>${text}</t></si>`).join('')}</sst>`,
      'xl/styles.xml': STYLES,
    },
    {
      'xl/workbook.xml': [
        ...names.map((_name, n): Rel => [
          `rId${n + 1}`,
          'worksheet',
          `worksheets/sheet${n + 1}.xml`,
        ]),
        ['rIdS', 'sharedStrings', 'sharedStrings.xml'],
        ['rIdT', 'styles', 'styles.xml'],
      ],
    },
  )
}

const PARAGRAPH = 'http://www.hancom.co.kr/hwpml/2011/paragraph'
const paragraph = (inside: string) =>
  `<hp:p id="0" paraPrIDRef="0"><hp:run charPrIDRef="0">${inside}</hp:run></hp:p>`

/** A HWPX file of these paragraphs; `memo` hangs on the first one */
export function hangulX(paragraphs: readonly string[], memo?: string): Uint8Array {
  const noted = (text: string) =>
    `<hp:ctrl><hp:fieldBegin id="7" type="MEMO" name=""><hp:subList id="">${paragraph(`<hp:t>${memo}</hp:t>`)}</hp:subList></hp:fieldBegin></hp:ctrl>${text}<hp:ctrl><hp:fieldEnd beginIDRef="7"/></hp:ctrl>`
  const body = paragraphs.map((text, n) => {
    const written = `<hp:t>${text}</hp:t>`
    return paragraph(n === 0 && memo !== undefined ? noted(written) : written)
  })
  return packZip([
    { name: 'mimetype', data: 'application/hwp+zip', stored: true },
    { name: 'version.xml', data: '<hv:HCFVersion xmlns:hv="urn:v"/>' },
    { name: 'Contents/header.xml', data: '<hh:head xmlns:hh="urn:h"/>' },
    {
      name: 'Contents/section0.xml',
      data: `<hs:sec xmlns:hp="${PARAGRAPH}" xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section">${body.join('')}</hs:sec>`,
    },
    { name: 'META-INF/manifest.xml', data: '<odf:manifest xmlns:odf="urn:o"/>' },
  ])
}
