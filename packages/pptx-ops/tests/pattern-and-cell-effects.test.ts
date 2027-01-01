/** Pattern fills of shapes, cells and pages, the bevels of cells and the effects of a table. */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addElement,
  addTable,
  createBlankPptx,
  groupElements,
  openPptx,
  patchSlideXml,
  resolveSchemePick,
  savePptx,
  type OpenedPptx,
  type TableElement,
  type TextElement,
} from '@genoffice/pptx-engine'
import { runTxn } from '../src/index'
import type { Op } from '../src/ops/registry'

let opened: OpenedPptx
let el: string
let other: string
let table: string
const slide = () => opened.deck.slides[0]!
const xml = () => patchSlideXml(slide())
const one = (id: string) => slide().elements.find((e) => e.id === id)!
const run = (op: Record<string, unknown>) => {
  expect(runTxn(opened, { ops: [op as Op] }).failures ?? []).toEqual([])
}
const refused = (op: Record<string, unknown>) =>
  runTxn(opened, { ops: [op as Op] }).failures?.[0]?.error ?? ''
const on = (id: string) => ({ target: { slide: 0, el: id } })
const scheme = (name: 'accent1' | 'bg1' | 'accent2') =>
  resolveSchemePick(opened.archive, slide(), { scheme: name })
const cells = () => xml().match(/<a:tcPr(?:\s[^>]*)?(?:\/>|>.*?<\/a:tcPr>)/gs)!
const tblPr = () => /<a:tblPr.*?<\/a:tblPr>/s.exec(xml())![0]

beforeEach(async () => {
  opened = await openPptx(await createBlankPptx())
  const offset = { x: 0, y: 0, cx: 914400, cy: 914400 }
  table = addTable(opened, 0, { rows: 2, cols: 2, offset })!.elementId
  el = addElement(slide(), { kind: 'rect', offset, fillColor: '#111111' }).id
  other = addElement(slide(), { kind: 'rect', offset, fillColor: '#222222' }).id
})

describe('a pattern as a fill', () => {
  it('starts with the two colors PowerPoint starts with, whatever the fill was', () => {
    run({ op: 'setFill', ...on(el), fill: { pattern: 'pct5' } })
    expect(xml()).toContain(
      '<a:pattFill prst="pct5"><a:fgClr><a:schemeClr val="accent1"/></a:fgClr><a:bgClr><a:schemeClr val="bg1"/></a:bgClr></a:pattFill>',
    )
    expect((one(el) as TextElement).fill).toEqual({
      type: 'pattern',
      preset: 'pct5',
      fg: scheme('accent1'),
      bg: scheme('bg1'),
    })
  })

  it('keeps what a later pick leaves out, down to the link to the theme', async () => {
    run({ op: 'setFill', ...on(el), fill: { pattern: 'pct5', fg: { scheme: 'accent2' } } })
    run({ op: 'setFill', ...on(el), fill: { pattern: 'weave', bg: '#FFEE00' } })
    expect(xml()).toContain(
      '<a:pattFill prst="weave"><a:fgClr><a:schemeClr val="accent2"/></a:fgClr><a:bgClr><a:srgbClr val="FFEE00"/></a:bgClr></a:pattFill>',
    )
    const shown = (one(el) as TextElement).fill
    expect(shown).toMatchObject({ fg: scheme('accent2'), bg: '#FFEE00' })
    const again = await openPptx(await savePptx(opened))
    expect((again.deck.slides[0]!.elements.at(-2) as TextElement).fill).toEqual(shown)
  })

  it('goes to a member of a group too', () => {
    const id = groupElements(opened, 0, [el, other])!.groupId
    const member = (one(id) as unknown as { children: Array<{ id: string }> }).children[0]!.id
    run({ op: 'setFill', ...on(member), group: id, fill: { pattern: 'lgCheck' } })
    expect(xml()).toContain('<a:pattFill prst="lgCheck">')
  })

  it('fills a page, and the plate over it gets out of the way', () => {
    const { cx, cy } = opened.deck.size
    const plate = addElement(slide(), {
      kind: 'rect',
      offset: { x: 0, y: 0, cx, cy },
      fillColor: '#123456',
    }).id
    run({ op: 'setBackground', target: { slide: 0 }, kind: 'pattern', pattern: 'dotGrid' })
    expect(xml()).toMatch(/<p:bgPr><a:pattFill prst="dotGrid">.*?<\/a:pattFill><a:effectLst\/>/)
    expect(slide().background).toMatchObject({ type: 'pattern', preset: 'dotGrid' })
    expect((one(plate) as TextElement).fill).toEqual({ type: 'none' })
    run({
      op: 'setBackground',
      target: { slide: 0 },
      kind: 'pattern',
      pattern: 'cross',
      bg: '#000000',
    })
    expect(xml()).toContain(
      '<a:pattFill prst="cross"><a:fgClr><a:schemeClr val="accent1"/></a:fgClr><a:bgClr><a:srgbClr val="000000"/>',
    )
  })

  it('refuses a pattern there is not and a color that is none', () => {
    expect(refused({ op: 'setFill', ...on(el), fill: { pattern: 'stripes' } })).toContain(
      'ltDnDiag',
    )
    expect(refused({ op: 'setFill', ...on(el), fill: { pattern: 'pct5', fg: 'red' } })).toContain(
      'fill.fg',
    )
    expect(
      refused({ op: 'setFill', ...on(el), fill: { pattern: 'pct5', bg: { scheme: 'x' } } }),
    ).toContain('fill.bg.scheme')
  })
})

describe('the cells of a table', () => {
  it('take a pattern, each keeping the colors it has', () => {
    const cell = [{ row: 0, col: 0 }]
    run({
      op: 'setTableStyle',
      ...on(table),
      shadingPattern: { pattern: 'pct5', fg: '#00FF00' },
      cells: cell,
    })
    run({ op: 'setTableStyle', ...on(table), shadingPattern: { pattern: 'wave' } })
    expect(cells()[0]).toContain('<a:pattFill prst="wave"><a:fgClr><a:srgbClr val="00FF00"/>')
    expect(cells()[3]).toContain('<a:pattFill prst="wave"><a:fgClr><a:schemeClr val="accent1"/>')
    run({ op: 'setTableStyle', ...on(table), shadingColor: '#ABCDEF' })
    expect(xml()).not.toContain('pattFill')
  })

  it('take a bevel between their lines and their fill, and give it back', () => {
    run({
      op: 'setTableStyle',
      ...on(table),
      shadingColor: '#ABCDEF',
      borderPreset: 'all',
      cellBevel: 'softRound',
    })
    expect(cells()[0]).toMatch(
      /<\/a:lnB><a:cell3D prstMaterial="dkEdge"><a:bevel w="77470" h="12700" prst="softRound"\/><a:lightRig rig="flood" dir="t"\/><\/a:cell3D><a:solidFill>/,
    )
    run({ op: 'setTableStyle', ...on(table), cellBevel: 'circle', cells: [{ row: 1, col: 1 }] })
    expect(cells()[3]).toContain('<a:cell3D prstMaterial="dkEdge"><a:bevel/><a:lightRig')
    expect(cells()[0]).toContain('softRound')
    run({ op: 'setTableStyle', ...on(table), cellBevel: 'none' })
    expect(xml()).not.toContain('cell3D')
    expect(refused({ op: 'setTableStyle', ...on(table), cellBevel: 'constructor' })).toContain(
      'artDeco',
    )
  })
})

describe('the effects of a table', () => {
  const shadow = { color: '#00000066', blurRad: 50800, dist: 38100, dirDeg: 45, algn: 'tl' }
  const reflection = { blurRad: 6350, startA: 0.5, endPos: 0.35, dist: 0 }

  it('are a list ahead of its style, and an empty one when the last goes', async () => {
    run({ op: 'setEffects', ...on(table), effects: { shadow } })
    run({ op: 'setEffects', ...on(table), effects: { reflection } })
    expect(tblPr()).toMatch(
      /^<a:tblPr[^>]*><a:effectLst><a:outerShdw .*?<\/a:outerShdw><a:reflection [^>]*\/><\/a:effectLst><a:tableStyleId>/,
    )
    expect(one(table)).toMatchObject({ shadow: { dist: 38100 }, reflection: { endPos: 0.35 } })
    const again = await openPptx(await savePptx(opened))
    const read = again.deck.slides[0]!.elements.find((e) => e.type === 'table') as TableElement
    expect(read.shadow).toMatchObject({ dist: 38100, dirDeg: 45 })
    expect(read.reflection).toMatchObject({ startA: 0.5 })
    run({ op: 'setEffects', ...on(table), effects: { shadow: null, reflection: null } })
    expect(tblPr()).toContain('><a:effectLst/><a:tableStyleId>')
    expect((one(table) as TableElement).shadow).toBeUndefined()
  })

  it('are only the two a table has', () => {
    expect(
      refused({
        op: 'setEffects',
        ...on(table),
        effects: { glow: { color: '#FF0000', radius: 1 } },
      }),
    ).toContain('does not support effects')
  })

  it('come from its style until it has a list of its own', async () => {
    run({ op: 'setTableStyle', ...on(table), styleId: 'Themed Style 2 - Accent 1' })
    const theme = 'ppt/theme/theme1.xml'
    const styles = opened.archive
      .readText(theme)!
      .replace(
        /<a:effectStyleLst>[\s\S]*<\/a:effectStyleLst>/,
        `<a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(2)}<a:effectStyle><a:effectLst><a:outerShdw blurRad="57150" dist="19050" dir="5400000"><a:srgbClr val="000000"/></a:outerShdw></a:effectLst></a:effectStyle></a:effectStyleLst>`,
      )
    opened.archive.entries.set(theme, Buffer.from(styles))
    const read = async () =>
      (await openPptx(await savePptx(opened))).deck.slides[0]!.elements.find(
        (e) => e.type === 'table',
      ) as TableElement
    expect((await read()).shadow).toMatchObject({ blurRad: 57150, dirDeg: 90 })
    run({ op: 'setEffects', ...on(table), effects: { shadow: null } })
    expect((await read()).shadow).toBeUndefined()
  })
})
