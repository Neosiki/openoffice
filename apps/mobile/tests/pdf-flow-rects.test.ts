/**
 * Boxes of a stretch of a page's text: one per printed line, cut inside a line
 * by the letters' places, whole where a line has none.
 */
import { describe, expect, it } from 'vitest'
import { rangeBoxes, type FlowText } from '../src/renderer/editors/pdf/flow'

/** "abcd efgh": two lines of four letters, ten points each */
const upright: FlowText = {
  text: 'abcd efgh',
  lines: [
    { start: 0, end: 4, box: [100, 700, 140, 712], axis: 'x', stops: [100, 110, 120, 130, 140] },
    { start: 5, end: 9, box: [100, 680, 140, 692], axis: 'x', stops: [100, 110, 120, 130, 140] },
  ],
}

describe('rangeBoxes', () => {
  it('cuts the first and the last line where the letters start and end', () => {
    expect(rangeBoxes(upright, 2, 7)).toEqual([
      [120, 700, 140, 712],
      [100, 680, 120, 692],
    ])
    expect(rangeBoxes(upright, 1, 3)).toEqual([[110, 700, 130, 712]])
  })

  it('leaves out lines the stretch only touches with a space', () => {
    expect(rangeBoxes(upright, 4, 9)).toEqual([[100, 680, 140, 692]])
    expect(rangeBoxes(upright, 0, 5)).toEqual([[100, 700, 140, 712]])
    expect(rangeBoxes(upright, 4, 5)).toEqual([])
    expect(rangeBoxes(upright, 3, 3)).toEqual([])
  })

  it('takes offsets outside the text as its ends', () => {
    expect(rangeBoxes(upright, -5, 99)).toEqual([
      [100, 700, 140, 712],
      [100, 680, 140, 692],
    ])
  })

  it('cuts along the page axis the line runs on, also towards smaller numbers', () => {
    // a page stored turned: the line climbs the page's own y axis
    const climbing: FlowText = {
      text: 'abcd',
      lines: [
        {
          start: 0,
          end: 4,
          box: [500, 100, 512, 140],
          axis: 'y',
          stops: [100, 110, 120, 130, 140],
        },
      ],
    }
    expect(rangeBoxes(climbing, 1, 3)).toEqual([[500, 110, 512, 130]])
    // Arabic, or a page stored upside down
    const back: FlowText = {
      text: 'abcd',
      lines: [
        {
          start: 0,
          end: 4,
          box: [100, 700, 140, 712],
          axis: 'x',
          stops: [140, 130, 120, 110, 100],
        },
      ],
    }
    expect(rangeBoxes(back, 0, 1)).toEqual([[130, 700, 140, 712]])
  })

  it('marks the whole line when its letters could not be placed', () => {
    const whole: FlowText = {
      text: 'abcd',
      lines: [{ start: 0, end: 4, box: [100, 700, 140, 712], axis: 'x' }],
    }
    expect(rangeBoxes(whole, 2, 3)).toEqual([[100, 700, 140, 712]])
  })

  it('hands out boxes of its own: changing one leaves the page alone', () => {
    const [box] = rangeBoxes(upright, 0, 4)
    box![0] = -1
    expect(upright.lines[0]!.box[0]).toBe(100)
  })
})
