import { test, expect } from '@playwright/test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import JSZip from 'jszip'
import { closeAndSaveVideo, launchShell, waitForPageWithUrl } from './helpers'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const RELATIONS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

const relations = (...targets: [string, string][]): string =>
  `<Relationships xmlns="${RELATIONS}">${targets
    .map(
      ([type, target], i) =>
        `<Relationship Id="rId${i + 1}" Type="${OFFICE}/${type}" Target="${target}"/>`,
    )
    .join('')}</Relationships>`

/** Letters outside of ASCII as openpyxl writes them */
const inNumbers = (xml: string): string =>
  Array.from(xml, (letter) => {
    const code = letter.codePointAt(0)!
    return code > 0x7f ? `&#${code};` : letter
  }).join('')

async function workbook(): Promise<Buffer> {
  const parts = {
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      `<Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TYPE}.worksheet+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="${TYPE}.worksheet+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/></Types>`,
    '_rels/.rels': relations(['officeDocument', 'xl/workbook.xml']),
    'xl/workbook.xml':
      `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>` +
      '<sheet name="예산" sheetId="1" r:id="rId1"/><sheet name="요약" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': relations(
      ['worksheet', 'worksheets/sheet1.xml'],
      ['worksheet', 'worksheets/sheet2.xml'],
      ['styles', 'styles.xml'],
    ),
    'xl/styles.xml':
      `<styleSheet xmlns="${MAIN}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>` +
      '<fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders>' +
      '<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="1"><xf/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml':
      `<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1"><v>1</v></c></row>` +
      '<row r="2"><c r="A2"><v>2</v></c><c r="B2" t="str"><f>IF(A2&gt;1,"초과","적정")</f><v>초과</v></c></row></sheetData>' +
      '<dataValidations count="1"><dataValidation type="list" sqref="A1:A2"><formula1>"예,아니요"</formula1></dataValidation></dataValidations></worksheet>',
    'xl/worksheets/sheet2.xml': `<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1"><f>예산!A2*2</f><v>4</v></c></row></sheetData></worksheet>`,
  }
  const zip = new JSZip()
  for (const [name, xml] of Object.entries(parts)) zip.file(name, inNumbers(xml))
  return zip.generateAsync({ type: 'nodebuffer' })
}

interface Facade {
  getActiveWorkbook(): {
    getActiveSheet(): {
      insertColumns(column: number, count: number): unknown
      getRange(a1: string): { getFormula(): string }
    } | null
  } | null
}

test('sheets: a workbook that names its sheets in numbers keeps its formulas and lists when a column comes in', async () => {
  const path = join(
    await mkdtemp(join(tmpdir(), 'genoffice-numbered-letters-e2e-')),
    'numbers.xlsx',
  )
  await writeFile(path, await workbook())
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'sheets-numbered-letters',
    openFile: path,
    env: { GENOFFICE_DEBUG_HOOKS: '1' },
  })
  try {
    const sheets = await waitForPageWithUrl(launched.app, '://sheets/')
    const formulaIn = (cell: string, insert = false): Promise<string | undefined> =>
      sheets.evaluate(
        ([a1, isInsert]) => {
          const debug = (window as unknown as { __genofficeDebug?: { univerAPI: Facade } })
            .__genofficeDebug
          const sheet = debug?.univerAPI.getActiveWorkbook()?.getActiveSheet()
          if (isInsert) sheet?.insertColumns(0, 1)
          return sheet?.getRange(a1 as string).getFormula()
        },
        [cell, insert] as const,
      )
    await expect.poll(() => formulaIn('B2'), { timeout: 30_000 }).toBe('=IF(A2>1,"초과","적정")')
    await formulaIn('B2', true)
    await launched.app.evaluate(({ webContents }) => {
      const wc = webContents.getAllWebContents().find((w) => w.getURL().includes('://sheets/'))
      wc?.send('menu:action', 'save')
    })
    await expect(async () => {
      const zip = await JSZip.loadAsync(await readFile(path))
      const xml = async (name: string): Promise<string> =>
        (await zip.file(`xl/worksheets/${name}.xml`)?.async('string')) ?? ''
      const first = await xml('sheet1')
      expect(first).toContain('<f>IF(B2&gt;1,"초과","적정")</f>')
      expect(first).toMatch(/<formula1>(?:"|&quot;)예,아니요(?:"|&quot;)<\/formula1>/)
      expect(await xml('sheet2')).toContain('<f>예산!B2*2</f>')
    }).toPass({ timeout: 20_000 })
  } finally {
    await closeAndSaveVideo(launched, 'sheets-numbered-letters')
  }
})
