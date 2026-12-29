/** The look of a new chart, against what PowerPoint writes for the same kind (read 2026-12-28). */
import { describe, expect, it } from 'vitest'
import { addChart, createBlankPptx, editChartElement, openPptx, savePptx } from '../src/index'
import type { NewChartKind, NewChartOptions } from '../src/chart-insert'

const GREY_LINE = (mod: number) =>
  `<a:ln w="9525" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="tx1"><a:lumMod val="${mod}000"/><a:lumOff val="${100 - mod}000"/>`

async function chart(kind: NewChartKind, over: Partial<NewChartOptions> = {}) {
  const opened = await openPptx(await createBlankPptx())
  const r = addChart(opened, 0, {
    kind,
    title: 'T',
    gridlines: true,
    categories: ['a', 'b', 'c'],
    series: [
      { name: 's', values: [1, 2, 3] },
      { name: 't', values: [3, 1, 2] },
    ],
    offset: { x: 0, y: 0, cx: 6096000, cy: 4064000 },
    officeStyle: true,
    ...over,
  })!
  const path = [...opened.archive.entries.keys()].find((p) => /charts\/chart\d+\.xml$/.test(p))!
  return { opened, id: r.elementId, xml: () => opened.archive.readText(path)! }
}
const axis = (xml: string, which: 'cat' | 'val' | 'ser') =>
  new RegExp(`<c:${which}Ax>.*?</c:${which}Ax>`, 's').exec(xml)![0]
const lineOf = (ax: string) => {
  const own = ax.replace(/<c:majorGridlines>.*?<\/c:majorGridlines>/s, '')
  return /<c:spPr><a:noFill\/>(.*?)<a:effectLst\/>/s.exec(own)![1]!
}
const tickOf = (ax: string) => /<c:majorTickMark val="(\w+)"/.exec(ax)![1]

describe('a new chart as PowerPoint gives it', () => {
  it.each([
    ['bar', 'grey', 'none', 'between'],
    ['lineMarkers', 'grey', 'none', 'between'],
    ['area', 'grey', 'out', 'midCat'],
    ['bar3D', 'none', 'none', 'between'],
    ['line3D', 'grey', 'out', 'between'],
    ['stockHLC', 'grey', 'out', 'between'],
    ['surface3D', 'grey', 'out', 'midCat'],
    // columns share the plot: they stand between the ticks
    ['comboAreaColumn', 'grey', 'out', 'between'],
  ] as const)('%s: its axes', async (kind, line, ticks, meets) => {
    const { xml } = await chart(kind, {
      series: ['h', 'l', 'c'].map((name) => ({ name, values: [3, 1, 2] })),
    })
    const cat = axis(xml(), 'cat')
    const val = axis(xml(), 'val')
    if (line === 'grey') expect(lineOf(cat)).toContain(GREY_LINE(15))
    else expect(lineOf(cat)).toBe('<a:ln><a:noFill/></a:ln>')
    expect(tickOf(cat)).toBe(ticks)
    expect(lineOf(val)).toBe('<a:ln><a:noFill/></a:ln>')
    expect(tickOf(val)).toBe('none')
    expect(val).toContain(`<c:majorGridlines><c:spPr>${GREY_LINE(15)}`)
    expect(val).toContain(`<c:crossBetween val="${meets}"/></c:valAx>`)
    expect(cat).toContain('sz="1197"')
  })

  it('a scatter chart has a darker line on both axes', async () => {
    const { xml } = await chart('scatterMarkers', { categories: ['1', '2', '3'] })
    for (const ax of xml().match(/<c:valAx>.*?<\/c:valAx>/gs)!)
      expect(lineOf(ax)).toContain(GREY_LINE(25))
  })

  it('writes grey text, the title larger, or the colour and size it is given', async () => {
    const plain = (await chart('bar')).xml()
    expect(plain).toMatch(/<c:title>.*sz="1862".*<\/c:title><c:autoTitleDeleted/s)
    const chosen = (await chart('bar', { textColor: '#FF0000', textSizePt: 9 })).xml()
    expect(axis(chosen, 'cat')).toContain('sz="900"')
    expect(axis(chosen, 'cat')).toContain('<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>')
  })

  it('sets the slices of a pie apart with a line of the background', async () => {
    const { xml } = await chart('pie', { pointColors: [['#112233']] })
    const edge = '<a:ln w="19050"><a:solidFill><a:schemeClr val="lt1"/></a:solidFill></a:ln>'
    // of both series, and of the slice with a colour of its own
    expect(xml().split(edge)).toHaveLength(4)
  })

  it('is kept by every edit, with nothing left to write on too', async () => {
    const { opened, id, xml } = await chart('pie')
    expect(editChartElement(opened, 0, id, { title: '', legendPos: 'none' })).toBe(true)
    const again = await openPptx(await savePptx(opened))
    const el = again.deck.slides[0]!.elements.find((e) => e.type === 'chart')!
    expect(editChartElement(again, 0, el.id, { title: 'Back', legendPos: 'b' })).toBe(true)
    expect(xml()).not.toContain('<c:legend>')
    const path = [...again.archive.entries.keys()].find((p) => /charts\/chart\d+\.xml$/.test(p))!
    expect(again.archive.readText(path)).toMatch(/<c:legend>.*lumOff val="35000".*<\/c:legend>/s)
  })

  it('takes the axes of the kind it is changed to', async () => {
    const { opened, id, xml } = await chart('bar3D')
    expect(editChartElement(opened, 0, id, { kind: 'area' })).toBe(true)
    expect(lineOf(axis(xml(), 'cat'))).toContain(GREY_LINE(15))
    expect(tickOf(axis(xml(), 'cat'))).toBe('out')
  })

  it('leaves a chart that never had it as it was', async () => {
    const { opened, id, xml } = await chart('bar', { officeStyle: false })
    expect(editChartElement(opened, 0, id, { title: 'New' })).toBe(true)
    expect(xml()).toContain('<c:majorGridlines/>')
    expect(xml()).not.toContain('<c:roundedCorners')
  })
})
