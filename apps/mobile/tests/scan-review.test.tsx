import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MobileCommandError, type MobileClient } from '@genoffice/mobile-bridge/transport'
import type {
  ScanBatchPageOp,
  ScanCapability,
  ScanDraftDetail,
  ScanDraftPage,
  ScanDraftSource,
  ScanDraftThumbnail,
  ScanLook,
  ScanPageFlag,
  ScanPageSettingsPatch,
  ScanQuad,
  ScanRotation90,
} from '@genoffice/mobile-bridge/scan'
import { PROGRESS_DELAY_MS } from '../src/renderer/ds'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { resetHomePrefsForTest } from '../src/renderer/home/prefsStore'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { ScanEnvProvider, type ScanEnv } from '../src/renderer/tools/scan'
import ScanFlowScreen from '../src/renderer/tools/scan/ScanFlow'
import { LONG_PRESS_MS } from '../src/renderer/tools/scan/usePageDrag'
import { canShowBookScanAction, ScanReviewStep } from '../src/renderer/tools/scan/ScanReviewStep'
import { clampQuadPoint, isStrictlyConvexQuad } from '../src/renderer/tools/scan/ScanCropOverlay'
import {
  resetOpenScanDraftRegistryForTest,
  ensureScanDraftSessionAdopted,
} from '../src/renderer/tools/scan/draftLockRegistry'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ANDROID_CAP: ScanCapability = {
  platform: 'android',
  scannerSupported: true,
  ocrSupported: true,
  koreanOcrSupported: true,
  usesMlKit: true,
  hasCamera: true,
}

const IOS16_CAP: ScanCapability = {
  platform: 'ios',
  scannerSupported: true,
  ocrSupported: true,
  koreanOcrSupported: true,
  usesMlKit: false,
  hasCamera: true,
}

const TINY_JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 8, 0x00, 0x10, 0x00, 0x0c, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11,
  0, 0xff, 0xd9,
])

function makePage(
  id: string,
  sourceId: string,
  overrides?: Partial<ScanDraftPage> & {
    look?: ScanLook
    rotation90?: ScanRotation90
    fineRotation?: number
    quad?: ScanQuad | null
    flags?: readonly ScanPageFlag[]
    damaged?: boolean
  },
): ScanDraftPage {
  return {
    id,
    sourceId,
    part: overrides?.part ?? 'whole',
    settings: {
      formatVersion: 1,
      part: overrides?.part ?? 'whole',
      quad: overrides?.quad ?? null,
      fineRotation: overrides?.fineRotation ?? 0,
      rotation90: overrides?.rotation90 ?? 0,
      look: overrides?.look ?? 'original',
    },
    flags: overrides?.flags ?? [],
    damaged: overrides?.damaged ?? false,
    width: overrides?.width ?? 1000,
    height: overrides?.height ?? 1400,
  }
}

function makeSource(id: string, kind: 'document' | 'book' = 'document'): ScanDraftSource {
  return {
    id,
    file: `${id}.jpg`,
    sha256: `sha-${id}`,
    origin: kind === 'book' ? 'book-camera' : 'document-scanner',
    settings: {
      formatVersion: 1,
      kind,
      layout: 'single',
      split: null,
      finger: false,
      order: 'left-first',
    },
    diagnostics: {
      dewarpFailed: false,
      splitFailed: false,
      fingerOverText: false,
      possibleDuplicate: false,
      width: 1000,
      height: 1400,
    },
  }
}

function makeDraft(
  id: string,
  pages: readonly ScanDraftPage[],
  sources?: readonly ScanDraftSource[],
  overrides?: Partial<ScanDraftDetail>,
): ScanDraftDetail {
  const srcList = sources ?? pages.map((p) => makeSource(p.sourceId))
  const damagedIds = pages.filter((p) => p.damaged).map((p) => p.id)
  return {
    id,
    formatVersion: 1,
    name: overrides?.name ?? '스캔 2026-12-22 10-00',
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    hidden: false,
    sources: srcList,
    pages,
    hasDamagedPages: overrides?.hasDamagedPages ?? damagedIds.length > 0,
    damagedPageIds: overrides?.damagedPageIds ?? damagedIds,
  }
}

/** Stateful in-memory draft store mock matching `draft_store.rs` semantics. */
function makeDraftEnv(initial: ScanDraftDetail) {
  let current: ScanDraftDetail = initial
  let openLock: { token: string; ownerId?: string } | null = null

  const openDraft = vi.fn(
    async (_h: HomeHost, draftId: string, opts?: { readonly ownerId?: string }) => {
      if (draftId !== current.id) {
        throw new MobileCommandError({
          code: 'INVALID_ARGUMENT',
          messageKey: 'mobile.scan.draftNotFound',
          detail: draftId,
        })
      }
      if (openLock && (!opts?.ownerId || openLock.ownerId !== opts.ownerId)) {
        throw new MobileCommandError({
          code: 'INVALID_ARGUMENT',
          messageKey: 'mobile.scan.draftAlreadyOpen',
          detail: draftId,
        })
      }
      openLock = { token: openLock?.token ?? 'tok-1', ownerId: opts?.ownerId }
      return { lockToken: openLock.token, draft: current, ingestedFromIncoming: 0 }
    },
  )

  const closeDraft = vi.fn(async (_h: HomeHost, _draftId: string) => {
    openLock = null
    return { ok: true }
  })

  const deleteDraft = vi.fn(async (_h: HomeHost, _draftId: string) => {
    openLock = null
    return { ok: true }
  })

  const renameDraft = vi.fn(async (_h: HomeHost, _draftId: string, name: string) => {
    current = { ...current, name }
    return current
  })

  const reorderPages = vi.fn(async (_h: HomeHost, _draftId: string, pageIds: readonly string[]) => {
    const byId = new Map(current.pages.map((p) => [p.id, p]))
    const nextPages = pageIds.map((id) => byId.get(id)!).filter(Boolean)
    current = { ...current, pages: nextPages }
    return current
  })

  const updatePageSettings = vi.fn(
    async (_h: HomeHost, _draftId: string, pageId: string, patch: ScanPageSettingsPatch) => {
      const pages = current.pages.map((p) => {
        if (p.id !== pageId) return p
        const src = current.sources.find((s) => s.id === p.sourceId)
        const defaultLook: ScanLook = src?.settings.kind === 'book' ? 'clear' : 'original'
        if (patch.reset) {
          return {
            ...p,
            settings: {
              ...p.settings,
              quad: null,
              fineRotation: 0,
              rotation90: 0 as ScanRotation90,
              look: defaultLook,
            },
          }
        }
        return {
          ...p,
          settings: {
            ...p.settings,
            ...(patch.quad !== undefined ? { quad: patch.quad } : {}),
            ...(patch.fineRotation !== undefined ? { fineRotation: patch.fineRotation } : {}),
            ...(patch.rotation90 !== undefined ? { rotation90: patch.rotation90 } : {}),
            ...(patch.look !== undefined ? { look: patch.look } : {}),
          },
        }
      })
      current = { ...current, pages }
      return current
    },
  )

  const batchUpdatePages = vi.fn(
    async (_h: HomeHost, _draftId: string, pageIds: readonly string[], op: ScanBatchPageOp) => {
      const target = new Set(pageIds)
      const pages = current.pages.map((p) => {
        if (!target.has(p.id)) return p
        if (op.kind === 'rotateCw90') {
          return {
            ...p,
            settings: {
              ...p.settings,
              rotation90: ((p.settings.rotation90 + 90) % 360) as ScanRotation90,
            },
          }
        }
        if (op.kind === 'rotateCcw90') {
          return {
            ...p,
            settings: {
              ...p.settings,
              rotation90: ((p.settings.rotation90 + 270) % 360) as ScanRotation90,
            },
          }
        }
        return { ...p, settings: { ...p.settings, look: op.look } }
      })
      current = { ...current, pages }
      return current
    },
  )

  const deletePages = vi.fn(async (_h: HomeHost, _draftId: string, pageIds: readonly string[]) => {
    const remove = new Set(pageIds)
    const pages = current.pages.filter((p) => !remove.has(p.id))
    const damagedIds = pages.filter((p) => p.damaged).map((p) => p.id)
    current = {
      ...current,
      pages,
      hasDamagedPages: damagedIds.length > 0,
      damagedPageIds: damagedIds,
    }
    return current
  })

  const thumbnailDraftPage = vi.fn(
    async (_h: HomeHost, _draftId: string, pageId: string): Promise<ScanDraftThumbnail> => ({
      bytesBase64: btoa(`thumb-${pageId}`),
      width: 200,
      height: 280,
    }),
  )

  const renderDraftPage = vi.fn(async () => ({
    bytes: TINY_JPEG,
    cacheKey: 'ck-1',
    diagnostics: {
      dewarpFailed: false,
      splitFailed: false,
      fingerOverText: false,
      possibleDuplicate: false,
      passthrough: true,
      width: 1000,
      height: 1400,
    },
  }))

  const readDraftSource = vi.fn(async () => ({
    bytes: TINY_JPEG,
    mime: 'image/jpeg',
    width: 1000,
    height: 1400,
  }))

  return {
    getCurrent: () => current,
    env: {
      openDraft,
      closeDraft,
      deleteDraft,
      renameDraft,
      reorderPages,
      updatePageSettings,
      batchUpdatePages,
      deletePages,
      thumbnailDraftPage,
      renderDraftPage,
      readDraftSource,
    } satisfies Partial<ScanEnv>,
    spies: {
      openDraft,
      closeDraft,
      deleteDraft,
      renameDraft,
      reorderPages,
      updatePageSettings,
      batchUpdatePages,
      deletePages,
      thumbnailDraftPage,
      renderDraftPage,
      readDraftSource,
    },
  }
}

function makeFakeHost() {
  const toasts: string[] = []
  const client = {
    transport: { invoke: vi.fn(async () => ({ ok: true })), listen: async () => () => {} },
    getAppPrefs: vi.fn(async () => ({
      lang: 'ko',
      theme: 'light',
      hwpDefaultFormat: 'hwpx',
      aiEnabled: false,
      tipsSeen: [],
    })),
    setAppPrefs: vi.fn(async (p: Record<string, unknown>) => p),
  } as unknown as MobileClient

  const host = {
    client,
    openSession: vi.fn(async () => {}),
    createNew: vi.fn(async () => {}),
    openSettings: vi.fn(),
    refreshHome: vi.fn(async () => {}),
    showToast: vi.fn((msg: string | { message: string }) => {
      toasts.push(typeof msg === 'string' ? msg : msg.message)
    }),
    openUntitledCopy: vi.fn(async () => true),
  } as unknown as HomeHost

  return { host, toasts }
}

const roots: Array<{ root: Root; container: HTMLElement }> = []

function mountFlow(host: HomeHost, env: ScanEnv, initialDraftId?: string, onClose = vi.fn()) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push({ root, container })
  act(() => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <ScanEnvProvider value={env}>
          <ScanFlowScreen host={host} onClose={onClose} initialDraftId={initialDraftId} />
        </ScanEnvProvider>
      </MobileLocaleProvider>,
    )
  })
  return { container, onClose }
}

async function flush(ms = 15) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)

function clickEl(el: HTMLElement | null) {
  expect(el).not.toBeNull()
  act(() => {
    el!.click()
  })
}

/** Presses the action of a confirm dialog. */
function confirmDialog(id: string) {
  clickEl(byTestId(id)?.querySelector<HTMLElement>('button:last-child') ?? null)
}

const setWidth = (value: number) =>
  Object.defineProperty(window, 'innerWidth', { value, configurable: true })

const pointer = (type: string, x: number, y: number, pointerType = 'touch') =>
  new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType, clientX: x, clientY: y })

/** Three pages side by side, 96 wide with a gap of 12. */
function layOutThree() {
  ;[0, 1, 2].forEach((i) => {
    vi.spyOn(byTestId(`scan-thumb-item-${i}`)!, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(i * 108, 0, 96, 140),
    )
  })
}

beforeEach(() => {
  setWidth(390)
  resetHomePrefsForTest()
  resetOpenScanDraftRegistryForTest()
})

afterEach(() => {
  for (const { root, container } of roots.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
})

describe('scan review screen: draft persistence, discard, and edge cases', () => {
  it('keeps draft on close without discard confirmation, and deletes draft only via [Discard draft] confirm', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-keep', [makePage('p1', 's1'), makePage('p2', 's2')])
    const mock = makeDraftEnv(draft)
    const onClose = vi.fn()

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-keep',
      onClose,
    )
    await flush()

    expect(byTestId('scan-review-step')).not.toBeNull()

    // Pressing Back closes immediately without discard confirmation and keeps draft (only closes lock).
    clickEl(byTestId('scan-back-btn'))
    await flush()
    expect(byTestId('scan-discard-confirm')).toBeNull()
    expect(byTestId('scan-discard-draft-confirm')).toBeNull()
    expect(mock.spies.closeDraft).toHaveBeenCalledWith(
      host,
      'd-keep',
      expect.objectContaining({ lockToken: 'tok-1', sessionNonce: expect.any(String) }),
    )
    expect(mock.spies.deleteDraft).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)

    // Unmount first instance (as ToolsTab does when onClose fires) before reopening.
    const firstMounted = roots.pop()!
    act(() => firstMounted.root.unmount())
    firstMounted.container.remove()

    // Reopen and explicitly click [Discard draft] -> asks confirm -> deletes draft.
    const onClose2 = vi.fn()
    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-keep',
      onClose2,
    )
    await flush()

    clickEl(byTestId('scan-bundle-menu'))
    clickEl(byTestId('scan-discard-draft'))
    await flush()
    expect(byTestId('scan-discard-draft-confirm')).not.toBeNull()
    expect(mock.spies.deleteDraft).not.toHaveBeenCalled()

    const confirmBtn = byTestId('scan-discard-draft-confirm')?.querySelectorAll('button')[1] ?? null
    clickEl(confirmBtn)
    await flush()

    expect(mock.spies.deleteDraft).toHaveBeenCalledWith(host, 'd-keep')
    expect(onClose2).toHaveBeenCalledTimes(1)
  })

  it('moves the selected pages earlier and later, gathering pages that stand apart', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft(
      'd-move',
      ['p1', 'p2', 'p3', 'p4'].map((id) => makePage(id, `s-${id}`)),
    )
    const mock = makeDraftEnv(draft)
    mountFlow(host, { ...mock.env, checkCapability: async () => IOS16_CAP }, 'd-move')
    await flush()

    clickEl(byTestId('scan-multiselect-toggle'))
    expect(byTestId('scan-page-move-prev')).toHaveProperty('disabled', true)
    clickEl(byTestId('scan-thumb-1'))
    clickEl(byTestId('scan-thumb-3'))
    clickEl(byTestId('scan-page-move-prev'))
    await flush()
    expect(mock.spies.reorderPages).toHaveBeenLastCalledWith(host, 'd-move', [
      'p2',
      'p4',
      'p1',
      'p3',
    ])
    expect(byTestId('scan-moved-status')?.textContent).toBe('1쪽으로 옮겼어요')
    // they are the first two now
    expect(byTestId('scan-page-move-prev')).toHaveProperty('disabled', true)

    clickEl(byTestId('scan-page-move-next'))
    await flush()
    expect(mock.spies.reorderPages).toHaveBeenLastCalledWith(host, 'd-move', [
      'p1',
      'p2',
      'p4',
      'p3',
    ])
  })

  it('supports multi-select batch rotate, batch look, and batch delete', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-multi', [
      makePage('p1', 's1'),
      makePage('p2', 's2'),
      makePage('p3', 's3'),
    ])
    const mock = makeDraftEnv(draft)

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-multi',
    )
    await flush()

    clickEl(byTestId('scan-multiselect-toggle'))
    await flush()
    expect(byTestId('scan-batch-toolbar')).not.toBeNull()

    // Select pages 0 and 2
    clickEl(byTestId('scan-thumb-0'))
    clickEl(byTestId('scan-thumb-2'))
    await flush()
    expect(byTestId('scan-thumb-0')?.getAttribute('aria-pressed')).toBe('true')
    expect(byTestId('scan-thumb-1')?.getAttribute('aria-pressed')).toBe('false')
    expect(byTestId('scan-thumb-2')?.getAttribute('aria-pressed')).toBe('true')

    // Batch rotate 90 CW
    clickEl(byTestId('scan-batch-rotate'))
    await flush()
    expect(mock.spies.batchUpdatePages).toHaveBeenCalledWith(host, 'd-multi', ['p1', 'p3'], {
      kind: 'rotateCw90',
    })

    // Batch set look -> gray
    clickEl(byTestId('scan-batch-look'))
    await flush()
    clickEl(byTestId('scan-batch-look-gray'))
    await flush()
    expect(mock.spies.batchUpdatePages).toHaveBeenLastCalledWith(host, 'd-multi', ['p1', 'p3'], {
      kind: 'setLook',
      look: 'gray',
    })

    // Batch delete asks first, then only p2 remains and there is nothing to select from
    clickEl(byTestId('scan-batch-delete'))
    await flush()
    expect(byTestId('scan-delete-pages-confirm')?.textContent).toContain('고른 2쪽')
    expect(mock.spies.deletePages).not.toHaveBeenCalled()
    confirmDialog('scan-delete-pages-confirm')
    await flush()
    expect(mock.spies.deletePages).toHaveBeenCalledWith(host, 'd-multi', ['p1', 'p3'])
    expect(mock.getCurrent().pages.map((p) => p.id)).toEqual(['p2'])
    expect(byTestId('scan-batch-toolbar')).toBeNull()
    expect(byTestId('scan-multiselect-toggle')).toBeNull()
  })

  it('ends selecting with the close button and keeps the bundle open', async () => {
    const { host } = makeFakeHost()
    const mock = makeDraftEnv(makeDraft('d-sel', [makePage('p1', 's1'), makePage('p2', 's2')]))
    const { onClose } = mountFlow(
      host,
      { ...mock.env, checkCapability: async () => IOS16_CAP },
      'd-sel',
    )
    await flush()
    clickEl(byTestId('scan-multiselect-toggle'))
    clickEl(byTestId('scan-batch-select-all'))
    expect(byTestId('scan-thumb-1')?.getAttribute('aria-pressed')).toBe('true')
    clickEl(byTestId('scan-select-close'))
    expect(byTestId('scan-thumb-1')?.hasAttribute('aria-pressed')).toBe(false)
    expect(byTestId('scan-review-actions')).not.toBeNull()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('opens page editor for fine rotation, 90° rotation, 4 looks + apply to all, crop with loupe, and reset', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-edit', [makePage('p1', 's1'), makePage('p2', 's2')])
    const mock = makeDraftEnv(draft)

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-edit',
    )
    await flush()

    // Tap thumbnail 0 -> opens large page editor
    clickEl(byTestId('scan-thumb-0'))
    await flush()
    expect(byTestId('scan-page-editor')).not.toBeNull()

    // Rotate 90°
    clickEl(byTestId('scan-editor-tab-rotate'))
    await flush()
    clickEl(byTestId('scan-editor-rotate-90'))
    await flush()
    expect(mock.spies.updatePageSettings).toHaveBeenCalledWith(host, 'd-edit', 'p1', {
      rotation90: 90,
    })

    // Fine rotation +0.5° via Stepper
    clickEl(byTestId('scan-editor-fine-inc'))
    await flush()
    expect(mock.spies.updatePageSettings).toHaveBeenCalledWith(host, 'd-edit', 'p1', {
      fineRotation: 0.5,
    })

    // The settings took the place of the tools until [Done]
    expect(byTestId('scan-editor-tools')).toBeNull()
    clickEl(byTestId('scan-editor-done'))

    // Look selection: switch to 'bw' and apply to all pages
    clickEl(byTestId('scan-editor-tab-look'))
    await flush()
    clickEl(byTestId('scan-look-bw'))
    await flush()
    expect(mock.spies.updatePageSettings).toHaveBeenCalledWith(host, 'd-edit', 'p1', {
      look: 'bw',
    })

    clickEl(byTestId('scan-editor-apply-look-all'))
    await flush()
    expect(mock.spies.batchUpdatePages).toHaveBeenCalledWith(host, 'd-edit', ['p1', 'p2'], {
      kind: 'setLook',
      look: 'bw',
    })

    clickEl(byTestId('scan-editor-done'))
    // Re-crop mode: loads original source, drags corner showing loupe, applies quad
    clickEl(byTestId('scan-editor-tab-crop'))
    await flush()
    expect(mock.spies.readDraftSource).toHaveBeenCalledWith(host, 'd-edit', 's1')
    const tlHandle = byTestId('scan-crop-handle-topLeft')
    expect(tlHandle).not.toBeNull()

    // Keyboard nudge updates topLeft corner; pointer down shows loupe
    act(() => {
      tlHandle!.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }),
      )
    })
    await flush()
    expect(byTestId('scan-crop-loupe')).not.toBeNull()
    act(() => {
      tlHandle!.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
      tlHandle!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }),
      )
    })
    await flush()

    clickEl(byTestId('scan-crop-apply'))
    await flush()
    expect(mock.spies.updatePageSettings).toHaveBeenCalledWith(
      host,
      'd-edit',
      'p1',
      expect.objectContaining({
        quad: expect.objectContaining({
          topLeft: expect.objectContaining({ x: 0.05, y: 0 }),
        }),
      }),
    )

    // Back in the crop view the whole picture is one press away
    clickEl(byTestId('scan-editor-tab-crop'))
    await flush()
    clickEl(byTestId('scan-crop-whole'))
    clickEl(byTestId('scan-crop-apply'))
    await flush()
    expect(mock.getCurrent().pages[0]!.settings.quad).toEqual({
      topLeft: { x: 0, y: 0 },
      topRight: { x: 1, y: 0 },
      bottomRight: { x: 1, y: 1 },
      bottomLeft: { x: 0, y: 1 },
    })

    // Reset restores defaults
    clickEl(byTestId('scan-editor-reset'))
    await flush()
    expect(mock.spies.updatePageSettings).toHaveBeenLastCalledWith(host, 'd-edit', 'p1', {
      reset: true,
    })
    expect(mock.getCurrent().pages[0]!.settings.look).toBe('original')
    expect(mock.getCurrent().pages[0]!.settings.rotation90).toBe(0)
    expect(mock.getCurrent().pages[0]!.settings.fineRotation).toBe(0)
    expect(mock.getCurrent().pages[0]!.settings.quad).toBeNull()
  })

  it('fades the old picture and shows progress only while a slow page is drawn again', async () => {
    const { host } = makeFakeHost()
    const mock = makeDraftEnv(makeDraft('d-wait', [makePage('p1', 's1'), makePage('p2', 's2')]))
    let finish: (() => void) | null = null
    let slow = false
    const renderDraftPage: ScanEnv['renderDraftPage'] = async () => {
      if (slow) await new Promise<void>((resolve) => (finish = resolve))
      return mock.env.renderDraftPage()
    }
    mountFlow(
      host,
      { ...mock.env, renderDraftPage, checkCapability: async () => IOS16_CAP },
      'd-wait',
    )
    await flush()
    clickEl(byTestId('scan-thumb-0'))
    await flush()
    const waitMs = (ms: number) =>
      act(async () => void (await new Promise((resolve) => setTimeout(resolve, ms))))

    slow = true
    clickEl(byTestId('scan-editor-tab-rotate'))
    clickEl(byTestId('scan-editor-rotate-90'))
    await flush()
    expect(finish).not.toBeNull()
    expect(byTestId('scan-picture-wait')).toBeNull() // a short wait shows nothing
    await waitMs(PROGRESS_DELAY_MS + 50)
    expect(byTestId('scan-picture-wait')?.dataset.stale).toBe('true')
    expect(byTestId('scan-editor-preview-img')).not.toBeNull()

    finish!()
    await waitMs(20)
    expect(byTestId('scan-picture-wait')).toBeNull()
  })

  it('saves the fine rotation once, when the slider is let go', async () => {
    const { host } = makeFakeHost()
    const mock = makeDraftEnv(makeDraft('d-slide', [makePage('p1', 's1'), makePage('p2', 's2')]))
    mountFlow(host, { ...mock.env, checkCapability: async () => IOS16_CAP }, 'd-slide')
    await flush()
    clickEl(byTestId('scan-thumb-0'))
    clickEl(byTestId('scan-editor-tab-rotate'))
    await flush()

    const slider = byTestId('scan-editor-fine-slider') as HTMLInputElement
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    for (const value of ['1', '2', '3.5']) {
      act(() => {
        set.call(slider, value)
        slider.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    // the page follows the finger, nothing is saved yet
    expect(byTestId('scan-editor-preview-img')?.style.transform).toBe('rotate(3.5deg)')
    expect(mock.spies.updatePageSettings).not.toHaveBeenCalled()

    act(() => void slider.dispatchEvent(new Event('change', { bubbles: true })))
    await flush()
    expect(mock.spies.updatePageSettings).toHaveBeenCalledTimes(1)
    expect(mock.spies.updatePageSettings).toHaveBeenCalledWith(host, 'd-slide', 'p1', {
      fineRotation: 3.5,
    })
  })

  it('keeps the tools beside the settings of one of them on a wide window', async () => {
    setWidth(1280)
    const { host } = makeFakeHost()
    const mock = makeDraftEnv(makeDraft('d-wide', [makePage('p1', 's1'), makePage('p2', 's2')]))
    mountFlow(host, { ...mock.env, checkCapability: async () => IOS16_CAP }, 'd-wide')
    await flush()
    clickEl(byTestId('scan-thumb-0'))
    clickEl(byTestId('scan-editor-tab-look'))
    expect(byTestId('scan-editor-tab-look')?.getAttribute('aria-pressed')).toBe('true')
    clickEl(byTestId('scan-editor-tab-rotate'))
    expect(byTestId('scan-editor-look-controls')).toBeNull()
    expect(byTestId('scan-editor-rotate-controls')).not.toBeNull()
  })

  it('goes from page to page with the tool open, past a damaged page', async () => {
    const { host } = makeFakeHost()
    const mock = makeDraftEnv(
      makeDraft('d-pager', [
        makePage('p1', 's1'),
        makePage('p2', 's2', { damaged: true }),
        makePage('p3', 's3', { look: 'gray' }),
      ]),
    )
    mountFlow(host, { ...mock.env, checkCapability: async () => IOS16_CAP }, 'd-pager')
    await flush()
    clickEl(byTestId('scan-thumb-0'))
    clickEl(byTestId('scan-editor-tab-look'))
    expect(byTestId('scan-editor-prev')).toHaveProperty('disabled', true)

    clickEl(byTestId('scan-editor-next'))
    await flush()
    expect(byTestId('scan-editor-position')?.textContent).toBe('3 / 3')
    expect(byTestId('scan-look-gray')?.getAttribute('aria-checked')).toBe('true')
    expect(byTestId('scan-editor-next')).toHaveProperty('disabled', true)
    clickEl(byTestId('scan-editor-prev'))
    expect(byTestId('scan-editor-position')?.textContent).toBe('1 / 3')
  })

  it('says that an original cannot be read instead of loading forever', async () => {
    const { host } = makeFakeHost()
    const mock = makeDraftEnv(makeDraft('d-lost', [makePage('p1', 's1'), makePage('p2', 's2')]))
    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
        readDraftSource: async () => Promise.reject(new Error('gone')),
      },
      'd-lost',
    )
    await flush()
    clickEl(byTestId('scan-thumb-0'))
    clickEl(byTestId('scan-editor-tab-crop'))
    await flush()
    expect(byTestId('scan-source-failed')?.textContent).toContain('원본 사진을 읽지 못했어요')
    clickEl(byTestId('scan-source-failed-close'))
    expect(byTestId('scan-editor-tools')).not.toBeNull()
  })

  it('renders page flag badges from synthetic diagnostics and explains them on tap', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-flags', [
      makePage('p1', 's1', { flags: ['dewarpFailed', 'possibleDuplicate'] }),
      makePage('p2', 's2', { flags: [] }),
    ])
    const mock = makeDraftEnv(draft)

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-flags',
    )
    await flush()

    expect(byTestId('scan-page-flag-0')).not.toBeNull()
    expect(byTestId('scan-page-flag-1')).toBeNull()
    expect(byTestId('scan-page-flag-0')?.textContent).toBe('펴지 못함 +1')
    expect(byTestId('scan-page-sheet')).toBeNull()

    // One notice counts them, and its button leads to the first one.
    expect(byTestId('scan-flag-summary')?.textContent).toContain('확인할 쪽이 1쪽')
    clickEl(byTestId('scan-flag-show-first'))
    expect(document.activeElement).toBe(byTestId('scan-page-flag-0'))

    clickEl(byTestId('scan-page-flag-0'))
    await flush()
    const explanation = byTestId('scan-page-sheet')
    expect(explanation).not.toBeNull()
    expect(explanation?.textContent).toContain('펴지 못')
    expect(explanation?.textContent).toContain('앞 쪽과 같을 수')
    // Tapping badge does NOT open page editor; its button does.
    expect(byTestId('scan-page-editor')).toBeNull()
    clickEl(byTestId('scan-page-sheet-edit'))
    expect(byTestId('scan-page-editor')).not.toBeNull()
  })

  it('shows damaged page notice, marks damaged pages, and allows deleting damaged pages', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-damaged', [
      makePage('p1', 's1'),
      makePage('p2', 's2', { damaged: true }),
    ])
    const mock = makeDraftEnv(draft)

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-damaged',
    )
    await flush()

    expect(byTestId('scan-damaged-pages-notice')?.textContent).toContain('일부 쪽을 읽지 못했어요')
    expect(byTestId('scan-thumb-1')?.getAttribute('data-damaged')).toBe('true')

    // Tapping a damaged page opens no editor but its sheet, and Delete there removes it.
    clickEl(byTestId('scan-thumb-1'))
    await flush()
    expect(byTestId('scan-page-editor')).toBeNull()

    clickEl(byTestId('scan-page-sheet-delete'))
    await flush()
    expect(byTestId('scan-delete-pages-confirm')?.textContent).toContain('2쪽을 지울까요?')
    confirmDialog('scan-delete-pages-confirm')
    await flush()
    expect(mock.spies.deletePages).toHaveBeenCalledWith(host, 'd-damaged', ['p2'])
    expect(byTestId('scan-damaged-pages-notice')).toBeNull()
  })

  it('shows unsupported format version alert without opening the draft', async () => {
    const { host } = makeFakeHost()

    mountFlow(
      host,
      {
        checkCapability: async () => IOS16_CAP,
        openDraft: async () => {
          throw new MobileCommandError({
            code: 'INVALID_ARGUMENT',
            messageKey: 'mobile.scan.draftUnsupportedVersion',
            detail: 'formatVersion 99',
          })
        },
      },
      'd-future',
    )
    await flush()

    expect(byTestId('scan-review-step')).toBeNull()
    const errView = byTestId('scan-draft-error-view')
    expect(errView).not.toBeNull()
    expect(errView?.getAttribute('data-error-kind')).toBe('unsupportedVersion')
  })

  it('focuses existing open draft and closes duplicate instance when opening an already-open draft', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-shared', [makePage('p1', 's1')])
    const mock = makeDraftEnv(draft)
    const onCloseFirst = vi.fn()
    const onCloseSecond = vi.fn()
    const onFocusExistingDraft = vi.fn()

    // First instance opens d-shared and navigates into page editor.
    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-shared',
      onCloseFirst,
    )
    await flush()
    expect(byTestId('scan-review-step')).not.toBeNull()

    // Second instance attempts to open the same draft -> receives draftAlreadyOpen -> focuses existing and closes duplicate.
    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
        onFocusExistingDraft,
      },
      'd-shared',
      onCloseSecond,
    )
    await flush()

    expect(onFocusExistingDraft).toHaveBeenCalledWith('d-shared')
    expect(onCloseSecond).toHaveBeenCalledTimes(1)
    expect(onCloseFirst).not.toHaveBeenCalled()
  })

  it('controls [Continue scanning - Book] visibility from a single gate', () => {
    expect(canShowBookScanAction(ANDROID_CAP, undefined)).toBe(false)
    expect(canShowBookScanAction(ANDROID_CAP, () => {})).toBe(true)
    expect(canShowBookScanAction({ ...ANDROID_CAP, hasCamera: false }, () => {})).toBe(false)
    expect(canShowBookScanAction(IOS16_CAP, () => {})).toBe(false)
    expect(canShowBookScanAction(null, () => {})).toBe(false)

    const draft = makeDraft('d-book-slot', [makePage('p1', 's1')])
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    roots.push({ root, container })

    // Without onScanBook its row stays out of [Add pages] even on Android with a camera.
    act(() => {
      root.render(
        <MobileLocaleProvider lang="ko">
          <ScanReviewStep
            draft={draft}
            thumbnails={{}}
            capability={ANDROID_CAP}
            selectedIndex={0}
            canScanMore={true}
            onOpenPageEditor={vi.fn()}
            onReorderPages={vi.fn()}
            onRotatePage={vi.fn()}
            onDeletePages={vi.fn()}
            onBatchRotatePages={vi.fn()}
            onBatchSetLook={vi.fn()}
            onScanMore={vi.fn()}
            onImportPhotos={vi.fn()}
            onDiscardDraft={vi.fn()}
            onBack={vi.fn()}
            onNext={vi.fn()}
          />
        </MobileLocaleProvider>,
      )
    })
    clickEl(byTestId('scan-add-pages'))
    expect(byTestId('scan-add-more')).not.toBeNull()
    expect(byTestId('scan-add-book')).toBeNull()
  })

  it('clamps crop quad corners safely within [0, 1] and rejects degenerate zero-area quads', () => {
    const full: ScanQuad = {
      topLeft: { x: 0, y: 0 },
      topRight: { x: 1, y: 0 },
      bottomRight: { x: 1, y: 1 },
      bottomLeft: { x: 0, y: 1 },
    }
    const clamped = clampQuadPoint(full, 'topLeft', -0.2, 0.25)
    expect(clamped.topLeft).toEqual({ x: 0, y: 0.25 })

    // Trying to move topLeft all the way onto bottomRight collapses area -> stays valid/non-degenerate
    const safe = clampQuadPoint(full, 'topLeft', 1, 1)
    expect(safe.topLeft.x).toBeLessThan(1)
  })

  it('returns to scan home with a toast and clears the lock when deleting the last page(s) deletes the draft', async () => {
    const { host, toasts } = makeFakeHost()
    const draft = makeDraft('d-last', [makePage('p1', 's1')])
    const mock = makeDraftEnv(draft)
    mock.spies.deletePages.mockImplementationOnce(async () => ({
      ...draft,
      sources: [],
      pages: [],
      hasDamagedPages: false,
      damagedPageIds: [],
      draftDeleted: true,
    }))
    const listDrafts = vi.fn(async () => [])

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
        listDrafts,
      },
      'd-last',
    )
    await flush()

    expect(byTestId('scan-review-step')).not.toBeNull()
    clickEl(byTestId('scan-page-delete'))
    await flush()
    expect(byTestId('scan-delete-pages-confirm')?.textContent).toContain('묶음도 지워져요')
    confirmDialog('scan-delete-pages-confirm')
    await flush()

    expect(mock.spies.deletePages).toHaveBeenCalledWith(host, 'd-last', ['p1'])
    expect(byTestId('scan-review-step')).toBeNull()
    expect(byTestId('scan-home-step')).not.toBeNull()
    expect(toasts.some((m) => m.includes('지웠'))).toBe(true)
    expect(mock.spies.closeDraft).not.toHaveBeenCalled()
    expect(listDrafts).toHaveBeenCalled()
  })

  it('adopts a renderer session nonce once, forwards it to open/close, and only shows already-open toast when open in this renderer', async () => {
    const { host, toasts } = makeFakeHost()
    const draft = makeDraft('d-sess', [makePage('p1', 's1')])
    const mock = makeDraftEnv(draft)
    const adoptSession = vi.fn(async () => ({ releasedCount: 0 }))

    const { onClose } = mountFlow(
      host,
      {
        ...mock.env,
        adoptSession,
        checkCapability: async () => IOS16_CAP,
      } as ScanEnv,
      'd-sess',
    )
    await flush()

    expect(adoptSession).toHaveBeenCalledTimes(1)
    const sessionNonce = (adoptSession.mock.calls[0] as unknown as [HomeHost, string])[1]
    expect(typeof sessionNonce).toBe('string')
    expect(sessionNonce.length).toBeGreaterThan(0)
    expect(mock.spies.openDraft).toHaveBeenCalledWith(
      host,
      'd-sess',
      expect.objectContaining({ sessionNonce }),
    )

    // Closing forwards matching lockToken + sessionNonce
    clickEl(byTestId('scan-back-btn'))
    await flush()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(mock.spies.closeDraft).toHaveBeenCalledWith(host, 'd-sess', {
      lockToken: 'tok-1',
      sessionNonce,
    })

    // Second ScanFlow in the same renderer does NOT re-call adoptSession, and if draftAlreadyOpen
    // arrives for a draft not mounted in this renderer, does NOT show the "switched to open bundle" toast.
    const first = roots.pop()!
    act(() => first.root.unmount())
    first.container.remove()

    mountFlow(
      host,
      {
        adoptSession,
        checkCapability: async () => IOS16_CAP,
        openDraft: async () => {
          throw new MobileCommandError({
            code: 'INVALID_ARGUMENT',
            messageKey: 'mobile.scan.draftAlreadyOpen',
            detail: 'd-foreign',
          })
        },
      } as ScanEnv,
      'd-foreign',
    )
    await flush()

    expect(adoptSession).toHaveBeenCalledTimes(1)
    expect(toasts.some((m) => m.includes('이미 열려 있는 묶음으로 이동'))).toBe(false)
  })

  it('fetches each page thumbnail only once even when returned flags update the draft mid-loop', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-thumb-once', [makePage('p1', 's1'), makePage('p2', 's2')])
    const mock = makeDraftEnv(draft)
    const p2Resolvers: Array<() => void> = []
    mock.spies.thumbnailDraftPage.mockImplementation(
      (_h: HomeHost, _did: string, pageId: string) => {
        if (pageId === 'p1') {
          return Promise.resolve({
            bytesBase64: btoa('thumb-p1'),
            width: 200,
            height: 280,
            flags: ['dewarpFailed'] as const,
          })
        }
        return new Promise((resolve) => {
          p2Resolvers.push(() =>
            resolve({
              bytesBase64: btoa('thumb-p2'),
              width: 200,
              height: 280,
              flags: [] as const,
            }),
          )
        })
      },
    )

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-thumb-once',
    )
    await flush(50)

    // Resolve any pending p2 request(s)
    for (const r of p2Resolvers) {
      act(() => r())
    }
    await flush(50)

    expect(mock.spies.thumbnailDraftPage).toHaveBeenCalledTimes(2)
    expect(mock.spies.thumbnailDraftPage.mock.calls.map((c) => c[2])).toEqual(['p1', 'p2'])
  })

  it('reorders thumbnails via touch/pointer events without opening the page editor', async () => {
    const { host } = makeFakeHost()
    const draft = makeDraft('d-ptr-drag', [
      makePage('p1', 's1'),
      makePage('p2', 's2'),
      makePage('p3', 's3'),
    ])
    const mock = makeDraftEnv(draft)

    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
      },
      'd-ptr-drag',
    )
    await flush()

    layOutThree()
    const grip = byTestId('scan-thumb-drag-handle-0')!
    act(() => {
      grip.dispatchEvent(pointer('pointerdown', 48, 70))
      grip.dispatchEvent(pointer('pointermove', 290, 70))
    })
    expect(byTestId('scan-thumb-item-0')?.style.transform).toBe('translate(242px, 0px)')
    expect(byTestId('scan-thumb-item-2')?.dataset.drop).toBe('after')
    act(() => void grip.dispatchEvent(pointer('pointerup', 290, 70)))
    await flush()

    expect(mock.spies.reorderPages).toHaveBeenCalledWith(host, 'd-ptr-drag', ['p2', 'p3', 'p1'])
    expect(byTestId('scan-page-editor')).toBeNull()
  })

  it('takes a picture along only after a long press; a finger that moves at once scrolls', async () => {
    const { host } = makeFakeHost()
    const mock = makeDraftEnv(
      makeDraft(
        'd-press',
        ['p1', 'p2', 'p3'].map((id) => makePage(id, `s-${id}`)),
      ),
    )
    mountFlow(host, { ...mock.env, checkCapability: async () => IOS16_CAP }, 'd-press')
    await flush()
    layOutThree()
    const picture = byTestId('scan-thumb-0')!

    act(() => {
      picture.dispatchEvent(pointer('pointerdown', 48, 70))
      picture.dispatchEvent(pointer('pointermove', 48, 40))
    })
    await flush(LONG_PRESS_MS + 40)
    act(() => {
      picture.dispatchEvent(pointer('pointermove', 290, 40))
      picture.dispatchEvent(pointer('pointerup', 290, 40))
    })
    expect(mock.spies.reorderPages).not.toHaveBeenCalled()

    act(() => void picture.dispatchEvent(pointer('pointerdown', 48, 70)))
    await flush(LONG_PRESS_MS + 40)
    act(() => {
      // to the left half of the third page: before it
      picture.dispatchEvent(pointer('pointermove', 230, 70))
      picture.dispatchEvent(pointer('pointerup', 230, 70))
      picture.click()
    })
    await flush()
    expect(mock.spies.reorderPages).toHaveBeenCalledWith(host, 'd-press', ['p2', 'p1', 'p3'])
    // the click that ends the drag opens nothing
    expect(byTestId('scan-page-editor')).toBeNull()
  })

  it('tells that pages were lost to a failed photo but keeps the ones before it', async () => {
    const { host, toasts } = makeFakeHost()
    const one = makeDraft('d-photos', [makePage('p1', 's1')])
    const two = makeDraft('d-photos', [makePage('p1', 's1'), makePage('p2', 's2')])
    const mock = makeDraftEnv(one)
    let calls = 0
    mountFlow(
      host,
      {
        ...mock.env,
        checkCapability: async () => IOS16_CAP,
        pickPhotos: async () => [1, 2].map(() => new File([TINY_JPEG], 'a.jpg')),
        addPhotoToDraft: async () => {
          calls += 1
          if (calls === 2) throw new Error('no space')
          return { draft: two, addedSourceIds: ['s2'], addedPageIds: ['p2'] }
        },
      },
      'd-photos',
    )
    await flush()
    clickEl(byTestId('scan-add-pages'))
    clickEl(byTestId('scan-add-photos'))
    await flush(60)
    expect(toasts).toContain('선택한 사진을 불러오지 못했습니다.')
    expect(byTestId('scan-thumb-1')).not.toBeNull()
    expect(byTestId('scan-page-pending')).toBeNull()
  })

  it('rejects concave, collinear, and bow-tie crop quads matching scan-engine validate_quad', () => {
    const rect: ScanQuad = {
      topLeft: { x: 0.1, y: 0.1 },
      topRight: { x: 0.9, y: 0.1 },
      bottomRight: { x: 0.9, y: 0.9 },
      bottomLeft: { x: 0.1, y: 0.9 },
    }

    // Concave dart (matches scan-engine engine.rs concave_dart case):
    // dragging bottomRight inward to (0.4, 0.4) creates a reflex vertex -> must stay at last valid point.
    const concaveAttempt = clampQuadPoint(rect, 'bottomRight', 0.4, 0.4)
    expect(concaveAttempt).toEqual(rect)

    // 3 collinear vertices: (0.9, 0.1), (0.5, 0.5), (0.1, 0.9) lie on one line -> must stay at last valid point.
    const collinearAttempt = clampQuadPoint(rect, 'bottomRight', 0.5, 0.5)
    expect(collinearAttempt).toEqual(rect)

    // Symmetric bow-tie attempt: dragging topRight across to (0.9, 0.9) or bottomRight to (0.9, 0.1)
    const bowtieAttempt = clampQuadPoint(rect, 'bottomRight', 0.9, 0.1)
    expect(bowtieAttempt).toEqual(rect)

    // Asymmetric bow-tie attempt from a valid quad
    const asymBase: ScanQuad = {
      topLeft: { x: 0.1, y: 0.1 },
      topRight: { x: 0.9, y: 0.8 },
      bottomRight: { x: 0.9, y: 0.95 },
      bottomLeft: { x: 0.1, y: 0.5 },
    }
    const asymBowtieAttempt = clampQuadPoint(asymBase, 'bottomRight', 0.9, 0.1)
    expect(asymBowtieAttempt).toEqual(asymBase)

    // Valid strictly convex quad update succeeds (matches engine.rs valid quad)
    const valid = clampQuadPoint(rect, 'topLeft', 0.1, 0.12)
    expect(valid.topLeft).toEqual({ x: 0.1, y: 0.12 })

    // Direct isStrictlyConvexQuad parity with packages/scan-engine/tests/engine.rs cases
    expect(
      isStrictlyConvexQuad({
        topLeft: { x: 0.1, y: 0.1 },
        topRight: { x: 0.9, y: 0.9 },
        bottomRight: { x: 0.9, y: 0.1 },
        bottomLeft: { x: 0.1, y: 0.9 },
      }),
    ).toBe(false)
    expect(
      isStrictlyConvexQuad({
        topLeft: { x: 0.1, y: 0.1 },
        topRight: { x: 0.9, y: 0.8 },
        bottomRight: { x: 0.9, y: 0.1 },
        bottomLeft: { x: 0.1, y: 0.5 },
      }),
    ).toBe(false)
    expect(
      isStrictlyConvexQuad({
        topLeft: { x: 0.1, y: 0.1 },
        topRight: { x: 0.9, y: 0.1 },
        bottomRight: { x: 0.4, y: 0.4 },
        bottomLeft: { x: 0.1, y: 0.9 },
      }),
    ).toBe(false)
    expect(
      isStrictlyConvexQuad({
        topLeft: { x: 0.1, y: 0.12 },
        topRight: { x: 0.9, y: 0.1 },
        bottomRight: { x: 0.92, y: 0.88 },
        bottomLeft: { x: 0.08, y: 0.9 },
      }),
    ).toBe(true)
  })

  it('retries ensureScanDraftSessionAdopted on the next scan open after a failure', async () => {
    resetOpenScanDraftRegistryForTest()
    const seenNonces: string[] = []
    let calls = 0
    const adoptFn = vi.fn(async (nonce: string) => {
      calls += 1
      seenNonces.push(nonce)
      if (calls === 1) {
        throw new Error('transient ipc failure')
      }
      return { releasedCount: 1 }
    })

    // First call fails transiently (swallowed for caller, but must NOT permanently cache failure).
    await expect(ensureScanDraftSessionAdopted(adoptFn)).resolves.toBeUndefined()
    expect(adoptFn).toHaveBeenCalledTimes(1)

    // Second call retries with the same renderer session nonce and succeeds.
    await expect(ensureScanDraftSessionAdopted(adoptFn)).resolves.toBeUndefined()
    expect(adoptFn).toHaveBeenCalledTimes(2)
    expect(seenNonces[1]).toBe(seenNonces[0])

    // Third call reuses the succeeded promise without calling adoptFn again.
    await expect(ensureScanDraftSessionAdopted(adoptFn)).resolves.toBeUndefined()
    expect(adoptFn).toHaveBeenCalledTimes(2)
  })

  it('keeps the bars out of the scrolling pages, so nothing on a page can cover them', async () => {
    const { host } = makeFakeHost()
    const mock = makeDraftEnv(makeDraft('d-bars', [makePage('p1', 's1'), makePage('p2', 's2')]))
    mountFlow(host, { ...mock.env, checkCapability: async () => IOS16_CAP }, 'd-bars')
    await flush()
    const scrolling = byTestId('scan-thumb-list')!.closest('main')!
    expect(scrolling.contains(byTestId('scan-review-actions'))).toBe(false)
    expect(scrolling.contains(byTestId('scan-back-btn'))).toBe(false)
  })
})
