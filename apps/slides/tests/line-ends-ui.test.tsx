/** @vitest-environment jsdom */
/** Arrowheads in the outline menu and in the format pane, and what the pane says of a changed line. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RenderNode } from '@genoffice/pptx-render'
import { FormatPane } from '../src/renderer/components/FormatPane'
import { ArrowStyles } from '../src/renderer/components/LineEnds'
import { t } from '../src/renderer/i18n/locale'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

const click = (el: Element | null | undefined) => {
  if (!el) throw new Error('nothing to click')
  act(() => el.dispatchEvent(new MouseEvent('click', { bubbles: true })))
}

describe('the arrow gallery', () => {
  const show = (ends: Parameters<typeof ArrowStyles>[0]['ends']) => {
    const onPick = vi.fn()
    act(() => root.render(<ArrowStyles ends={ends} onPick={onPick} />))
    return { onPick, styles: [...container.querySelectorAll('button')] }
  }

  it('has the eleven pairs of PowerPoint, and marks the one the line has', () => {
    const { styles } = show({ tailEnd: { type: 'triangle', w: 'lg' } })
    expect(styles).toHaveLength(11)
    expect(styles.filter((b) => b.getAttribute('aria-pressed') === 'true')).toEqual([styles[4]])
    expect(styles[4]!.getAttribute('aria-label')).toBe(
      `${t('paneArrowNone')} – ${t('paneArrowPlain')}`,
    )
    expect(show({}).styles[0]!.className).toBe('active')
  })

  it('sets both ends with a pick', () => {
    const { onPick, styles } = show({ headEnd: { type: 'oval' } })
    click(styles[4])
    expect(onPick).toHaveBeenCalledExactlyOnceWith({
      headEnd: { type: 'none' },
      tailEnd: { type: 'triangle' },
    })
  })
})

describe('the format pane', () => {
  const line = {
    id: 'r_1',
    type: 'shape',
    sourceId: '1',
    box: { x: 0, y: 0, w: 100, h: 0, rotationDeg: 0 },
    fill: { kind: 'none' },
    line: { points: [0, 0, 100, 0] },
    looseEnds: true,
    stroke: {
      color: '#4472C4',
      widthPx: 1,
      widthPt: 0.75,
      tailEnd: { type: 'stealth', len: 'lg' },
    },
  }
  const show = (node: object) => {
    const onStroke = vi.fn()
    const nothing = () => {}
    act(() =>
      root.render(
        <FormatPane
          node={node as RenderNode}
          onTransform={nothing}
          onFill={nothing}
          onStroke={onStroke}
          onCollapse={nothing}
        />,
      ),
    )
    return onStroke
  }
  const list = (label: string) => container.querySelector(`.gs-dd-btn[aria-label="${label}"]`)
  const pick = (label: string, value: string) => {
    click(list(label))
    click(container.querySelector(`.gs-dd-item[data-value="${value}"]`))
  }

  it('shows and sets the type and the size of each arrowhead', () => {
    const onStroke = show(line)
    expect(list(t('paneArrowEndType'))!.getAttribute('data-value')).toBe('stealth')
    expect(list(t('paneArrowEndSize'))!.getAttribute('data-value')).toBe('med lg')
    expect((list(t('paneArrowBeginSize')) as HTMLButtonElement).disabled).toBe(true)
    pick(t('paneArrowEndSize'), 'sm med')
    expect(onStroke).toHaveBeenLastCalledWith('1', {
      tailEnd: { type: 'stealth', w: 'sm', len: 'med' },
    })
    pick(t('paneArrowBeginType'), 'oval')
    expect(onStroke).toHaveBeenLastCalledWith('1', {
      headEnd: { type: 'oval', w: 'med', len: 'med' },
    })
  })

  it('has none of it for a shape that is closed', () => {
    show({ ...line, line: undefined, looseEnds: undefined })
    expect(list(t('paneFormatDashStyle'))).toBeTruthy()
    expect(list(t('paneArrowEndType'))).toBeNull()
  })

  it('says of the line only what was changed, so that a theme colour stays one', () => {
    const onStroke = show(line)
    pick(t('paneFormatDashStyle'), 'dash')
    expect(onStroke).toHaveBeenLastCalledWith('1', { dash: 'dash' })
    pick(t('paneLineCap'), 'rnd')
    expect(onStroke).toHaveBeenLastCalledWith('1', { cap: 'rnd' })
  })

  it('gives a gradient line a plain colour when the gradient is turned off', () => {
    const gradient = { angleDeg: 0, stops: [{ pos: 0, color: '#4472C4' }] }
    const onStroke = show({ ...line, stroke: { ...line.stroke, gradient } })
    click(container.querySelector(`input[aria-label="${t('paneLineSolid')}"]`))
    expect(onStroke).toHaveBeenLastCalledWith('1', { color: '#4472c4' })
  })

  it('sends another transparency without a color, which would cut the link to the theme', () => {
    const onStroke = show(line)
    const sliders = [...container.querySelectorAll<HTMLInputElement>('input[type="range"]')]
    const slider = sliders.at(-1)!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, '40')
      slider.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(onStroke).toHaveBeenLastCalledWith('1', { alpha: 0.6 })
  })
})
