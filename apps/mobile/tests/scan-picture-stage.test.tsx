import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScanQuad, ScanSplitLine } from '@genoffice/mobile-bridge/scan'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { fitPictureStage } from '../src/renderer/tools/scan/pictureStage'
import { FULL_FRAME_QUAD, ScanCropOverlay } from '../src/renderer/tools/scan/ScanCropOverlay'
import { ScanSplitLineOverlay } from '../src/renderer/tools/scan/ScanSplitLineOverlay'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Room of the stage on a 360×800 phone, measured in Chromium. */
const PHONE_ROOM = { width: 296, height: 620 }
let room = PHONE_ROOM

const pxOf = (value: string) => Number.parseFloat(value) || 0

// jsdom has no layout: the wrap reports the room, and a stage the size its style asks for.
beforeEach(() => {
  room = PHONE_ROOM
  const isWrap = (el: Element) => /scan-(crop|split)-stage-wrap/.test(el.className)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return isWrap(this) ? room.width : 0
  })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return isWrap(this) ? room.height : 0
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const width = pxOf(this.style.width)
    const height = pxOf(this.style.height)
    return new DOMRect((room.width - width) / 2, (room.height - height) / 2, width, height)
  })
})

const roots: Array<{ root: Root; container: HTMLElement }> = []

afterEach(() => {
  for (const { root, container } of roots.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
  vi.restoreAllMocks()
})

function mount(node: React.ReactNode) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push({ root, container })
  act(() => root.render(<MobileLocaleProvider lang="ko">{node}</MobileLocaleProvider>))
}

const byTestId = <T extends HTMLElement>(id: string) =>
  document.querySelector<T>(`[data-testid="${id}"]`)!

function drag(handle: HTMLElement, x: number, y: number) {
  const send = (type: string) =>
    act(() => {
      handle.dispatchEvent(
        new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }),
      )
    })
  send('pointerdown')
  send('pointermove')
  send('pointerup')
}

function loadAs(img: HTMLImageElement, width: number, height: number) {
  Object.defineProperty(img, 'naturalWidth', { value: width, configurable: true })
  Object.defineProperty(img, 'naturalHeight', { value: height, configurable: true })
  act(() => {
    img.dispatchEvent(new Event('load'))
  })
}

const stageSize = (cls: string) => {
  const { width, height } = document.querySelector<HTMLElement>(cls)!.style
  return { width: pxOf(width), height: pxOf(height) }
}

describe('fitPictureStage', () => {
  it('keeps the ratio of upright and sideways pictures whichever side runs out first', () => {
    for (const box of [PHONE_ROOM, { width: 348, height: 735 }, { width: 1216, height: 620 }]) {
      for (const picture of [
        { width: 3000, height: 4000 },
        { width: 4000, height: 3000 },
      ]) {
        const fit = fitPictureStage(box, picture)!
        expect(fit.width / fit.height).toBeCloseTo(picture.width / picture.height, 6)
        expect(fit.width).toBeLessThanOrEqual(box.width + 1e-6)
        expect(fit.height).toBeLessThanOrEqual(box.height + 1e-6)
        const touches =
          Math.abs(fit.width - box.width) < 1e-6 || Math.abs(fit.height - box.height) < 1e-6
        expect(touches).toBe(true)
      }
    }
  })

  it('has no size while the room or the picture is unknown', () => {
    expect(fitPictureStage({ width: 0, height: 0 }, { width: 3, height: 4 })).toBeNull()
    expect(fitPictureStage(PHONE_ROOM, { width: 0, height: 4 })).toBeNull()
    expect(fitPictureStage(PHONE_ROOM, { width: Number.NaN, height: 4 })).toBeNull()
  })
})

describe('re-crop stage', () => {
  const crop = (width: number, height: number, onApply = vi.fn<(quad: ScanQuad) => void>()) => {
    mount(
      <ScanCropOverlay
        imageUrl="blob:picture"
        imageWidth={width}
        imageHeight={height}
        initialQuad={FULL_FRAME_QUAD}
        onApply={onApply}
        onCancel={() => {}}
      />,
    )
    return onApply
  }

  it('saves the picture position under the finger on an upright phone', () => {
    const onApply = crop(3000, 4000)
    const size = stageSize('.scan-crop-stage')
    expect(size.width / size.height).toBeCloseTo(0.75, 4)

    // 10% in from the picture's own corner, not from the corner of the empty room
    const left = (room.width - size.width) / 2
    const top = (room.height - size.height) / 2
    drag(byTestId('scan-crop-handle-topLeft'), left + size.width * 0.1, top + size.height * 0.1)
    act(() => byTestId('scan-crop-apply').click())
    const saved = onApply.mock.calls[0]![0].topLeft
    expect(saved.x).toBeCloseTo(0.1, 3)
    expect(saved.y).toBeCloseTo(0.1, 3)
  })

  it('follows the size the picture is really drawn with (EXIF turned)', () => {
    crop(4000, 3000)
    loadAs(byTestId<HTMLImageElement>('scan-crop-source-img'), 3000, 4000)
    const size = stageSize('.scan-crop-stage')
    expect(size.width / size.height).toBeCloseTo(0.75, 4)
  })

  it('fits again when the device is turned', () => {
    crop(3000, 4000)
    room = { width: 1216, height: 620 }
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    const size = stageSize('.scan-crop-stage')
    expect(size.height).toBeCloseTo(620, 4)
    expect(size.width / size.height).toBeCloseTo(0.75, 4)
  })

  it('shows the dragged point under the cross of the loupe', () => {
    crop(3000, 4000)
    const handle = byTestId('scan-crop-handle-bottomRight')
    act(() => {
      handle.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }))
    })
    const zoom = document.querySelector<HTMLElement>('.scan-crop-loupe-zoom')!
    expect({ width: pxOf(zoom.style.width), height: pxOf(zoom.style.height) }).toEqual(
      stageSize('.scan-crop-stage'),
    )
    // the bottom right corner is pulled back by the whole picture
    const picture = zoom.querySelector<HTMLElement>('img')!
    expect(picture.style.transform).toBe('translate(-100%, -100%)')
  })
})

describe('held handles', () => {
  it('stay centred on their point although the shared press effect sets transform', () => {
    const read = (name: string) =>
      readFileSync(resolve(__dirname, '../src/renderer', name), 'utf8').replace(/\r\n/g, '\n')
    expect(read('styles/m-tokens.css')).toContain('button:active:not(:disabled) {')
    for (const [file, handle] of [
      ['tools/scan/scan-review.css', '.scan-crop-handle'],
      ['tools/scan/scan-book.css', '.scan-split-handle'],
    ] as const) {
      expect(read(file)).toContain(
        `${handle},\n${handle}:active:not(:disabled) {\n  transform: translate(-50%, -50%);\n}`,
      )
    }
  })
})

describe('split line stage', () => {
  it('has the ratio of the picture, so a slanted line keeps its slant', () => {
    let line: ScanSplitLine = { topX: 0.5, bottomX: 0.5 }
    mount(
      <ScanSplitLineOverlay
        imageUrl="blob:spread"
        imageWidth={4000}
        imageHeight={3000}
        split={line}
        onChange={(next) => {
          line = next
        }}
      />,
    )
    const size = stageSize('.scan-split-stage')
    expect(size.width / size.height).toBeCloseTo(4 / 3, 4)
    drag(byTestId('scan-split-handle-top'), size.width * 0.4, (room.height - size.height) / 2)
    expect(line.topX).toBeCloseTo(0.4, 3)
    expect(line.bottomX).toBeCloseTo(0.5, 3)
  })
})
