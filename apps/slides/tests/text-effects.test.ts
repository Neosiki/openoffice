import { describe, expect, it } from 'vitest'
import type { RenderNode, ShapeRenderNode } from '@genoffice/pptx-render'
import type { ActionCtx } from '../src/renderer/action-context'
import { restyleText, withoutText } from '../src/renderer/anim-draw'
import { renderSlideToSvg } from '../src/renderer/export-svg'
import { textEffectsOf, textEffectTargets } from '../src/renderer/use-text-effects'

const box = { x: 0, y: 0, w: 200, h: 100, rotationDeg: 0, flipH: false, flipV: false }
const run = { text: 'Hi', x: 0, baselineY: 40, widthPx: 30, fontSizePx: 32, fontFamily: 'Arial' }
const node = (id: string, more: object = {}): RenderNode =>
  ({
    id,
    sourceId: id,
    type: 'text',
    box: { ...box, centerX: 100, centerY: 50 },
    fill: { kind: 'none' },
    ...more,
  }) as unknown as RenderNode
const letters = {
  ...node('text_0_0', { type: 'shape' }),
  box: { ...box, x: 10, y: 20, w: 60, h: 30, centerX: 40, centerY: 35 },
  fill: { kind: 'solid', color: '#112233' },
  pathData: 'M 0 0 L 60 0 L 60 30 L 0 30 Z',
  fillRule: 'nonzero',
}
const text = (more: object = {}) => ({
  lines: [{ runs: [{ ...run, color: '#112233' }], top: 0, height: 40 }],
  insets: { l: 5, t: 6, r: 5, b: 6 },
  anchor: 'top',
  ...more,
})

describe('Text Effects', () => {
  it('goes to what holds text, through groups', () => {
    const nodes: Record<string, RenderNode> = {
      a: node('a', { text: text() }),
      empty: node('empty', { text: text({ lines: [] }) }),
      line: node('line', { text: text(), line: { points: [0, 0, 1, 1] } }),
      pic: node('pic', { type: 'picture' }),
      g: node('g', { type: 'group', children: [node('b', { text: text() }), node('c')] }),
    }
    const ctx = {
      selectedIds: Object.keys(nodes),
      findNodeCtx: (id: string) => (nodes[id] ? { node: nodes[id] } : null),
    } as unknown as ActionCtx
    expect(textEffectTargets(ctx)).toEqual([{ sourceId: 'a' }, { sourceId: 'b', groupId: 'g' }])
  })

  it('takes from a pick what text has', () => {
    expect(textEffectsOf({ warp: { prst: 'textWave1' } })).toEqual({ warp: { prst: 'textWave1' } })
    expect(textEffectsOf({ shadow: null, softEdge: 12700 })).toEqual({ shadow: null })
  })
})

describe('text drawn as outlines', () => {
  const shape = node('a', { text: text({ art: [letters], txWarp: { prst: 'textWave1' } }) })
  const slide = { nodes: [shape], widthPx: 400, heightPx: 300, scale: 1 } as never

  it('is vector in the SVG, in place of the letters of the font', async () => {
    const { svg } = await renderSlideToSvg(slide, new Map())
    expect(svg).toContain('d="M 0 0 L 60 0 L 60 30 L 0 30 Z"')
    expect(svg).toContain('fill-rule="nonzero"')
    expect(svg).not.toContain('<text')
  })

  it('goes with the lines it was made of', () => {
    const art = (n: RenderNode) => (n as ShapeRenderNode).text!.art
    expect(art(shape)).toHaveLength(1)
    expect(art(withoutText(shape))).toBeUndefined()
    expect(art(restyleText(shape, { bold: true }))).toBeUndefined()
  })
})
