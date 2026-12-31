// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'

import { registerFontWeights } from '@genoffice/ui'
import { EditableMenuSelect, type EditableMenuOption } from '../src/renderer/ExcelShell'
import { fontFamilyGroups, noteFontsInUse } from '../src/renderer/system-fonts'
import { dropTemplateFontMeasurements } from '../src/renderer/template-font-layout'
import { installTemplateFontRefresh } from '../src/renderer/template-fonts'

afterEach(() => vi.unstubAllGlobals())

const light = {
  name: 'Noto Sans SC Light',
  label: 'Light',
  weight: 300,
  local: ['NotoSansSC-Light'],
}
const info = new Map([
  [
    'Noto Sans SC',
    {
      hangul: false,
      weights: [light, { name: 'Noto Sans SC', label: 'Regular', weight: 400, local: [] }],
    },
  ],
])

it('lists the weights of a font below it, and searches as the text is typed', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const onPick = vi.fn()
  const onToggle = vi.fn()
  let open = false
  const options = (query: string): EditableMenuOption[] =>
    (
      [
        { value: 'Arial', label: 'Arial' },
        { value: 'Noto Sans SC', label: 'Noto Sans SC', weights: { open, onToggle } },
        ...(open ? [{ key: 'w', value: light.name, label: 'Light', nested: true }] : []),
      ] as EditableMenuOption[]
    ).filter((option) => option.value.toLowerCase().includes(query.toLowerCase()))
  const show = () =>
    act(() =>
      root.render(
        createElement(EditableMenuSelect, {
          label: 'Font family',
          value: 'Arial',
          options,
          names: ['Arial', 'Noto Sans SC', light.name],
          previewFonts: true,
          onPick,
          commit: vi.fn(),
        }),
      ),
    )
  const rows = () => [...host.querySelectorAll<HTMLButtonElement>('[role="option"]')]
  try {
    show()
    act(() => host.querySelector<HTMLButtonElement>('.menu-select-caret')!.click())
    expect(rows().map((r) => r.textContent)).toEqual(['Arial', 'Noto Sans SC'])
    act(() => host.querySelector<HTMLButtonElement>('.gs-font-weights')!.click())
    expect(onToggle).toHaveBeenCalledOnce()
    expect(onPick).not.toHaveBeenCalled()
    open = true
    show()
    expect(rows()[2]!.getAttribute('aria-label')).toBe('Noto Sans SC Light')
    act(() => rows()[2]!.click())
    expect(onPick).toHaveBeenCalledExactlyOnceWith('Noto Sans SC Light')
  } finally {
    act(() => root.unmount())
    host.remove()
  }
})

it('does not list a weight in use as a font this PC lacks', () => {
  const groups = fontFamilyGroups(['Noto Sans SC'], 'Noto Sans SC Light', undefined, info)
  expect(groups.common).not.toContain('Noto Sans SC Light')
  expect(fontFamilyGroups(['Noto Sans SC'], 'Gone', undefined, info).common[0]).toBe('Gone')
})

it('asks for the face of a weight a cell uses and lays the cells out when it is there', () => {
  const load = vi.fn(async () => [])
  Object.defineProperty(document, 'fonts', { configurable: true, value: { load } })
  // the workbook is open before the list of the PC's fonts is read
  noteFontsInUse(['Noto Sans SC Light', 'Arial'])
  expect(load).not.toHaveBeenCalled()
  registerFontWeights(info, {
    fonts: { add: vi.fn() } as unknown as FontFaceSet,
    Face: class {} as unknown as typeof FontFace,
    draws: () => false,
  })
  noteFontsInUse([])
  expect(load).toHaveBeenCalledExactlyOnceWith('16px "Noto Sans SC Light"')

  const events = new EventTarget()
  const refresh = vi.fn()
  installTemplateFontRefresh(refresh, events as unknown as FontFaceSet, (run) => run())
  const done = (family: string) =>
    events.dispatchEvent(Object.assign(new Event('loadingdone'), { fontfaces: [{ family }] }))
  done('Elsewhere')
  expect(refresh).not.toHaveBeenCalled()
  done('"Noto Sans SC Light"')
  expect(refresh).toHaveBeenCalledOnce()

  const measured = new Map<string, unknown>([
    ['14.6667px "Noto Sans SC Light", sans-serif', 1],
    ['14.6667px "Noto Sans SC", sans-serif', 2],
  ])
  expect(dropTemplateFontMeasurements(measured)).toBe(1)
})
