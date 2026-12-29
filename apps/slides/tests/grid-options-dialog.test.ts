import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GridOptionsDialog, spacingChoices } from '../src/renderer/components/GridOptionsDialog'
import { ViewZoomDialog } from '../src/renderer/components/ViewZoomDialog'
import { LocaleProvider } from '../src/renderer/i18n/locale'
import { defaultNewGrid, type GridOptions } from '../src/renderer/use-grid-guides'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
Object.assign(window, { slidesApi: { onLanguageChanged: () => () => {} } })

const mounted: Array<{ root: Root; host: HTMLElement }> = []
afterEach(() => {
  for (const { root, host } of mounted.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
  localStorage.clear()
})

function mount(el: ReactElement, lang: 'ko' | 'en' = 'en'): HTMLElement {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  mounted.push({ root, host })
  act(() => root.render(createElement(LocaleProvider, { initial: lang, children: el })))
  return host
}
const set = (el: HTMLInputElement | HTMLSelectElement, value: string) =>
  act(() => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    )
  })
const button = (host: HTMLElement, cls: string) => host.querySelector<HTMLButtonElement>(cls)!

describe('Grid and Guides', () => {
  const open = (gridSpacingEmu: number, lang: 'ko' | 'en') => {
    const onApply = vi.fn<(o: GridOptions) => void>()
    const options = {
      showGrid: false,
      showGuides: true,
      smartGuides: true,
      snapToGrid: false,
      gridSpacingEmu,
    }
    const el = createElement(GridOptionsDialog, { options, onApply, onClose: vi.fn() })
    const host = mount(el, lang)
    return {
      host,
      onApply,
      list: host.querySelector('select'),
      field: host.querySelector<HTMLInputElement>('.dlg-step input')!,
      ok: button(host, '.modal-actions .primary'),
    }
  }

  it('gives back the spacing of the file, not the rounded one it shows', () => {
    const { field, ok, onApply } = open(76200, 'ko')
    expect(field.value).toBe('0.21 cm')
    act(() => ok.click())
    expect(onApply.mock.calls[0]![0].gridSpacingEmu).toBe(76200)
  })

  it('lists what PowerPoint does in centimeters and takes the exact value of a pick', () => {
    const { list, field, ok, onApply } = open(76200, 'ko')
    expect(list!.value).toBe('')
    expect([...list!.options].map((o) => o.text)).toEqual([
      ...['8', '6', '5', '4', '3', '2'].map((n) => `${n}눈금/cm`),
      ...['1', '2', '3', '4', '5'].map((n) => `${n} cm`),
      '사용자 지정',
    ])
    set(list!, String(spacingChoices[4]!.emu))
    expect(field.value).toBe('0.33 cm')
    act(() => ok.click())
    expect(onApply.mock.calls[0]![0].gridSpacingEmu).toBe(120000)
  })

  it('has the field alone in inches, and takes only what PowerPoint does', () => {
    const { list, field, ok, host } = open(76200, 'en')
    expect(list).toBeNull()
    for (const [text, good] of [
      ['3 in', false],
      ['0', false],
      ['', false],
      ['0.5', true],
    ] as const) {
      set(field, text)
      expect(ok.disabled).toBe(!good)
      expect(button(host, '.modal-action-aside').disabled).toBe(!good)
    }
    act(() => button(host, '.modal-action-aside').click())
    expect(defaultNewGrid()).toEqual({ snapToGrid: false, gridSpacingEmu: 457200 })
  })
})

describe('Zoom', () => {
  it('starts on Fit when the slide is fitted, and gives a percent of the list or a typed one', () => {
    const onApply = vi.fn()
    const host = mount(
      createElement(ViewZoomDialog, { zoom: 0.82, fitted: true, onApply, onClose: vi.fn() }),
    )
    const radios = [...host.querySelectorAll<HTMLInputElement>('input[type=radio]')]
    const field = host.querySelector<HTMLInputElement>('.dlg-step input')!
    const ok = button(host, '.modal-actions .primary')
    expect(radios.map((r) => r.checked)).toEqual([true, ...Array(6).fill(false)])
    expect(field.value).toBe('82%')
    act(() => ok.click())
    act(() => radios[3]!.click())
    expect(field.value).toBe('100%')
    act(() => ok.click())
    set(field, '900')
    expect(ok.disabled).toBe(true)
    set(field, '66')
    expect(radios[4]!.checked).toBe(true)
    act(() => ok.click())
    expect(onApply.mock.calls.flat()).toEqual(['fit', 100, 66])
  })
})
