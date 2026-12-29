import { describe, expect, it } from 'vitest'
import { formatDiagramText } from '../src/index'
import { model, mxfile, open, page, vertex } from './helpers'

/** The label column of the one shape of a diagram, as the read table writes it. */
function labelColumn(label: string): string {
  const cells = vertex('a', label.replace(/\n/g, '&#xa;'), '', '0,0,10,10')
  const lines = formatDiagramText(open(mxfile(page('p', 'Page', model(cells)))).state).split('\n')
  return lines
    .find((line) => line.startsWith('a | '))!
    .slice(4)
    .split(' | rectangle')[0]!
}

describe('a long label in the read table', () => {
  it('is not cut inside an escape', () => {
    expect(labelColumn(`${'x'.repeat(78)}|${'y'.repeat(9)}`)).toBe(`${'x'.repeat(78)}\\|…`)
    expect(labelColumn(`${'x'.repeat(78)}\n${'y'.repeat(9)}`)).toBe(`${'x'.repeat(78)}\\n…`)
  })

  it('is not cut inside an emoji', () => {
    expect(labelColumn(`${'x'.repeat(78)}🎉${'y'.repeat(9)}`)).toBe(`${'x'.repeat(78)}…`)
  })

  it('stays whole up to 80 characters, however many of them are escaped', () => {
    expect(labelColumn('|'.repeat(80))).toBe('\\|'.repeat(80))
  })
})
