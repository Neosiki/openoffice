/** The texts that cells show, for the search, the filters and CSV files, which read whole columns. */
import {
  CellValueType,
  numfmt,
  type ICellData,
  type Workbook,
  type Worksheet,
} from '@univerjs/core'
import { ERROR_TYPE_SET, type ErrorType } from '@univerjs/engine-formula'
import { SheetsNumfmtCellContentController } from '@univerjs/sheets-numfmt'

import { shownUnder, yenLiteralDisplay } from './numfmt-fix'
import type { UniverRuntime } from './univer-state'

export interface ShownTextOptions {
  /** The workbook counts days from 1904. */
  readonly date1904?: boolean | undefined
  /**
   * Numbers without a format: as Excel shows them where there is room, with 11
   * digits at most, or with all the digits they have.
   */
  readonly digits?: 'shown' | 'all'
}

/** How a cell's own format has its values shown; null: as they are. */
interface Look {
  readonly pattern: string
  /** Texts too: the format has a part for them. */
  readonly forText: boolean
  readonly font: string | undefined
  readonly known: Map<string | number, string>
}

/// Texts a format remembers before it starts over.
const MOST_KNOWN = 200_000

/** A number with the digits it has: 15, as many as Excel keeps of any. */
export function allDigits(value: number): string {
  const text = String(Number(value.toPrecision(15)))
  const [mantissa, exponent] = text.split('e')
  if (exponent === undefined) return text
  const digits = exponent.replace(/^[+-]/, '').padStart(2, '0')
  return `${mantissa}E${exponent.startsWith('-') ? '-' : '+'}${digits}`
}

const PLAIN_LIMIT = 1e11
const generalText = (value: number): string =>
  Number.isInteger(value) && Math.abs(value) < PLAIN_LIMIT
    ? String(value)
    : String(numfmt.format('General', value))

/**
 * What cells show in columns with room for it, worked out once per format and
 * value. Univer composes each cell for it, a few microseconds a cell and
 * seconds for a long column, and fits it into the column: a long number
 * shortened, "####", or an amount pushed to the edge are not what it holds.
 */
export function shownTextReader(
  runtime: UniverRuntime,
  sheet: Worksheet,
  workbook: Workbook,
  { date1904 = false, digits = 'shown' }: ShownTextOptions = {},
) {
  const { locale } = runtime.univer.__getInjector().get(SheetsNumfmtCellContentController)
  const styles = workbook.getStyles()
  const looks = new Map<string, Look | null>()
  const general = digits === 'all' ? allDigits : generalText

  const lookOf = (cell: ICellData, column: number): Look | null => {
    const above = sheet.getColumnStyle(column)
    const own = typeof cell.s === 'string' ? cell.s : cell.s ? JSON.stringify(cell.s) : ''
    const key = above ? `${own}|${column}` : own
    const found = looks.get(key)
    if (found !== undefined) return found
    const style = above
      ? sheet.getComposedCellStyleByCellData(-1, column, cell)
      : styles.getStyleByCell(cell)
    const pattern = style?.n?.pattern
    const look: Look | null =
      pattern && pattern !== 'General' && pattern !== '@'
        ? {
            pattern,
            forText: shownUnder(pattern, 'a', locale) !== 'a',
            font: style?.ff ?? undefined,
            known: new Map(),
          }
        : null
    looks.set(key, look)
    return look
  }

  const under = (look: Look, value: string | number, isSerial: boolean): string => {
    const key = isSerial ? `day ${value}` : value
    let text = look.known.get(key)
    if (text !== undefined) return text
    text = shownUnder(look.pattern, value, locale, isSerial)
    text = yenLiteralDisplay(look.pattern, text, look.font) ?? text
    // Formats have hard spaces, so that a line does not break there.
    text = text.replaceAll('\u00a0', ' ')
    if (look.known.size > MOST_KNOWN) look.known.clear()
    look.known.set(key, text)
    return text
  }

  return (cell: ICellData, column: number): string | null => {
    const { v, t, p } = cell
    const rich = p?.body?.dataStream
    if (rich !== undefined) return rich
    if (typeof v === 'boolean' || (typeof v === 'number' && t === CellValueType.BOOLEAN)) {
      return v ? 'TRUE' : 'FALSE'
    }
    if (typeof v === 'string') {
      // An edit may leave a number written out.
      const isNumber = t === CellValueType.NUMBER && v !== '' && Number.isFinite(Number(v))
      if (isNumber) return textOf(Number(v), cell, column)
      if (t === CellValueType.FORCE_STRING || ERROR_TYPE_SET.has(v as ErrorType)) return v
      const look = lookOf(cell, column)
      return look?.forText ? under(look, v, false) : v
    }
    return typeof v === 'number' ? textOf(v, cell, column) : null
  }

  function textOf(value: number, cell: ICellData, column: number): string {
    const look = lookOf(cell, column)
    if (!look) return general(value)
    // The engine's own dates count from 1900 whatever the workbook does.
    return under(look, value, date1904 && cell.f == null && cell.si == null)
  }
}
