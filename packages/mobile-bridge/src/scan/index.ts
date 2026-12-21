/**
 * Owned by mobile v2 track V2 (scan).
 *
 * Holds the document scan and on-device OCR Tauri command wrappers, built on
 * `invokeMobileCommand` from `../transport` with `client.transport`, so the track does not
 * widen `MobileClient`. The root `src/index.ts` does not re-export this module.
 */
import { bytesToBase64 } from '../pdf-tools'
import { invokeMobileCommand, isMobileCommandError, type MobileClient } from '../transport'

export type ScanPlatform = 'android' | 'ios' | 'desktop'

export type ScanUnavailableReason =
  'permissionDenied' | 'noCamera' | 'noGooglePlayServices' | 'lowMemory' | 'unsupportedPlatform'

export interface ScanCapability {
  readonly platform: ScanPlatform
  readonly scannerSupported: boolean
  readonly ocrSupported: boolean
  /** True on Android (Korean v2) and iOS 16+ (Vision Revision 3); false on iOS 15. */
  readonly koreanOcrSupported: boolean
  /** True on Android where Google ML Kit is used; false on iOS. */
  readonly usesMlKit: boolean
  readonly unavailableReason?: ScanUnavailableReason
}

export interface ScanPageMeta {
  readonly pageId: string
  readonly width: number
  readonly height: number
  readonly thumbBase64: string
}

export interface ScanLaunchResult {
  readonly sessionId: string
  readonly pages: readonly ScanPageMeta[]
}

export interface ScanImportImageResult {
  readonly sessionId: string
  readonly page: ScanPageMeta
}

export interface ScanOcrBox {
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
}

/** Normalized bottom-left bounding box [0..1] in upright display orientation. */
export interface ScanOcrLine {
  readonly text: string
  readonly box: ScanOcrBox
  readonly confidence?: number
}

export type ScanAllowedMime =
  'application/pdf' | 'image/jpeg' | 'text/plain' | 'text/markdown' | 'application/zip'

export interface ScanResultPayload {
  readonly name: string
  readonly mime: ScanAllowedMime | string
  readonly bytes: Uint8Array
}

export interface ScanImportImagePayload {
  readonly sessionId?: string
  readonly bytes: Uint8Array
  readonly width: number
  readonly height: number
  readonly thumbBase64: string
}

export interface ScanStagedPageResult {
  readonly pageId: string
  readonly sizeBytes: number
}

export interface ScanZipPageEntry {
  readonly pageId: string
  readonly entryName: string
}

/** Decodes standard base64 into a Uint8Array without Node `Buffer`. */
export function base64ToBytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0)
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

export function isScanOfflineModelError(err: unknown): boolean {
  return (
    isMobileCommandError(err) &&
    err.code === 'NETWORK_ERROR' &&
    err.messageKey === 'mobile.scan.offlineModelRequired'
  )
}

export function isScanUnsupportedError(err: unknown): boolean {
  return (
    isMobileCommandError(err) &&
    err.code === 'INVALID_ARGUMENT' &&
    err.messageKey === 'mobile.scan.unsupported'
  )
}

/** Queries platform scanner/OCR support without initializing Google ML Kit. */
export function checkScanCapability(client: MobileClient): Promise<ScanCapability> {
  return invokeMobileCommand<ScanCapability>(client.transport, 'mobile_scan_capability')
}

/** Launches the OS document scanner, creating a new temp session or appending to `sessionId`. */
export function launchDocumentScanner(
  client: MobileClient,
  options?: { readonly sessionId?: string },
): Promise<ScanLaunchResult> {
  const args: Record<string, unknown> = {}
  if (options?.sessionId !== undefined) args.sessionId = options.sessionId
  return invokeMobileCommand<ScanLaunchResult>(client.transport, 'mobile_scan_launch', args)
}

/** Imports a user-picked image into the scan temp session so it can be reviewed and OCR'd. */
export function importScanImage(
  client: MobileClient,
  payload: ScanImportImagePayload,
): Promise<ScanImportImageResult> {
  const args: Record<string, unknown> = {
    bytesBase64: bytesToBase64(payload.bytes),
    width: payload.width,
    height: payload.height,
    thumbBase64: payload.thumbBase64,
  }
  if (payload.sessionId !== undefined) args.sessionId = payload.sessionId
  return invokeMobileCommand<ScanImportImageResult>(
    client.transport,
    'mobile_scan_import_image',
    args,
  )
}

/** Reads raw JPEG bytes of one scanned page from the temp session directory. */
export async function readScanPage(
  client: MobileClient,
  sessionId: string,
  pageId: string,
): Promise<Uint8Array> {
  const res = await invokeMobileCommand<{ bytesBase64: string }>(
    client.transport,
    'mobile_scan_read_page',
    { sessionId, pageId },
  )
  return base64ToBytes(res.bytesBase64)
}

/** Runs on-device OCR on one page inside the scan temp session. */
export async function recognizeScanPageText(
  client: MobileClient,
  sessionId: string,
  pageId: string,
  preferredLangs?: readonly string[],
): Promise<ScanOcrLine[]> {
  const args: Record<string, unknown> = { sessionId, pageId }
  if (preferredLangs && preferredLangs.length > 0) args.preferredLangs = [...preferredLangs]
  const res = await invokeMobileCommand<{ lines: ScanOcrLine[] }>(
    client.transport,
    'mobile_scan_recognize_page',
    args,
  )
  return res.lines
}

/** Immediately deletes the temporary scan session directory. */
export function discardScanSession(
  client: MobileClient,
  sessionId: string,
): Promise<{ ok: boolean }> {
  return invokeMobileCommand<{ ok: boolean }>(client.transport, 'mobile_scan_discard_session', {
    sessionId,
  })
}

/** Saves a copy of a scan result via the OS save dialog without touching active sessions. */
export function saveScanResultCopy(
  client: MobileClient,
  payload: ScanResultPayload,
): Promise<{ name: string }> {
  return invokeMobileCommand<{ name: string }>(client.transport, 'mobile_scan_save_copy', {
    suggestedName: payload.name,
    mime: payload.mime,
    bytesBase64: bytesToBase64(payload.bytes),
  })
}

/** Sends a scan result to the OS share sheet without touching active sessions. */
export function shareScanResult(
  client: MobileClient,
  payload: ScanResultPayload,
): Promise<{ ok: boolean }> {
  return invokeMobileCommand<{ ok: boolean }>(client.transport, 'mobile_scan_share', {
    suggestedName: payload.name,
    mime: payload.mime,
    bytesBase64: bytesToBase64(payload.bytes),
  })
}

/** Stages a JPEG result inside the scan session on disk (stats existing page when unrotated). */
export function stageScanJpegOutput(
  client: MobileClient,
  payload: {
    readonly sessionId: string
    readonly sourcePageId?: string
    readonly bytes?: Uint8Array
  },
): Promise<ScanStagedPageResult> {
  const args: Record<string, unknown> = { sessionId: payload.sessionId }
  if (payload.sourcePageId !== undefined) args.sourcePageId = payload.sourcePageId
  if (payload.bytes !== undefined) args.bytesBase64 = bytesToBase64(payload.bytes)
  return invokeMobileCommand<ScanStagedPageResult>(
    client.transport,
    'mobile_scan_stage_jpeg_output',
    args,
  )
}

/** Saves a disk-staged scan JPEG page directly via file-path streaming (no base64 IPC). */
export function saveScanPageCopy(
  client: MobileClient,
  payload: { readonly sessionId: string; readonly pageId: string; readonly name: string },
): Promise<{ name: string }> {
  return invokeMobileCommand<{ name: string }>(client.transport, 'mobile_scan_save_page_copy', {
    sessionId: payload.sessionId,
    pageId: payload.pageId,
    suggestedName: payload.name,
  })
}

/** Shares a disk-staged scan JPEG page directly via file-path sharing (no base64 IPC). */
export function shareScanPage(
  client: MobileClient,
  payload: { readonly sessionId: string; readonly pageId: string; readonly name: string },
): Promise<{ ok: boolean }> {
  return invokeMobileCommand<{ ok: boolean }>(client.transport, 'mobile_scan_share_page', {
    sessionId: payload.sessionId,
    pageId: payload.pageId,
    suggestedName: payload.name,
  })
}

/** Streams disk-staged JPEG pages into a ZIP on disk and saves or shares it via file-path APIs. */
export function exportScanPagesZip(
  client: MobileClient,
  payload: {
    readonly sessionId: string
    readonly entries: readonly ScanZipPageEntry[]
    readonly name: string
    readonly mode: 'save' | 'share'
  },
): Promise<{ name: string }> {
  return invokeMobileCommand<{ name: string }>(client.transport, 'mobile_scan_export_pages_zip', {
    sessionId: payload.sessionId,
    entries: payload.entries,
    suggestedName: payload.name,
    mode: payload.mode,
  })
}
