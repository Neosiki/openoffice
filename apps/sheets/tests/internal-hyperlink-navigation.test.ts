// Internal links (OOXML `location`) from the real sidecar, followed on a real
// Univer workbook: the target sheet opens and the target cell is selected.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LocaleType, Univer, UniverInstanceType } from '@univerjs/core'
import { FUniver } from '@univerjs/core/facade'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import { FWorksheet } from '@univerjs/sheets/facade'
import JSZip from 'jszip'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { saveWorkbookViaSidecar } from '@genoffice/xlsx-gateway/gateway/xlsx-package-io'
import { XlsxSidecarClient } from '../src/main/xlsx-sidecar-client'
import {
  applyDefinedNames,
  fileHyperlinkAt,
  navigateToAnchor,
  recordHyperlinks,
} from '../src/renderer/univer-sync'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'
import {
  workbookFileSchema,
  workbookRangeResultSchema,
  type WorkbookFile,
  type WorkbookRangeResult,
} from '../src/shared/desktop-api'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const DOC_RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG_RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

const HYPERLINKS =
  '<hyperlinks>' +
  '<hyperlink ref="A3" location="도착!A1" display="to A1"/>' +
  '<hyperlink ref="A4" location="도착!B2" display="to B2"/>' +
  `<hyperlink ref="A5" location="'It''s'!B3"/>` +
  '<hyperlink ref="A6" location="MyTarget"/>' +
  '<hyperlink ref="A7" location="없음!A1"/>' +
  '<hyperlink ref="A8" r:id="rId1"/>' +
  '<hyperlink ref="A9" location="시작!C20"/>' +
  `<hyperlink ref="A10" location="'도착'!$A$5:$B$6"/>` +
  '<hyperlink ref="A11" location="#REF!"/>' +
  // The grid of a small sheet is 1000 x 26, smaller than Excel's.
  '<hyperlink ref="A12" location="도착!B2:D1001"/>' +
  '<hyperlink ref="A13" location="도착!B2:D1048576"/>' +
  '<hyperlink ref="A14" location="도착!B1001"/>' +
  '<hyperlink ref="A15" location="Away"/>' +
  '<hyperlink ref="A16" location="Both"/>' +
  '<hyperlink ref="A17" location="Total"/>' +
  '<hyperlink ref="A18" location=" Leading!B2"/>' +
  '<hyperlink ref="A19" location="도착!B2,도착!C3"/>' +
  '<hyperlink ref="A20" location="도착!A:A"/>' +
  '<hyperlink ref="A21" location="Expr"/>' +
  '<hyperlink ref="A22" location="Shifted"/>' +
  '<hyperlink ref="A23" location="$C$12"/>' +
  '<hyperlink ref="A24" location="LEADING!B4"/>' +
  // Percent-encoded by a program that treats the link as a URL.
  '<hyperlink ref="A25" location="%EB%8F%84%EC%B0%A9!B2"/>' +
  '<hyperlink ref="A26" location="100%!B2"/>' +
  '<hyperlink ref="A27:C28" location="도착!C7"/>' +
  '</hyperlinks>'

const DEFINED_NAMES =
  '<definedNames>' +
  '<definedName name="Away" localSheetId="1">도착!$D$8</definedName>' +
  '<definedName name="Both">도착!$C$3</definedName>' +
  '<definedName name="Both" localSheetId="0">시작!$D$4</definedName>' +
  '<definedName name="MyTarget">도착!$C$3</definedName>' +
  '<definedName name="Total">SUM(도착!$A$1:$A$2)</definedName>' +
  '<definedName name="Expr">도착!$A$1+1</definedName>' +
  '<definedName name="Shifted">OFFSET(도착!$A$1,1,1)</definedName>' +
  '</definedNames>'

async function linkedWorkbook(): Promise<Buffer> {
  const names = ['시작', '도착', "It's", ' Leading', 'Leading']
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      names
        .map(
          (_, index) =>
            `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join('') +
      '</Types>',
  )
  zip.file(
    '_rels/.rels',
    `${HEAD}<Relationships xmlns="${PKG_RELS}"><Relationship Id="rId1" Type="${DOC_RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${DOC_RELS}"><sheets>` +
      names
        .map(
          (name, index) => `<sheet name="${name}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`,
        )
        .join('') +
      `</sheets>${DEFINED_NAMES}</workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `${HEAD}<Relationships xmlns="${PKG_RELS}">` +
      names
        .map(
          (_, index) =>
            `<Relationship Id="rId${index + 1}" Type="${DOC_RELS}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
        )
        .join('') +
      '</Relationships>',
  )
  names.forEach((_, index) => {
    zip.file(
      `xl/worksheets/sheet${index + 1}.xml`,
      `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${DOC_RELS}"><dimension ref="A1:D30"/><sheetData>` +
        '<row r="1"><c r="A1"><v>1</v></c></row><row r="30"><c r="D30"><v>2</v></c></row>' +
        `</sheetData>${index === 0 ? HYPERLINKS : ''}</worksheet>`,
    )
  })
  zip.file(
    'xl/worksheets/_rels/sheet1.xml.rels',
    `${HEAD}<Relationships xmlns="${PKG_RELS}"><Relationship Id="rId1" Type="${DOC_RELS}/hyperlink" Target="https://example.com/" TargetMode="External"/></Relationships>`,
  )
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

describe('internal hyperlinks', () => {
  const executable = process.platform === 'win32' ? 'xlsx-sidecar.exe' : 'xlsx-sidecar'
  const client = new XlsxSidecarClient(
    process.env.XLSX_SIDECAR_PATH ??
      fileURLToPath(new URL(`../native/xlsx-engine/target/release/${executable}`, import.meta.url)),
  )
  const univer = new Univer({ locale: LocaleType.EN_US, locales: {} })
  const setMessage = vi.fn()
  const targets = new Map<string, string>()
  const links = { hyperlinkTargets: new Map(), hyperlinkAreas: new Map() } as Pick<
    LazyWorkbookState,
    'hyperlinkTargets' | 'hyperlinkAreas'
  >
  let sheetId: string
  let directory: string
  let path: string
  let runtime: UniverRuntime
  let fileNames: WorkbookFile['definedNames']
  const visibleRange = Object.getOwnPropertyDescriptor(FWorksheet.prototype, 'getVisibleRange')

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'xlsx-internal-links-'))
    path = join(directory, 'links.xlsx')
    await writeFile(path, await linkedWorkbook())
    const file = workbookFileSchema.parse({
      ...((await client.open(path)) as object),
      sha256: '0'.repeat(64),
      readOnly: false,
    })
    const range = { startRow: 0, endRow: 29, startColumn: 0, endColumn: 3 }
    sheetId = file.sheets[0]!.id
    await vi.waitFor(async () => {
      const result = workbookRangeResultSchema.parse(
        await client.readRange({ sessionId: file.sessionId, sheetId: file.sheets[0]!.id, range }),
      )
      expect(result.indexingComplete).toBe(true)
      for (const link of result.hyperlinks) {
        targets.set(`${'ABCD'[link.column]}${link.row + 1}`, link.target)
      }
      recordHyperlinks(links, sheetId, result.hyperlinks)
    }, 10_000)
    await client.close(file.sessionId)

    univer.registerPlugin(UniverFormulaEnginePlugin)
    univer.registerPlugin(UniverSheetsPlugin)
    const univerAPI = FUniver.newAPI(univer)
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
      id: 'links',
      sheetOrder: file.sheets.map((sheet) => sheet.id),
      sheets: Object.fromEntries(
        file.sheets.map((sheet) => [
          sheet.id,
          { id: sheet.id, name: sheet.name, rowCount: 1000, columnCount: 26 },
        ]),
      ),
    })
    // No renderer here: every cell counts as visible, so nothing scrolls.
    Object.defineProperty(FWorksheet.prototype, 'getVisibleRange', {
      configurable: true,
      value: () => ({ startRow: 0, endRow: 999, startColumn: 0, endColumn: 25 }),
    })
    fileNames = file.definedNames
    runtime = { univer, univerAPI } as unknown as UniverRuntime
    applyDefinedNames(runtime, file, {
      file,
      uninstalledDefinedNames: new Set(),
    } as unknown as LazyWorkbookState)
  })

  afterAll(async () => {
    if (visibleRange) Object.defineProperty(FWorksheet.prototype, 'getVisibleRange', visibleRange)
    else Reflect.deleteProperty(FWorksheet.prototype, 'getVisibleRange')
    univer.dispose()
    client.stop()
    await rm(directory, { recursive: true, force: true })
  })

  beforeEach(() => {
    setMessage.mockClear()
    const workbook = runtime.univerAPI.getActiveWorkbook()!
    workbook.setActiveRange(workbook.getSheetByName('시작')!.getRange('A1'))
  })

  /// Follows the link the file stores at `cell`, as the grid's click handler does.
  function follow(cell: string): string {
    const target = targets.get(cell)
    expect(target?.startsWith('#')).toBe(true)
    navigateToAnchor(runtime, target!.slice(1), setMessage, fileNames)
    const workbook = runtime.univerAPI.getActiveWorkbook()!
    return `${workbook.getActiveSheet().getSheetName()}!${workbook.getActiveRange()?.getA1Notation()}`
  }

  it.each([
    ['another sheet', 'A3', '도착!A1'],
    ['a cell other than A1 on another sheet', 'A4', '도착!B2'],
    ['a sheet name with an apostrophe', 'A5', "It's!B3"],
    ['a defined name', 'A6', '도착!C3'],
    ['the same sheet', 'A9', '시작!C20'],
    ['a range', 'A10', '도착!A5:B6'],
    ['a range that ends past the grid', 'A12', '도착!B2'],
    ['a range down to the last Excel row', 'A13', '도착!B2'],
    ['an unquoted sheet name that starts with a space', 'A18', ' Leading!B2'],
    ['the first of several areas', 'A19', '도착!B2'],
    ['a whole column', 'A20', '도착!A1:A1000'],
    ['a cell without a sheet name', 'A23', '시작!C12'],
    ['a sheet name in another case', 'A24', 'Leading!B4'],
    ['a percent-encoded sheet name', 'A25', '도착!B2'],
  ])('selects the target of a link to %s', (_, cell, expected) => {
    expect(follow(cell)).toBe(expected)
    expect(setMessage).not.toHaveBeenCalled()
  })

  it.each([
    ['a missing sheet', 'A7', '없음'],
    ['a missing sheet with a percent sign', 'A26', '100%'],
    ['a deleted reference', 'A11', '#REF!'],
    ["another sheet's own name", 'A15', 'Away'],
    ['a name with both a workbook and a sheet definition', 'A16', 'Both'],
    ['a name that is a formula', 'A17', 'Total'],
    ['a name defined by an expression', 'A21', 'Expr'],
    ['a name defined by OFFSET', 'A22', 'Shifted'],
  ])('stays put and says so for a link to %s', (_, cell, named) => {
    expect(follow(cell)).toBe('시작!A1')
    expect(setMessage).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(named))
  })

  it('opens the sheet and says so when the target cell is past the grid', () => {
    expect(follow('A14')).toMatch(/^도착!/)
    expect(setMessage).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('도착!B1001'))
  })

  it('keeps an external link as its URL', () => {
    expect(targets.get('A8')).toBe('https://example.com/')
  })

  it('puts a link that covers a range on each of its cells', () => {
    const at = (row: number, column: number) => fileHyperlinkAt(links, sheetId, row - 1, column)
    for (const row of [27, 28]) {
      expect([0, 1, 2, 3].map((column) => at(row, column))).toEqual([
        '#도착!C7',
        '#도착!C7',
        '#도착!C7',
        undefined,
      ])
    }
    expect(at(29, 0)).toBeUndefined()
    expect(at(3, 0)).toBe('#도착!A1')
  })

  it('clears one cell of a link that covers a range and reopens without it', async () => {
    const targetPath = join(directory, 'cleared.xlsx')
    await saveWorkbookViaSidecar({
      client,
      sourcePath: path,
      targetPath,
      edits: [],
      hyperlinkEdits: [{ sheetName: '시작', edits: [{ row: 26, column: 1, target: null }] }],
    })
    const file = (await client.open(targetPath)) as WorkbookFile
    const reopened = { hyperlinkTargets: new Map(), hyperlinkAreas: new Map() }
    const id = file.sheets[0]!.id
    await vi.waitFor(async () => {
      const result = (await client.readRange({
        sessionId: file.sessionId,
        sheetId: id,
        range: { startRow: 26, endRow: 27, startColumn: 0, endColumn: 3 },
      })) as WorkbookRangeResult
      expect(result.indexingComplete).toBe(true)
      recordHyperlinks(reopened, id, result.hyperlinks)
    }, 10_000)
    await client.close(file.sessionId)
    const linked = [26, 27].map((row) =>
      [0, 1, 2].map((column) => fileHyperlinkAt(reopened, id, row, column) === '#도착!C7'),
    )
    expect(linked).toEqual([
      [true, false, true],
      [true, true, true],
    ])
  })

  it('keeps every link when another cell is saved', async () => {
    const targetPath = join(directory, 'saved.xlsx')
    await saveWorkbookViaSidecar({
      client,
      sourcePath: path,
      targetPath,
      edits: [{ sheetName: '시작', row: 0, column: 0, writeValue: true, cell: { value: 7 } }],
    })
    const saved = await JSZip.loadAsync(await readFile(targetPath))
    const sheetXml = await saved.file('xl/worksheets/sheet1.xml')!.async('string')
    expect(sheetXml).toContain('<v>7</v>')
    expect(sheetXml).toContain(HYPERLINKS)
  })
})
