/** @vitest-environment jsdom */
/** The scan screen with a PDF whose pictures stay on disk: saving, sharing, opening, leaving. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { bytesToBase64 } from '@genoffice/mobile-bridge/pdf-tools'
import type { ScanDraftDetail } from '@genoffice/mobile-bridge/scan'
import { MobileCommandError, createMobileClient } from '@genoffice/mobile-bridge/transport'
import { createPdfEditorKind } from '../src/renderer/editors/pdf/kind'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { resetHomePrefsForTest } from '../src/renderer/home/prefsStore'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import ScanFlowScreen from '../src/renderer/tools/scan/ScanFlow'
import { ScanEnvProvider } from '../src/renderer/tools/scan/scanEnv'
import { resetOpenScanDraftRegistryForTest } from '../src/renderer/tools/scan/draftLockRegistry'
import { SCAN_OUTPUT_PREFS_KEY } from '../src/renderer/tools/scan/scanOutputPrefs'

const picture = Uint8Array.from(readFileSync(join(__dirname, 'fixtures/scan-pdf/rgb.jpg')))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const roots: { root: Root; container: HTMLElement }[] = []

function draftOf(pages: number): ScanDraftDetail {
  const settings = { formatVersion: 1, part: 'whole', quad: null, fineRotation: 0, rotation90: 0 }
  return {
    id: 'draft-1',
    formatVersion: 1,
    name: '회의록',
    createdAt: 1,
    updatedAt: 1,
    hidden: false,
    hasDamagedPages: false,
    damagedPageIds: [],
    sources: Array.from({ length: pages }, (_, i) => ({
      id: `src-${i}`,
      file: `src-${i}.jpg`,
      sha256: `${i}`,
      origin: 'document-scanner',
      settings: { formatVersion: 1, kind: 'document', layout: 'single', split: null },
      diagnostics: { width: 120, height: 170 },
    })),
    pages: Array.from({ length: pages }, (_, i) => ({
      id: `pg-${i}`,
      sourceId: `src-${i}`,
      part: 'whole',
      settings: { ...settings, look: 'original' },
      flags: [],
      damaged: false,
      width: 120,
      height: 170,
    })),
  } as unknown as ScanDraftDetail
}

/** The native side: only what the disk path calls; big payloads would show in `sent`. */
function nativeSide(fail: Record<string, () => never> = {}) {
  const sent: { command: string; size: number; args: Record<string, unknown> }[] = []
  const live = new Set<string>()
  let output = new Uint8Array(0)
  const invoke = async (command: string, args: Record<string, unknown> = {}) => {
    sent.push({ command, size: JSON.stringify(args).length, args })
    fail[command]?.()
    switch (command) {
      case 'mobile_scan_draft_stage_pdf_page':
        live.add('sess')
        return {
          sessionId: 'sess',
          pageId: `pdf-${args.pageId}.jpg`,
          sizeBytes: picture.length,
          headBase64: bytesToBase64(picture.subarray(0, args.headBytes as number)),
        }
      case 'mobile_scan_assemble_pdf_output':
        output = new Uint8Array(args.sizeBytes as number).fill(7)
        return { pageId: 'out.pdf', sizeBytes: args.sizeBytes }
      case 'mobile_scan_draft_render_page':
        return { bytesBase64: bytesToBase64(picture), cacheKey: 'k', diagnostics: {} }
      case 'mobile_scan_read_output':
        return output.buffer
      case 'mobile_scan_save_page_copy':
        return { name: '회의록.pdf' }
      case 'mobile_scan_discard_session':
        live.delete(args.sessionId as string)
        return { ok: true }
      case 'mobile_scan_draft_recent_names':
        return { names: [] }
      case 'mobile_scan_draft_mark_exported':
        return draftOf(12)
      default:
        return { ok: true }
    }
  }
  const client = createMobileClient({ invoke, listen: async () => () => {} } as never)
  const commands = () => sent.map((c) => c.command)
  return { client, sent, live, commands, output: () => output }
}

async function flush(ms = 30) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)

async function click(id: string) {
  const el = byTestId(id)
  expect(el, id).not.toBeNull()
  act(() => el!.click())
  await flush()
}

async function build(native: ReturnType<typeof nativeSide>, pages = 12) {
  const toasts: string[] = []
  const openUntitledCopy = vi.fn(async (_copy: unknown) => true)
  const onClose = vi.fn()
  const host = {
    client: native.client,
    refreshHome: async () => {},
    showToast: (m: string | { message: string }) =>
      toasts.push(typeof m === 'string' ? m : m.message),
    openUntitledCopy,
  } as unknown as HomeHost
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  roots.push({ root, container })
  act(() =>
    root.render(
      <MobileLocaleProvider lang="ko">
        <ScanEnvProvider
          value={{
            initialPhase: 'output',
            initialDraft: draftOf(pages),
            thumbnailDraftPage: async () => ({ bytesBase64: '', width: 1, height: 1 }),
            recognizeDraftPage: async () => ({ lines: [], cached: false }) as never,
          }}
        >
          <ScanFlowScreen host={host} onClose={onClose} />
        </ScanEnvProvider>
      </MobileLocaleProvider>,
    ),
  )
  await flush()
  await click('scan-review-create')
  await vi.waitFor(async () => {
    await flush(10)
    expect(byTestId('scan-result-sheet') ?? byTestId('scan-review-error')).not.toBeNull()
  })
  return { toasts, openUntitledCopy, onClose, root }
}

beforeEach(() => {
  resetHomePrefsForTest()
  resetOpenScanDraftRegistryForTest()
  window.localStorage.setItem(
    SCAN_OUTPUT_PREFS_KEY,
    JSON.stringify({ format: 'pdf', paper: 'A4', quality: 'original', ocrEnabled: false }),
  )
})

afterEach(() => {
  for (const { root, container } of roots.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
})

it('saves and shares by name, without sending the PDF through the bridge', async () => {
  const native = nativeSide()
  await build(native)
  await click('scan-result-save')
  expect(native.commands()).toContain('mobile_scan_save_page_copy')
  expect(native.commands()).not.toContain('mobile_scan_save_copy')
  expect(native.commands()).not.toContain('mobile_scan_draft_render_page')
  const saved = native.sent.find((c) => c.command === 'mobile_scan_save_page_copy')!
  expect(saved.args).toMatchObject({ sessionId: 'sess', pageId: 'out.pdf' })
  expect(saved.args.suggestedName).toMatch(/\.pdf$/)
  expect(saved.size).toBeLessThan(200)
})

it('opens the PDF as bytes read from disk, then drops the session', async () => {
  const native = nativeSide()
  const { openUntitledCopy, onClose } = await build(native)
  await click('scan-result-open')
  const copy = openUntitledCopy.mock.calls[0]![0] as Record<string, unknown>
  expect(copy).not.toHaveProperty('bytesBase64')
  expect(copy.format).toBe('pdf')
  expect((copy.bytes as Uint8Array).length).toBe(native.output().length)
  expect(onClose).toHaveBeenCalled()
  expect(native.live.size).toBe(0)
})

it('leaves nothing on disk when the screen closes with a result', async () => {
  const native = nativeSide()
  const { root } = await build(native)
  expect(native.live.size).toBe(1)
  act(() => root.unmount())
  await flush()
  expect(native.live.size).toBe(0)
})

it('drops what it staged and says so when the storage is full', async () => {
  const native = nativeSide({
    mobile_scan_assemble_pdf_output: () => {
      throw new MobileCommandError({
        code: 'INTERNAL_ERROR',
        messageKey: 'mobile.scan.storageFull',
      } as never)
    },
  })
  await build(native)
  expect(byTestId('scan-review-error')!.textContent).toContain('저장 공간')
  expect(native.live.size).toBe(0)
  expect(native.commands()).not.toContain('mobile_scan_draft_render_page')
})

it('builds in memory and leaves a note when the parts do not fit together', async () => {
  const native = nativeSide({
    mobile_scan_assemble_pdf_output: () => {
      throw new MobileCommandError({
        code: 'INVALID_ARGUMENT',
        messageKey: 'mobile.scan.outputMismatch',
      } as never)
    },
  })
  await build(native, 3)
  expect(byTestId('scan-result-sheet')).not.toBeNull()
  expect(native.live.size).toBe(0)
  const note = native.sent.find((c) => c.command === 'mobile_scan_note_pdf_fallback')!
  expect(note.args).toEqual({ pages: 3, reason: 'INVALID_ARGUMENT mobile.scan.outputMismatch' })
  await click('scan-result-save')
  expect(native.commands()).toContain('mobile_scan_save_copy')
})

// It loads the whole PDF editor, which takes a while on a busy machine.
it('the PDF editor opens the bytes it is given', { timeout: 60_000 }, async () => {
  const { imagesToPdfBytes } = await import('@genoffice/pdf-ops')
  const bytes = await imagesToPdfBytes([picture], { paper: null, marginPt: 0 } as never)
  const readFileBytes = vi.fn()
  const client = {
    getAppPrefs: async () => ({ lang: 'ko' }),
    readFileBytes,
  }
  const opened = await createPdfEditorKind().open({
    session: { sessionId: 's', docKey: 'd', name: 'scan.pdf', format: 'pdf', writable: false },
    client,
    isUntitled: true,
    recoveryBytes: bytes,
  } as never)
  expect(readFileBytes).not.toHaveBeenCalled()
  expect(opened.encrypted).toBeFalsy()
  opened.discard?.()
})
