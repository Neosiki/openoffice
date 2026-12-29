/** Colors picked from the theme are written as links to it, and stay so when only the transparency changes. */
import { beforeAll, describe, expect, it } from 'vitest'
import {
  addElement,
  addTable,
  createBlankPptx,
  openPptx,
  patchSlideXml,
  resolveSchemePick,
  type OpenedPptx,
} from '@genoffice/pptx-engine'
import { runTxn } from '../src/index'
import type { Op } from '../src/ops/registry'

const LIGHTER = { scheme: 'accent2' as const, lumMod: 40000, lumOff: 60000 }
const NODE = '<a:schemeClr val="accent2"><a:lumMod val="40000"/><a:lumOff val="60000"/>'

let opened: OpenedPptx
let el: string
let table: string
const run = (op: Partial<Op>) => runTxn(opened, { ops: [op as Op] })
const xml = () => patchSlideXml(opened.deck.slides[0]!)
const on = () => ({ target: { slide: 0, el } })
const model = () =>
  opened.deck.slides[0]!.elements.find((e) => e.id === el) as never as {
    fill: { color: string }
    stroke: { fill: { color: string }; width: number }
  }
const ln = () => /<a:ln\b[\s\S]*?<\/a:ln>/.exec(xml())![0]

describe('colors of the theme', () => {
  beforeAll(async () => {
    opened = await openPptx(await createBlankPptx())
    const offset = { x: 0, y: 0, cx: 914400, cy: 914400 }
    table = addTable(opened, 0, { rows: 1, cols: 2, offset })!.elementId
    const slide = opened.deck.slides[0]!
    el = addElement(slide, { kind: 'rect', offset, fillColor: '#111111' }).id
  })

  it('writes an outline as a link and shows its shade', () => {
    expect(
      run({ op: 'setStroke', ...on(), stroke: { colorScheme: LIGHTER, widthEmu: 25400 } }).applied,
    ).toBe(true)
    expect(ln()).toContain(`${NODE}</a:schemeClr>`)
    const shade = resolveSchemePick(opened.archive, opened.deck.slides[0]!, LIGHTER)
    expect(model().stroke.fill.color.toUpperCase()).toBe(shade)
  })

  it('keeps the link when only the transparency of the outline changes', () => {
    expect(run({ op: 'setStroke', ...on(), stroke: { alpha: 0.25 } }).applied).toBe(true)
    expect(ln()).toContain(`${NODE}<a:alpha val="25098"/></a:schemeClr>`)
    expect(model().stroke.fill.color.slice(7).toUpperCase()).toBe('40')
    // and is seen through no more
    run({ op: 'setStroke', ...on(), stroke: { alpha: 1 } })
    expect(ln()).toContain(`${NODE}</a:schemeClr>`)
  })

  it('takes a plain color in place of the link', () => {
    run({ op: 'setStroke', ...on(), stroke: { color: '#FF0000' } })
    expect(ln()).toContain('<a:srgbClr val="FF0000"/>')
    expect(ln()).not.toContain('schemeClr')
    run({ op: 'setStroke', ...on(), stroke: { alpha: 0.5 } })
    expect(ln()).toMatch(/<a:srgbClr val="FF0000"><a:alpha val="50\d*"\/>/)
  })

  it('keeps the link of a fill when only its transparency changes', () => {
    run({ op: 'setFill', ...on(), fill: LIGHTER })
    expect(run({ op: 'setFill', ...on(), fill: { alpha: 0.5 } }).applied).toBe(true)
    expect(xml()).toContain(`${NODE}<a:alpha val="50000"/></a:schemeClr>`)
    expect(model().fill.color.slice(7).toUpperCase()).toBe('80')
    run({ op: 'setFill', ...on(), fill: { alpha: 1 } })
    expect(xml()).toContain(`<a:solidFill>${NODE}</a:schemeClr></a:solidFill>`)
  })

  it('has no transparency to change without a solid fill', () => {
    run({ op: 'setFill', ...on(), fill: 'none' })
    expect(run({ op: 'setFill', ...on(), fill: { alpha: 0.5 } }).applied).toBe(false)
    expect(run({ op: 'setFill', ...on(), fill: { alpha: 2 } }).applied).toBe(false)
  })

  it('shades cells and draws borders in colors of the theme', () => {
    const target = { slide: 0, el: table }
    expect(
      run({ op: 'setTableStyle', target, shadingScheme: LIGHTER, cells: [{ row: 0, col: 1 }] })
        .applied,
    ).toBe(true)
    expect(
      run({ op: 'setTableStyle', target, borderScheme: { scheme: 'accent3' }, borderPreset: 'all' })
        .applied,
    ).toBe(true)
    const cells = xml().match(/<a:tc>[\s\S]*?<\/a:tc>/g)!
    expect(cells[0]).not.toContain(NODE)
    expect(cells[1]).toContain(`<a:solidFill>${NODE}</a:schemeClr></a:solidFill></a:tcPr>`)
    expect(cells[0]).toMatch(/<a:lnL [^>]*><a:solidFill><a:schemeClr val="accent3"\/>/)
  })

  it('gives a slide a background of the theme', () => {
    expect(
      run({ op: 'setBackground', target: { slide: 0 }, kind: 'solid', scheme: { scheme: 'bg2' } })
        .applied,
    ).toBe(true)
    expect(xml()).toContain('<p:bgPr><a:solidFill><a:schemeClr val="bg2"/></a:solidFill>')
  })

  it('refuses a color that is none of the theme', () => {
    for (const op of [
      { op: 'setStroke', ...on(), stroke: { colorScheme: { scheme: 'accent9' } } },
      { op: 'setBackground', target: { slide: 0 }, kind: 'solid', scheme: { scheme: 'red' } },
      { op: 'setTableStyle', target: { slide: 0, el: table }, shadingScheme: { scheme: 'x' } },
    ])
      expect(run(op as never).applied).toBe(false)
  })
})

describe('the color of the style a shape was drawn with', () => {
  it('stays a link when the shape is made transparent', async () => {
    const deck = await openPptx(await createBlankPptx())
    const r = runTxn(deck, {
      ops: [
        {
          op: 'insertObject',
          target: { slide: 0 },
          kind: 'rect',
          offset: { x: 0, y: 0, cx: 914400, cy: 914400 },
        } as never,
      ],
    })
    const id = r.records![0]!.created![0]!
    const target = { slide: 0, el: id }
    expect(
      runTxn(deck, {
        ops: [
          { op: 'setFill', target, fill: { alpha: 0.5 } } as never,
          { op: 'setStroke', target, stroke: { alpha: 0.5 } } as never,
        ],
      }).applied,
    ).toBe(true)
    const out = patchSlideXml(deck.deck.slides[0]!)
    expect(out).toMatch(
      /<a:solidFill><a:schemeClr val="accent1"><a:alpha val="50000"\/><\/a:schemeClr>/,
    )
    expect(/<a:ln\b[\s\S]*?<\/a:ln>/.exec(out)![0]).toContain('<a:schemeClr val="accent1">')
  })
})
