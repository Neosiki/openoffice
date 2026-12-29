import { describe, expect, it, vi } from 'vitest'
import {
  assembleScanPdfOutput,
  base64ToBytes,
  checkScanCapability,
  discardScanSession,
  exportScanPagesZip,
  importScanImage,
  isScanOfflineModelError,
  isScanUnsupportedError,
  launchDocumentScanner,
  noteScanPdfFallback,
  readScanOutput,
  readScanPage,
  readScanPageHead,
  recognizeScanPageText,
  saveScanPageCopy,
  saveScanResultCopy,
  shareScanPage,
  shareScanResult,
  stageScanDraftPdfPage,
  stageScanJpegOutput,
} from '../src/scan'
import { MobileCommandError, createMobileClient, type MobileTransport } from '../src/transport'

function fakeClient(impl: (command: string, args?: Record<string, unknown>) => Promise<unknown>) {
  const invoke = vi.fn(impl)
  const transport: MobileTransport = {
    invoke: invoke as unknown as MobileTransport['invoke'],
    listen: async () => () => {},
  }
  return { client: createMobileClient(transport), invoke }
}

describe('mobile-bridge scan module', () => {
  it('checks scan capability via mobile_scan_capability', async () => {
    const { client, invoke } = fakeClient(async () => ({
      platform: 'android',
      scannerSupported: true,
      ocrSupported: true,
      koreanOcrSupported: true,
      usesMlKit: true,
      hasCamera: true,
    }))
    const cap = await checkScanCapability(client)
    expect(invoke).toHaveBeenCalledWith('mobile_scan_capability', undefined)
    expect(cap.platform).toBe('android')
    expect(cap.usesMlKit).toBe(true)
    expect(cap.hasCamera).toBe(true)
  })

  it('launches scanner with optional sessionId and no maxPages field', async () => {
    const { client, invoke } = fakeClient(async () => ({
      sessionId: 'sess-1',
      pages: [{ pageId: 'page-001.jpg', width: 1200, height: 1700, thumbBase64: 'AQID' }],
    }))
    const initial = await launchDocumentScanner(client)
    expect(invoke).toHaveBeenCalledWith('mobile_scan_launch', {})
    expect(initial.pages).toHaveLength(1)

    const appended = await launchDocumentScanner(client, { sessionId: 'sess-1' })
    expect(invoke).toHaveBeenCalledWith('mobile_scan_launch', {
      sessionId: 'sess-1',
    })
    expect(appended.pages).toHaveLength(1)
  })

  it('imports image, reads page bytes, runs OCR, and discards session', async () => {
    const raw = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
    const { client, invoke } = fakeClient(async (cmd) => {
      if (cmd === 'mobile_scan_import_image') {
        return {
          sessionId: 'sess-2',
          page: { pageId: 'page-001.jpg', width: 800, height: 1100, thumbBase64: 'AA==' },
        }
      }
      if (cmd === 'mobile_scan_read_page') return { bytesBase64: '/9j/2Q==' }
      if (cmd === 'mobile_scan_recognize_page') {
        return {
          lines: [
            {
              text: '문서 스캔',
              box: { x0: 0.1, y0: 0.8, x1: 0.5, y1: 0.9 },
              confidence: 0.94,
            },
          ],
        }
      }
      return { ok: true }
    })

    const imported = await importScanImage(client, {
      bytes: raw,
      width: 800,
      height: 1100,
      thumbBase64: 'AA==',
    })
    expect(imported.sessionId).toBe('sess-2')

    const bytes = await readScanPage(client, 'sess-2', 'page-001.jpg')
    expect(bytes).toEqual(raw)

    const lines = await recognizeScanPageText(client, 'sess-2', 'page-001.jpg', ['ko-KR', 'en-US'])
    expect(lines).toHaveLength(1)
    expect(lines[0]!.text).toBe('문서 스캔')
    expect(invoke).toHaveBeenCalledWith('mobile_scan_recognize_page', {
      sessionId: 'sess-2',
      pageId: 'page-001.jpg',
      preferredLangs: ['ko-KR', 'en-US'],
    })

    const discarded = await discardScanSession(client, 'sess-2')
    expect(discarded.ok).toBe(true)
    expect(invoke).toHaveBeenCalledWith('mobile_scan_discard_session', { sessionId: 'sess-2' })
  })

  it('saves and shares scan results with encoded bytes', async () => {
    const { client, invoke } = fakeClient(async (cmd) =>
      cmd === 'mobile_scan_save_copy' ? { name: 'scan.pdf' } : { ok: true },
    )
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46])
    const saved = await saveScanResultCopy(client, {
      name: 'scan.pdf',
      mime: 'application/pdf',
      bytes: pdf,
    })
    expect(saved.name).toBe('scan.pdf')
    expect(invoke).toHaveBeenCalledWith('mobile_scan_save_copy', {
      suggestedName: 'scan.pdf',
      mime: 'application/pdf',
      bytesBase64: 'JVBERg==',
    })

    const shared = await shareScanResult(client, {
      name: 'scan.md',
      mime: 'text/markdown',
      bytes: new TextEncoder().encode('# Hello'),
    })
    expect(shared.ok).toBe(true)
    expect(invoke).toHaveBeenCalledWith('mobile_scan_share', {
      suggestedName: 'scan.md',
      mime: 'text/markdown',
      bytesBase64: 'IyBIZWxsbw==',
    })
  })

  it('maps structured scan error codes (cancelled, permission, unsupported, offline)', async () => {
    const offlineErr = new MobileCommandError({
      code: 'NETWORK_ERROR',
      messageKey: 'mobile.scan.offlineModelRequired',
      detail: 'module not installed',
    })
    const unsupportedErr = new MobileCommandError({
      code: 'INVALID_ARGUMENT',
      messageKey: 'mobile.scan.unsupported',
      detail: 'no GMS',
    })
    const cancelErr = new MobileCommandError({
      code: 'USER_CANCELLED',
      messageKey: 'mobile.scan.cancelled',
    })

    expect(isScanOfflineModelError(offlineErr)).toBe(true)
    expect(isScanOfflineModelError(cancelErr)).toBe(false)
    expect(isScanUnsupportedError(unsupportedErr)).toBe(true)
    expect(isScanUnsupportedError(cancelErr)).toBe(false)

    const { client } = fakeClient(async () => {
      throw {
        code: 'PERMISSION_DENIED',
        messageKey: 'mobile.scan.permissionDenied',
        detail: 'camera denied',
      }
    })
    await expect(launchDocumentScanner(client)).rejects.toMatchObject({
      code: 'PERMISSION_DENIED',
      messageKey: 'mobile.scan.permissionDenied',
    })
  })

  it('decodes empty and non-empty base64', () => {
    expect(base64ToBytes('')).toEqual(new Uint8Array(0))
    expect(base64ToBytes('AQID')).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('stages JPEG outputs and exports disk-backed pages and ZIP without base64 ZIP IPC', async () => {
    const { client, invoke } = fakeClient(async (cmd) => {
      if (cmd === 'mobile_scan_stage_jpeg_output') return { pageId: 'page-001.jpg', sizeBytes: 512 }
      if (cmd === 'mobile_scan_save_page_copy') return { name: 'scan-01.jpg' }
      if (cmd === 'mobile_scan_export_pages_zip') return { name: 'scan.zip' }
      return { ok: true }
    })

    const staged = await stageScanJpegOutput(client, {
      sessionId: 'sess-1',
      sourcePageId: 'page-001.jpg',
    })
    expect(staged).toEqual({ pageId: 'page-001.jpg', sizeBytes: 512 })
    expect(invoke).toHaveBeenCalledWith('mobile_scan_stage_jpeg_output', {
      sessionId: 'sess-1',
      sourcePageId: 'page-001.jpg',
    })

    await saveScanPageCopy(client, {
      sessionId: 'sess-1',
      pageId: 'page-001.jpg',
      name: 'scan-01.jpg',
    })
    expect(invoke).toHaveBeenCalledWith('mobile_scan_save_page_copy', {
      sessionId: 'sess-1',
      pageId: 'page-001.jpg',
      suggestedName: 'scan-01.jpg',
    })

    await shareScanPage(client, {
      sessionId: 'sess-1',
      pageId: 'page-001.jpg',
      name: 'scan-01.jpg',
    })
    expect(invoke).toHaveBeenCalledWith('mobile_scan_share_page', {
      sessionId: 'sess-1',
      pageId: 'page-001.jpg',
      suggestedName: 'scan-01.jpg',
    })

    const zipped = await exportScanPagesZip(client, {
      sessionId: 'sess-1',
      entries: [{ pageId: 'page-001.jpg', entryName: 'scan-01.jpg' }],
      name: 'scan.zip',
      mode: 'save',
    })
    expect(zipped.name).toBe('scan.zip')
    expect(invoke).toHaveBeenCalledWith('mobile_scan_export_pages_zip', {
      sessionId: 'sess-1',
      entries: [{ pageId: 'page-001.jpg', entryName: 'scan-01.jpg' }],
      suggestedName: 'scan.zip',
      mode: 'save',
    })
  })

  it('stages PDF pages and assembles, reads and notes PDF outputs', async () => {
    const answers: Record<string, unknown> = {
      mobile_scan_draft_stage_pdf_page: {
        sessionId: 's',
        pageId: 'pdf-1.jpg',
        sizeBytes: 9,
        headBase64: 'AQID',
      },
      mobile_scan_read_page_head: { bytesBase64: 'AQIDBA==' },
      mobile_scan_assemble_pdf_output: { pageId: 'out.pdf', sizeBytes: 12 },
      mobile_scan_read_output: new Uint8Array([5, 6]).buffer,
      mobile_scan_note_pdf_fallback: { ok: true },
    }
    const { client, invoke } = fakeClient(async (cmd) => answers[cmd])
    const page = { draftId: 'd', pageId: 'p', headBytes: 64 }
    const staged = await stageScanDraftPdfPage(client, { ...page, quality: 'compact' })
    expect(staged).toEqual({
      sessionId: 's',
      pageId: 'pdf-1.jpg',
      sizeBytes: 9,
      head: new Uint8Array([1, 2, 3]),
    })
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_draft_stage_pdf_page', {
      ...page,
      quality: 'compact',
    })
    // Not a JPEG: nothing was staged.
    answers.mobile_scan_draft_stage_pdf_page = {
      sessionId: null,
      pageId: null,
      sizeBytes: 9,
      headBase64: '',
    }
    expect(await stageScanDraftPdfPage(client, page)).toBeNull()

    expect(await readScanPageHead(client, 's', 'pdf-1.jpg', 4)).toHaveLength(4)
    const parts = [{ bytes: new Uint8Array([1, 2, 3]) }, { pageId: 'pdf-1.jpg', sizeBytes: 9 }]
    const done = await assembleScanPdfOutput(client, { sessionId: 's', parts, sizeBytes: 12 })
    expect(done).toEqual({ pageId: 'out.pdf', sizeBytes: 12 })
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_assemble_pdf_output', {
      sessionId: 's',
      sizeBytes: 12,
      parts: [{ bytesBase64: 'AQID' }, { pageId: 'pdf-1.jpg', sizeBytes: 9 }],
    })
    expect(await readScanOutput(client, 's', 'out.pdf')).toEqual(new Uint8Array([5, 6]))
    await noteScanPdfFallback(client, 12, 'why')
    expect(invoke).toHaveBeenLastCalledWith('mobile_scan_note_pdf_fallback', {
      pages: 12,
      reason: 'why',
    })
  })

  it('tells the scanner launch where its pages belong', async () => {
    const { client, invoke } = fakeClient(async () => ({ sessionId: 's', pages: [] }))
    await launchDocumentScanner(client, { target: { draftId: 'd', hidden: true } })
    expect(invoke).toHaveBeenCalledWith('mobile_scan_launch', {
      target: { draftId: 'd', hidden: true },
    })
  })
})
