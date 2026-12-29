// The document's text alone, set to the width of the screen: what [Text only] shows in place of
// the pages while viewing (startPdfDocument.tsx). FlowColumn.tsx draws it.
import { forwardRef, useCallback } from 'react'
import type { Lang, Params } from '@genoffice/i18n'
import type { MobileStringKey } from '../../../../i18n/strings'
import type { TapeCover } from '../../features/ink/tape/useTapeCover'
import { setPdfLook, type PdfLook } from '../look/lookPrefs'
import type { PdfOpenedDocument } from '../model'
import type { PdfPageHits } from '../PdfViewer'
import { FlowColumn } from './FlowColumn'

export interface PdfTextViewHandle {
  scrollToPage(pageIndex: number): void
  /** The words under this box of the page (PDF user space); the page where it has none. */
  scrollToPageRect(pageIndex: number, rect: readonly [number, number, number, number]): void
}

export interface PdfTextViewProps {
  readonly model: PdfOpenedDocument
  /** The page to begin at: the one that was looked at. */
  readonly startPage: number
  readonly paper: PdfLook['paper']
  readonly lang: Lang
  readonly t: (key: MobileStringKey, params?: Params) => string
  /** 0-based original page index, like every page here. */
  readonly onCurrentPageChange: (pageIndex: number) => void
  readonly onOpenExternalUrl?: (url: string) => void
  /** What was searched for, by page. */
  readonly hits?: ReadonlyMap<number, PdfPageHits>
  /** The page being read is a scan: its text could be recognized. Asked once for a document. */
  readonly onNoText?: (pageIndex: number) => void
  /** Tape over the pages covers the same words here. Null for a document without any. */
  readonly tape?: TapeCover | null
  /** Drawn over the text by a feature (the sentence being read aloud). */
  readonly spoken?: {
    readonly pageIndex: number
    readonly block: string
    readonly start: number
    readonly end: number
  } | null
}

export const PdfTextView = forwardRef<PdfTextViewHandle, PdfTextViewProps>(
  function PdfTextView(props, ref) {
    const { onCurrentPageChange } = props
    const onShowPage = useCallback(
      (pageIndex: number) => {
        onCurrentPageChange(pageIndex)
        setPdfLook({ view: 'pages' })
      },
      [onCurrentPageChange],
    )
    return <FlowColumn {...props} ref={ref} onShowPage={onShowPage} />
  },
)
