// The HWP edit bar's alignment button: one button that opens the four choices, in the page view
// and in the flow view, and closes again once one is chosen.
import { act, forwardRef, useImperativeHandle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MobileClient, MobileDocSession } from '@genoffice/mobile-bridge/transport'

const studio = vi.hoisted(() => ({
  execute: vi.fn(async (_command: string): Promise<void> => {}),
  flowFormat: vi.fn((_action: string) => {}),
}))

vi.mock('@rhwp/editor', () => ({
  createStudio: vi.fn(async (container: HTMLElement) => {
    const iframe = document.createElement('iframe')
    container.appendChild(iframe)
    iframe.contentDocument!.body.innerHTML =
      '<div id="scroll-container"><div id="scroll-content"><canvas></canvas></div></div>'
    return {
      element: iframe,
      chrome: { set: async () => {} },
      commands: { execute: studio.execute, context: async () => ({}) },
      plugins: { load: async () => {}, invoke: async () => null },
      loadFile: async () => {},
      notifySaved: async () => ({ wasDirty: false }),
      exportHwp: async () => new Uint8Array([1]),
      exportHwpx: async () => new Uint8Array([1]),
      exportHwpVerify: async () => ({ pageCountBefore: 1, pageCountAfter: 1, recovered: false }),
      destroy: () => iframe.remove(),
    }
  }),
}))
vi.mock('../src/renderer/assets/fonts', () => ({ registerMobileKoreanFonts: async () => {} }))
vi.mock('../src/renderer/editors/rhwpEngine', () => ({
  openFlowDocument: async () => ({ free: () => {} }),
  releaseRhwpEngine: () => {},
}))
vi.mock('../src/renderer/editors/HwpFlowView', () => ({
  HwpFlowView: forwardRef(function FlowStandIn(_props: unknown, ref) {
    useImperativeHandle(ref, () => ({ runFormat: studio.flowFormat, fontSelection: () => null }))
    return <div data-testid="flow-stand-in" />
  }),
}))

import { hwpEditorKind } from '../src/renderer/editors/hwpKind'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { BackStackProvider } from '../src/renderer/shell/backStack'
import { rememberLayout, type HwpLayout } from '../src/renderer/shell/layoutMemory'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

const at = (id: string) => host.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)
const press = (id: string) => act(() => at(id)!.click())
const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i += 1) await new Promise((r) => setTimeout(r, 0))
  })

async function mount(layout: HwpLayout, mode: 'view' | 'edit' = 'edit') {
  rememberLayout(window.localStorage, 'k1', layout)
  const session: MobileDocSession = {
    sessionId: 's1',
    docKey: 'k1',
    name: 'a.hwpx',
    ext: 'hwpx',
    format: 'hwpx',
    writable: true,
    ephemeral: false,
  }
  const client = {
    readFileBytes: async () => ({ bytesBase64: btoa('PK\x03\x04') }),
  } as unknown as MobileClient
  const noop = () => {}
  const opened = await hwpEditorKind.open({ session, client, isUntitled: false })
  const { Workspace } = opened.start({
    client,
    markDirty: noop,
    updateSession: noop,
    setNotice: noop,
    showToast: noop,
    dismissToast: noop,
    contentChanged: noop,
    refreshHome: async () => {},
    openSession: async () => {},
    translate: (name) => name,
    windowClass: () => 'compact',
  })
  const draw = (now: 'view' | 'edit') =>
    act(() =>
      root.render(
        <BackStackProvider>
          <MobileLocaleProvider lang="ko">
            <Workspace
              frame={{
                docTitle: 'a.hwpx',
                docFormat: 'hwpx',
                saveState: 'saved',
                mode: now,
                canEdit: true,
                aiEnabled: false,
                aiPanelContent: null,
                onBack: noop,
                onEnterEdit: noop,
                onDone: noop,
                onExitEdit: noop,
                onSave: noop,
                onShare: noop,
                onOpenBackups: noop,
              }}
              mode={now}
              canEdit
              lang="ko"
              theme="light"
            />
          </MobileLocaleProvider>
        </BackStackProvider>,
      ),
    )
  draw(mode)
  await settle()
  return draw
}

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  studio.execute.mockReset().mockResolvedValue(undefined)
  studio.flowFormat.mockClear()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('HWP alignment button', () => {
  it('stands first in the bar and is only there while editing', async () => {
    const draw = await mount('page')
    const items = [
      ...at('phone-quick-toolbar')!.querySelectorAll<HTMLElement>(
        '.ds-edit-bar-scroll [data-item]',
      ),
    ].map((el) => el.dataset.item)
    expect(items.slice(0, 2)).toEqual(['align', 'bold'])
    expect(at('hwp-align-btn')!.getAttribute('aria-label')).toBe('정렬')
    press('hwp-align-btn')
    expect(at('hwp-align-sheet')).not.toBeNull()
    draw('view')
    await settle()
    expect(at('hwp-align-btn')).toBeNull()
    expect(at('hwp-align-sheet')).toBeNull()
  })

  it('names the four choices, each with its picture', async () => {
    await mount('page')
    press('hwp-align-btn')
    expect(at('hwp-align-btn')!.getAttribute('aria-expanded')).toBe('true')
    const tiles = [...at('hwp-align-sheet')!.querySelectorAll('.ds-action-tile')]
    expect(tiles.map((tile) => tile.textContent)).toEqual([
      '왼쪽 정렬',
      '가운데 정렬',
      '오른쪽 정렬',
      '양쪽 정렬',
    ])
    expect(tiles.every((tile) => tile.querySelector('svg'))).toBe(true)
  })

  it.each([
    ['alignLeft', 'format:align-left'],
    ['alignCenter', 'format:align-center'],
    ['alignRight', 'format:align-right'],
    ['alignJustify', 'format:align-justify'],
  ])('runs %s in the page view and closes when it is done', async (id, command) => {
    let done = () => {}
    await mount('page')
    studio.execute.mockClear()
    studio.execute.mockImplementation(() => new Promise<void>((resolve) => (done = resolve)))
    press('hwp-align-btn')
    press(`hwp-${id}`)
    await settle()
    expect(studio.execute.mock.calls.map(([name]) => name)).toEqual([command])
    // still open: the selected block is kept only while a sheet is over the change
    expect(at('hwp-align-sheet')).not.toBeNull()
    done()
    await settle()
    expect(at('hwp-align-sheet')).toBeNull()
  })

  it('closes when the page editor refuses the change', async () => {
    await mount('page')
    studio.execute.mockRejectedValue(new Error('refused'))
    press('hwp-align-btn')
    press('hwp-alignRight')
    await settle()
    expect(at('hwp-align-sheet')).toBeNull()
  })

  it('formats in the flow view without the page editor', async () => {
    await mount('flow')
    expect(at('flow-stand-in')).not.toBeNull()
    press('hwp-align-btn')
    press('hwp-alignCenter')
    await settle()
    expect(studio.flowFormat.mock.calls).toEqual([['alignCenter']])
    expect(studio.execute).not.toHaveBeenCalled()
    expect(at('hwp-align-sheet')).toBeNull()
  })

  it('leaves one sheet open at a time', async () => {
    await mount('page')
    press('hwp-align-btn')
    press('format-panel-btn')
    expect(at('editor-format-sheet')).not.toBeNull()
    expect(at('hwp-align-sheet')).toBeNull()
    press('hwp-align-btn')
    expect(at('editor-format-sheet')).toBeNull()
    expect(at('hwp-align-sheet')).not.toBeNull()
    press('insert-panel-btn')
    expect(at('editor-insert-sheet')).not.toBeNull()
    expect(at('hwp-align-sheet')).toBeNull()
  })
})
