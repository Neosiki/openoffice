import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useEscOverlay, useEscOverlayOpen } from '../src/renderer/esc-overlay'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Overlay(props: { open: boolean; onEscape?: () => void; first?: boolean }) {
  useEscOverlay(props.open, props.onEscape, props.first)
  return null
}

const seen = { open: false }
function Reader() {
  seen.open = useEscOverlayOpen()
  return null
}

const readerRoot = createRoot(document.createElement('div'))
act(() => readerRoot.render(createElement(Reader)))

let root: Root | null = null
function mount(open: boolean, onEscape?: () => void): Root {
  root ??= createRoot(document.createElement('div'))
  const r = root
  act(() => r.render(createElement(Overlay, { open, onEscape })))
  return r
}

function unmount(): void {
  if (root) act(() => root!.unmount())
  root = null
}

function pressEscape(key = 'Escape'): void {
  act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key })))
}

afterEach(unmount)

describe('useEscOverlay', () => {
  it('reports an open overlay until it unmounts', () => {
    mount(true)
    expect(seen.open).toBe(true)

    unmount()
    expect(seen.open).toBe(false)
  })

  it('does not count a closed overlay', () => {
    const onEscape = vi.fn()
    mount(false, onEscape)

    pressEscape()

    expect(seen.open).toBe(false)
    expect(onEscape).not.toHaveBeenCalled()
  })

  it('invokes the latest onEscape on Escape only', () => {
    const first = vi.fn()
    const second = vi.fn()
    mount(true, first)
    pressEscape('Enter')
    expect(first).not.toHaveBeenCalled()

    mount(true, second)
    pressEscape()

    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('takes the key from what it lies over when it comes first', () => {
    const under = document.createElement('div')
    const onKey = vi.fn()
    under.addEventListener('keydown', onKey)
    document.body.appendChild(under)
    const press = () => {
      const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      act(() => void under.dispatchEvent(e))
      return e.defaultPrevented
    }
    const onEscape = vi.fn()
    root = createRoot(document.createElement('div'))
    act(() => root!.render(createElement(Overlay, { open: true, onEscape, first: true })))
    expect(press()).toBe(true)
    expect(onEscape).toHaveBeenCalledOnce()
    expect(onKey).not.toHaveBeenCalled()
    act(() => root!.render(createElement(Overlay, { open: false, onEscape, first: true })))
    expect(press()).toBe(false)
    expect(onKey).toHaveBeenCalledOnce()
    under.remove()
  })

  it('stops listening once the overlay closes', () => {
    const onEscape = vi.fn()
    mount(true, onEscape)
    mount(false, onEscape)

    pressEscape()

    expect(onEscape).not.toHaveBeenCalled()
    expect(seen.open).toBe(false)
  })
})
