// The phone's own text recognizer as the PDF editor needs it: one page picture in, its lines out.
// The calls are those of the PDF tool "Scan PDF OCR" (tools/ocr/runOcrTool.ts). Recognition reads
// a file in the app's temp folder, so every page gets its own scan session, deleted at once.
import { checkScanCapability, type ScanCapability } from '@genoffice/mobile-bridge/scan'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import type { NormalizedOcrLine } from '../../../../../../pdf/src/shared/ocr-bake'
import { createClientOcrDeps } from '../../../tools/ocr/runOcrTool'

export interface OcrPagePicture {
  readonly bytes: Uint8Array
  readonly width: number
  readonly height: number
}

export interface OcrDevice {
  capability(): Promise<ScanCapability>
  recognize(
    picture: OcrPagePicture,
    preferredLangs: readonly string[],
  ): Promise<readonly NormalizedOcrLine[]>
  /** The recognizer still has to be downloaded and there is no connection. */
  isOffline(err: unknown): boolean
}

export function createOcrDevice(client: MobileClient): OcrDevice {
  const deps = createClientOcrDeps(client)
  return {
    capability: () => checkScanCapability(client),
    async recognize({ bytes, width, height }, preferredLangs) {
      const { sessionId, page } = await deps.importImage({ bytes, width, height, thumbBase64: '' })
      try {
        return await deps.recognizePage(sessionId, page.pageId, preferredLangs)
      } finally {
        await deps.discardSession(sessionId).catch(() => {})
      }
    },
    isOffline: deps.isOfflineOcrError,
  }
}
