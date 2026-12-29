/**
 * A large workbook is brought into the grid by blocks of rows from the engine
 * (block.rs, sheet-block.ts, block-load.ts): what stands in the grid afterwards
 * must be what the file holds, and what the session wrote must stay.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  CellValueType,
  LocaleType,
  LogLevel,
  Univer,
  UniverInstanceType,
  type ICellData,
  type IStyleData,
  type Workbook,
} from '@univerjs/core'
import { FUniver } from '@univerjs/core/facade'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import JSZip from 'jszip'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { XlsxSidecarClient } from '../src/main/xlsx-sidecar-client'
import { loadWorkbookByBlocks, withoutOverlaps } from '../src/renderer/block-load'
import { createEditJournal, recordSetRangeValues } from '../src/renderer/edit-journal'
import { FormulaRuns } from '../src/renderer/formula-runs'
import { parseSheetBlock } from '../src/renderer/sheet-block'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'
import type { WorkbookFile } from '../src/shared/desktop-api'

/// Enough for several blocks: the first one is 20,000 cells.
const ROWS = 9_000

const escapeXml = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
const inline = (ref: string, text: string, style = 0): string =>
  `<c r="${ref}" t="inlineStr" s="${style}"><is><t>${escapeXml(text)}</t></is></c>`

async function fixture(): Promise<Buffer> {
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rels = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const rows: string[] = []
  for (let row = 1; row <= ROWS; row += 1) {
    const odd = row % 2 === 1
    let cells =
      `<c r="A${row}"><v>${row}</v></c>` +
      inline(`B${row}`, odd ? 'odd' : 'even', odd ? 1 : 0) +
      `<c r="C${row}"><f>A${row}*2</f><v>${row * 2}</v></c>`
    let attributes = ''
    if (row === 1) {
      cells +=
        `<c r="D1" t="b"><v>1</v></c>` +
        `<c r="E1" t="e"><v>#DIV/0!</v></c>` +
        `<c r="F1" s="2"/>` +
        `<c r="G1" s="3"><v>42</v></c>` +
        inline('H1', 'two\nlines')
    }
    if (row === 2) cells += inline('D2', '007') + `<c r="E2" t="b"><v>0</v></c>`
    if (row === 3) attributes = ' ht="40" customHeight="1"'
    if (row === 4) attributes = ' hidden="1"'
    // the last row, to be found in the last block
    if (row === ROWS) cells += inline(`D${row}`, 'end', 1)
    rows.push(`<row r="${row}"${attributes}>${cells}</row>`)
  }
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
  )
  zip.file(
    '_rels/.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rels}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `<workbook xmlns="${main}" xmlns:r="${rels}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rels}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rels}/styles" Target="styles.xml"/></Relationships>`,
  )
  // 0 plain, 1 bold, 2 filled, 3 text format
  zip.file(
    'xl/styles.xml',
    `<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf fontId="1" applyFont="1"/><xf fillId="2" applyFill="1"/><xf numFmtId="49" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  )
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<worksheet xmlns="${main}"><dimension ref="A1:H${ROWS}"/><sheetData>${rows.join('')}</sheetData><mergeCells count="1"><mergeCell ref="F2:G3"/></mergeCells></worksheet>`,
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

let directory: string
let client: XlsxSidecarClient
let file: WorkbookFile

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'xlsx-block-load-'))
  const path = join(directory, 'source.xlsx')
  await writeFile(path, await fixture())
  const binary = process.platform === 'win32' ? 'xlsx-sidecar.exe' : 'xlsx-sidecar'
  client = new XlsxSidecarClient(
    fileURLToPath(new URL(`../native/xlsx-engine/target/release/${binary}`, import.meta.url)),
  )
  const opened = (await client.open(path)) as Record<string, unknown>
  file = { ...opened, sha256: 'a'.repeat(64) } as unknown as WorkbookFile
}, 60_000)

afterAll(async () => {
  client.stop()
  await rm(directory, { recursive: true, force: true })
  vi.unstubAllGlobals()
})

interface Loaded {
  readonly state: LazyWorkbookState
  readonly runs: FormulaRuns
  readonly blocks: Array<[number, number]>
  cell(row: number, column: number): ICellData | undefined
  style(row: number, column: number): IStyleData | undefined
  merges(): unknown[]
  rowData(row: number): { h?: number | undefined; hd?: number | undefined } | undefined
}

/** Opens the fixture in a headless grid of its own and loads it by blocks. */
async function load(
  prepare: (
    state: LazyWorkbookState,
    matrix: Record<number, Record<number, ICellData>>,
  ) => void = () => {},
): Promise<Loaded> {
  const sheet = file.sheets[0]!
  const univer = new Univer({ logLevel: LogLevel.SILENT, locale: LocaleType.EN_US, locales: {} })
  univer.registerPlugin(UniverSheetsPlugin)
  const workbook = univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
    id: `file-${file.sha256}`,
    name: 'wb',
    styles: {},
    sheetOrder: [sheet.id],
    sheets: {
      [sheet.id]: { id: sheet.id, name: 'Data', rowCount: ROWS + 10, columnCount: 10 },
    },
  }) as unknown as Workbook
  const model = workbook.getSheetBySheetId(sheet.id)!
  const api = FUniver.newAPI(univer)
  const runtime = {
    // the parts of the app that only repaint are not there
    univer: {
      __getInjector: () => ({
        get: () => ({ getUnitRules: () => undefined, markRuleDirty: () => undefined }),
      }),
    },
    univerAPI: api,
  } as unknown as UniverRuntime
  const runs = new FormulaRuns()
  const state = {
    file,
    editJournal: createEditJournal(),
    formulaMode: false,
    live: { runsOf: () => runs, start: () => undefined },
    flags: { preloadComplete: false, preloadRunning: false },
    closure: { status: 'idle', pinned: new Map() },
    recalc: { overlay: new Map() },
    ...Object.fromEntries(
      [
        'loadedRanges',
        'streamAliases',
        'appliedMerges',
        'appliedRowKeys',
        'rowColStyleKeys',
        'hiddenFileRows',
        'hiddenRowsCoveredThrough',
        'restoredFilterSpans',
        'hyperlinkTargets',
        'sheetProtections',
        'sheetPageBreaks',
        'sheetFilePageSetups',
        'sheetProtectedRanges',
        'filterOrigins',
        'sheetOutlines',
      ].map((name) => [name, new Map()]),
    ),
    ...Object.fromEntries(
      ['appliedCfSheets', 'appliedFilterSheets', 'appliedDvSheets', 'decorationsPendingSheets'].map(
        (name) => [name, new Set()],
      ),
    ),
  } as unknown as LazyWorkbookState
  const matrix = model.getCellMatrix().getMatrix() as Record<number, Record<number, ICellData>>
  prepare(state, matrix)
  const blocks: Array<[number, number]> = []
  vi.stubGlobal('window', {
    desktopApi: {
      readWorkbookBlock: (request: { startRow: number; endRow: number }) => {
        blocks.push([request.startRow, request.endRow])
        return client.readBlock(request as never)
      },
      readWorkbookRange: (request: object) => client.readRange(request as never),
    },
  })
  await loadWorkbookByBlocks(runtime, { current: state }, () => undefined)
  return {
    state,
    runs,
    blocks,
    cell: (row, column) => matrix[row]?.[column],
    style: (row, column) => {
      const s = matrix[row]?.[column]?.s
      return (typeof s === 'string' ? workbook.getStyles().get(s) : s) ?? undefined
    },
    merges: () => model.getConfig().mergeData,
    rowData: (row) => model.getConfig().rowData[row],
  }
}

describe('a workbook loaded by blocks', () => {
  let loaded: Loaded
  beforeAll(async () => {
    loaded = await load()
  }, 60_000)

  it('asks for every row once, in several blocks', () => {
    const { blocks, state } = loaded
    expect(blocks.length).toBeGreaterThan(1)
    let next = 0
    for (const [start, end] of blocks.filter(([, end]) => end < ROWS)) {
      if (start !== next) continue
      next = end + 1
    }
    expect(next).toBe(ROWS)
    expect(state.flags).toEqual({ preloadComplete: true, preloadRunning: false })
    expect(state.loadedRanges.get(file.sheets[0]!.id)).toMatchObject({
      startRow: 0,
      endRow: ROWS - 1,
    })
  })

  it('puts every number and text in its place, to the last row', () => {
    const wrong: number[] = []
    for (let row = 0; row < ROWS; row += 1) {
      const [a, b, c] = [loaded.cell(row, 0), loaded.cell(row, 1), loaded.cell(row, 2)]
      if (
        a?.v !== row + 1 ||
        a.t !== CellValueType.NUMBER ||
        b?.v !== (row % 2 ? 'even' : 'odd') ||
        c?.v !== (row + 1) * 2
      ) {
        wrong.push(row)
      }
    }
    expect(wrong).toEqual([])
    expect(loaded.cell(ROWS - 1, 3)?.v).toBe('end')
  })

  it('keeps the kinds of values apart', () => {
    // as Univer holds a boolean
    expect(loaded.cell(0, 3)).toMatchObject({ v: 1, t: CellValueType.BOOLEAN })
    expect(loaded.cell(1, 4)).toMatchObject({ v: 0, t: CellValueType.BOOLEAN })
    expect(loaded.cell(0, 4)?.v).toBe('#DIV/0!')
    // digits written as text stay text
    expect(loaded.cell(1, 3)?.v).toBe('007')
    expect(loaded.cell(0, 7)?.v ?? loaded.cell(0, 7)?.p?.body?.dataStream).toContain('lines')
  })

  it('gives the cells their formats, blank ones too', () => {
    expect(loaded.style(0, 1)?.bl).toBe(1)
    expect(loaded.style(1, 1)?.bl).toBeFalsy()
    expect(loaded.style(ROWS - 2, 1)?.bl).toBe(1)
    expect(loaded.style(0, 5)?.bg?.rgb?.toUpperCase()).toBe('#FFFF00')
    expect(loaded.cell(0, 5)?.v ?? null).toBeNull()
    expect(loaded.style(0, 6)?.n?.pattern).toBe('@')
  })

  it('takes the formulas as one stretch of the whole column, beside the results', () => {
    expect(loaded.runs.textAt(0, 2)).toBe('=A1*2')
    expect(loaded.runs.textAt(ROWS - 1, 2)).toBe(`=A${ROWS}*2`)
    expect(loaded.cell(0, 2)?.f).toBeUndefined()
  })

  it('has the merges, row heights and hidden rows, and writes nothing into the journal', () => {
    expect(loaded.merges()).toEqual([
      expect.objectContaining({ startRow: 1, endRow: 2, startColumn: 5, endColumn: 6 }),
    ])
    expect(loaded.rowData(2)?.h).toBe(53)
    expect(loaded.rowData(3)?.hd).toBe(1)
    expect(loaded.rowData(4)?.hd ?? 0).toBe(0)
    expect(loaded.state.editJournal.cells.size).toBe(0)
  })
})

describe('what happens to a sheet while it loads', () => {
  it('lays the file around rows inserted and removed meanwhile', async () => {
    const id = file.sheets[0]!.id
    const loaded = await load((state) => {
      // two new rows above row 2, then the file's row 6 (now at 7) removed
      state.editJournal.structuralOps.set(id, [
        { kind: 'insert-rows', index: 1, count: 2 },
        { kind: 'remove-rows', index: 7, count: 1 },
      ] as never)
    })
    expect(loaded.cell(0, 0)?.v).toBe(1)
    expect(loaded.cell(1, 0)).toBeUndefined()
    expect(loaded.cell(2, 0)).toBeUndefined()
    expect(loaded.cell(3, 0)?.v).toBe(2)
    expect(loaded.cell(6, 0)?.v).toBe(5)
    expect(loaded.cell(7, 0)?.v).toBe(7)
    expect(loaded.cell(ROWS, 0)?.v).toBe(ROWS)
    expect(loaded.cell(ROWS + 1, 0)).toBeUndefined()
    expect(loaded.rowData(4)?.h).toBe(53)
    expect(loaded.rowData(5)?.hd).toBe(1)
    expect(loaded.merges()).toEqual([expect.objectContaining({ startRow: 3, endRow: 4 })])
  }, 60_000)

  it('does not write the file over cells the user changed meanwhile', async () => {
    const id = file.sheets[0]!.id
    const late = ROWS - 10
    const loaded = await load((state, matrix) => {
      // typed on screen: in the grid and in the journal
      matrix[0] = { 0: { v: 'typed', t: CellValueType.STRING } }
      recordSetRangeValues(state.editJournal, id, { 0: { 0: { v: 'typed' } } })
      // edited where the grid has let the row go again: in the journal only
      recordSetRangeValues(state.editJournal, id, {
        [late]: { 0: { v: 12345 }, 1: { v: null } },
      })
    })
    expect(loaded.cell(0, 0)?.v).toBe('typed')
    expect(loaded.cell(late, 0)?.v).toBe(12345)
    expect(loaded.cell(late, 1)?.v ?? null).toBeNull()
    expect(loaded.cell(late, 2)?.v).toBe((late + 1) * 2)
    expect(loaded.cell(1, 0)?.v).toBe(2)
  }, 60_000)
})

describe('a block that does not add up', () => {
  const block = (column: object) =>
    JSON.stringify({
      strings: [],
      columns: [
        { column: 0, runs: [0, 2], kinds: 'nn', values: [1, 2], styles: [2, 0], ...column },
      ],
      cells: [],
      rows: [],
      merges: [],
      hyperlinks: [],
    })

  it('is refused', () => {
    expect(() => parseSheetBlock(block({}))).not.toThrow()
    for (const broken of [{ runs: [0, 3] }, { kinds: 'n' }, { styles: [1, 0] }]) {
      expect(() => parseSheetBlock(block(broken))).toThrow('Invalid workbook block.')
    }
    expect(() => parseSheetBlock('{"strings":[]}')).toThrow('Invalid workbook block.')
  })
})

describe('merges a damaged file declares over one another', () => {
  const at = (startRow: number, endRow: number, startColumn = 0, endColumn = 1) => ({
    startRow,
    endRow,
    startColumn,
    endColumn,
  })

  it('keeps those that touch neither one another nor the merges already there', () => {
    const ranges = [at(0, 2), at(2, 3), at(3, 4), at(10, 11), at(0, 1, 5, 6)]
    expect(withoutOverlaps(ranges, [at(9, 10)])).toEqual([at(0, 2), at(0, 1, 5, 6), at(3, 4)])
  })

  it('sees a merge already there that begins further down', () => {
    expect(withoutOverlaps([at(10, 11)], [at(11, 12)])).toEqual([])
    expect(withoutOverlaps([at(10, 11)], [at(12, 13), at(11, 12, 2, 3)])).toEqual([at(10, 11)])
    // One that ends early does not hide the longer one that began with it.
    const there = [at(0, 9, 4, 5), at(0, 1)]
    expect(withoutOverlaps([at(3, 4, 5, 6), at(3, 4)], there)).toEqual([at(3, 4)])
  })
})
