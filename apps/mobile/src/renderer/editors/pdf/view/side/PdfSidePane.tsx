// The reference pane of wide windows: another place of the same document, to look at while writing.
// It is read only: pages, zoom and links. What is not saved yet shows in it too.
import { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { Params } from '@genoffice/i18n'
import { IconClose } from '../../../../components/MobileIcons'
import { IconButton, iconPx } from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'
import type { PdfOpenedDocument } from '../model'
import { resolveDestPageIndex } from '../outline'
import {
  PdfViewer,
  type PdfPageOverlayContext,
  type PdfViewerHandle,
  type PdfViewerProps,
  type PdfViewState,
} from '../PdfViewer'
import type { PdfPageMarks } from '../thumbs/pageMarks'
import { IconSideSwap } from './icons'
import './side.css'
import { SideMarks } from './SideMarks'
import { useSettled } from './useSettled'

export interface PdfSidePaneHandle {
  getCurrentPage(): number
  scrollToPage(pageIndex: number): void
}

/** How the pages look now, the unsaved changes with them. */
type Looks = Pick<
  PdfViewerProps,
  'rotationDeltas' | 'pageGrowth' | 'pageSlots' | 'annotationMode' | 'hiddenAnnotIds'
> & { readonly marks?: PdfPageMarks }

export const PdfSidePane = forwardRef<
  PdfSidePaneHandle,
  {
    readonly model: PdfOpenedDocument
    readonly looks: Looks
    readonly darkPaper: boolean
    /** Where it was left, when it made room for the AI. */
    readonly initialView: PdfViewState
    readonly onViewChange: (view: PdfViewState) => void
    readonly penDown?: () => boolean
    readonly labels: PdfViewerProps['labels']
    readonly t: (key: MobileStringKey, params?: Params) => string
    readonly onOpenExternalUrl: (url: string) => void
    readonly onSwap: () => void
    readonly onClose: () => void
  }
>(function PdfSidePane(
  {
    model,
    looks,
    darkPaper,
    initialView,
    onViewChange,
    penDown,
    labels,
    t,
    onOpenExternalUrl,
    onSwap,
    onClose,
  },
  ref,
) {
  const viewerRef = useRef<PdfViewerHandle>(null)
  const [current, setCurrent] = useState(initialView.anchorPage)
  const { marks, rotationDeltas, pageGrowth, pageSlots, annotationMode, hiddenAnnotIds } = looks
  const now = useMemo(
    () => ({ marks, rotationDeltas, pageGrowth, pageSlots, annotationMode, hiddenAnnotIds }),
    [marks, rotationDeltas, pageGrowth, pageSlots, annotationMode, hiddenAnnotIds],
  )
  const { marks: shownMarks, ...pages } = useSettled(now, penDown)
  const scrollToPage = useCallback(
    (pageIndex: number) => viewerRef.current?.scrollToPage(pageIndex),
    [],
  )
  useImperativeHandle(
    ref,
    () => ({
      getCurrentPage: () => viewerRef.current?.getCurrentPage() ?? current,
      scrollToPage,
    }),
    [current, scrollToPage],
  )
  const goToDest = useCallback(
    async (dest: unknown) => {
      const index = await resolveDestPageIndex(model.proxy, dest)
      if (index !== null) scrollToPage(index)
    },
    [model, scrollToPage],
  )
  const overlay = useCallback(
    (page: PdfPageOverlayContext) =>
      shownMarks && page.rendered && shownMarks.on(page.pageIndex).length > 0 ? (
        <SideMarks page={page} marks={shownMarks} darkPaper={darkPaper} />
      ) : null,
    [shownMarks, darkPaper],
  )
  const order = pages.pageSlots?.order
  const count = order?.length ?? model.pages.length
  const position = order ? Math.max(0, order.indexOf(current)) : current
  return (
    <aside className="m-pdf-side" aria-label={t('pdfLookSidePane')} data-testid="pdf-side">
      <header className="m-pdf-side-head">
        <h2 className="m-pdf-side-title">{t('pdfLookSidePane')}</h2>
        <span
          className="m-pdf-side-page"
          aria-label={t('pdfViewPageIndicator', { page: position + 1, count })}
          data-testid="pdf-side-page"
        >
          {position + 1} / {count}
        </span>
        <IconButton
          label={t('pdfLookSwap')}
          icon={<IconSideSwap size={iconPx('m')} />}
          onClick={onSwap}
          data-testid="pdf-side-swap"
        />
        <IconButton
          label={t('readersClose')}
          icon={<IconClose size={iconPx('m')} />}
          onClick={onClose}
          data-testid="pdf-side-close"
        />
      </header>
      <PdfViewer
        ref={viewerRef}
        secondary
        model={model}
        darkPaper={darkPaper}
        initialView={initialView}
        onViewChange={onViewChange}
        onCurrentPageChange={setCurrent}
        doubleTapFits
        onGoToDest={(dest) => void goToDest(dest)}
        onOpenExternalUrl={onOpenExternalUrl}
        renderPageOverlay={overlay}
        penDown={penDown}
        labels={labels}
        {...pages}
      />
    </aside>
  )
})
