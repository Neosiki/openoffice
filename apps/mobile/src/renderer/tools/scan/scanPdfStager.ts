/**
 * The native side of `buildScanOutput`'s disk path for PDFs: pages staged in one scan
 * session, the finished file written there, and the session dropped when that fails.
 */
import {
  assembleScanPdfOutput,
  discardScanSession,
  noteScanPdfFallback,
  readScanPageHead,
  stageScanDraftPdfPage,
  type ScanQuality,
} from '@genoffice/mobile-bridge/scan'
import type { HomeHost } from '../../home/homeHost'
import type { ScanEnv } from './scanEnv'
import type { ScanPdfStager } from './scanEngine'

export interface DraftPdfStager extends ScanPdfStager {
  /** The session holding what was staged so far; the caller drops it when it is done. */
  readonly sessionId: string | null
}

export function createDraftPdfStager(
  host: HomeHost,
  env: ScanEnv,
  draftId: string,
  quality: ScanQuality,
): DraftPdfStager | undefined {
  if (env.createPdfStager) return env.createPdfStager(host, draftId, quality)
  // A preview or test that renders its own pages has nothing staged on the native side.
  if (env.renderDraftPage) return undefined
  const { client } = host
  let sessionId: string | null = null
  const session = () => {
    if (!sessionId) throw new Error('no staged scan session')
    return sessionId
  }
  return {
    get sessionId() {
      return sessionId
    },
    async stagePage(page, headBytes) {
      const staged = await stageScanDraftPdfPage(client, {
        draftId,
        pageId: page.pageId,
        quality,
        headBytes,
        ...(sessionId ? { sessionId } : {}),
      })
      if (staged) sessionId = staged.sessionId
      return staged
    },
    readHead: (pageId, length) => readScanPageHead(client, session(), pageId, length),
    async assemble(plan) {
      const id = session()
      const done = await assembleScanPdfOutput(client, { sessionId: id, ...plan })
      return { ...done, sessionId: id }
    },
    giveUp(reason, pages) {
      const id = sessionId
      sessionId = null
      if (id) void discardScanSession(client, id).catch(() => undefined)
      void noteScanPdfFallback(client, pages, reason).catch(() => undefined)
    },
  }
}
