/** setTableStyle: the border commands and their pen; the definition of a built-in style goes into the file. */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createBlankPptx,
  openPptx,
  type OpenedPptx,
  type TableElement,
} from '@genoffice/pptx-engine'
import { runTxn } from '../src/ops/executor'
import '../src/ops/index'

let opened: OpenedPptx
const table = () =>
  opened.deck.slides[0]!.elements.find((el) => el.type === 'table') as TableElement
const run = (op: Record<string, unknown>) =>
  runTxn(opened, { ops: [{ target: { slide: 0, el: table()?.id }, ...op } as never] })
const style = (fields: Record<string, unknown>) => run({ op: 'setTableStyle', ...fields })
const styles = () => opened.archive.readText('ppt/tableStyles.xml') ?? ''

beforeEach(async () => {
  opened = await openPptx(await createBlankPptx())
  const offset = { x: 0, y: 0, cx: 2743200, cy: 1828800 }
  const add = { op: 'addTable', target: { slide: 0 }, rows: 3, cols: 3, offset }
  expect(runTxn(opened, { ops: [add] }).applied).toBe(true)
})

describe('setTableStyle borders', () => {
  it('takes one side of the cells given and the dash of the pen', () => {
    const cells = [{ row: 1, col: 1 }]
    expect(
      style({ borderPreset: 'bottom', borderDash: 'sysDot', borderWidthPt: 2.25, cells }).applied,
    ).toBe(true)
    const xml = table().anchor.originalXml
    expect(xml.match(/<a:lnB w="28575"[^>]*>(?:(?!<\/a:lnB>).)*sysDot/g)).toHaveLength(1)
    expect(xml.match(/<a:lnT /g)).toHaveLength(1)
    expect(xml).not.toContain('<a:lnL ')
  })

  it('draws all lines for a color alone, and takes them away again with borderToggle', () => {
    const pen = { borderPreset: 'all', borderColor: '#AA0000', borderToggle: true }
    expect(style({ borderColor: '#AA0000' }).applied).toBe(true)
    expect(table().anchor.originalXml.match(/<a:srgbClr val="AA0000"\/>/g)).toHaveLength(36)
    expect(style(pen).applied).toBe(true)
    expect(table().anchor.originalXml).not.toContain('AA0000')
  })

  it.each([{ borderPreset: 'middle' }, { borderDash: 'dotted' }])('refuses %o', (fields) => {
    expect(style(fields).applied).toBe(false)
  })
})

describe('the definition of a built-in table style', () => {
  it('is in the file once for the style of a new table and for one that is picked', () => {
    const count = (name: string) => styles().split(`styleName="${name}"`).length - 1
    expect(count('Medium Style 2 - Accent 1')).toBe(1)
    expect(style({ styleId: 'Dark Style 1 - Accent 3' }).applied).toBe(true)
    expect(style({ styleId: 'Medium Style 2 - Accent 1' }).applied).toBe(true)
    expect(style({ styleId: 'Dark Style 1 - Accent 3' }).applied).toBe(true)
    expect([count('Medium Style 2 - Accent 1'), count('Dark Style 1 - Accent 3')]).toEqual([1, 1])
  })
})

describe('setTransform on a table', () => {
  it('scaleText makes the text and the margins grow with the grid', () => {
    const grow = (scaleText: unknown) =>
      run({
        op: 'setTransform',
        box: { x: 0, y: 0, cx: 4114800, cy: 2743200 },
        resizeTableGrid: true,
        scaleText,
      })
    expect(grow(0).applied).toBe(false)
    expect(grow(1.5).applied).toBe(true)
    expect(table().colWidths).toEqual([1371600, 1371600, 1371600])
    expect(table().anchor.originalXml).toContain('sz="2700"')
    expect(table().rows[0]![0]!.text!.insets).toEqual({ l: 137160, r: 137160, t: 68580, b: 68580 })
  })
})

describe('setTransform on a table', () => {
  it('moves it but never turns it, as PowerPoint would not show that', () => {
    const box = { x: 100, y: 200, cx: 2743200, cy: 1828800 }
    const r = run({ op: 'setTransform', box, rotDeg: 30 })
    expect(r.records?.[0]?.after).toEqual({ ...box, rotDeg: 0 })
    expect(table().transform).toMatchObject({ offset: box, rot: 0 })
  })
})
