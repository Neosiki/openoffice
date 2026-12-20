import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { AppPlatform } from '@genoffice/mobile-bridge/home'
import { DocTypeIcon } from '../../components/MobileIcons'
import { EmptyState, InlineNotice, Spinner } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { useAppInfo } from '../../settings/sections/settingsHooks'
import { EditorShell } from '../../shell/EditorShell'
import type { EditorWorkspaceProps } from '../editorKind'
import type { NoteView, VoiceDocument } from './document'
import { VOICE_NOTE_EXT } from './host/files'
import { NoteText } from './note/NoteText'
import { HearingBand } from './progress/HearingBand'
import { ModelsSheet } from './progress/ModelsSheet'
import { RecordScreen } from './record/RecordScreen'
import { SettleSheet } from './record/SettleSheet'
import { StartScreen } from './start/StartScreen'
import { VoiceFrame } from './VoiceFrame'
import './voice.css'

export function VoiceWorkspace({
  doc,
  ...props
}: EditorWorkspaceProps & { readonly doc: VoiceDocument }) {
  const { t } = useMobileLocale()
  const { onBack } = props.frame
  const screen = useSyncExternalStore(doc.subscribe, doc.getScreen, doc.getScreen)
  const platform = useAppInfo(doc.host.client)?.platform ?? 'other'

  switch (screen.screen) {
    case 'start':
      return (
        <StartScreen
          doc={doc}
          service={doc.service}
          nothingRecorded={screen.nothingRecorded}
          onBack={onBack}
        />
      )
    case 'recording':
      return <RecordScreen service={doc.service} platform={platform} onBack={onBack} />
    case 'note':
      return <NoteScreen doc={doc} view={screen.view} platform={platform} {...props} />
    case 'opening':
      return (
        <VoiceFrame title={t('voiceKindLabel')} onBack={onBack}>
          <Spinner label={t('voiceOpening')} />
        </VoiceFrame>
      )
    case 'failed':
      return (
        <VoiceFrame title={t('voiceKindLabel')} onBack={onBack}>
          <EmptyState
            icon={<DocTypeIcon format="voicenote" size={32} />}
            title={t('voiceCannotOpen')}
            body={t(screen.why)}
            testId="voice-failed"
          />
        </VoiceFrame>
      )
  }
}

function NoteScreen({
  doc,
  view,
  platform,
  frame,
  mode,
  canEdit,
}: EditorWorkspaceProps & {
  readonly doc: VoiceDocument
  readonly view: NoteView
  readonly platform: AppPlatform
}) {
  const { t } = useMobileLocale()
  const { board } = doc.service
  const engine = useSyncExternalStore(board.subscribe, board.getState, board.getState)
  const [asksForModels, setAsksForModels] = useState(false)
  const saving = frame.saveState === 'saving'
  useEffect(() => {
    document.documentElement.dataset.voiceNote = ''
    return () => void delete document.documentElement.dataset.voiceNote
  }, [])

  // Right after a recording the models are asked for once. Later there is the button.
  const recorded = useRef(false)
  const { kind } = view.hearing
  const { justRecorded } = view
  useEffect(() => {
    if (justRecorded) recorded.current = true
    else if (kind === 'no-models' && recorded.current) {
      recorded.current = false
      setAsksForModels(true)
    }
  }, [kind, justRecorded])

  const notice = view.readOnly
    ? 'voiceReadOnlyNote'
    : view.damaged
      ? 'voiceDamaged'
      : view.leftOut
        ? 'voiceLeftOut'
        : null
  const { models } = engine
  return (
    <EditorShell
      {...frame}
      docTitle={`${view.title}${VOICE_NOTE_EXT}`}
      mode={mode}
      canEdit={canEdit && !view.readOnly}
      // One that has no file yet offers to be saved, and is never asked about: nothing is lost.
      saveState={saving ? 'saving' : view.saved && !view.dirty ? 'saved' : 'dirty'}
      quickActions={[
        { id: 'undo', label: t('undo'), disabled: !view.canUndo, onPress: () => doc.undo() },
        { id: 'redo', label: t('redo'), disabled: !view.canRedo, onPress: () => doc.redoStep() },
      ]}
      keyboardLockable={false}
      onFitToWidth={() => {}}
    >
      <div className="voice-note">
        {notice && <InlineNotice message={t(notice)} />}
        <HearingBand
          view={view}
          engine={engine}
          platform={platform}
          onStop={() => void doc.stopHearing()}
          onGoOn={() => void doc.goOnHearing()}
          onGetModels={() => setAsksForModels(true)}
          onSendToPc={() => void doc.share()}
        />
        <NoteText view={view} />
      </div>
      <SettleSheet
        doc={doc}
        view={view}
        saving={saving}
        platform={platform}
        onSave={frame.onSave}
      />
      <ModelsSheet
        open={asksForModels}
        bytes={Math.max(0, models.bytes - models.have)}
        onClose={() => setAsksForModels(false)}
        onGet={(fetch) => {
          setAsksForModels(false)
          void doc.goOnHearing(fetch)
        }}
      />
    </EditorShell>
  )
}
