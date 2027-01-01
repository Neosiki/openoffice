/**
 * How a workbook shows its numbers: the format of each cell style, what a number is there, and
 * what a person reads in the cell.
 */
import { formatCategoryLabel } from '@genoffice/xlsx-gateway/domain/chart-visual'
import type { OfficeFile } from './ooxml'
import { bareCode, formatKind, readSerial, type DateKind } from './sheet-dates'
import { scanXml } from './xml-text'

/** What a cell of this format holds; `any`: nothing says so */
export type ShownKind = DateKind | 'number' | 'percent' | 'text' | 'any'

export interface NumberFormat {
  /** The code; undefined for a date format that looks different in each language of the program */
  code: string | undefined
  kind: ShownKind
  date: DateKind | 'any' | null
}

/** The formats a file names without spelling them out (ECMA-376 part 1, 18.8.30), without the dates */
const BUILT_IN: ReadonlyMap<number, string> = new Map([
  [0, 'General'],
  [1, '0'],
  [2, '0.00'],
  [3, '#,##0'],
  [4, '#,##0.00'],
  [5, '#,##0;-#,##0'],
  [6, '#,##0;[Red]-#,##0'],
  [7, '#,##0.00;-#,##0.00'],
  [8, '#,##0.00;[Red]-#,##0.00'],
  [9, '0%'],
  [10, '0.00%'],
  [11, '0.00E+00'],
  [12, '# ?/?'],
  [13, '# ??/??'],
  [37, '#,##0;(#,##0)'],
  [38, '#,##0;[Red](#,##0)'],
  [39, '#,##0.00;(#,##0.00)'],
  [40, '#,##0.00;[Red](#,##0.00)'],
  [41, '#,##0'],
  [42, '#,##0'],
  [43, '#,##0.00'],
  [44, '#,##0.00'],
  [45, 'mm:ss'],
  [46, '[h]:mm:ss'],
  [47, 'mm:ss.0'],
  [48, '##0.0E+0'],
  [49, '@'],
])

function kindOf(code: string | undefined, date: DateKind | 'any' | null): ShownKind {
  if (date) return date === 'any' ? 'date' : date
  const bare = bareCode(code ?? 'General').replace(/\[[^\]]*\]/g, '')
  if (bare.trim() === '@') return 'text'
  if (bare.includes('%')) return 'percent'
  return /[0#?]/.test(bare) ? 'number' : 'any'
}

/** By the number a cell names its style with */
export function readNumberFormats(file: OfficeFile, main: string): NumberFormat[] {
  const [part] = file.related(main, 'styles')
  if (!part) return []
  const codes = new Map<number, string>()
  const out: NumberFormat[] = []
  scanXml(file.xml(part), {
    elements: {
      's:numFmt': {
        open: (tag) => codes.set(Number(tag.attr('numFmtId')), tag.attr('formatCode') ?? ''),
      },
      's:xf': {
        open: (tag) => {
          if (tag.parent !== 's:cellXfs') return
          const id = Number(tag.attr('numFmtId') ?? 0)
          const date = formatKind(id, codes.get(id))
          const code = codes.get(id) ?? (date ? undefined : (BUILT_IN.get(id) ?? 'General'))
          out.push({ code, kind: kindOf(code, date), date })
        },
      },
    },
  })
  return out
}

export const GENERAL: NumberFormat = { code: 'General', kind: 'any', date: null }

/** `#,##0,` shows 1,200 for 1,200,000 */
export const isScaled = ({ code = '' }: NumberFormat): boolean =>
  /[0#?],+(?![0#?,])/.test(bareCode(code))

/** Names of months and days come in the language the format is written in */
const localeOf = (code: string) => (/[\uac00-\ud7a3]|aaa/i.test(code) ? 'ko-KR' : undefined)

/** Days between the two ways of counting them */
const DAYS_1904 = 1462

/** As the program shows it in a cell that is wide enough */
export function shownNumber(
  serial: number,
  { code, date }: NumberFormat,
  from1904: boolean,
): string {
  if (code === undefined) return readSerial(serial, date ?? 'any', from1904)?.text ?? String(serial)
  if (code === 'General') {
    return Number.isInteger(serial) ? String(serial) : String(Number(serial.toPrecision(11)))
  }
  const counted = from1904 && (date === 'date' || date === 'datetime') ? serial + DAYS_1904 : serial
  return formatCategoryLabel(String(counted), code, localeOf(code)).trim()
}
