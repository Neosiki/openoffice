/**
 * NUMBERSTRING in Korean. Every expected text is what Korean Excel 16 returns,
 * down to the code points (it writes four of the formal numerals with
 * compatibility characters, hence the escapes).
 */
import { LocaleType, LogLevel, Univer, UniverInstanceType } from '@univerjs/core'
import { FUniver } from '@univerjs/core/facade'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import '@univerjs/sheets-formula/facade'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { setModuleLang } from '../src/renderer/i18n/locale'
import {
  calculatesNumberString,
  callsDollar,
  callsNumberString,
  forgetWorkbookNumerals,
  installNumberString,
  koreanNumberString,
} from '../src/renderer/number-string'
import {
  formulaCellKeepsCache,
  formulaKeepsCache,
  recalcResultKeepsCache,
} from '../src/renderer/univer-sync'

describe('koreanNumberString', () => {
  it.each([
    [0, '영', '\uF9B2', '영'],
    [10, '일십', '壹\uF973', '일영'],
    [111, '일백일십일', '壹百壹\uF973壹', '일일일'],
    [1001, '일천일', '壹阡壹', '일영영일'],
    [15000, '일만오천', '壹萬伍阡', '일오영영영'],
    [100000, '일십만', '壹\uF973萬', '일영영영영영'],
    [1000000, '일백만', '壹百萬', '일영영영영영영'],
    [2000000, '이백만', '貳百萬', '이영영영영영영'],
    [
      12345678,
      '일천이백삼십사만오천육백칠십팔',
      '壹阡貳百\uF96B\uF973四萬伍阡\uF9D1百七\uF973八',
      '일이삼사오육칠팔',
    ],
    [100000001, '일억일', '壹億壹', '일영영영영영영영일'],
    [1000000010000, '일조일만', '壹兆壹萬', '일영영영영영영영일영영영영'],
    [9999000000000000, '구천구백구십구조', '九阡九百九\uF973九兆', `구구구구${'영'.repeat(12)}`],
  ])('spells %d', (value, words, formal, digits) => {
    expect(koreanNumberString(value, 1)).toBe(words)
    expect(koreanNumberString(value, 2)).toBe(formal)
    expect(koreanNumberString(value, 3)).toBe(digits)
  })

  it('reads the head of a number over 16 digits digit by digit, and rounds it to 15', () => {
    expect(koreanNumberString(10000000000000000, 1)).toBe('일영영영영조')
    expect(koreanNumberString(12345678901234500, 1)).toBe(
      '일이삼사오조육천칠백팔십구억일백이십삼만사천오백',
    )
    expect(koreanNumberString(123456789012345 * 1000 + 678, 3)).toBe(
      '일이삼사오육칠팔구영일이삼사육영영영',
    )
    expect(koreanNumberString(999999999999999 * 10 + 9, 1)).toBe('일영영영영조')
    expect(koreanNumberString(1e23, 1)).toBe(`일${'영'.repeat(11)}조`)
  })
})

describe('the calls it looks for', () => {
  it('finds the functions by name, outside of quoted text', () => {
    expect(callsNumberString('="금액 "&numberstring (B2,1)&"원"')).toBe(true)
    expect(callsNumberString('CONCAT("NUMBERSTRING(",A1)')).toBe(false)
    expect(callsNumberString('MYNUMBERSTRING(A1)')).toBe(false)
    expect(callsDollar('DOLLAR(A1)')).toBe(true)
    expect(callsDollar('DOLLARS(A1)+DOLLARDE(A1,2)')).toBe(false)
  })
})

const FORMULAS: readonly [formula: string, korean: unknown, builtin: unknown][] = [
  ['=NUMBERSTRING(A1,1)', '이백만', '二百万'],
  ['="금 "&NUMBERSTRING(A1,1)&"원정"', '금 이백만원정', '금 二百万원정'],
  ['=NUMBERSTRING(1.5,1)', '이', '二'],
  ['=NUMBERSTRING(TRUE,1)', '일', '一'],
  ['=NUMBERSTRING("5",1.9)', '오', '五'],
  ['=NUMBERSTRING(Z1,1)', '영', '〇'],
  ['=INDEX(NUMBERSTRING(A1:A2,1),2)', '삼십', '三十'],
  ['=NUMBERSTRING(-1,1)', '#NUM!', '#NUM!'],
  ['=NUMBERSTRING(5,4)', '#NUM!', '#NUM!'],
  ['=NUMBERSTRING("abc",1)', '#VALUE!', '#VALUE!'],
  ['=NUMBERSTRING(NA(),1)', '#N/A', '#N/A'],
]

describe('with the engine', () => {
  let univer: Univer
  let installed: { dispose(): void }

  beforeAll(() => {
    univer = new Univer({ locale: LocaleType.EN_US, locales: {}, logLevel: LogLevel.SILENT })
    univer.registerPlugin(UniverFormulaEnginePlugin)
    univer.registerPlugin(UniverSheetsPlugin)
    univer.registerPlugin(UniverSheetsFormulaPlugin)
    const api = FUniver.newAPI(univer)
    installed = installNumberString({ univer, univerAPI: api } as never)
  })
  beforeEach(() => {
    forgetWorkbookNumerals()
  })
  afterEach(() => {
    setModuleLang('en')
    forgetWorkbookNumerals()
  })
  afterAll(() => {
    installed.dispose()
    univer.dispose()
  })

  async function results(id: string): Promise<unknown[]> {
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
      id,
      sheetOrder: ['s'],
      sheets: {
        s: {
          id: 's',
          name: 'Sheet1',
          rowCount: 50,
          columnCount: 30,
          cellData: { 0: { 0: { v: 2000000 } }, 1: { 0: { v: 30 } } },
        },
      },
    })
    const api = FUniver.newAPI(univer)
    const sheet = api.getUniverSheet(id)!.getSheetBySheetId('s')!
    FORMULAS.forEach(([formula], row) => sheet.getRange(row, 3).setFormula(formula))
    api.getFormula().executeCalculation()
    const shown = () => FORMULAS.map((_entry, row) => sheet.getRange(row, 3).getCellData()?.v)
    await expect.poll(() => shown().every((v) => v != null), { timeout: 10_000 }).toBe(true)
    return shown()
  }

  it('writes Korean on a Korean screen, with the errors of Excel', async () => {
    setModuleLang('ko')
    expect(await results('ko')).toEqual(FORMULAS.map(([, korean]) => korean))
  }, 20_000)

  it('leaves the builtin alone on any other screen', async () => {
    expect(await results('en')).toEqual(FORMULAS.map(([, , builtin]) => builtin))
  }, 20_000)

  it('lets the engine calculate the formula only where it writes the right numerals', () => {
    const formula = 'NUMBERSTRING(A1,1)'
    expect(calculatesNumberString()).toBe(false)
    expect(formulaKeepsCache(formula)).toBe(true)
    setModuleLang('ko')
    expect(formulaKeepsCache(formula)).toBe(false)
    expect(formulaKeepsCache(`${formula}&DOLLAR(A1)`)).toBe(true)
  })

  it('takes a workbook for Korean by the results it was saved with', () => {
    const cell = (value: string) => ({ formula: 'NUMBERSTRING(A1,1)', value })
    expect(formulaCellKeepsCache(cell('一百万'))).toBe(true)
    expect(formulaCellKeepsCache({ formula: 'A1&"원"', value: '1원' })).toBe(false)
    expect(calculatesNumberString()).toBe(false)
    expect(formulaCellKeepsCache(cell('일백만'))).toBe(false)
    expect(calculatesNumberString()).toBe(true)
    forgetWorkbookNumerals()
    expect(formulaKeepsCache('NUMBERSTRING(A1,1)')).toBe(true)
  })

  it('never takes the sidecar result, whose engine lacks the function', () => {
    setModuleLang('ko')
    expect(recalcResultKeepsCache('', 'IFERROR(NUMBERSTRING(A1,1),"")', '일백만', true)).toBe(true)
  })
})
