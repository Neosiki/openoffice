/**
 * add_chart's gate counts what the chart actually reads (genoffice#2835). With
 * `columns`, only the named columns are charted — the cells between them never
 * reach the visual — so a wide table with two named columns is cheap. The gate
 * itself is as wide as Excel: a dozen series as long as the sheet.
 */
import { describe, expect, it } from 'vitest'
import { parseRange, columnLabel } from '@genoffice/xlsx-gateway/domain/cell-address'
import { buildChartVisual, chartCellLimitError } from '@genoffice/xlsx-gateway/domain/chart-visual'
import { InMemoryWorkbookAdapter } from '@genoffice/xlsx-gateway/domain/in-memory-workbook'
import type { WorkbookSnapshot } from '@genoffice/xlsx-gateway/domain/workbook.types'

const ROWS = 251 // header + 250 data rows
const COLS = 10 // A..J, so the whole rectangle is 2510 cells

/** A = Date labels, J = Revenue numbers; the eight columns between are noise. */
function wideGrid(): (string | number)[][] {
  return Array.from({ length: ROWS }, (_, row) =>
    Array.from({ length: COLS }, (_, col) =>
      row === 0
        ? col === 0
          ? 'Date'
          : col === 9
            ? 'Revenue'
            : `Col${col}`
        : col === 0
          ? `Day ${row}`
          : col === 9
            ? row * 1.5
            : `noise-${row}-${col}`,
    ),
  )
}

function wideSnapshot(): WorkbookSnapshot {
  const cells: Record<string, { value: string | number }> = {}
  for (const [rowIndex, row] of wideGrid().entries()) {
    for (const [col, value] of row.entries()) {
      cells[`${columnLabel(col)}${rowIndex + 1}`] = { value }
    }
  }
  return {
    revision: 0,
    sheets: [{ id: 'sheet-1', name: 'Sheet1', cells }],
  }
}

const range = `A1:J${ROWS}`
const chart = (columns?: readonly string[]) => ({
  id: 'chart-1',
  sheetId: 'sheet-1',
  sheetName: 'Sheet1',
  chartType: 'line' as const,
  dataRange: range,
  ...(columns ? { columns } : {}),
  values: wideGrid(),
})

describe('chartCellLimitError', () => {
  const sheet = parseRange('A1:Z1048576')

  it('counts only the named columns when they are given', () => {
    expect(chartCellLimitError(sheet, ['A', 'Z'])).toBeNull()
    expect(chartCellLimitError(sheet)).toBe('add_chart dataRange covers more than 13631488 cells.')
  })

  it('takes a dozen series and their labels down the whole sheet, and no more', () => {
    const columns = 'ABCDEFGHIJKLMN'.split('')
    expect(chartCellLimitError(sheet, columns.slice(0, 13))).toBeNull()
    expect(chartCellLimitError(sheet, columns)).toBe(
      'add_chart columns cover more than 13631488 cells.',
    )
  })
})

describe('add_chart with named columns on a wide range', () => {
  it('builds the visual from A and J alone', () => {
    const visual = buildChartVisual(chart(['A', 'J']))
    expect(visual.chart.series).toHaveLength(1)
    expect(visual.chart.series[0]).toMatchObject({ name: 'Revenue' })
    expect(visual.chart.series[0]?.values).toHaveLength(ROWS - 1)
    expect(visual.chart.series[0]?.valuesRef).toBe(`'Sheet1'!$J$2:$J$${ROWS}`)
  })

  it('charts the whole range when columns are absent', () => {
    const { series } = buildChartVisual(chart()).chart
    expect(series).toHaveLength(1)
    expect(series[0]).toMatchObject({ name: 'Revenue' })
    expect(series[0]?.values).toHaveLength(ROWS - 1)
  })

  it('passes the sheets plan and apply', () => {
    const adapter = new InMemoryWorkbookAdapter(wideSnapshot())
    const plan = adapter.plan({
      dslVersion: 1,
      transactionId: 'tx-wide-chart',
      baseRevision: 0,
      summary: 'Chart Revenue by Date',
      operations: [
        {
          op: 'add_chart',
          sheetId: 'sheet-1',
          chartType: 'line',
          dataRange: range,
          columns: ['A', 'J'],
        },
      ],
    })
    adapter.apply(plan)
    const applied = adapter.getSnapshot().sheets[0]?.visuals?.[0]
    expect(applied?.chart.series[0]).toMatchObject({ name: 'Revenue' })
    expect(applied?.chart.series[0]?.values).toHaveLength(ROWS - 1)
  })

  it('refuses a range wider than any chart at plan time', () => {
    const adapter = new InMemoryWorkbookAdapter(wideSnapshot())
    expect(() =>
      adapter.plan({
        dslVersion: 1,
        transactionId: 'tx-wide-chart-no-columns',
        baseRevision: 0,
        summary: 'Chart the whole range',
        operations: [
          {
            op: 'add_chart',
            sheetId: 'sheet-1',
            chartType: 'line',
            dataRange: 'A1:Z1048576',
          },
        ],
      }),
    ).toThrow(/dataRange covers more than 13631488 cells/)
  })
})
