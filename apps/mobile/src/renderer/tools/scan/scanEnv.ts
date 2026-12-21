/**
 * Lightweight scan environment context and tip constant (zero pdf-lib / heavy imports),
 * so `tools/scan/index.ts` can lazily code-split `ScanFlow.tsx`.
 */
import type {
  ScanCapability,
  ScanImportImagePayload,
  ScanImportImageResult,
  ScanLaunchResult,
  ScanOcrLine,
  ScanResultPayload,
  ScanStagedPageResult,
  ScanZipPageEntry,
} from '@genoffice/mobile-bridge/scan'
import { createContext, createElement, useContext, type ReactNode } from 'react'
import type { HomeHost } from '../../home/homeHost'
import type { ScanFallbackKind } from './ScanUnavailableView'
import type {
  ScanBuildOptions,
  ScanBuildOutcome,
  ScanResultFile,
  ScanReviewPage,
} from './scanEngine'

/** Recorded in `prefs.tipsSeen` once the user accepts Android's first-use ML Kit notice. */
export const SCAN_MLKIT_NOTICE_TIP_ID = 'scanMlKitNotice:v1'

export type ScanPhase =
  'checking' | 'notice' | 'scanning' | 'unavailable' | 'review' | 'processing' | 'result'

/** Test / preview dependency injection hooks for ScanFlow. */
export interface ScanEnv {
  readonly checkCapability?: (host: HomeHost) => Promise<ScanCapability>
  readonly launchScanner?: (
    host: HomeHost,
    options?: { readonly sessionId?: string },
  ) => Promise<ScanLaunchResult>
  readonly importImage?: (
    host: HomeHost,
    payload: ScanImportImagePayload,
  ) => Promise<ScanImportImageResult>
  readonly readPage?: (host: HomeHost, sessionId: string, pageId: string) => Promise<Uint8Array>
  readonly recognizePage?: (
    host: HomeHost,
    sessionId: string,
    pageId: string,
    preferredLangs?: readonly string[],
  ) => Promise<ScanOcrLine[]>
  readonly discardSession?: (host: HomeHost, sessionId: string) => Promise<{ ok: boolean }>
  readonly saveCopy?: (host: HomeHost, payload: ScanResultPayload) => Promise<{ name: string }>
  readonly share?: (host: HomeHost, payload: ScanResultPayload) => Promise<{ ok: boolean }>
  readonly stageJpegOutput?: (
    host: HomeHost,
    payload: {
      readonly sessionId: string
      readonly sourcePageId?: string
      readonly bytes?: Uint8Array
    },
  ) => Promise<ScanStagedPageResult>
  readonly savePageCopy?: (
    host: HomeHost,
    payload: { readonly sessionId: string; readonly pageId: string; readonly name: string },
  ) => Promise<{ name: string }>
  readonly sharePage?: (
    host: HomeHost,
    payload: { readonly sessionId: string; readonly pageId: string; readonly name: string },
  ) => Promise<{ ok: boolean }>
  readonly exportPagesZip?: (
    host: HomeHost,
    payload: {
      readonly sessionId: string
      readonly entries: readonly ScanZipPageEntry[]
      readonly name: string
      readonly mode: 'save' | 'share'
    },
  ) => Promise<{ name: string }>
  readonly buildOutput?: (options: ScanBuildOptions) => Promise<ScanBuildOutcome>
  readonly pickPhotos?: () => Promise<readonly File[] | null>
  readonly initialPhase?: ScanPhase
  readonly initialCapability?: ScanCapability
  readonly initialPages?: readonly ScanReviewPage[]
  readonly initialResults?: readonly ScanResultFile[]
  readonly initialFallback?: ScanFallbackKind
  readonly initialProgress?: {
    readonly stage: 'ocr' | 'build'
    readonly done: number
    readonly total: number
  }
}

export interface ScanFlowProps {
  readonly host: HomeHost
  readonly onClose: () => void
}

const ScanEnvContext = createContext<ScanEnv>({})

export function ScanEnvProvider({
  value,
  children,
}: {
  readonly value: ScanEnv
  readonly children: ReactNode
}) {
  return createElement(ScanEnvContext.Provider, { value }, children)
}

export function useScanEnv(): ScanEnv {
  return useContext(ScanEnvContext)
}
