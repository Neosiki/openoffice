// The edit frame's side of writing with a pen while no tool is on (spec S4, penDirectWrite.ts), in
// view mode and in edit mode alike: which tool the pen starts, what on a page keeps its own
// presses, when a certificate-signed file keeps the pen out, and the first-time hint
// "a pen writes at once, a finger scrolls and zooms" (mockup 14). The hint shows once per device,
// only in view mode of a writable document on a device that has seen a pen, and only while no
// other notice, tip or sheet is on screen (one notice at a time); [Got it] or the first stroke
// written from view mode puts it away for good.
import './penDirect.css'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { DocumentMode } from '@genoffice/mobile-bridge/view-edit-gate'
import { iconPx } from '../../../ds'
import type { MobileStringKey } from '../../../i18n/strings'
import { IconInkFountain } from '../features/ink/icons'
import { useInkEngine } from '../features/ink/layer'
import type { PdfInkState } from '../features/ink/types'
import type { PdfOpenedDocument } from '../view'
import type { PdfEditSession } from './editSession'
import {
  createPenDirectWriter,
  PEN_PRESS_TARGETS,
  type PenDirectTool,
  type PenDirectWriter,
} from './penDirectWrite'
import { hasIntactSignature } from './signatureRisk'
import type { PdfToolId } from './types'

/** localStorage key: the view-mode pen hint was put away (device only). */
export const PEN_DIRECT_HINT_KEY = 'ieum.mobile.pdf.penDirectHint'

/** Anything else that speaks to the user now; the hint waits for it to go. */
const OTHER_NOTICES = [
  '[data-testid="mobile-toast"]',
  '[data-testid="home-run-tip"]',
  '[data-testid="editor-notice-banner"]',
  // a pen taps strokes while a recording is listened to
  '[data-testid="pdf-listen-bar"]',
  // it would lie over this bar, and the text without the pages takes no pen
  '[data-testid="pdf-aloud-bar"]',
  '[data-testid="pdf-text-view"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[aria-modal="true"]',
].join(', ')

function hintPutAway(): boolean {
  try {
    return window.localStorage.getItem(PEN_DIRECT_HINT_KEY) !== null
  } catch {
    return true
  }
}

function putHintAway(): void {
  try {
    window.localStorage.setItem(PEN_DIRECT_HINT_KEY, '1')
  } catch {
    // a device without storage shows the hint again next time
  }
}

const signedModels = new WeakMap<PdfOpenedDocument, boolean>()
/** Whether a certificate signature of the file still holds (read once per document model). */
function signedFile(model: PdfOpenedDocument): boolean {
  let signed = signedModels.get(model)
  if (signed === undefined) {
    signed = hasIntactSignature(model.originalBytes)
    signedModels.set(model, signed)
  }
  return signed
}

/** What answers its own presses in edit mode: a placed signature, a mark, a new link, their handles… */
const OWN_PRESSES =
  'button, input, textarea, select, [contenteditable], [role="button"], .m-pdf-form-place, .m-pdf-sign-catch'

/** The writing tool a pen starts while none is on: the last one used, else the pen (spec S4). */
export function penDirectTool(lastTool: PdfInkState['lastTool']): PenDirectTool {
  return lastTool === 'handHighlighter' || lastTool === 'highlighter' ? lastTool : 'pen'
}

export interface PenDirectInput {
  readonly session: PdfEditSession
  readonly model: PdfOpenedDocument
  readonly mode: DocumentMode
  readonly canEdit: boolean
  readonly t: (key: MobileStringKey) => string
  readonly enterEdit: () => void
  readonly ink: PdfInkState
  readonly setActiveTool: (tool: PdfToolId | null) => void
  /** Edit mode with no tool on, and nothing else that takes the page (redaction, an open text box). */
  readonly bareEdit: boolean
}

export interface PenDirectChrome {
  /** The viewer's pen handler, in view mode and in edit mode with no tool on. */
  readonly writer: PenDirectWriter | undefined
  /** The first-time hint, drawn in the stage. */
  readonly hint: ReactNode
}

export function usePenDirectWrite(input: PenDirectInput): PenDirectChrome {
  const latest = useRef(input)
  useLayoutEffect(() => {
    latest.current = input
  })
  const [putAway, setPutAway] = useState(hintPutAway)
  const signedNoticed = useRef(false)

  const [writer] = useState(() =>
    createPenDirectWriter({
      verdict(pageIndex, target) {
        const { mode, canEdit, model, session, bareEdit } = latest.current
        if (!canEdit || !(mode === 'view' || bareEdit)) return 'off'
        // the notice sends the person to edit mode to write: there the pen does (a save asks)
        if (mode === 'view' && signedFile(model)) return 'signed'
        const own = bareEdit ? target?.closest(OWN_PRESSES) : null
        if (own && !own.matches(PEN_PRESS_TARGETS)) return 'off'
        // a page marked for deletion takes no new drawings
        return session.store.getSnapshot().deleted.has(pageIndex) ? 'off' : 'write'
      },
      signedNotice() {
        if (signedNoticed.current) return
        signedNoticed.current = true
        const { session, t } = latest.current
        session.services.showToast(t('pdfInkDirectSigned'))
      },
      startWriting() {
        const { mode, enterEdit, setActiveTool, ink } = latest.current
        const tool = penDirectTool(ink.lastTool)
        // this pen writes strokes: a shape left picked would take the first one
        ink.setShape(null)
        if (mode === 'view') enterEdit()
        setActiveTool(tool)
        return tool
      },
      startForm() {
        const { mode, enterEdit, setActiveTool } = latest.current
        if (mode === 'view') enterEdit()
        setActiveTool(null)
      },
      wrote() {
        putHintAway()
        setPutAway(true)
      },
    }),
  )
  useEffect(() => () => writer.dispose(), [writer])
  // every render may be the one that drew edit mode's page surfaces
  useEffect(() => {
    writer.flush()
  })

  const { mode, canEdit, model, ink, t, bareEdit } = input
  const listens = mode === 'view' || bareEdit
  const penWrites = listens && canEdit && ink.penPrefs.penSeen
  // the pen's first stroke should not wait for the handwriting engine
  useInkEngine(penWrites)

  const wanted = penWrites && mode === 'view' && !putAway && !signedFile(model)
  const [clear, setClear] = useState(false)
  useEffect(() => {
    if (!wanted || typeof document === 'undefined') return
    const check = () => setClear(document.querySelector(OTHER_NOTICES) === null)
    check()
    if (typeof MutationObserver !== 'function') return
    const observer = new MutationObserver(check)
    observer.observe(document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [wanted])

  const hint =
    wanted && clear ? (
      <div className="m-pdf-pen-hint" role="status" data-testid="pdf-pen-direct-hint">
        <IconInkFountain size={iconPx('m')} />
        <span className="m-pdf-pen-hint-text">{t('pdfInkDirectHint')}</span>
        <button
          type="button"
          className="m-pdf-pen-hint-ok"
          data-testid="pdf-pen-direct-hint-ok"
          onClick={() => {
            putHintAway()
            setPutAway(true)
          }}
        >
          {t('pdfInkDirectHintOk')}
        </button>
      </div>
    ) : null

  return { writer: listens ? writer : undefined, hint }
}
