/** @vitest-environment jsdom */
/**
 * Edge cases of useMenuDock (#1469). It models the app row: the AI panel (360px open,
 * 34px as a rail) and the editor frame, whose main axis follows `dir`. The frame keeps
 * its width when the panel changes sides or the direction flips and only its right edge
 * moves, which a ResizeObserver does not report.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MENU_RESERVE_EVENT } from '../studio-plugin/menu-reserve.mjs'
import type { MenuReservePlace } from '../studio-plugin/menu-reserve.mjs'
import { useMenuDock, type MenuDock } from '../src/renderer/menu-dock'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const docked = (right: number): MenuReservePlace => ({
  docked: true,
  reason: 'docked',
  width: 240,
  top: 0,
  height: 28,
  right,
})

let container: HTMLDivElement
let root: Root
let frame: HTMLIFrameElement
let seen: MenuDock[] = []

/**
 * Tiny layout model of the hwp app row:
 *   [ai-dock][memo][workpane][stage+iframe]  (LTR)
 * flex main axis follows `dir`, so RTL mirrors the row.
 * dock width: 360 open, 34 rail. frame width = W - dockWidth (invariant to side).
 */
const W = 1000
const model = {
  dir: 'ltr' as 'ltr' | 'rtl',
  side: null as 'left' | 'right' | null,
  dockWidth: 360,
  toolsWidth: 240,
}
function dockOnVisualLeft(): boolean {
  // data-ai-panel-side='right' -> order:1 -> end of main axis.
  const atMainEnd = model.side === 'right'
  // main axis start is right when rtl
  const mainStartIsRight = model.dir === 'rtl'
  const atVisualRight = mainStartIsRight ? !atMainEnd : atMainEnd
  return !atVisualRight
}
function frameRect(): { left: number; right: number; width: number } {
  const width = W - model.dockWidth
  const right = dockOnVisualLeft() ? W : W - model.dockWidth
  return { left: right - width, right, width }
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = []
  elements = new Set<Element>()
  constructor(public cb: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this)
  }
  observe(el: Element): void {
    this.elements.add(el)
  }
  unobserve(el: Element): void {
    this.elements.delete(el)
  }
  disconnect(): void {
    this.elements.clear()
  }
  static fire(): void {
    for (const inst of [...FakeResizeObserver.instances]) {
      if (inst.elements.size === 0) continue
      inst.cb([], inst as unknown as ResizeObserver)
    }
  }
}

beforeEach(() => {
  delete document.documentElement.dataset.aiPanelSide
  document.documentElement.dir = 'ltr'
  model.dir = 'ltr'
  model.side = null
  model.dockWidth = 360
  model.toolsWidth = 240
  FakeResizeObserver.instances = []
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  container = document.createElement('div')
  document.body.appendChild(container)
  frame = document.createElement('iframe')
  document.body.appendChild(frame)
  seen = []
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this === frame) {
      const r = frameRect()
      return {
        left: r.left,
        right: r.right,
        top: 0,
        bottom: 600,
        width: r.width,
        height: 600,
        x: r.left,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect
    }
    if (this.classList?.contains('tools')) {
      return {
        left: 0,
        right: model.toolsWidth,
        top: 0,
        bottom: 28,
        width: model.toolsWidth,
        height: 28,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect
    }
    // app container: the window
    return {
      left: 0,
      right: W,
      top: 0,
      bottom: 600,
      width: W,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect
  })
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  frame.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function Probe({
  reserve,
  active = true,
}: {
  reserve(width: number): Promise<MenuReservePlace>
  active?: boolean
}) {
  const app = useRef<HTMLDivElement>(null)
  const { toolsRef, dock } = useMenuDock({
    active,
    reserve,
    frame: () => frame,
    container: app,
  })
  seen.push(dock)
  return createElement(
    'div',
    { ref: app },
    createElement('span', { className: 'tools', ref: toolsRef }),
  )
}

function setSide(side: 'left' | 'right' | null): void {
  model.side = side
  if (side === null) delete document.documentElement.dataset.aiPanelSide
  else document.documentElement.dataset.aiPanelSide = side
}

async function mount(reserve: (width: number) => Promise<MenuReservePlace>, active = true) {
  await act(async () => {
    root.render(createElement(Probe, { reserve, active }))
  })
  await act(async () => {
    await Promise.resolve()
  })
}

const tick = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await act(async () => {
      await Promise.resolve()
    })
  }
}

describe('useMenuDock edge cases', () => {
  it('mounts correctly when the side attribute is already right', async () => {
    model.side = 'right'
    document.documentElement.dataset.aiPanelSide = 'right'
    await mount(async () => docked(32))
    // frame right = 1000-360=640 -> right = 1000-640+32 = 392
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 392, height: 28 })
  })

  it('coalesces synchronous rapid toggles right-left-right-right', async () => {
    await mount(async () => docked(32))
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 32, height: 28 })
    await act(async () => {
      setSide('right')
      setSide('left')
      setSide('right')
      setSide('right')
      await Promise.resolve()
    })
    await tick()
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 392, height: 28 })
  })

  it('ends on the correct side after alternating microtask toggles', async () => {
    await mount(async () => docked(32))
    const seq: ('left' | 'right')[] = ['right', 'left', 'right', 'left']
    for (const s of seq) {
      await act(async () => {
        setSide(s)
        await Promise.resolve()
      })
      if (s === 'right')
        expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 392, height: 28 })
      else expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 32, height: 28 })
    }
  })

  it('follows a side switch while collapsed to the 34px rail', async () => {
    model.dockWidth = 34
    await mount(async () => docked(32))
    // rail left -> frame right 1000
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 32, height: 28 })
    await act(async () => {
      setSide('right')
      await Promise.resolve()
    })
    await tick()
    // rail right -> frame right = 1000-34 = 966 -> right = 34+32 = 66
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 66, height: 28 })
  })

  it('handles width drag (resize) and side flip in the same frame', async () => {
    await mount(async () => docked(32))
    await act(async () => {
      // drag dock from 360 to 520, then flip side in the same task
      model.dockWidth = 520
      setSide('right')
      FakeResizeObserver.fire()
      await Promise.resolve()
    })
    await tick()
    // frame right = 1000-520 = 480 -> right = 520+32 = 552
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 552, height: 28 })
  })

  it('follows the final frame after a sequence of animations frames (resize observer ticks)', async () => {
    await mount(async () => docked(32))
    for (const w of [300, 250, 200, 360]) {
      await act(async () => {
        model.dockWidth = w
        FakeResizeObserver.fire()
        await Promise.resolve()
      })
    }
    // ends on the left side: frame right 1000 -> right 32
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 32, height: 28 })
    await act(async () => {
      setSide('right')
      await Promise.resolve()
    })
    await tick()
    // side flip to the right at the final dock width
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 392, height: 28 })
  })

  it('updates when the side attribute is removed (back to the default left)', async () => {
    model.side = 'right'
    document.documentElement.dataset.aiPanelSide = 'right'
    await mount(async () => docked(32))
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 392, height: 28 })
    await act(async () => {
      setSide(null)
      await Promise.resolve()
    })
    await tick()
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 32, height: 28 })
  })

  it('does not re-render on unrelated root attribute changes (theme, font size, lang)', async () => {
    await mount(async () => docked(32))
    const before = seen.length
    await act(async () => {
      document.documentElement.dataset.theme = 'dark'
      document.documentElement.dataset.aiFontSize = 'large'
      document.documentElement.lang = 'en'
      await Promise.resolve()
    })
    await tick()
    expect(seen.length).toBe(before)
  })

  it('follows a dir flip to RTL (live language switch moves the frame without resizing)', async () => {
    await mount(async () => docked(32))
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 32, height: 28 })
    await act(async () => {
      // side is still default (null -> 'left'); in RTL the flex row mirrors, so the
      // dock renders at the visual right and the frame's right edge moves in by 360.
      model.dir = 'rtl'
      document.documentElement.dir = 'rtl'
      await Promise.resolve()
    })
    await tick()
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 392, height: 28 })
  })

  it('stops watching after active=false and resumes when active becomes true again', async () => {
    const reserve = async (): Promise<MenuReservePlace> => docked(32)
    await mount(reserve, true)
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 32, height: 28 })

    await act(async () => {
      root.render(createElement(Probe, { reserve, active: false }))
    })
    await tick()
    expect(seen.at(-1)).toEqual({ mode: 'row' })
    const afterOff = seen.length

    await act(async () => {
      setSide('right')
      await Promise.resolve()
    })
    await tick()
    // observer disconnected: no state updates while inactive
    expect(seen.length).toBe(afterOff)

    await act(async () => {
      root.render(createElement(Probe, { reserve, active: true }))
    })
    await tick()
    // active again: measures with the current attribute right
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 392, height: 28 })

    await act(async () => {
      setSide('left')
      await Promise.resolve()
    })
    await tick()
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 32, height: 28 })
  })

  it('does not fire state updates after unmount when the attribute changes', async () => {
    const errors: unknown[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((...args) => {
      errors.push(args)
    })
    await mount(async () => docked(32))
    act(() => root.unmount())
    await act(async () => {
      setSide('right')
      await Promise.resolve()
    })
    await tick()
    expect(errors).toEqual([])
    spy.mockRestore()
    root = createRoot(container) // for afterEach cleanup
  })

  it('re-measures on the side mutation and then stays quiet', async () => {
    await mount(async () => docked(32))
    let frameReads = 0
    const orig = frame.getBoundingClientRect.bind(frame)
    frame.getBoundingClientRect = () => {
      frameReads++
      return orig()
    }
    await act(async () => {
      setSide('right')
      await Promise.resolve()
    })
    await tick()
    expect(frameReads).toBeGreaterThan(0)
    const settled = frameReads
    await tick()
    expect(frameReads).toBe(settled)
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 392, height: 28 })
  })

  it('keeps following when the plugin reports a new slot right after a side switch', async () => {
    await mount(async () => docked(32))
    await act(async () => {
      setSide('right')
      await Promise.resolve()
    })
    await act(async () => {
      frame.contentWindow!.dispatchEvent(
        new frame.contentWindow!.CustomEvent(MENU_RESERVE_EVENT, { detail: docked(40) }),
      )
    })
    await tick()
    // 1000 - 640 + 40 = 400
    expect(seen.at(-1)).toEqual({ mode: 'docked', top: 0, right: 400, height: 28 })
  })
})
