// Putting a picture in on the page view: it goes to the plugin. What the page editor refuses is not
// taken for a change.
import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const studio = vi.hoisted(() => ({
  execute: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true })),
  invoke: vi.fn(async (_id: string, _method: string, _args: unknown[]): Promise<unknown> => null),
}))

vi.mock('@rhwp/editor', () => ({
  createStudio: vi.fn(async (container: HTMLElement) => {
    const iframe = document.createElement('iframe')
    container.appendChild(iframe)
    iframe.contentDocument!.body.innerHTML =
      '<div id="scroll-container"><div id="scroll-content"></div></div>'
    return {
      element: iframe,
      chrome: { set: vi.fn(async () => {}) },
      commands: { execute: studio.execute, context: vi.fn(async () => ({ isDirty: false })) },
      plugins: { load: vi.fn(async () => {}), invoke: studio.invoke },
      loadFile: vi.fn(async () => {}),
      notifySaved: vi.fn(async () => {}),
      destroy: vi.fn(() => iframe.remove()),
    }
  }),
}))
vi.mock('../src/renderer/assets/fonts', () => ({
  registerMobileKoreanFonts: vi.fn(async () => {}),
}))

import {
  HwpMobileEditor,
  type HwpMobileEditorHandle,
} from '../src/renderer/editors/HwpMobileEditor'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PICTURE = {
  bytes: new Uint8Array([1, 2, 3]),
  extension: 'jpg',
  widthPx: 40,
  heightPx: 30,
  description: 'a.jpg',
}

let host: HTMLDivElement
let root: Root
const onDirty = vi.fn()
const ref = createRef<HwpMobileEditorHandle>()

async function open(mode: 'edit' | 'view') {
  act(() =>
    root.render(
      <HwpMobileEditor
        ref={ref}
        fileName="a.hwp"
        documentBytes={new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])}
        mode={mode}
        canEdit
        lang="en"
        theme="light"
        onDirty={onDirty}
      />,
    ),
  )
  await act(async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve()
  })
  onDirty.mockClear()
  studio.execute.mockClear()
  studio.invoke.mockClear()
}

beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  studio.execute.mockImplementation(async () => ({ ok: true }))
  studio.invoke.mockImplementation(async () => null)
})

describe('the page view’s commands', () => {
  it('do not take a command the page editor refused for a change', async () => {
    await open('edit')
    studio.execute.mockImplementation(async () => ({ ok: false, reason: 'disabled' }))
    await expect(act(() => ref.current!.runAction('bold'))).resolves.toBe(false)
    expect(onDirty).not.toHaveBeenCalled()
    studio.execute.mockImplementation(async () => ({ ok: true }))
    await expect(act(() => ref.current!.runAction('bold'))).resolves.toBe(true)
    expect(onDirty).toHaveBeenCalledTimes(1)
  })

  it('hand a picture to the plugin, and say when it could not go in', async () => {
    await open('edit')
    studio.invoke.mockImplementation(async () => ({ ok: true }))
    await expect(act(() => ref.current!.insertPicture(PICTURE))).resolves.toBe(true)
    const call = studio.invoke.mock.calls.find(([, method]) => method === 'insertMobilePicture')
    expect(call?.[2]).toEqual([
      { bytes: PICTURE.bytes, extension: 'jpg', widthPx: 40, heightPx: 30 },
    ])
    expect(onDirty).toHaveBeenCalledTimes(1)
    onDirty.mockClear()
    studio.invoke.mockImplementation(async () => ({ ok: false }))
    await expect(act(() => ref.current!.insertPicture(PICTURE))).resolves.toBe(false)
    expect(onDirty).not.toHaveBeenCalled()
  })

  it('put nothing in while the document is only viewed', async () => {
    await open('view')
    await expect(act(() => ref.current!.insertPicture(PICTURE))).resolves.toBe(false)
    expect(studio.invoke.mock.calls.some(([, method]) => method === 'insertMobilePicture')).toBe(
      false,
    )
  })
})
