import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  CellValueType,
  ICommandService,
  IUniverInstanceService,
  LocaleType,
  LogLevel,
  Univer,
  UniverInstanceType,
  numfmt,
  type Workbook,
} from '@univerjs/core'
import { INumfmtService, SetRangeValuesCommand, UniverSheetsPlugin } from '@univerjs/sheets'
import { UniverSheetsNumfmtPlugin } from '@univerjs/sheets-numfmt'
import type { Lang } from '@genoffice/i18n'

import { getLang, setModuleLang } from '../src/renderer/i18n/locale'
import { installKoreanDateInput } from '../src/renderer/korean-date-input'
import { parseKoreanTimeText } from '../src/renderer/korean-time'
import { cellReader } from '../src/renderer/outside-paste'

const minutes = (text: string) => {
  const time = parseKoreanTimeText(text)
  return time && Math.round(time.value * 1440)
}

describe('parseKoreanTimeText', () => {
  it('reads both halves of the day', () => {
    expect(minutes('오전 9:30')).toBe(570)
    expect(minutes('오후 2시 30분')).toBe(870)
    expect(minutes('오후2시')).toBe(840)
    expect(minutes('오전 12:00')).toBe(0)
    expect(minutes('오후 12시 5분')).toBe(725)
  })

  it('reads hours up to 23 without a half', () => {
    expect(minutes('14시 30분')).toBe(870)
    expect(minutes('9시05분')).toBe(545)
    expect(parseKoreanTimeText('9시 5분 30초')!.value * 86_400).toBeCloseTo(32_730)
  })

  it('leaves lengths of time, lone hours and what is no time', () => {
    for (const text of [
      '2시간 30분',
      '14시',
      '9:30',
      '오후 13:00',
      '24시 10분',
      '9시 60분',
      '오전',
    ])
      expect(parseKoreanTimeText(text), text).toBeNull()
  })
})

describe('in the grid', () => {
  let univer: Univer
  let dispose: () => void
  let previous: Lang

  beforeAll(() => {
    previous = getLang()
    setModuleLang('ko')
    univer = new Univer({
      locale: LocaleType.EN_US,
      locales: { [LocaleType.EN_US]: {} },
      logLevel: LogLevel.SILENT,
    })
    univer.registerPlugin(UniverSheetsPlugin)
    univer.registerPlugin(UniverSheetsNumfmtPlugin)
    univer.createUnit(UniverInstanceType.UNIVER_SHEET, {
      id: 'wb',
      sheetOrder: ['s1'],
      sheets: { s1: { id: 's1', name: 'Sheet1', rowCount: 5, columnCount: 2, cellData: {} } },
    })
    // a 1904 workbook: its days are other numbers, its times are not
    dispose = installKoreanDateInput({ univer } as never, () => 1462).dispose
  })

  afterAll(() => {
    dispose()
    setModuleLang(previous)
    univer.dispose()
  })

  it('a typed time is a number that shows as it was written', () => {
    const injector = univer.__getInjector()
    injector.get(ICommandService).syncExecuteCommand(SetRangeValuesCommand.id, {
      unitId: 'wb',
      subUnitId: 's1',
      range: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
      value: { v: '오후 2시 30분' },
    })
    const sheet = injector
      .get(IUniverInstanceService)
      .getUnit<Workbook>('wb', UniverInstanceType.UNIVER_SHEET)!
      .getSheetBySheetId('s1')!
    expect(sheet.getCellRaw(0, 0)).toMatchObject({ v: 870 / 1440, t: CellValueType.NUMBER })
    const pattern =
      sheet.getCellStyle(0, 0)?.n?.pattern ??
      injector.get(INumfmtService).getValue('wb', 's1', 0, 0)?.pattern
    expect(numfmt.format(pattern!, 870 / 1440)).toBe('오후 2시 30분')
  })

  it('a pasted one is as well', () => {
    expect(cellReader()('오전 9:30')).toEqual({ value: 570 / 1440, pattern: '[$-412]AM/PM h:mm' })
    expect(cellReader()('14시 30분')).toEqual({ value: 870 / 1440, pattern: 'h"시" mm"분"' })
    expect(cellReader()('2시간 30분')).toEqual({ value: '2시간 30분' })
  })
})
