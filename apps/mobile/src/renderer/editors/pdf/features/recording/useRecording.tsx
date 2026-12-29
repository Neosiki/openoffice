// Joins the recording of the open PDF to its screens: the bar's [Record] while editing, and the
// line over the pages. Both render when what the recorder does changes, not with its time.
import { useMemo, useSyncExternalStore, type ReactNode } from 'react'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import type { PdfFeatureContext } from '../../edit/types'
import type { PdfWorkspaceContext } from '../../view'
import type { InkRecordButton } from '../ink/types'
import {
  documentRecorderOf,
  RECORDING_OFF,
  type DocumentRecorder,
  type RecordingPhase,
} from './documentRecorder'
import { isLineWanted, phaseText, RecordingLine, RecordingWindow } from './RecordingViews'

const never = () => () => {}
const nothing = () => RECORDING_OFF

const usePhaseOf = (recorder: DocumentRecorder | null): RecordingPhase =>
  useSyncExternalStore(recorder?.subscribe ?? never, recorder?.getPhase ?? nothing)

/** Undefined where nothing can be recorded: the bar has no place for it then. */
export function useRecordButton(ctx: PdfFeatureContext): InkRecordButton | undefined {
  const { editing, lang, t, services } = ctx
  const recorder = documentRecorderOf(services)
  const phase = usePhaseOf(recorder)
  return useMemo(() => {
    if (!recorder || !editing) return undefined
    const { state } = phase
    const off = state === 'off'
    return {
      label: t(off ? 'pdfRecordTool' : (phaseText(phase) ?? 'voiceRecording')),
      state: off ? 'off' : state === 'recording' ? 'on' : 'paused',
      time: off ? null : recorder.time,
      onPress: () => void recorder.begin(lang),
      panel: off ? null : <RecordingWindow recorder={recorder} t={t} />,
    }
  }, [recorder, editing, phase, lang, t])
}

export function useRecordingLine(
  recorder: DocumentRecorder | null,
  client: MobileClient,
  { mode, t }: PdfWorkspaceContext,
): ReactNode {
  const phase = usePhaseOf(recorder)
  const editing = mode === 'edit'
  if (!recorder || !isLineWanted(phase, editing)) return undefined
  return <RecordingLine recorder={recorder} editing={editing} client={client} t={t} />
}
