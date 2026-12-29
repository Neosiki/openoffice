import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { Editor } from '@tiptap/core'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  createMobileClient,
  MobileCommandError,
  type MobileTransport,
} from '@genoffice/mobile-bridge/transport'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { MobileApp } from '../src/renderer/App'
import { getHomeRuntime } from '../src/renderer/home/homeRuntime'
import { translateMobile } from '../src/renderer/i18n'
import { useDocxEditorFixtures as prepareDocxEditors } from './helpers/docxEditorFixtures'

// A Word document that is in no file yet (made from a PDF, or brought back after a crash) stays an
// unsaved one until it is saved: undoing what was typed does not put it into a file. The real app
// and the real Word editor; only the page view and the worker that reads the file are left out.

vi.mock('../src/renderer/editors/docx/page/PageView', () => ({ default: () => null }))
vi.mock('../src/renderer/editors/docx/read/parseOffThread', async () => {
  const { parseDocxForRead } = await import('../src/renderer/editors/docx/read/parse')
  return {
    parseDocxOffThread: (bytes: Uint8Array) => ({
      result: parseDocxForRead(bytes).then((parsed) => ({ parsed })),
      dispose: () => {},
    }),
  }
})

prepareDocxEditors()

const CRASHED = 'crashed-key'
let file: string
let copies: Map<string, string>
let saves: 'to a file' | 'cancelled' | 'failed'
let written: string[]
const mounts: Array<{ div: HTMLElement; root: Root }> = []

const word = (sessionId: string, writable: boolean) => ({
  sessionId,
  docKey: `${sessionId}-key`,
  name: 'made.docx',
  ext: 'docx',
  format: 'docx',
  writable,
  ephemeral: false,
})

function answer(command: string, args: Record<string, unknown> = {}): unknown {
  switch (command) {
    case 'mobile_get_app_prefs':
    case 'mobile_set_app_prefs':
      return { lang: 'ko', theme: 'light', hwpDefaultFormat: 'hwp', aiEnabled: false }
    case 'mobile_get_ai_settings':
      return {
        selectedProvider: 'auto',
        modelByProvider: {},
        configuredProviders: {},
        chatgptVisible: false,
        subscriptionNoticeVersion: 0,
      }
    case 'mobile_chatgpt_status':
      return { state: 'hidden' }
    case 'mobile_list_recent_docs':
      return [{ ...word('file', true), id: 'file', openedAt: 1 }]
    case 'mobile_open_recent_doc':
      return word('file', true)
    case 'mobile_read_file_bytes':
      return { bytesBase64: file }
    case 'mobile_hwp_backup_list':
      return []
    case 'mobile_consume_pending_open_intent':
      return null
    case 'mobile_recovery_list':
      return [...copies.keys()].map((docKey) => ({
        docKey,
        format: 'docx',
        title: 'made.docx',
        updatedAt: 1,
        sizeBytes: 4,
      }))
    case 'mobile_recovery_read':
      return copies.get(String(args.docKey))
    case 'mobile_recovery_write':
      copies.set(String(args.docKey), String(args.bytesBase64))
      return { ok: true }
    case 'mobile_recovery_discard':
      copies.delete(String(args.docKey))
      return { ok: true }
    case 'mobile_create_untitled_session':
      return word('untitled', false)
    case 'mobile_save_as_file_bytes': {
      if (saves !== 'to a file') {
        throw new MobileCommandError({
          code: saves === 'cancelled' ? 'USER_CANCELLED' : 'INTERNAL_ERROR',
          messageKey: 'test',
        })
      }
      const { bytesBase64 } = (args.params ?? args) as { bytesBase64: string }
      written.push(bytesBase64)
      return word('saved', true)
    }
    default:
      return { ok: true }
  }
}

const settle = (ms = 20) => act(() => new Promise<void>((done) => setTimeout(done, ms)))
const until = async (check: () => unknown) => {
  for (let i = 0; i < 200 && !check(); i++) await settle()
  expect(check()).toBeTruthy()
}
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const click = async (el: Element | null | undefined) => {
  expect(el).toBeTruthy()
  await act(async () => void (el as HTMLElement).click())
  await settle()
}
const editor = () =>
  document.querySelector<HTMLElement & { editor: Editor }>('.m-docx-flow-editor .ProseMirror')
    ?.editor
const state = () => q('editor-save-btn')?.dataset.state
const type = async () => {
  await act(async () => void editor()!.commands.insertContentAt(1, 'a'))
  await settle()
}
const undo = () =>
  click(document.querySelector(`button[aria-label="${translateMobile('ko', 'undo')}"]`))
const asks = () => q('unsaved-switch-modal')

async function renderApp() {
  const transport: MobileTransport = {
    invoke: async (command, args) => answer(command, args) as never,
    listen: async () => () => {},
  }
  const div = document.createElement('div')
  document.body.append(div)
  const root = createRoot(div)
  mounts.push({ div, root })
  await act(async () => root.render(<MobileApp client={createMobileClient(transport)} />))
  await until(() => q('mobile-home-screen'))
}
/** What [Open] does with a file that was just made. */
async function openMade() {
  await act(async () => {
    await getHomeRuntime()!.openUntitledCopy!({
      format: 'docx',
      name: 'made.docx',
      bytesBase64: file,
    })
  })
  await toEditing()
}
async function toEditing() {
  await until(() => q('editor-back-btn'))
  await until(() => editor()?.isEditable || q('editor-mode-toggle'))
  if (!editor()?.isEditable) await click(q('editor-mode-toggle'))
  await until(() => editor()?.isEditable)
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  file = Buffer.from(
    await buildDocx({ bodyXml: '<w:p><w:r><w:t>Made from a PDF</w:t></w:r></w:p>' }),
  ).toString('base64')
  copies = new Map()
  saves = 'to a file'
  written = []
})
afterEach(async () => {
  await act(async () => {
    for (const { div, root } of mounts.splice(0)) {
      root.unmount()
      div.remove()
    }
  })
})

describe('a Word document that is in no file yet', { timeout: 30_000 }, () => {
  it('stays unsaved when what was typed is undone, and Back asks about it', async () => {
    await renderApp()
    await openMade()
    expect(state()).toBe('dirty')
    await type()
    await undo()
    expect(editor()!.getText()).toBe('Made from a PDF')
    expect(state()).toBe('dirty')
    await click(q('editor-back-btn'))
    if (!asks()) await click(q('editor-back-btn'))
    expect(asks()).toBeTruthy()
  })

  it('stays unsaved when the save is cancelled or fails', async () => {
    // the app has nobody to take the error of a failed save, which is not what this is about
    const listeners = process.listeners('unhandledRejection')
    process.removeAllListeners('unhandledRejection')
    process.on('unhandledRejection', () => {})
    onTestFinished(() => {
      process.removeAllListeners('unhandledRejection')
      for (const listener of listeners) process.on('unhandledRejection', listener)
    })
    await renderApp()
    await openMade()
    for (const end of ['cancelled', 'failed'] as const) {
      saves = end
      await click(q('editor-save-btn'))
      await until(() => state() !== 'saving')
      await type()
      await undo()
      expect(state()).toBe('dirty')
    }
    expect(written).toEqual([])
  })

  it('is saved as it was made, and is as saved as its file from then on', async () => {
    await renderApp()
    await openMade()
    await type()
    await undo()
    await click(q('editor-save-btn'))
    await until(() => state() === 'saved')
    expect(written).toEqual([file])
    await type()
    expect(state()).toBe('dirty')
    await undo()
    expect(state()).toBe('saved')
  })

  it('is no different when it was brought back after a crash, whose copy stays too', async () => {
    copies.set(CRASHED, file)
    await renderApp()
    await click(q('home-recovery-banner')?.querySelector('button'))
    await toEditing()
    await type()
    await undo()
    expect(state()).toBe('dirty')
    expect(copies.has(CRASHED)).toBe(true)
    await click(q('editor-save-btn'))
    await until(() => state() === 'saved')
    expect(copies.size).toBe(0)
  })

  it('is not a document from a file, which is saved again once all is undone', async () => {
    await renderApp()
    await act(async () => {
      await getHomeRuntime()!.openSession(word('file', true) as never)
    })
    await toEditing()
    await type()
    expect(state()).toBe('dirty')
    await undo()
    expect(state()).toBe('saved')
  })
})
