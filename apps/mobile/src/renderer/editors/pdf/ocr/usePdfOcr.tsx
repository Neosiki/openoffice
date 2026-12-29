// Joins the reader (ocrReader.ts) to the PDF Workspace: looks at the page on screen, puts the
// notice over the pages, the entry in [⋯] and the first-use sheet, and says how it ended.
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { pdfToolsIcons } from '../../../components/icons/pdfTools'
import { iconPx } from '../../../ds'
import type { EditorQuickActionItem } from '../../../shell/EditorShell'
import type { PdfWorkspaceContext } from '../view'
import { subscribePagePresses, writingOnPages } from '../view/pagePresses'
import { ocrPagesOf } from './ocrPages'
import { PdfOcrConsentSheet, PdfOcrNotice } from './PdfOcrNotice'
import type { OcrReader } from './ocrReader'

const OcrIcon = pdfToolsIcons.ocr

/** The page has to stay on screen this long before it is looked at. */
const LOOK_DELAY_MS = 600

export interface PdfOcrChrome {
  /** Takes the place of the line over the pages; undefined while there is nothing to say. */
  readonly notice?: ReactNode
  readonly moreItems: readonly EditorQuickActionItem[]
  readonly sheet: ReactNode
  /** Text was wanted on the page on screen and there is none. */
  readonly wantText: () => void
  /** Text was looked for in the whole document without a hit. */
  readonly wantAnyText: () => void
}

/** `value`, held back while someone writes on the pages: the line must not move them then. */
function useNotUnderStroke<T>(value: T): T {
  const [shown, setShown] = useState(value)
  useEffect(() => {
    let live = true
    const settle = () => {
      if (live && !writingOnPages()) setShown(value)
    }
    settle()
    const unsubscribe = subscribePagePresses(() => setTimeout(settle, 0))
    return () => {
      live = false
      unsubscribe()
    }
  }, [value])
  return shown
}

export function usePdfOcr(reader: OcrReader, ctx: PdfWorkspaceContext): PdfOcrChrome {
  const { model, mode, currentPage, t } = ctx
  const state = useSyncExternalStore(reader.subscribe, reader.getState)
  // selections and highlights read the pages at their next render
  const pages = ocrPagesOf(model)
  useSyncExternalStore(pages.subscribe, pages.version)

  useEffect(() => {
    if (mode !== 'view') return
    const timer = setTimeout(() => void reader.look(currentPage), LOOK_DELAY_MS)
    return () => clearTimeout(timer)
  }, [reader, model, mode, currentPage])

  const wantText = useCallback(() => void reader.want(currentPage), [reader, currentPage])
  const wantAnyText = useCallback(() => void reader.want(null), [reader])
  const shown = useNotUnderStroke(state)
  const noteworthy = shown.phase !== 'idle' && shown.phase !== 'consent'
  // while reading, the way to stop is on the line over the pages
  const listed = state.phase !== 'reading' && state.refusal !== 'unsupported'

  const moreItems = useMemo(
    (): EditorQuickActionItem[] =>
      listed
        ? [
            {
              id: 'pdfOcr',
              label: t('pdfOcrMenu'),
              icon: <OcrIcon size={iconPx('m')} />,
              onPress: reader.start,
            },
          ]
        : [],
    [listed, reader, t],
  )

  return {
    notice: noteworthy ? (
      <PdfOcrNotice
        state={shown}
        t={t}
        onStart={reader.start}
        onStop={reader.stop}
        onDismiss={reader.dismiss}
      />
    ) : undefined,
    moreItems,
    sheet: <PdfOcrConsentSheet open={state.phase === 'consent'} t={t} onAnswer={reader.consent} />,
    wantText,
    wantAnyText,
  }
}
