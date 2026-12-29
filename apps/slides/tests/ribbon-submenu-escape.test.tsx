// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RbSubmenu } from '../src/renderer/components/RibbonSubmenu'
import { useEscOverlay } from '../src/renderer/esc-overlay'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

function Menu({ onEscape }: { onEscape: () => void }) {
  useEscOverlay(true, onEscape, true)
  return (
    <RbSubmenu label="Shadow">
      <button>None</button>
    </RbSubmenu>
  )
}

const escape = () =>
  act(() => {
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
  })

describe('Escape in a ribbon menu', () => {
  it('closes the flyout first and the menu around it only then', () => {
    const closeMenu = vi.fn()
    const host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
    act(() => root!.render(<Menu onEscape={closeMenu} />))
    act(() => host.querySelector<HTMLButtonElement>('.rb-sub-trigger')!.click())
    expect(host.querySelector('.rb-submenu')).not.toBeNull()

    escape()
    expect(host.querySelector('.rb-submenu')).toBeNull()
    expect(closeMenu).not.toHaveBeenCalled()

    escape()
    expect(closeMenu).toHaveBeenCalledTimes(1)
  })
})
