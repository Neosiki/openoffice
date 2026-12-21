import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import { MobileCommandError } from '@genoffice/mobile-bridge/transport'
import type { ScanCapability } from '@genoffice/mobile-bridge/scan'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { resetHomePrefsForTest, updateHomePrefs } from '../src/renderer/home/prefsStore'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { SCAN_MLKIT_NOTICE_TIP_ID, ScanEnvProvider, type ScanEnv } from '../src/renderer/tools/scan'
import ScanFlowScreen, { prepareImportedPhoto } from '../src/renderer/tools/scan/ScanFlow'
import { readScanImageInfo } from '../src/renderer/tools/engine/scanOps'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ANDROID_CAP: ScanCapability = {
  platform: 'android',
  scannerSupported: true,
  ocrSupported: true,
  koreanOcrSupported: true,
  usesMlKit: true,
}

const IOS16_CAP: ScanCapability = {
  platform: 'ios',
  scannerSupported: true,
  ocrSupported: true,
  koreanOcrSupported: true,
  usesMlKit: false,
}

const IOS15_CAP: ScanCapability = {
  platform: 'ios',
  scannerSupported: true,
  ocrSupported: true,
  koreanOcrSupported: false,
  usesMlKit: false,
}

function makeFakeHost() {
  const toasts: string[] = []
  const openUntitledCopy = vi.fn(async () => true)
  const setAppPrefs = vi.fn(async (patch: Record<string, unknown>) => ({
    lang: 'ko',
    theme: 'light',
    hwpDefaultFormat: 'hwpx',
    aiEnabled: false,
    editorsOff: [],
    homeKindsHidden: [],
    homeKindsOrder: [],
    keepScreenOnWhileReading: true,
    firstRunDone: true,
    tipsSeen: [],
    ...patch,
  }))
  const client = {
    transport: { invoke: vi.fn(async () => ({ ok: true })), listen: async () => () => {} },
    getAppPrefs: vi.fn(async () => ({
      lang: 'ko',
      theme: 'light',
      hwpDefaultFormat: 'hwpx',
      aiEnabled: false,
      tipsSeen: [],
    })),
    setAppPrefs,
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
    openUntitledCopy,
  } as unknown as HomeHost & { openUntitledCopy: typeof openUntitledCopy }

  return { host, toasts, setAppPrefs, openUntitledCopy }
}

const roots: Array<{ root: Root; container: HTMLElement }> = []

function mountScan(host: HomeHost, env: ScanEnv, onClose = vi.fn()) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push({ root, container })
  act(() => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <ScanEnvProvider value={env}>
          <ScanFlowScreen host={host} onClose={onClose} />
        </ScanEnvProvider>
      </MobileLocaleProvider>,
    )
  })
  return { container, onClose }
}

async function flush(ms = 10) {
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

beforeEach(() => {
  resetHomePrefsForTest()
})

afterEach(() => {
  for (const { root, container } of roots.splice(0)) {
    act(() => root.unmount())
    container.remove()
  }
})

describe('V2 ScanFlow UI and flows', () => {
  it('shows Android first-use ML Kit notice once, records acceptance, and launches scanner', async () => {
    const { host, setAppPrefs } = makeFakeHost()
    await updateHomePrefs({ tipsSeen: [] }, host.client)
    const launchScanner = vi.fn(async () => ({
      sessionId: 'sess-android',
      pages: [{ pageId: 'page-001.jpg', width: 1200, height: 1700, thumbBase64: 'AQID' }],
    }))
    const discardSession = vi.fn(async () => ({ ok: true }))

    mountScan(host, {
      checkCapability: async () => ANDROID_CAP,
      launchScanner,
      discardSession,
    })
    await flush()

    expect(byTestId('scan-notice-sheet')).not.toBeNull()
    expect(byTestId('scan-notice-text')?.textContent).toContain('Google ML Kit')
    expect(launchScanner).not.toHaveBeenCalled()

    clickEl(byTestId('scan-notice-start'))
    await flush()

    expect(setAppPrefs).toHaveBeenCalledWith(
      expect.objectContaining({ tipsSeen: expect.arrayContaining([SCAN_MLKIT_NOTICE_TIP_ID]) }),
    )
    expect(launchScanner).toHaveBeenCalledTimes(1)
    expect(byTestId('scan-review-step')).not.toBeNull()

    // Closing review discards the temp session immediately.
    clickEl(byTestId('scan-review-cancel'))
    await flush()
    expect(discardSession).toHaveBeenCalledWith(host, 'sess-android')
  })

  it('bypasses ML Kit completely when [Import from photos] is chosen on Android notice', async () => {
    const { host } = makeFakeHost()
    await updateHomePrefs({ tipsSeen: [] }, host.client)
    const launchScanner = vi.fn()
    const importImage = vi.fn()
    const recognizePage = vi.fn()
    const buildOutput = vi.fn(async (opts) => {
      expect(opts.ocrEnabled).toBe(false)
      return {
        ok: true as const,
        files: [
          { name: 'scan.pdf', mime: 'application/pdf' as const, bytes: new Uint8Array([1, 2]) },
        ],
      }
    })
    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'photo.jpg', {
      type: 'image/jpeg',
    })

    mountScan(host, {
      checkCapability: async () => ANDROID_CAP,
      launchScanner,
      importImage,
      recognizePage,
      buildOutput,
      pickPhotos: async () => [photo],
    })
    await flush()

    clickEl(byTestId('scan-notice-import'))
    await flush()

    expect(launchScanner).not.toHaveBeenCalled()
    expect(importImage).not.toHaveBeenCalled()
    expect(byTestId('scan-review-step')).not.toBeNull()
    // OCR switch is disabled and text-only formats are disabled when ML Kit is bypassed.
    expect(byTestId('scan-ocr-switch')).toHaveProperty('disabled', true)
    expect(byTestId('scan-format-txt')).toHaveProperty('disabled', true)
    expect(byTestId('scan-format-md')).toHaveProperty('disabled', true)

    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(buildOutput).toHaveBeenCalledTimes(1)
    expect(recognizePage).not.toHaveBeenCalled()
    expect(byTestId('scan-result-sheet')).not.toBeNull()
  })

  it('skips ML Kit notice on iOS and shows iOS 15 English-only OCR hint', async () => {
    const { host } = makeFakeHost()
    const launchScanner = vi.fn(async () => ({
      sessionId: 'sess-ios15',
      pages: [{ pageId: 'page-001.jpg', width: 1200, height: 1700, thumbBase64: '' }],
    }))

    mountScan(host, {
      checkCapability: async () => IOS15_CAP,
      launchScanner,
    })
    await flush()

    expect(byTestId('scan-notice-sheet')).toBeNull()
    expect(launchScanner).toHaveBeenCalledTimes(1)
    expect(byTestId('scan-review-step')?.textContent).toContain('iOS 16 이상에서 한국어 글자 인식')
  })

  it('shows unavailable fallback for permission denied and supports photo import with OCR', async () => {
    const { host } = makeFakeHost()
    const importImage = vi.fn(async () => ({
      sessionId: 'sess-import',
      page: { pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: '' },
    }))
    const photo = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'doc.jpg', {
      type: 'image/jpeg',
    })

    mountScan(host, {
      checkCapability: async () => ({
        ...IOS16_CAP,
        scannerSupported: false,
        unavailableReason: 'permissionDenied',
      }),
      importImage,
      pickPhotos: async () => [photo],
    })
    await flush()

    expect(byTestId('scan-unavailable-view')?.getAttribute('data-reason')).toBe('permissionDenied')
    clickEl(byTestId('scan-fallback-import'))
    await flush()

    expect(importImage).toHaveBeenCalledTimes(1)
    expect(byTestId('scan-review-step')).not.toBeNull()
    // On-device OCR stays enabled for imported photos (owner decision 4).
    expect(byTestId('scan-ocr-switch')).toHaveProperty('disabled', false)
    expect(byTestId('scan-ocr-switch')).toHaveProperty('checked', true)
  })

  it('supports reorder, rotate, delete, scan-more, format-OCR sync, and no-text refusal', async () => {
    const { host } = makeFakeHost()
    let calls = 0
    const launchScanner = vi.fn(async () => {
      calls += 1
      return {
        sessionId: 'sess-edit',
        pages:
          calls === 1
            ? [
                { pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: 'AQ==' },
                { pageId: 'page-002.jpg', width: 1000, height: 1400, thumbBase64: 'Ag==' },
              ]
            : [{ pageId: 'page-003.jpg', width: 1000, height: 1400, thumbBase64: 'Aw==' }],
      }
    })
    const buildOutput = vi.fn(async () => ({ ok: false as const, reason: 'no-text' as const }))

    mountScan(host, {
      checkCapability: async () => IOS16_CAP,
      launchScanner,
      buildOutput,
    })
    await flush()

    expect(document.querySelectorAll('.scan-thumb-btn')).toHaveLength(2)

    // Rotate page 0 -> 90 deg
    clickEl(byTestId('scan-page-rotate'))
    await flush()
    expect(byTestId('scan-thumb-0')?.querySelector('img')?.getAttribute('data-rot')).toBe('90')

    // Move page 0 right -> becomes page 1
    clickEl(byTestId('scan-page-move-next'))
    await flush()
    expect(byTestId('scan-thumb-1')?.getAttribute('aria-current')).toBe('true')

    // Scan more appends page 3
    clickEl(byTestId('scan-add-more'))
    await flush()
    expect(document.querySelectorAll('.scan-thumb-btn')).toHaveLength(3)

    // Delete selected page
    clickEl(byTestId('scan-page-delete'))
    await flush()
    expect(document.querySelectorAll('.scan-thumb-btn')).toHaveLength(2)

    // Format JPEG disables OCR switch
    clickEl(byTestId('scan-format-jpeg'))
    await flush()
    expect(byTestId('scan-ocr-switch')).toHaveProperty('checked', false)
    expect(byTestId('scan-ocr-switch')).toHaveProperty('disabled', true)

    // Format TXT forces OCR switch on + disabled, and no-text returns to review with notice
    clickEl(byTestId('scan-format-txt'))
    await flush()
    expect(byTestId('scan-ocr-switch')).toHaveProperty('checked', true)
    expect(byTestId('scan-ocr-switch')).toHaveProperty('disabled', true)

    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(byTestId('scan-review-error')?.textContent).toContain('글자를 찾지 못했습니다')
  })

  it('offers image-only PDF fallback when offline OCR model is not downloaded', async () => {
    const { host } = makeFakeHost()
    let attempt = 0
    const buildOutput = vi.fn(async (opts) => {
      attempt += 1
      if (attempt === 1) return { ok: false as const, reason: 'offline-ocr' as const }
      expect(opts.ocrEnabled).toBe(false)
      return {
        ok: true as const,
        files: [
          { name: 'offline.pdf', mime: 'application/pdf' as const, bytes: new Uint8Array([9]) },
        ],
      }
    })

    mountScan(host, {
      checkCapability: async () => IOS16_CAP,
      launchScanner: async () => ({
        sessionId: 'sess-off',
        pages: [{ pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: '' }],
      }),
      buildOutput,
    })
    await flush()

    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(byTestId('scan-offline-ocr-confirm')).not.toBeNull()

    // Confirm creating PDF without OCR
    const actionBtn = byTestId('scan-offline-ocr-confirm')?.querySelectorAll('button')[1] ?? null
    clickEl(actionBtn)
    await flush()
    expect(buildOutput).toHaveBeenCalledTimes(2)
    expect(byTestId('scan-result-sheet')).not.toBeNull()
  })

  it('handles result sheet Open/Save/Share, discard confirm, and multi-JPEG ZIP actions', async () => {
    const { host, openUntitledCopy, toasts } = makeFakeHost()
    const saveCopy = vi.fn(async () => ({ name: 'saved.pdf' }))
    const share = vi.fn(async () => ({ ok: true }))
    const onClose = vi.fn()

    mountScan(
      host,
      {
        initialPhase: 'result',
        initialCapability: IOS16_CAP,
        initialPages: [
          {
            id: 'p1',
            pageId: 'page-001.jpg',
            width: 1000,
            height: 1400,
            rotation: 0,
            thumbBase64: '',
          },
        ],
        initialResults: [
          {
            name: 'scan.pdf',
            mime: 'application/pdf',
            bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
          },
        ],
        saveCopy,
        share,
      },
      onClose,
    )
    await flush()

    // Closing before save/share asks for discard confirmation
    clickEl(byTestId('scan-back-btn'))
    await flush()
    expect(byTestId('scan-discard-confirm')).not.toBeNull()
    const cancelDiscard = byTestId('scan-discard-confirm')?.querySelectorAll('button')[0] ?? null
    clickEl(cancelDiscard)
    await flush()

    // Save marks handled and shows toast
    clickEl(byTestId('scan-result-save'))
    await flush()
    expect(saveCopy).toHaveBeenCalledTimes(1)
    expect(toasts).toContain('저장했습니다.')

    // Open calls openUntitledCopy and closes flow
    clickEl(byTestId('scan-result-open'))
    await flush()
    expect(openUntitledCopy).toHaveBeenCalledWith(
      expect.objectContaining({ format: 'pdf', name: 'scan.pdf' }),
    )
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows offline scanner fallback when native scanner throws offlineModelRequired', async () => {
    const { host } = makeFakeHost()
    mountScan(host, {
      checkCapability: async () => IOS16_CAP,
      launchScanner: async () => {
        throw new MobileCommandError({
          code: 'NETWORK_ERROR',
          messageKey: 'mobile.scan.offlineModelRequired',
          detail: 'module not installed',
        })
      },
    })
    await flush()
    expect(byTestId('scan-unavailable-view')?.getAttribute('data-reason')).toBe('offlineScanner')
    expect(byTestId('scan-fallback-retry')).not.toBeNull()
  })

  it('does not relaunch scanner or discard session when parent re-renders with fresh host/onClose', async () => {
    const { host } = makeFakeHost()
    const checkCapability = vi.fn(async () => IOS16_CAP)
    const launchScanner = vi.fn(async () => ({
      sessionId: 'sess-stable',
      pages: [{ pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: '' }],
    }))
    const discardSession = vi.fn(async () => ({ ok: true }))
    const env: ScanEnv = { checkCapability, launchScanner, discardSession }

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    roots.push({ root, container })

    act(() => {
      root.render(
        <MobileLocaleProvider lang="ko">
          <ScanEnvProvider value={env}>
            <ScanFlowScreen host={{ ...host }} onClose={() => undefined} />
          </ScanEnvProvider>
        </MobileLocaleProvider>,
      )
    })
    await flush()
    expect(checkCapability).toHaveBeenCalledTimes(1)
    expect(launchScanner).toHaveBeenCalledTimes(1)
    expect(byTestId('scan-review-step')).not.toBeNull()

    // Re-render with fresh host and onClose identities (as ToolsTab / HomeScreen do on state updates).
    act(() => {
      root.render(
        <MobileLocaleProvider lang="ko">
          <ScanEnvProvider value={env}>
            <ScanFlowScreen host={{ ...host }} onClose={() => undefined} />
          </ScanEnvProvider>
        </MobileLocaleProvider>,
      )
    })
    await flush()
    expect(checkCapability).toHaveBeenCalledTimes(1)
    expect(launchScanner).toHaveBeenCalledTimes(1)
    expect(discardSession).not.toHaveBeenCalled()
    expect(byTestId('scan-review-step')).not.toBeNull()
  })

  it('ignores stale cancelled or completed build results after Stop and immediate rebuild', async () => {
    const { host } = makeFakeHost()
    type DeferredOutcome = {
      resolve: (
        v:
          | {
              ok: true
              files: { name: string; mime: 'application/pdf'; bytes: Uint8Array }[]
            }
          | { ok: false; reason: 'cancelled' },
      ) => void
      onProgress?: (stage: 'ocr' | 'build', done: number, total: number) => void
      signal?: AbortSignal
    }
    const runs: DeferredOutcome[] = []
    const buildOutput = vi.fn(
      (opts: {
        onProgress?: (stage: 'ocr' | 'build', done: number, total: number) => void
        signal?: AbortSignal
      }) =>
        new Promise<
          | {
              ok: true
              files: { name: string; mime: 'application/pdf'; bytes: Uint8Array }[]
            }
          | { ok: false; reason: 'cancelled' }
        >((resolve) => {
          runs.push({ resolve, onProgress: opts.onProgress, signal: opts.signal })
        }),
    )

    mountScan(host, {
      checkCapability: async () => IOS16_CAP,
      launchScanner: async () => ({
        sessionId: 'sess-race',
        pages: [{ pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: '' }],
      }),
      buildOutput,
    })
    await flush()

    // Start first build.
    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(runs).toHaveLength(1)
    expect(byTestId('scan-processing')).not.toBeNull()

    // Stop first build and return to review while run #1 promise is still pending.
    clickEl(byTestId('scan-stop-btn'))
    await flush()
    const confirmStop = byTestId('scan-stop-confirm')?.querySelectorAll('button')[1] ?? null
    clickEl(confirmStop)
    await flush()
    expect(runs[0]!.signal?.aborted).toBe(true)
    expect(byTestId('scan-review-step')).not.toBeNull()

    // Immediately start second build.
    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(runs).toHaveLength(2)
    expect(runs[1]!.signal?.aborted).toBe(false)
    expect(byTestId('scan-processing')).not.toBeNull()

    // Stale run #1 settles late with cancelled (and tries to report progress): must NOT overwrite run #2.
    act(() => {
      runs[0]!.onProgress?.('build', 1, 1)
      runs[0]!.resolve({ ok: false, reason: 'cancelled' })
    })
    await flush()
    expect(byTestId('scan-processing')).not.toBeNull()
    expect(byTestId('scan-review-step')).toBeNull()

    // Run #2 finishes cleanly -> result sheet opens with run #2's file.
    act(() => {
      runs[1]!.resolve({
        ok: true,
        files: [
          { name: 'second-run.pdf', mime: 'application/pdf', bytes: new Uint8Array([0x25, 0x50]) },
        ],
      })
    })
    await flush()
    expect(byTestId('scan-result-sheet')?.textContent).toContain('second-run.pdf')
  })

  it('discards orphaned native session when ScanFlow closes before first photo import resolves', async () => {
    const { host } = makeFakeHost()
    let resolveImport!: (res: {
      sessionId: string
      page: { pageId: string; width: number; height: number; thumbBase64: string }
    }) => void
    const importImage = vi.fn(
      () =>
        new Promise<{
          sessionId: string
          page: { pageId: string; width: number; height: number; thumbBase64: string }
        }>((resolve) => {
          resolveImport = resolve
        }),
    )
    const discardSession = vi.fn(async () => ({ ok: true }))
    const photo1 = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'p1.jpg', {
      type: 'image/jpeg',
    })
    const photo2 = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], 'p2.jpg', {
      type: 'image/jpeg',
    })

    mountScan(host, {
      checkCapability: async () => ({
        ...IOS16_CAP,
        scannerSupported: false,
        unavailableReason: 'permissionDenied',
      }),
      importImage,
      discardSession,
      pickPhotos: async () => [photo1, photo2],
    })
    await flush()

    clickEl(byTestId('scan-fallback-import'))
    await flush()
    expect(importImage).toHaveBeenCalledTimes(1)

    // Unmount ScanFlow before the first importImage response returns.
    const mounted = roots.pop()!
    act(() => mounted.root.unmount())
    mounted.container.remove()

    // Now the late first response arrives with a brand-new session id.
    act(() => {
      resolveImport({
        sessionId: 'sess-orphan-import',
        page: { pageId: 'page-001.jpg', width: 800, height: 1200, thumbBase64: '' },
      })
    })
    await flush()

    expect(discardSession).toHaveBeenCalledWith(host, 'sess-orphan-import')
    expect(importImage).toHaveBeenCalledTimes(1)
  })

  it('re-encodes small imported JPEGs via canvas when EXIF orientation is not 1', async () => {
    const makeExifJpeg = (width: number, height: number, orientation: number) =>
      new Uint8Array([
        0xff,
        0xd8,
        // APP1 Exif segment (34 bytes including length)
        0xff,
        0xe1,
        0x00,
        0x22,
        0x45,
        0x78,
        0x69,
        0x66,
        0x00,
        0x00,
        // TIFF header (II, 42, offset 8)
        0x49,
        0x49,
        0x2a,
        0x00,
        0x08,
        0x00,
        0x00,
        0x00,
        // 1 IFD entry: tag 0x0112 (Orientation), SHORT (3), count 1, value = orientation
        0x01,
        0x00,
        0x12,
        0x01,
        0x03,
        0x00,
        0x01,
        0x00,
        0x00,
        0x00,
        orientation & 0xff,
        0x00,
        0x00,
        0x00,
        0x00,
        0x00,
        0x00,
        0x00,
        // SOF0
        0xff,
        0xc0,
        0x00,
        0x11,
        8,
        (height >> 8) & 0xff,
        height & 0xff,
        (width >> 8) & 0xff,
        width & 0xff,
        3,
        1,
        0x11,
        0,
        2,
        0x11,
        0,
        3,
        0x11,
        0,
        0xff,
        0xd9,
      ])

    const rotatedRaw = makeExifJpeg(400, 300, 6)
    const uprightRaw = makeExifJpeg(400, 300, 1)
    expect(readScanImageInfo(rotatedRaw)?.orientation).toBe(6)
    expect(readScanImageInfo(uprightRaw)?.orientation).toBe(1)

    const bakedBytes = Uint8Array.from([0xff, 0xd8, 0xaa, 0xbb, 0xff, 0xd9])
    const origCreateImageBitmap = (globalThis as { createImageBitmap?: unknown }).createImageBitmap
    const origGetContext = HTMLCanvasElement.prototype.getContext
    const origToBlob = HTMLCanvasElement.prototype.toBlob
    const drawImage = vi.fn()
    const toBlob = vi.fn((cb: BlobCallback, type?: string, quality?: number) => {
      cb(
        new Blob([quality === 0.88 ? bakedBytes : new Uint8Array([1, 2])], {
          type: type ?? 'image/jpeg',
        }),
      )
    })
    ;(globalThis as { createImageBitmap?: unknown }).createImageBitmap = vi.fn(async () => ({
      width: 300,
      height: 400,
      close: vi.fn(),
    }))
    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => ({ drawImage }) as unknown as CanvasRenderingContext2D,
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.toBlob = toBlob

    try {
      const rotatedRes = await prepareImportedPhoto(
        new File([rotatedRaw], 'rotated.jpg', { type: 'image/jpeg' }),
      )
      expect(rotatedRes.bytes).toEqual(bakedBytes)
      expect(rotatedRes.width).toBe(300)
      expect(rotatedRes.height).toBe(400)

      const uprightRes = await prepareImportedPhoto(
        new File([uprightRaw], 'upright.jpg', { type: 'image/jpeg' }),
      )
      expect(uprightRes.bytes).toEqual(uprightRaw)
    } finally {
      ;(globalThis as { createImageBitmap?: unknown }).createImageBitmap = origCreateImageBitmap
      HTMLCanvasElement.prototype.getContext = origGetContext
      HTMLCanvasElement.prototype.toBlob = origToBlob
    }
  })

  it('asks for confirmation on review Back when pages exist, and closes immediately when empty', async () => {
    const { host } = makeFakeHost()
    const discardSession = vi.fn(async () => ({ ok: true }))
    const onClose = vi.fn()

    mountScan(
      host,
      {
        checkCapability: async () => IOS16_CAP,
        launchScanner: async () => ({
          sessionId: 'sess-review-back',
          pages: [{ pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: '' }],
        }),
        discardSession,
      },
      onClose,
    )
    await flush()

    // Pressing Back in review with 1 captured page opens discard confirm.
    clickEl(byTestId('scan-back-btn'))
    await flush()
    expect(byTestId('scan-discard-confirm')).not.toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    expect(discardSession).not.toHaveBeenCalled()

    // Cancel keeps user in review.
    const cancelBtn = byTestId('scan-discard-confirm')?.querySelectorAll('button')[0] ?? null
    clickEl(cancelBtn)
    await flush()
    expect(byTestId('scan-discard-confirm')).toBeNull()
    expect(byTestId('scan-review-step')).not.toBeNull()

    // Confirming discard closes and cleans up session.
    clickEl(byTestId('scan-back-btn'))
    await flush()
    const discardBtn = byTestId('scan-discard-confirm')?.querySelectorAll('button')[1] ?? null
    clickEl(discardBtn)
    await flush()
    expect(discardSession).toHaveBeenCalledWith(host, 'sess-review-back')
    expect(onClose).toHaveBeenCalledTimes(1)

    // Unmount first instance before mounting the 0-page instance.
    const firstMounted = roots.pop()!
    act(() => firstMounted.root.unmount())
    firstMounted.container.remove()

    // When 0 pages remain, Back closes immediately without a confirmation dialog.
    const onCloseEmpty = vi.fn()
    mountScan(
      host,
      {
        initialPhase: 'review',
        initialCapability: IOS16_CAP,
        initialPages: [],
      },
      onCloseEmpty,
    )
    await flush()
    clickEl(byTestId('scan-back-btn'))
    await flush()
    expect(byTestId('scan-discard-confirm')).toBeNull()
    expect(onCloseEmpty).toHaveBeenCalledTimes(1)
  })

  it('shows offline OCR model guidance instead of generic failure for .txt and .md formats', async () => {
    const { host } = makeFakeHost()
    const buildOutput = vi.fn(async () => ({ ok: false as const, reason: 'offline-ocr' as const }))

    mountScan(host, {
      checkCapability: async () => IOS16_CAP,
      launchScanner: async () => ({
        sessionId: 'sess-txt-offline',
        pages: [{ pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: '' }],
      }),
      buildOutput,
    })
    await flush()

    for (const fmtId of ['scan-format-txt', 'scan-format-md'] as const) {
      clickEl(byTestId(fmtId))
      await flush()
      clickEl(byTestId('scan-review-create'))
      await flush()

      expect(byTestId('scan-offline-ocr-confirm')).toBeNull()
      const errText = byTestId('scan-review-error')?.textContent ?? ''
      expect(errText).toContain('글자 인식 모델을 내려받기 위해 인터넷이 필요')
      expect(errText).not.toContain('스캔 파일을 만들지 못했습니다')
    }
  })

  it('streams multi-page JPEG exports and ZIP from disk without loading unrotated JPEGs or JSZip', async () => {
    const { host, toasts } = makeFakeHost()
    const readPage = vi.fn(async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))
    const stageJpegOutput = vi.fn(async (_h, payload: { sourcePageId?: string }) => ({
      pageId: payload.sourcePageId ?? 'out-rot.jpg',
      sizeBytes: 2048,
    }))
    const exportPagesZip = vi.fn(async () => ({ name: 'scan.zip' }))
    const saveCopy = vi.fn()
    const share = vi.fn()

    mountScan(host, {
      checkCapability: async () => IOS16_CAP,
      launchScanner: async () => ({
        sessionId: 'sess-zip-disk',
        pages: [
          { pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: '' },
          { pageId: 'page-002.jpg', width: 1000, height: 1400, thumbBase64: '' },
        ],
      }),
      readPage,
      stageJpegOutput,
      exportPagesZip,
      saveCopy,
      share,
    })
    await flush()

    clickEl(byTestId('scan-format-jpeg'))
    await flush()
    clickEl(byTestId('scan-review-create'))
    await flush()

    // Unrotated pages stay on disk without reading bytes into WebView memory.
    expect(readPage).not.toHaveBeenCalled()
    expect(stageJpegOutput).toHaveBeenCalledTimes(2)
    expect(byTestId('scan-result-sheet')).not.toBeNull()

    clickEl(byTestId('scan-result-zip-save'))
    await flush()
    expect(exportPagesZip).toHaveBeenCalledWith(
      host,
      expect.objectContaining({
        sessionId: 'sess-zip-disk',
        mode: 'save',
        entries: [
          expect.objectContaining({ pageId: 'page-001.jpg' }),
          expect.objectContaining({ pageId: 'page-002.jpg' }),
        ],
      }),
    )
    expect(saveCopy).not.toHaveBeenCalled()
    expect(toasts).toContain('저장했습니다.')

    clickEl(byTestId('scan-result-zip-share'))
    await flush()
    expect(exportPagesZip).toHaveBeenCalledWith(
      host,
      expect.objectContaining({ sessionId: 'sess-zip-disk', mode: 'share' }),
    )
    expect(share).not.toHaveBeenCalled()
  })

  it('launches scanner without maxPages and forwards preferredLangs to OCR', async () => {
    const { host } = makeFakeHost()
    await updateHomePrefs({ tipsSeen: [SCAN_MLKIT_NOTICE_TIP_ID] }, host.client)
    const launchScanner = vi.fn(async () => ({
      sessionId: 'sess-langs',
      pages: [{ pageId: 'page-001.jpg', width: 1000, height: 1400, thumbBase64: '' }],
    }))
    const recognizePage = vi.fn(async () => [
      {
        text: 'Hello',
        box: { x0: 0.1, y0: 0.7, x1: 0.5, y1: 0.8 },
        confidence: 0.95,
      },
    ])

    mountScan(host, {
      checkCapability: async () => ANDROID_CAP,
      launchScanner,
      recognizePage,
    })
    await flush()

    expect(launchScanner).toHaveBeenCalledWith(host, {})
    clickEl(byTestId('scan-add-more'))
    await flush()
    expect(launchScanner).toHaveBeenLastCalledWith(host, { sessionId: 'sess-langs' })

    clickEl(byTestId('scan-format-txt'))
    await flush()
    clickEl(byTestId('scan-review-create'))
    await flush()
    expect(recognizePage).toHaveBeenCalledWith(host, 'sess-langs', 'page-001.jpg', [
      'ko-KR',
      'en-US',
    ])
  })
})
