// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PaperColorMenu, usePaperColor } from '../src/renderer/PaperColorMenu'
import {
  PAPER_COLOR_KEY,
  loadPaperColor,
  paperClass,
  parsePaperColor,
  savePaperColor,
} from '../src/renderer/view-config'
import type { TFunc } from '../src/renderer/i18n/locale'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const t = ((key: string) => key) as TFunc

/** The menu on a page container, wired the way App.tsx wires it. */
function Harness() {
  const [paper, setPaper] = usePaperColor()
  return createElement(
    'div',
    { className: `pdf-scroll${paperClass(paper)}` },
    createElement(PaperColorMenu, { paper, onChange: setPaper, t }),
  )
}

describe('paper color', () => {
  let host: HTMLDivElement
  let root: Root

  const mount = () => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    act(() => root.render(createElement(Harness)))
  }
  const pages = () => host.querySelector('.pdf-scroll')!.className
  const button = () => host.querySelector<HTMLButtonElement>('[data-action="paper-color"]')!
  const choice = (color: string) =>
    host.querySelector<HTMLButtonElement>(`.pdf-paper-choice[data-paper="${color}"]`)
  const pick = (color: string) => {
    act(() => button().click())
    act(() => choice(color)!.click())
  }

  beforeEach(() => {
    localStorage.clear()
    mount()
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  it('starts on white paper and takes unknown stored values for white', () => {
    expect(pages()).toBe('pdf-scroll')
    expect(parsePaperColor(null)).toBe('white')
    expect(parsePaperColor('sepia')).toBe('white')
  })

  it('offers the three colors, marks the chosen one and closes after a choice', () => {
    act(() => button().click())
    expect(button().getAttribute('aria-expanded')).toBe('true')
    expect([...host.querySelectorAll('.pdf-paper-choice')].map((b) => b.textContent)).toEqual([
      'paperWhite',
      'paperCream',
      'paperDark',
    ])
    expect(choice('white')!.getAttribute('aria-pressed')).toBe('true')
    act(() => choice('cream')!.click())
    expect(choice('cream')).toBeNull()
    expect(pages()).toBe('pdf-scroll pdf-cream')
    pick('dark')
    expect(pages()).toBe('pdf-scroll pdf-night')
    pick('white')
    expect(pages()).toBe('pdf-scroll')
  })

  it('remembers the choice for the next PDF', () => {
    pick('cream')
    expect(loadPaperColor()).toBe('cream')
    act(() => root.unmount())
    host.remove()
    mount()
    expect(pages()).toBe('pdf-scroll pdf-cream')
  })

  it('follows a choice made in another open PDF', () => {
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: PAPER_COLOR_KEY, newValue: 'dark' }))
    })
    expect(pages()).toBe('pdf-scroll pdf-night')
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'other', newValue: 'cream' }))
    })
    expect(pages()).toBe('pdf-scroll pdf-night')
  })

  it('keeps working when the storage refuses', () => {
    const refusing = {
      getItem: vi.fn(() => {
        throw new Error('refused')
      }),
      setItem: vi.fn(() => {
        throw new Error('refused')
      }),
    }
    expect(loadPaperColor(refusing)).toBe('white')
    expect(() => savePaperColor('cream', refusing)).not.toThrow()
  })

  it('lays the cream over the page without taking the pointer', () => {
    for (const [file, selector] of [
      ['styles.css', '.pdf-cream .pdf-page::after'],
      ['page-grid.css', '.pdf-grid.pdf-cream .pdf-grid-box::after'],
    ] as const) {
      const css = readFileSync(join(__dirname, '../src/renderer', file), 'utf8')
      const rule = css.slice(css.indexOf(`${selector} {`)).split('}')[0]!
      expect(rule, file).toContain('mix-blend-mode: multiply')
      expect(rule, file).toContain('pointer-events: none')
    }
  })
})
