import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { ShapeVisual } from '../src/renderer/WorkbookVisuals'

/** The paths of a drawn shape: where it is filled, and where it is outlined. */
function paths(shapeType: string): Array<{ d: string; fill: string; stroke: string }> {
  const visual = { id: 's', kind: 'shape', shapeType, fillColor: '#4472c4', lineColor: '#111111' }
  const markup = renderToStaticMarkup(createElement(ShapeVisual, { visual } as never))
  return [...markup.matchAll(/<path d="([^"]*)" fill="([^"]*)" stroke="([^"]*)"/g)].map(
    ([, d, fill, stroke]) => ({ d: d!, fill: fill!, stroke: stroke! }),
  )
}

describe('preset shapes on a sheet', () => {
  it('draws a shape of one outline in one go', () => {
    expect(paths('star5')).toEqual([
      { d: expect.stringMatching(/^M .* Z$/), fill: '#4472c4', stroke: '#111111' },
    ])
  })

  it('fills a can as a whole and outlines it on top, without filling the outline again', () => {
    const [fill, outline] = paths('can')
    expect(fill).toMatchObject({ fill: '#4472c4', stroke: 'none' })
    expect(outline).toMatchObject({ fill: 'transparent', stroke: '#111111' })
    expect(fill!.d).not.toBe(outline!.d)
  })
})
