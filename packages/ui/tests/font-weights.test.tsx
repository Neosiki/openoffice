// @vitest-environment jsdom
// Office names a weight as a font of its own, so the lists offer it by that name.
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

import type { FontFamilyInfoMap, FontWeight } from '../src/font-list'
import {
  familiesAndWeights,
  familyOfFont,
  fontRows,
  isRegisteredFontWeight,
  officeFamilyName,
  registerFontWeights,
  registerFontWeightsWhenIdle,
} from '../src/font-weights'
import { FontWeightToggle } from '../src/FontWeightToggle'
import { useFontRows, type FontRowList } from '../src/use-font-rows'

const weight = (family: string, label: string, value: number): FontWeight => ({
  name: label === 'Regular' ? family : `${family} ${label}`,
  label,
  weight: value,
  local: [`${family} ${label}`, `${family.replace(/ /g, '')}-${label}`],
})

const info: FontFamilyInfoMap = new Map([
  [
    'Noto Sans SC',
    {
      hangul: false,
      weights: [
        weight('Noto Sans SC', 'Light', 300),
        weight('Noto Sans SC', 'Regular', 400),
        weight('Noto Sans SC', 'Black', 900),
      ],
    },
  ],
  [
    'Paperlogy',
    {
      ko: '페이퍼로지',
      hangul: true,
      officeNames: ['Paperlogy 3 Light', 'Paperlogy 4 Regular'],
      weights: [
        { name: 'Paperlogy 3 Light', label: '3 Light', weight: 300, local: ['Paperlogy-3Light'] },
        { name: 'Paperlogy 4 Regular', label: '4 Regular', weight: 400, local: ['Paperlogy-4'] },
      ],
    },
  ],
  ['A2Z 1', { hangul: true, officeNames: ['A2Z 1 Thin'] }],
  ['Arial', { hangul: false }],
])
const FAMILIES = ['Arial', 'Noto Sans SC', 'Paperlogy', 'A2Z 1']
const none = new Set<string>()

describe('what a pick writes', () => {
  it('is the family, or its plainest weight where Office does not know the family', () => {
    expect(FAMILIES.map((f) => officeFamilyName(f, info))).toEqual([
      'Arial',
      'Noto Sans SC',
      'Paperlogy 4 Regular',
      'A2Z 1 Thin',
    ])
    expect(officeFamilyName('Not Here', info)).toBe('Not Here')
    expect(officeFamilyName('Arial')).toBe('Arial')
  })

  it('lists every weight once after its family for a plain list', () => {
    expect(familiesAndWeights(FAMILIES, info)).toEqual([
      'Arial',
      'Noto Sans SC',
      'Noto Sans SC Light',
      'Noto Sans SC Black',
      'Paperlogy 4 Regular',
      'Paperlogy 3 Light',
      'A2Z 1 Thin',
    ])
  })
})

describe('the rows of a list', () => {
  const read = (rows: ReturnType<typeof fontRows>) =>
    rows.map(
      (r) => `${r.nested ? '  ' : ''}${r.label}${r.open === undefined ? '' : r.open ? ' v' : ' >'}`,
    )

  it('show the families, and the weights of an open one below it', () => {
    expect(read(fontRows(FAMILIES, info, { opened: none }))).toEqual([
      'Arial',
      'Noto Sans SC >',
      'Paperlogy >',
      'A2Z 1 Thin',
    ])
    expect(read(fontRows(FAMILIES, info, { opened: new Set(['Noto Sans SC']) }))).toEqual([
      'Arial',
      'Noto Sans SC v',
      '  Light',
      '  Regular',
      '  Black',
      'Paperlogy >',
      'A2Z 1 Thin',
    ])
  })

  it('show the Korean name where asked for', () => {
    const [row] = fontRows(['Paperlogy'], info, { opened: none, korean: true })
    expect(row).toMatchObject({ label: 'Paperlogy', ko: '페이퍼로지', name: 'Paperlogy 4 Regular' })
  })

  it('find a weight by its name although its family is closed and does not match', () => {
    const rows = fontRows(FAMILIES, info, { opened: none, query: 'sc light' })
    expect(rows).toEqual([
      expect.objectContaining({ name: 'Noto Sans SC Light', label: 'Noto Sans SC Light' }),
    ])
    expect(read(fontRows(FAMILIES, info, { opened: none, query: 'noto' }))).toEqual([
      'Noto Sans SC >',
    ])
  })

  it('know the family of the weight in use', () => {
    expect(familyOfFont('Noto Sans SC Black', FAMILIES, info)).toBe('Noto Sans SC')
    expect(familyOfFont('Noto Sans SC', FAMILIES, info)).toBeUndefined()
    expect(familyOfFont('Elsewhere', FAMILIES, info)).toBeUndefined()
  })
})

describe('a list on the page', () => {
  it('opens at the weight in use and follows the button', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    let list!: FontRowList
    function Probe({ current }: { current: string }) {
      list = useFontRows(FAMILIES, info, { current })
      const row = list.rowsOf(['Noto Sans SC'])[0]!
      return createElement(FontWeightToggle, {
        family: row.label,
        open: row.open!,
        lang: 'ko',
        onToggle: () => list.toggle(row.family),
      })
    }
    const show = (current: string) => act(() => root.render(createElement(Probe, { current })))
    const button = () => host.querySelector('button')!
    try {
      show('Arial')
      expect(list.rowsOf(FAMILIES)).toHaveLength(4)
      expect(button().getAttribute('aria-label')).toBe('Noto Sans SC: 굵기')
      expect(button().getAttribute('aria-expanded')).toBe('false')
      act(() => button().click())
      expect(button().getAttribute('aria-expanded')).toBe('true')
      act(() => button().click())
      expect(list.rowsOf(FAMILIES)).toHaveLength(4)
      show('Paperlogy 3 Light')
      expect(list.rowsOf(FAMILIES)).toHaveLength(6)
    } finally {
      act(() => root.unmount())
      host.remove()
      vi.unstubAllGlobals()
    }
  })
})

describe('drawing the weights', () => {
  it('adds a face, with its weight, for the names the page does not find itself', () => {
    const faces: Array<[string, string, FontFaceDescriptors]> = []
    class Face {
      constructor(...args: [string, string, FontFaceDescriptors]) {
        faces.push(args)
      }
    }
    const fonts = { add: vi.fn() }
    const env = {
      fonts: fonts as unknown as FontFaceSet,
      Face: Face as unknown as typeof FontFace,
      taken: new Set(['paperlogy 3 light']),
      draws: (name: string) => name === 'Noto Sans SC Black',
    }
    const narrow = new Map(info).set('Bahn', {
      hangul: false,
      weights: [
        {
          name: 'Bahn Condensed',
          label: 'Condensed',
          weight: 400,
          stretch: 75,
          local: ['Bahn "C"'],
        },
      ],
    })
    expect(registerFontWeights(narrow, env)).toEqual([
      'Noto Sans SC Light',
      'Paperlogy 4 Regular',
      'Bahn Condensed',
    ])
    expect(faces[0]).toEqual([
      'Noto Sans SC Light',
      'local("Noto Sans SC Light"), local("NotoSansSC-Light")',
      { weight: '300' },
    ])
    expect(faces[2]).toEqual([
      'Bahn Condensed',
      'local("Bahn \\"C\\"")',
      { weight: '400', stretch: '75%' },
    ])
    expect(fonts.add).toHaveBeenCalledTimes(3)
    expect(isRegisteredFontWeight('"Noto Sans SC Light"')).toBe(true)
    expect(isRegisteredFontWeight('Noto Sans SC Black')).toBe(false)
    // once for the page, however often the list is read
    expect(registerFontWeights(narrow, env)).toEqual([])
  })

  it('looks in idle time and remembers what it found for the next page', async () => {
    const kept = new Map<string, string>()
    const store = {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    }
    const page = (family: string, draws: (name: string) => boolean) => {
      const add = vi.fn()
      return {
        add,
        looked: vi.fn(draws),
        info: new Map([
          [
            family,
            { hangul: false, weights: [weight(family, 'Thin', 100), weight(family, 'Bold', 700)] },
          ],
        ]),
      }
    }
    const run = (p: ReturnType<typeof page>, idle = vi.fn((next: () => void) => next())) =>
      registerFontWeightsWhenIdle(
        p.info,
        idle,
        {
          fonts: { add: p.add } as unknown as FontFaceSet,
          Face: class {} as unknown as typeof FontFace,
          draws: p.looked,
        },
        store,
      )
    const first = page('Idle One', (name) => name.endsWith('Bold'))
    const idle = vi.fn((next: () => void) => next())
    expect(await run(first, idle)).toBe(true)
    expect(idle).toHaveBeenCalled()
    expect(first.looked).toHaveBeenCalledTimes(2)
    expect(first.add).toHaveBeenCalledOnce()
    expect(JSON.parse([...kept.values()][0]!).undrawn).toEqual(['Idle One Thin'])

    // the same fonts again: nothing is looked at
    const again = page('Idle One', () => true)
    await run(again)
    expect(again.looked).not.toHaveBeenCalled()
    // other fonts: looked at anew
    const other = page('Idle Two', () => true)
    expect(await run(other)).toBe(false)
    expect(other.looked).toHaveBeenCalledTimes(2)
    // a value something else wrote does not stop it
    for (const key of kept.keys()) kept.set(key, '{')
    const broken = page('Idle Three', () => false)
    expect(await run(broken)).toBe(true)
  })
})
