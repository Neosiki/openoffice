// Joins "change to another format" to the PDF Workspace: its row in [⋯], the sheet, the work in the
// tools worker, and the result with [Open][Share][Save elsewhere].
import '../../../../tools/pdfTools.css'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useHomeRuntime } from '../../../../home/homeRuntime'
import { useKeepScreenOn } from '../../../../home/keepScreenOn'
import { iconPx } from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'
import type { EditorQuickActionItem } from '../../../../shell/EditorShell'
import type { ConvertFailure } from '../../../../tools/convert'
import { createPdfToolsEngine } from '../../../../tools/engine/client'
import type { PdfToolsEngine } from '../../../../tools/engine/types'
import { usePdfToolsEnv } from '../../../../tools/env'
import { ConfirmDialog } from '../../../../tools/flow/ConfirmDialog'
import { ResultSheet } from '../../../../tools/flow/ResultSheet'
import { useResultFiles } from '../../../../tools/flow/useResultFiles'
import type { EditorHost } from '../../../editorKind'
import type { PdfEditSession } from '../../edit/editSession'
import { documentReadPassword } from '../../edit/readPassword'
import { visiblePageList } from '../../edit/saveRequest'
import type { PdfWorkspaceContext } from '../../view'
import { pagesBeside } from '../../view/layout'
import { usePdfLook } from '../../view/look/lookPrefs'
import { findAddedMarks, type AddedMarks } from './addedMarks'
import { ConvertSheet } from './ConvertSheet'
import { copyingDenied, runConvert, type ConvertChoice, type Converted } from './convertRun'
import { IconConvert } from './icons'

/** Page numbers named in a message before "…". */
const NAMED_PAGES = 8

type Step =
  | { readonly at: 'choose'; readonly failure: Exclude<ConvertFailure, 'stopped'> | null }
  | { readonly at: 'work'; readonly done: number; readonly total: number }
  | { readonly at: 'result'; readonly made: Converted }

export function usePdfConvert(
  host: EditorHost,
  editSession: PdfEditSession,
  ctx: PdfWorkspaceContext,
  /** Starts reading the scanned pages. */
  recognize: () => void,
): { readonly moreItems: readonly EditorQuickActionItem[]; readonly stageExtras: ReactNode } {
  const { model, t } = ctx
  const env = usePdfToolsEnv()
  const look = usePdfLook()
  const openUntitledCopy = useHomeRuntime()?.openUntitledCopy
  const [step, setStep] = useState<Step | null>(null)
  const [asked, setAsked] = useState<'stop' | 'discard' | null>(null)
  const taken = useResultFiles(
    { client: host.client, showToast: host.showToast, openUntitledCopy },
    t,
  )
  const engine = useRef<PdfToolsEngine | null>(null)
  /** The conversion under way; another one, or none, once it was let go. */
  const current = useRef<object | null>(null)
  useKeepScreenOn(host.client, step?.at === 'work')

  // the worker holds the whole document: it goes with the sheet
  const letGo = useCallback(() => {
    current.current = null
    engine.current?.dispose()
    engine.current = null
  }, [])
  useEffect(() => letGo, [letGo])
  const close = useCallback(() => {
    letGo()
    setAsked(null)
    setStep(null)
  }, [letGo])

  const start = async (format: ConvertChoice, pages: string | undefined) => {
    const run = {}
    current.current = run
    const mine = () => current.current === run
    setStep({ at: 'work', done: 0, total: 0 })
    const end = await (async () => {
      const now = await editSession.editedBytes()
      if (!now || !mine()) return null
      engine.current ??= (env.createEngine ?? createPdfToolsEngine)()
      return runConvert(
        engine.current,
        {
          name: editSession.getSession().name,
          bytes: now.bytes,
          password: documentReadPassword(editSession.getModel()),
          format,
          pages,
        },
        (done, total) => mine() && setStep({ at: 'work', done, total }),
      )
    })().catch(() => ({ ok: false, reason: 'failed' }) as const)
    if (!mine()) return
    setAsked(null)
    if (end?.ok) {
      taken.reset()
      setStep({ at: 'result', made: end.made })
      return
    }
    // without an end an open text box has said why
    setStep({ at: 'choose', failure: end && end.reason !== 'stopped' ? end.reason : null })
  }

  const open = useCallback(async () => {
    if (await copyingDenied(model)) {
      host.showToast({ message: t('pdfConvertDenied'), tone: 'error' })
      return
    }
    // a text box still being typed in is one of the things the sheet speaks of
    const typed = editSession.services.settleDrafts()
    if (typed && !(await typed)) return
    setStep({ at: 'choose', failure: null })
  }, [editSession, host, model, t])
  const findAdded = useCallback(
    (pages: readonly number[], signal: AbortSignal, tell: (added: AddedMarks) => void) => {
      const { services, store } = editSession
      void findAddedMarks(model, services.engine, store.getSnapshot(), pages, signal, tell)
    },
    [editSession, model],
  )
  const moreItems = useMemo(
    (): EditorQuickActionItem[] => [
      {
        id: 'pdfConvert',
        label: t('pdfConvertMenu'),
        icon: <IconConvert size={iconPx('m')} />,
        onPress: () => void open(),
      },
    ],
    [open, t],
  )

  const result = step?.at === 'result' ? step.made : null
  const closeResult = useCallback(() => {
    if (taken.handled.size > 0) close()
    else setAsked('discard')
  }, [close, taken.handled])
  const stop = () => {
    letGo()
    host.showToast(t('pdfToolsStopped'))
    setStep({ at: 'choose', failure: null })
  }
  const askStop = useCallback(() => setAsked('stop'), [])

  let sheet: ReactNode = null
  if (step && result) {
    const { asPictures, leftOut, file } = result
    const named = (key: MobileStringKey, pages: readonly number[]) =>
      pages.length > 0
        ? [
            t(key, {
              pages:
                pages.slice(0, NAMED_PAGES).join(', ') + (pages.length > NAMED_PAGES ? ' …' : ''),
            }),
          ]
        : []
    sheet = (
      <ResultSheet
        files={[file]}
        notes={[
          ...named('pdfConvertAsPictures', asPictures),
          ...named('pdfConvertLeftOut', leftOut),
          ...(model.encrypted ? [t('pdfConvertNoPassword')] : []),
        ]}
        busy={taken.busy}
        canOpen={taken.canOpen}
        onOpen={() => void taken.open(file).then((opened) => opened && close())}
        onShare={() => void taken.share(file, [0])}
        onSave={() => void taken.save(file, [0])}
        onZipShare={() => {}}
        onZipSave={() => {}}
        onClose={closeResult}
      />
    )
  } else if (step) {
    const pages = visiblePageList(editSession.store.getSnapshot(), model.pages.length)
    const { first, last } = pagesBeside(
      Math.max(0, pages.indexOf(ctx.currentPage)),
      look.view === 'text' && ctx.mode === 'view' ? 'one' : look.spread,
      pages.length,
    )
    sheet = (
      <ConvertSheet
        pageCount={pages.length}
        currentPages={first === last ? `${first + 1}` : `${first + 1}-${last + 1}`}
        work={step.at === 'work' ? step : null}
        failure={step.at === 'choose' ? step.failure : null}
        findAdded={findAdded}
        t={t}
        onStart={(format, chosen) => void start(format, chosen)}
        onChanged={() => setStep({ at: 'choose', failure: null })}
        onRecognize={() => {
          close()
          recognize()
        }}
        onStop={stop}
        onClose={step.at === 'work' ? askStop : close}
      />
    )
  }

  return {
    moreItems,
    stageExtras: (
      <>
        {sheet}
        {asked && (
          <ConfirmDialog
            testId={`pdf-convert-${asked}`}
            message={t(asked === 'stop' ? 'pdfToolsStopConfirm' : 'pdfToolsDiscardConfirm')}
            cancelLabel={t(asked === 'stop' ? 'pdfToolsContinue' : 'pdfToolsCancel')}
            actionLabel={t(asked === 'stop' ? 'pdfToolsStop' : 'pdfToolsClose')}
            danger
            onCancel={() => setAsked(null)}
            onAction={close}
          />
        )}
      </>
    ),
  }
}
