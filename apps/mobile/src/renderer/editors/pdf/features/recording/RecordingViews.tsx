// The screens of a recording that runs (documentRecorder.ts): the window of the bar's [Record], and
// the one line over the pages. The line is there while the document is only looked at, as there is
// no bar then, and asks what the recorder asks. The time changes in place, several times a second:
// nothing else is drawn with it.
import '../../../voice/voice.css'
import './recording.css'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import { Button, InlineNotice } from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'
import { useAppInfo } from '../../../../settings/sections/settingsHooks'
import { Questions } from '../../../voice/record/Questions'
import type { PdfFeatureContext } from '../../edit/types'
import { usePagesStay } from '../../view/usePagesStay'
import type { DocumentRecorder, RecordingPhase } from './documentRecorder'

type T = PdfFeatureContext['t']

export const usePhase = (recorder: DocumentRecorder): RecordingPhase =>
  useSyncExternalStore(recorder.subscribe, recorder.getPhase, recorder.getPhase)

function RecordingTime({ recorder }: { readonly recorder: DocumentRecorder }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const show = () => {
      const text = recorder.time.read()
      if (ref.current && ref.current.textContent !== text) ref.current.textContent = text
    }
    show()
    return recorder.time.subscribe(show)
  }, [recorder])
  return (
    <span ref={ref} className="m-pdf-record-time" dir="ltr" data-testid="pdf-record-time">
      {recorder.time.read()}
    </span>
  )
}

/** What it does, when it is not simply recording. */
export function phaseText({ state, waitsForPerson }: RecordingPhase): MobileStringKey | null {
  switch (state) {
    case 'starting':
      return 'voiceStarting'
    case 'paused':
      return 'voicePaused'
    case 'held':
      return waitsForPerson ? 'voiceWaitingYou' : 'voiceWaitingMicrophone'
    case 'ending':
      return 'voiceFinishing'
    default:
      return null
  }
}

/** Inside the window that the bar opens. */
export function RecordingWindow({
  recorder,
  t,
}: {
  readonly recorder: DocumentRecorder
  readonly t: T
}) {
  const phase = usePhase(recorder)
  const text = phaseText(phase)
  const busy = phase.state === 'starting' || phase.state === 'ending'
  return (
    <div
      className="m-pdf-record"
      role="group"
      aria-label={t('pdfRecordTool')}
      data-testid="pdf-record"
    >
      <div className="m-pdf-ink-window-head">
        <span className="m-pdf-ink-window-title">{t('pdfRecordTool')}</span>
        <span className="m-pdf-ink-window-hint" role="status">
          {t(text ?? 'pdfRecordHint')}
        </span>
      </div>
      <div className="m-pdf-record-row">
        <span className="m-pdf-record-now">
          <span className="m-pdf-record-dot" data-live={phase.state === 'recording' || undefined} />
          <RecordingTime recorder={recorder} />
        </span>
        <span className="m-pdf-record-buttons">
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void recorder.send({ type: phase.stands ? 'resume' : 'pause' })}
            data-testid="pdf-record-pause"
          >
            {t(phase.stands ? 'voiceResume' : 'pdfRecordPause')}
          </Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => void recorder.send({ type: 'finish' })}
            data-testid="pdf-record-finish"
          >
            {t('pdfRecordFinish')}
          </Button>
        </span>
      </div>
    </div>
  )
}

/** Whether the line has something to say; the caller gives it the one place over the pages. */
export const isLineWanted = ({ state, asks }: RecordingPhase, editing: boolean): boolean =>
  asks || (!editing && state !== 'off')

function Asked({
  recorder,
  client,
}: {
  readonly recorder: DocumentRecorder
  readonly client: MobileClient
}) {
  const platform = useAppInfo(client)?.platform ?? 'other'
  // the length of what followed the break grows
  useSyncExternalStore(recorder.subscribe, recorder.time.read)
  const status = recorder.status()
  return (
    status && (
      <Questions
        status={status}
        fromMs={0}
        platform={platform}
        order={(request) => void recorder.send(request)}
      />
    )
  )
}

export function RecordingLine({
  recorder,
  editing,
  client,
  t,
}: {
  readonly recorder: DocumentRecorder
  readonly editing: boolean
  readonly client: MobileClient
  readonly t: T
}) {
  const phase = usePhase(recorder)
  const ref = usePagesStay()
  return (
    <div ref={ref} className="m-pdf-record-line" data-testid="pdf-record-line">
      {!editing && (
        <InlineNotice
          message={
            <>
              {t(phaseText(phase) ?? 'voiceRecording')} <RecordingTime recorder={recorder} />
            </>
          }
          action={
            <Button
              variant="secondary"
              disabled={phase.state === 'starting' || phase.state === 'ending'}
              onClick={() => void recorder.send({ type: 'finish' })}
              data-testid="pdf-record-line-finish"
            >
              {t('pdfRecordFinish')}
            </Button>
          }
        />
      )}
      {phase.asks && <Asked recorder={recorder} client={client} />}
    </div>
  )
}
