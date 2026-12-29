/**
 * What the result sheet does with a file that is only in memory: open it as a new document,
 * share it, save it elsewhere. Used by the tools and by "change to another format".
 */
import { useEffect, useRef, useState } from 'react'
import {
  bytesToBase64,
  savePdfToolResultCopy,
  sharePdfToolResult,
} from '@genoffice/mobile-bridge/pdf-tools'
import { isMobileCommandError, type MobileClient } from '@genoffice/mobile-bridge/transport'
import type { ToastRequest } from '../../components/Toast'
import type { HomeHost } from '../../home/homeHost'
import type { MobileStringKey } from '../../i18n'
import type { ToolResultFile } from '../engine/types'
import { useEditorOpens } from '../env'
import { formatOf } from './format'

const isCancelled = (err: unknown) => isMobileCommandError(err) && err.code === 'USER_CANCELLED'

export interface ResultHost {
  readonly client: MobileClient
  showToast(input: ToastRequest | string): void
  readonly openUntitledCopy?: HomeHost['openUntitledCopy']
}

export function useResultFiles(host: ResultHost, t: (key: MobileStringKey) => string) {
  const editorOpens = useEditorOpens()
  /** Places of the files that were shared or saved. */
  const [handled, setHandled] = useState<ReadonlySet<number>>(new Set())
  const [busy, setBusy] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const failed = (key: MobileStringKey) => host.showToast({ message: t(key), tone: 'error' })
  const whileBusy = async (work: () => Promise<void>, failure: MobileStringKey) => {
    setBusy(true)
    try {
      await work()
    } catch (err) {
      if (!isCancelled(err)) failed(failure)
    } finally {
      if (mounted.current) setBusy(false)
    }
  }
  const done = (indices: readonly number[]) => setHandled((old) => new Set([...old, ...indices]))

  return {
    handled,
    busy,
    setBusy,
    /** Other files came: none of them was taken yet. */
    reset: () => setHandled(new Set()),
    canOpen(file: ToolResultFile): boolean {
      const format = formatOf(file)
      return host.openUntitledCopy !== undefined && format !== null && editorOpens(format)
    },
    /** Whether it is open now. */
    async open(file: ToolResultFile): Promise<boolean> {
      const format = formatOf(file)
      if (!host.openUntitledCopy || !format) return false
      try {
        const bytesBase64 = bytesToBase64(file.bytes)
        return (await host.openUntitledCopy({ format, name: file.name, bytesBase64 })) !== false
      } catch (err) {
        if (!isCancelled(err)) failed('pdfToolsErrFailed')
        return false
      }
    },
    /** `indices`: which of the files it stands for (a ZIP: all). */
    share: (file: ToolResultFile, indices: readonly number[]) =>
      whileBusy(async () => {
        if ((await sharePdfToolResult(host.client, file)).ok !== false) done(indices)
      }, 'pdfToolsShareFailed'),
    save: (file: ToolResultFile, indices: readonly number[]) =>
      whileBusy(async () => {
        await savePdfToolResultCopy(host.client, file)
        done(indices)
        host.showToast(t('pdfToolsSaved'))
      }, 'pdfToolsSaveFailed'),
  }
}
