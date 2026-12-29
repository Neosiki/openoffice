// Handwriting in the find bar: what the bar asks for its hits, and the line under it that offers
// to fetch the model once, with the sheet that explains it.
import './words.css'
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { IconClose } from '../../../../../components/MobileIcons'
import { Button, IconButton, iconPx } from '../../../../../ds'
import type { PdfEditSession } from '../../../edit/editSession'
import { pdfPageGeom, type PdfWorkspaceChrome, type PdfWorkspaceContext } from '../../../view'
import type { PdfWritingSearch } from '../../../view/PdfSearchBar'
import { grownPageGeom, growthOf } from '../../../view/pageGrowth'
import { usePagesStay } from '../../../view/usePagesStay'
import { savedInkStoreFor } from '../layer'
import { WritingFinder, type FinderSource } from './writingFinder'
import { documentWriting } from './writingModel'
import { WritingModelSheet } from './WritingModelSheet'

/** Documents in which the offer was closed, while the app runs. */
const declined = new Set<string>()

export function useFindWriting(
  session: PdfEditSession,
  ctx: PdfWorkspaceContext,
): PdfWorkspaceChrome {
  const { t, lang, currentPage, model } = ctx
  const { services, store } = session
  const writing = documentWriting(services)
  const latest = useRef({ lang, currentPage, model })
  latest.current = { lang, currentPage, model }

  const finder = useMemo(() => {
    if (!writing) return null
    const source = (): FinderSource => {
      const { lang, currentPage, model } = latest.current
      const edits = store.getSnapshot()
      return {
        model,
        edits,
        saved: savedInkStoreFor(model, services.engine),
        geomOf: (page) =>
          grownPageGeom(
            pdfPageGeom(model, page, edits.rotations.get(page) ?? 0),
            growthOf(edits.margins?.get(page)),
          ),
        nearPage: currentPage,
        lang,
      }
    }
    return new WritingFinder(source, store.subscribe, writing.model)
  }, [writing, services, store])

  const [asking, setAsking] = useState(false)
  const close = useCallback(() => setAsking(false), [])
  const { docKey } = session.getSession()

  const search = useMemo((): PdfWritingSearch | undefined => {
    if (!finder) return undefined
    return {
      subscribe: finder.subscribe,
      version: finder.version,
      open: finder.open,
      hits: finder.hits,
      busy: finder.busy,
      offer: (
        <FindWritingOffer
          finder={finder}
          isGetting={() => writing!.model.view.phase === 'getting'}
          t={t}
          isDeclined={() => declined.has(docKey)}
          onAsk={() => setAsking(true)}
          onDecline={() => void declined.add(docKey)}
        />
      ),
    }
  }, [finder, writing, docKey, t])

  return {
    writingSearch: search,
    stageExtras: writing && (
      <WritingModelSheet
        open={asking}
        model={writing.model}
        t={t}
        showToast={services.showToast}
        onReady={close}
        onClose={close}
      />
    ),
  }
}

function FindWritingOffer({
  finder,
  isGetting,
  isDeclined,
  t,
  onAsk,
  onDecline,
}: {
  readonly finder: WritingFinder
  readonly isGetting: () => boolean
  readonly isDeclined: () => boolean
  readonly t: PdfWorkspaceContext['t']
  readonly onAsk: () => void
  readonly onDecline: () => void
}) {
  const [closed, setClosed] = useState(isDeclined)
  const needed = useSyncExternalStore(finder.subscribe, finder.needsModel)
  const getting = useSyncExternalStore(finder.subscribe, isGetting)
  if (!needed || closed) return null
  const close = () => {
    setClosed(true)
    onDecline()
  }
  return <OfferLine getting={getting} t={t} onAsk={onAsk} onClose={close} />
}

function OfferLine({
  getting,
  t,
  onAsk,
  onClose,
}: {
  readonly getting: boolean
  readonly t: PdfWorkspaceContext['t']
  readonly onAsk: () => void
  readonly onClose: () => void
}) {
  const ref = usePagesStay()
  return (
    <div ref={ref} className="m-pdf-words-offer" data-testid="pdf-words-offer">
      {getting ? (
        <span className="m-pdf-words-note" role="status">
          {t('pdfWordsGetting')}
        </span>
      ) : (
        <Button variant="ghost" onClick={onAsk} data-testid="pdf-words-offer-find">
          {t('pdfWordsFind')}
        </Button>
      )}
      <IconButton
        label={t('pdfWordsFindClose')}
        icon={<IconClose size={iconPx('m')} />}
        onClick={onClose}
        data-testid="pdf-words-offer-close"
      />
    </div>
  )
}
