// The places of [Picture], [Tape] and [Record] in the handwriting bar (docs/plans/mobile-pdf-study.md):
// which rows they stand in, and a recording that runs beside the tools without the bar rendering
// for every second of it.
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { translateMobile } from '../src/renderer/i18n/strings'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import type { PdfToolId } from '../src/renderer/editors/pdf/edit/types'
import {
  InkBar,
  inkPhoneRows,
  inkTabletRow,
  useInkState,
  type InkBarEntry,
  type InkRecordButton,
  INK_PRESETS_KEY,
} from '../src/renderer/editors/pdf/features/ink'

const names = (row: readonly InkBarEntry[]) =>
  row
    .filter((e) => e.kind !== 'separator')
    .map((e) => (e.kind === 'preset' ? `pen${e.index}` : e.kind === 'tool' ? e.tool : e.kind))
const groups = (row: readonly InkBarEntry[]) => row.filter((e) => e.kind === 'separator').length + 1

describe('places in the bar', () => {
  it('folds the new tools out over the pens on a phone', () => {
    expect(inkPhoneRows(390, 'off').extraRows.map(names)).toEqual([
      ['textbox', 'picture', 'tape', 'record', 'highlighter', 'sign'],
      ['pen2', 'pen3', 'penMenu', 'shapes', 'zoom', 'more'],
    ])
    expect(inkPhoneRows(412, 'off').extraRows.map(names)).toEqual([
      ['picture', 'tape', 'record', 'highlighter', 'sign'],
      ['pen2', 'pen3', 'penMenu', 'shapes', 'zoom', 'more'],
    ])
    // too narrow for the groups: every tool is still there, in rows of what fits
    const narrow = inkPhoneRows(320, 'off')
    expect(narrow.extraRows.every((row) => row.length <= 5)).toBe(true)
    expect([...narrow.base, ...narrow.extraRows.flat()]).toHaveLength(17)
  })

  it('keeps a running recording in sight at the end of the base row, with as many rows', () => {
    const running = (width: number) => {
      const rows = inkPhoneRows(width, 'runs')
      return [rows.base, ...rows.extraRows].map(names)
    }
    const others = ['pen2', 'pen3', 'penMenu', 'shapes', 'zoom', 'more']
    expect(running(412)).toEqual([
      ['pen0', 'pen1', 'handHighlighter', 'eraser', 'lasso', 'record'],
      ['textbox', 'picture', 'tape', 'highlighter', 'sign'],
      others,
    ])
    expect(running(360)).toEqual([
      ['pen0', 'pen1', 'handHighlighter', 'eraser', 'record'],
      ['lasso', 'textbox', 'picture', 'tape', 'highlighter', 'sign'],
      others,
    ])
    for (const width of [320, 360, 390, 412]) {
      expect(running(width)).toHaveLength(inkPhoneRows(width, 'off').extraRows.length + 1)
    }
  })

  it('shows the tool that is on in the base row, in place of its last tool', () => {
    const on = (width: number, id: string, record: 'off' | 'runs' = 'off') => {
      const rows = inkPhoneRows(width, record, (e) => names([e])[0] === id)
      return [rows.base, ...rows.extraRows].map(names)
    }
    expect(on(412, 'tape')).toEqual([
      ['pen0', 'pen1', 'handHighlighter', 'eraser', 'lasso', 'tape'],
      ['picture', 'textbox', 'record', 'highlighter', 'sign'],
      ['pen2', 'pen3', 'penMenu', 'shapes', 'zoom', 'more'],
    ])
    // beside a running recording
    expect(on(360, 'shapes', 'runs')).toEqual([
      ['pen0', 'pen1', 'handHighlighter', 'shapes', 'record'],
      ['lasso', 'textbox', 'picture', 'tape', 'highlighter', 'sign'],
      ['pen2', 'pen3', 'penMenu', 'eraser', 'zoom', 'more'],
    ])
    const lengths = (rows: string[][]) => rows.map((row) => row.length)
    for (const width of [320, 360, 390, 412]) {
      const before = inkPhoneRows(width, 'off')
      const all = [before.base, ...before.extraRows].map(names)
      // one that is there already changes nothing
      expect(on(width, 'eraser')).toEqual(all)
      for (const id of ['sign', 'shapes', 'highlighter']) {
        const rows = on(width, id)
        expect(rows[0]!.at(-1)).toBe(id)
        expect(lengths(rows)).toEqual(lengths(all))
        expect(rows.flat().sort()).toEqual(all.flat().sort())
      }
    }
  })

  it('has room in the tablet row for the time of more than an hour', () => {
    // measured in the browser: the button with "1:02:33" is 110px wide, every other one 48px
    const HOUR = 110
    for (let room = 520; room <= 1300; room += 10) {
      const { items } = inkTabletRow(room, (e) => e.kind === 'record', true)
      const buttons = items.filter((e) => e.kind !== 'separator' && e.kind !== 'record').length
      expect(names(items)).toContain('record')
      expect(buttons * 48 + HOUR + (items.length - 1) * 4, `${room}`).toBeLessThanOrEqual(room)
    }
  })

  it('has no place for [Record] while nothing gives one', () => {
    expect(names(inkPhoneRows(390).extraRows.flat())).not.toContain('record')
    expect(names(inkTabletRow(2000, () => false).items)).not.toContain('record')
  })

  it('stands them in the tablet row, and folds from its end when it is narrow', () => {
    const wide = inkTabletRow(1096, () => false, true)
    expect(names(wide.items).slice(9)).toEqual([
      'textbox',
      'picture',
      'tape',
      'sign',
      'shapes',
      'zoom',
      'record',
    ])
    expect(groups(wide.items)).toBe(5)
    const narrow = inkTabletRow(680, () => false, true)
    expect(names(narrow.items).slice(9)).toEqual(['textbox', 'picture', 'tape'])
    expect(names(narrow.folded)).toEqual(['sign', 'shapes', 'zoom', 'record'])
    expect(groups(narrow.items)).toBe(3)
    // a running recording stays in sight, wider by its time, with no empty group before it
    const running = inkTabletRow(680, (e) => e.kind === 'record', true)
    expect(names(running.items).slice(9)).toEqual(['textbox', 'record'])
    expect(groups(running.items)).toBe(4)
  })
})

describe('[Record]', () => {
  const roots: { root: Root; host: HTMLElement }[] = []
  beforeAll(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  })
  beforeEach(() => window.localStorage.clear())
  afterEach(() => {
    for (const { root, host } of roots.splice(0)) {
      act(() => root.unmount())
      host.remove()
    }
  })
  const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
  const click = (id: string) => act(() => q(id)!.click())

  function mount(
    layout: 'top' | 'bottom',
    first: Partial<InkRecordButton> = {},
    activeTool: PdfToolId = 'pen',
  ) {
    let said = '12:04'
    let listeners: (() => void)[] = []
    const time = {
      subscribe: (l: () => void) => {
        listeners.push(l)
        return () => {
          listeners = listeners.filter((x) => x !== l)
        }
      },
      read: () => said,
    }
    const onPress = vi.fn()
    const onTool = vi.fn()
    let renders = 0
    let record: InkRecordButton = {
      label: 'Record',
      state: 'off',
      time: null,
      onPress,
      panel: null,
      ...first,
    }
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    const host = document.body.lastElementChild as HTMLElement
    roots.push({ root, host })
    function Bar(): ReactNode {
      renders++
      const { state, actions } = useInkState()
      return (
        <InkBar
          t={(key, params) => translateMobile('ko', key, params)}
          layout={layout}
          showNames={false}
          width={layout === 'top' ? 1180 : 390}
          activeTool={activeTool}
          ink={state}
          actions={actions}
          toolPanel={null}
          moreItems={[]}
          record={record}
          onTool={onTool}
        />
      )
    }
    const render = () =>
      act(() =>
        root.render(
          <BackStackProvider>
            <MobileLocaleProvider lang="ko">
              <Bar key="bar" />
            </MobileLocaleProvider>
          </BackStackProvider>,
        ),
      )
    const setRecord = (next: InkRecordButton) => {
      record = next
      render()
    }
    render()
    return {
      time,
      onPress,
      onTool,
      setRecord,
      renders: () => renders,
      tick: (text: string) =>
        act(() => {
          said = text
          for (const l of listeners) l()
        }),
    }
  }

  it('begins on a press, and opens its window on a press while it runs', () => {
    const bar = mount('top')
    expect(q('pdf-ink-record')!.querySelector('[data-picture="record"]')).not.toBeNull()
    click('pdf-ink-record')
    expect(bar.onPress).toHaveBeenCalledTimes(1)
    expect(q('pdf-ink-record-window')).toBeNull()

    const panel = <p>pause</p>
    const running = { label: 'Recording', time: bar.time, onPress: bar.onPress, panel }
    bar.setRecord({ ...running, state: 'on' })
    const button = q('pdf-ink-record')!
    expect(button.textContent).toBe('Recording12:04')
    expect(button.querySelector('[data-picture="record-live"]')).not.toBeNull()
    click('pdf-ink-record')
    expect(q('pdf-ink-record-window')!.textContent).toBe('pause')
    expect(q('pdf-ink-record')!.getAttribute('aria-expanded')).toBe('true')
    // the pen stays the tool that is on
    expect(bar.onPress).toHaveBeenCalledTimes(1)
    expect(bar.onTool).not.toHaveBeenCalled()
    expect(q('pdf-ink-preset-0')!.getAttribute('aria-pressed')).toBe('true')

    // paused: the time stays, the microphone is not red; ended: the window goes
    bar.setRecord({ ...running, state: 'paused' })
    expect(q('pdf-ink-record')!.querySelector('[data-picture="record"]')).not.toBeNull()
    expect(q('pdf-ink-record')!.textContent).toContain('12:04')
    bar.setRecord({ ...running, state: 'off', time: null, panel: null })
    expect(q('pdf-ink-record-window')).toBeNull()
  })

  it('stands beside the tool that is on while everything else is folded', () => {
    mount('bottom', { state: 'on' }, 'sign')
    const row = [...q('pdf-ink-bar')!.querySelectorAll<HTMLElement>('button')]
    const pressed = row.filter((b) => b.getAttribute('aria-pressed') === 'true')
    expect(pressed.map((b) => b.dataset.testid)).toEqual(['pdf-tool-sign'])
    expect(q('pdf-ink-bar')!.contains(q('pdf-ink-record'))).toBe(true)
  })

  it('leaves the lasso and the text box where they are while a pen writes', () => {
    window.localStorage.setItem(INK_PRESETS_KEY, JSON.stringify({ selected: 3 }))
    mount('bottom')
    const ids = [...q('pdf-ink-bar')!.querySelectorAll<HTMLElement>('button')]
    expect(ids.map((b) => b.dataset.testid)).toContain('pdf-tool-lasso')
    expect(q('pdf-ink-preset-3')).toBeNull()
  })

  it('counts the seconds without rendering the bar', () => {
    const bar = mount('bottom', { state: 'on', panel: <p>pause</p> })
    bar.setRecord({
      label: 'Recording',
      state: 'on',
      time: bar.time,
      onPress: bar.onPress,
      panel: null,
    })
    // in the base row: nothing is unfolded
    expect(q('pdf-ink-bar')!.contains(q('pdf-ink-record'))).toBe(true)
    const before = bar.renders()
    bar.tick('12:05')
    expect(q('pdf-ink-record')!.textContent).toContain('12:05')
    expect(bar.renders()).toBe(before)
    // paused it stays there; ended it goes back among the other tools
    const button = { label: 'Recording', onPress: bar.onPress, panel: null }
    bar.setRecord({ ...button, state: 'paused', time: bar.time })
    expect(q('pdf-ink-bar')!.contains(q('pdf-ink-record'))).toBe(true)
    bar.setRecord({ ...button, state: 'off', time: null })
    expect(q('pdf-ink-record')).toBeNull()
    click('pdf-ink-expand')
    expect(q('pdf-ink-extra-row')!.contains(q('pdf-ink-record'))).toBe(true)
  })
})
