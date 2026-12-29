/**
 * setStroke changes what it names of a line and nothing else, on the slide and in the file alike.
 * Before, an arrow lost its head on the canvas with every change of its colour, and the file kept it.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createBlankPptx,
  openPptx,
  patchedElementXml,
  type GroupElement,
  type OpenedPptx,
  type TextElement,
} from '@genoffice/pptx-engine'
import { runTxn, type Op } from '../src/ops/index'

const offset = { x: 0, y: 0, cx: 914400, cy: 914400 }

let opened: OpenedPptx
beforeEach(async () => {
  opened = await openPptx(await createBlankPptx())
})

const run = (...ops: Op[]) => runTxn(opened, { ops })
const slide = () => opened.deck.slides[0]!

/** A line as the Insert tab puts it in: its colour and width are those of its style */
function add(kind = 'lineArrow'): { el: TextElement; set: (stroke: object | null) => string } {
  const r = run({ op: 'insertObject', target: { slide: 0 }, kind, offset })
  const el = slide().elements.find((e) => e.id === r.records![0]!.created![0]) as TextElement
  const set = (stroke: object | null) => {
    const done = run({ op: 'setStroke', target: { slide: 0, el: el.id }, stroke })
    if (!done.applied) return done.failures![0]!.error
    return /<a:ln\b[^>]*?(?:\/>|>.*?<\/a:ln>)/.exec(patchedElementXml(el))![0]
  }
  return { el, set }
}

const TAIL = '<a:tailEnd type="triangle"/>'

describe('setStroke', () => {
  it('leaves an arrow its head and its theme colour when it gets wider', () => {
    const { el, set } = add()
    const { fill } = el.stroke!
    expect(set({ widthEmu: 38100 })).toBe(`<a:ln w="38100">${TAIL}</a:ln>`)
    expect(el.stroke).toEqual({ fill, width: 38100, tailEnd: { type: 'triangle' } })
  })

  it('adds up what is changed one after the other', () => {
    const { el, set } = add()
    set({ dash: 'dash' })
    set({ color: '#FF0000' })
    const xml = set({ headEnd: { type: 'oval', w: 'lg' } })
    expect(xml).toBe(
      '<a:ln><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:prstDash val="dash"/>' +
        `<a:headEnd type="oval" w="lg" len="med"/>${TAIL}</a:ln>`,
    )
    expect(el.stroke).toMatchObject({
      fill: { type: 'solid', color: '#FF0000' },
      dash: 'dash',
      headEnd: { type: 'oval', w: 'lg', len: 'med' },
      tailEnd: { type: 'triangle' },
    })
    expect(set({ dash: 'solid' })).not.toContain('prstDash')
    expect(el.stroke).not.toHaveProperty('dash')
  })

  it('takes an arrowhead off', () => {
    const { el, set } = add()
    expect(set({ tailEnd: { type: 'none' } })).toBe(
      '<a:ln><a:tailEnd type="none" w="med" len="med"/></a:ln>',
    )
    expect(el.stroke).not.toHaveProperty('tailEnd')
  })

  it('brings the head back with the line', () => {
    const { el, set } = add()
    expect(set(null)).toBe(`<a:ln><a:noFill/>${TAIL}</a:ln>`)
    expect(el.stroke).toBeUndefined()
    set({ color: '#00FF00' })
    expect(el.stroke).toMatchObject({ tailEnd: { type: 'triangle' } })
  })

  it('puts a plain colour in the place of a gradient, and a gradient in that of a colour', () => {
    const { el, set } = add('rect')
    const stops = [
      { pos: 0, color: '#FF0000' },
      { pos: 1, color: '#0000FF' },
    ]
    expect(set({ gradient: { stops, angle: 0 } })).toContain('<a:gradFill')
    expect(el.stroke!.fill.type).toBe('gradient')
    expect(set({ widthEmu: 25400 })).toContain('<a:gradFill')
    expect(set({ color: '#00FF00' })).toBe(
      '<a:ln w="25400"><a:solidFill><a:srgbClr val="00FF00"/></a:solidFill></a:ln>',
    )
    expect(el.stroke).toMatchObject({ fill: { type: 'solid', color: '#00FF00' }, width: 25400 })
  })

  it('draws a black line where there was none', () => {
    const { el, set } = add('textbox')
    expect(el.stroke).toBeUndefined()
    set({ dash: 'dash' })
    expect(el.stroke).toEqual({
      fill: { type: 'solid', color: '#000000' },
      width: 9525,
      dash: 'dash',
    })
  })

  it('does the same inside a group', () => {
    const a = add().el
    const b = add('rect').el
    const { width } = a.stroke!
    const r = run({ op: 'groupElements', target: { slide: 0 }, els: [a.id, b.id] })
    const group = slide().elements.find((e) => e.id === r.records![0]!.created![0]) as GroupElement
    const line = group.children[0] as TextElement
    const done = run({
      op: 'setStroke',
      target: { slide: 0, el: line.id },
      group: group.id,
      stroke: { color: '#FF0000' },
    })
    expect(done.applied).toBe(true)
    expect(line.stroke).toMatchObject({
      fill: { color: '#FF0000' },
      width,
      tailEnd: { type: 'triangle' },
    })
    expect(patchedElementXml(group)).toContain(
      `<a:ln><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>${TAIL}</a:ln>`,
    )
  })

  it.each([
    [{}, /names nothing to change/],
    [{ widthPt: 3 }, /names nothing to change/],
    [{ color: 'red' }, /stroke\.color/],
    [{ widthEmu: 0 }, /widthEmu/],
    [{ tailEnd: { type: 'arrowhead' } }, /stroke\.tailEnd/],
    [{ headEnd: { type: 'oval', w: 'big' } }, /stroke\.headEnd/],
    [{ headEnd: null }, /stroke\.headEnd/],
  ])('refuses %j', (stroke, why) => {
    expect(add().set(stroke)).toMatch(why)
  })
})
