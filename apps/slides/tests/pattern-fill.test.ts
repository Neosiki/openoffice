// Pattern fills on the canvas and in the panes, and the shadow of a table in the SVG of a page.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { RenderFill, RenderShadow, RenderSlide } from '@genoffice/pptx-render'

// the node build of konva wants a canvas package
vi.mock('react-konva', () => ({ Layer: 'div' }))

import { FormatBackgroundPane } from '../src/renderer/components/FormatBackgroundPane'
import { PatternPicker } from '../src/renderer/components/PatternPicker'
import { renderSlideToSvg } from '../src/renderer/export-svg'
import { computeBrushApply, extractBrushFormat } from '../src/renderer/format-brush'
import { patternSheet } from '../src/renderer/konva-adapter'
import { zoomedScale } from '../src/renderer/shown-scale'
import { LocaleProvider, setModuleLang, t } from '../src/renderer/i18n/locale'
import { makeTable } from './helpers/table'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
setModuleLang('en')
;(window as unknown as { slidesApi: unknown }).slidesApi = { onLanguageChanged: () => () => {} }

type Pattern = Extract<RenderFill, { kind: 'pattern' }>
const pattern = (over: Partial<Pattern> = {}): Pattern => ({
  kind: 'pattern',
  preset: 'pct50',
  fg: '#112233',
  bg: '#FFFFFF',
  cellPx: 8,
  ...over,
})

describe('patternSheet', () => {
  const calls: Array<[string, unknown[]]> = []
  beforeEach(() => {
    calls.length = 0
    const ctx = new Proxy({} as Record<string, unknown>, {
      get:
        (_, name: string) =>
        (...args: unknown[]) => {
          calls.push([name, args])
          return name
        },
      set: () => true,
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
  })
  afterEach(() => vi.restoreAllMocks())
  const placed = () => calls.find(([name]) => name === 'setTransform')![1].map((v) => Number(v) + 0)

  it('starts the dots at the corner of the page, not at the shape', () => {
    const { image, perPx } = patternSheet(pattern({ toPage: [1, 0, 0, 1, 30, 41] }), 100, 50)
    // two pixels to a dot
    expect([image.width, image.height, perPx]).toEqual([200, 100, 2])
    expect(placed()).toEqual([1, 0, 0, 1, -60, -82])
  })

  it('turns them back under a shape that is turned', () => {
    patternSheet(pattern({ toPage: [0, 1, -1, 0, 75, -25] }), 100, 51)
    expect(placed()).toEqual([0, -1, 1, 0, 50, 150])
  })

  it('draws them all first where they are smaller than a pixel, then makes that smaller', () => {
    const { image } = patternSheet(pattern({ preset: 'pct40' }), 1280, 720, 0.1)
    expect([image.width, image.height]).toEqual([256, 144])
    expect(calls.some(([name]) => name === 'drawImage')).toBe(true)
  })
})

const roots: Array<{ root: Root; container: HTMLElement }> = []
afterEach(() => {
  for (const { root, container } of roots.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
  vi.useRealTimers()
})
function mount(el: ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push({ root, container })
  const draw = (el: ReactElement) =>
    act(() => root.render(createElement(LocaleProvider, { initial: 'en', children: el })))
  draw(el)
  return { container, draw }
}
const click = (el: Element) =>
  act(() => el.dispatchEvent(new MouseEvent('click', { bubbles: true })))
const named = (at: HTMLElement, name: string) =>
  [...at.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  )!

describe('PatternPicker', () => {
  it('has the 48 patterns, each with a name of its own', () => {
    const onPick = vi.fn()
    const { container } = mount(
      createElement(PatternPicker, { preset: 'weave', fg: '#112233', bg: '#FFFFFF', onPick }),
    )
    const tiles = [...container.querySelectorAll('.fp-pattern')]
    const names = tiles.map((tile) => tile.getAttribute('aria-label')!)
    expect(tiles).toHaveLength(48)
    expect(new Set(names).size).toBe(48)
    expect(names.slice(0, 2)).toEqual(['Dots 5%', 'Dots 10%'])
    expect(names.join()).not.toContain('{')
    expect(tiles.filter((tile) => tile.getAttribute('aria-pressed') === 'true')).toEqual([
      named(container, 'Weave'),
    ])
    // another pattern says nothing of the colors, which stay
    click(tiles[1]!)
    expect(onPick).toHaveBeenCalledWith({ pattern: 'pct10' })
  })
})

describe('the background pane', () => {
  const slide = (background: RenderFill) =>
    ({ background, bgOwn: true, nodes: [], widthPx: 1280, heightPx: 720 }) as unknown as RenderSlide

  it('starts a pattern, and gives every slide its colors as links to the theme', () => {
    const onApply = vi.fn()
    const pane = (background: RenderFill) =>
      createElement(FormatBackgroundPane, {
        slide: slide(background),
        onApply,
        onCollapse: () => {},
      })
    const { container, draw } = mount(pane({ kind: 'solid', color: '#FF0000' }))
    click(named(container, t('panePatternFill')))
    expect(onApply).toHaveBeenLastCalledWith({ kind: 'pattern', pattern: 'pct5' })
    draw(pane(pattern({ preset: 'pct5' })))
    click(named(container, 'Trellis'))
    expect(onApply).toHaveBeenLastCalledWith({ kind: 'pattern', pattern: 'trellis' })
    draw(pane(pattern({ preset: 'trellis' })))
    click(named(container, t('ribbonApplyToAll')))
    expect(onApply).toHaveBeenLastCalledWith(
      { kind: 'pattern', pattern: 'trellis', fg: { scheme: 'accent1' }, bg: { scheme: 'bg1' } },
      true,
    )
  })

  it('knows only the colors a slide shows when they were not picked here', () => {
    const onApply = vi.fn()
    const { container } = mount(
      createElement(FormatBackgroundPane, {
        slide: slide(pattern({ fg: '#11223380' })),
        onApply,
        onCollapse: () => {},
      }),
    )
    click(named(container, t('ribbonApplyToAll')))
    expect(onApply).toHaveBeenLastCalledWith(
      { kind: 'pattern', pattern: 'pct50', fg: '#112233', bg: '#ffffff' },
      true,
    )
  })
})

it('the format painter carries a pattern over', () => {
  const box = { x: 0, y: 0, w: 10, h: 10, rotationDeg: 0, flipH: false, flipV: false }
  const node = { type: 'shape', id: 'a', sourceId: 'a', box, fill: pattern() } as never
  const plan = computeBrushApply(extractBrushFormat(node, 1)!, node)
  expect(plan.fill).toEqual({ pattern: 'pct50', fg: '#112233', bg: '#FFFFFF' })
})

it('a canvas zoomed out shows its dots smaller, in steps of a tenth', () => {
  expect([0.55, 0.51, 0.75, 1, 2].map(zoomedScale)).toEqual([0.6, 0.6, 0.8, 1, 1])
})

describe('the shadow of a table in the SVG', () => {
  const shadow = (over: Partial<RenderShadow>): RenderShadow =>
    ({
      color: '#00000080',
      blurPx: 4,
      offsetX: 3,
      offsetY: 4,
      distPx: 5,
      dirDeg: 53,
      ...over,
    }) as RenderShadow
  const svgOf = async (over: Partial<RenderShadow>) => {
    const table = makeTable(1, 2, { shadow: shadow(over) } as never)
    for (const cell of table.cells) cell.fill = { kind: 'solid', color: '#4472C4' }
    const slide = { widthPx: 1280, heightPx: 720, background: { kind: 'none' }, nodes: [table] }
    return (await renderSlideToSvg(slide as never, new Map())).svg
  }
  const FACE = 'fill="#4472C4"'

  it('is thrown by the fills together, and lies under them', async () => {
    const svg = await svgOf({})
    const cast = svg.indexOf('matrix(1 0 0 1 3 4)')
    expect(cast).toBeGreaterThan(0)
    expect(svg.indexOf(FACE, cast)).toBeLessThan(svg.lastIndexOf(FACE))
    expect(svg).toContain('flood-opacity="0.502"')
  })

  it('an inner one lies along the edge its direction points at', async () => {
    const svg = await svgOf({ inner: true })
    expect(svg).toMatch(/<feOffset dx="-3" dy="-4"\/>/)
    expect(svg).not.toContain('matrix(')
    // the last thing drawn is the shadow
    expect(svg.lastIndexOf('<g filter=')).toBeGreaterThan(svg.indexOf(FACE))
  })

  it('its reflection has the fills but not the text', async () => {
    const run = { x: 0, baselineY: 19, fontFamily: 'Calibri', fontSizePx: 20, color: '#112233' }
    const line = { top: 0, height: 24, runs: [{ ...run, text: 'Total', widthPx: 40 }] }
    const table = makeTable(1, 1, {
      reflection: { blurPx: 0, startAlpha: 0.5, endPos: 0.5, distPx: 0 },
    } as never)
    const cell = table.cells[0]!
    cell.fill = { kind: 'solid', color: '#4472C4' }
    cell.text = { ...cell.text, lines: [line], anchor: 'top', fontScale: 1 } as never
    const slide = { widthPx: 1280, heightPx: 720, background: { kind: 'none' }, nodes: [table] }
    const { svg } = await renderSlideToSvg(slide as never, new Map())
    expect(svg.split(FACE)).toHaveLength(3)
    expect(svg.match(/Total/g)).toHaveLength(1)
  })
})
