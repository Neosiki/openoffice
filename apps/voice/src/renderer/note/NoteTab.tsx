/** The tab of a note: its saving, what the engine is at, and what becomes of a new recording. */
import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { useAutoSavePref } from '@genoffice/ui'
import { speakerNames } from '@genoffice/voice-note'
import { Button } from '../components/controls'
import { Frame } from '../components/Frame'
import { ModelsDialog } from '../dialogs/ModelsDialog'
import { SettleDialog } from '../dialogs/SettleDialog'
import { useI18n, type StringKey } from '../i18n/locale'
import { HearingBar } from '../progress/HearingBar'
import { useModels } from '../progress/use-models'
import type { NoteView, OpenNote } from './open-note'
import { TextView } from './TextView'

const AUTO_SAVE_AFTER_MS = 2_000

/** In a field the keys belong to what is typed there. */
const inField = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('input, textarea, [contenteditable]') !== null

export function NoteTab({ open, view }: { open: OpenNote; view: NoteView }): ReactElement {
  const { t } = useI18n()
  const models = useModels()
  const [getting, setGetting] = useState(false)
  const [discardError, setDiscardError] = useState(false)
  const [autoSave, setAutoSave] = useAutoSavePref('voice.autoSave', window.voiceApi)

  const { look } = models
  const askForModels = useCallback(async () => {
    if (await look().catch(() => true)) await window.voiceApi.goOnHearing()
    else setGetting(true)
  }, [look])

  // What a new recording becomes is settled first; writing down asks after that.
  const [settled, setSettled] = useState(false)
  const needsModels = view.hearing.kind === 'no-models'
  useEffect(() => {
    if (!settled || !needsModels) return
    setSettled(false)
    void askForModels()
  }, [settled, needsModels, askForModels])
  useEffect(() => {
    if (getting && models.missing.length === 0) setGetting(false)
  }, [getting, models.missing])

  const { dirty, filePath, unsavedSound, note } = view
  useEffect(() => {
    if (!autoSave || !dirty || filePath === null || unsavedSound) return
    const timer = setTimeout(() => void open.save('save', true), AUTO_SAVE_AFTER_MS)
    return () => clearTimeout(timer)
  }, [autoSave, dirty, filePath, unsavedSound, note, open])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || inField(event.target)) return
      const back = event.code === 'KeyZ' && !event.shiftKey
      const forth = event.code === 'KeyY' || (event.code === 'KeyZ' && event.shiftKey)
      if (!back && !forth) return
      event.preventDefault()
      if (back) open.undoStep()
      else open.redoStep()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const save = async () => {
    const { justRecorded } = view
    if ((await open.save('save')).ok && justRecorded) setSettled(true)
  }
  const later = async () => {
    await open.keepForLater()
    setSettled(true)
  }
  const discard = async () => {
    setDiscardError(false)
    // The start screen, or the note as it was, comes by itself.
    await window.voiceApi.discardRecording().catch(() => setDiscardError(true))
  }

  const said: StringKey[] = []
  if (view.readOnly) said.push('readOnlyNote')
  if (view.damaged) said.push('damaged')
  if (view.leftOut) said.push('leftOut')
  if (view.soundMissing) said.push('soundMissing')

  const unsaved = filePath === null || unsavedSound !== null
  const state: StringKey = view.saving
    ? 'saving'
    : unsaved
      ? 'notSaved'
      : dirty
        ? 'changed'
        : 'saved'
  const people = speakerNames(note.transcript, { speaker: String }).size

  return (
    <Frame
      quick={{
        onSave: view.readOnly ? undefined : () => void save(),
        onUndo: view.canUndo ? () => open.undoStep() : undefined,
        onRedo: view.canRedo ? () => open.redoStep() : undefined,
        autoSave: { on: autoSave, set: setAutoSave },
      }}
      status={[
        t(state),
        view.hearing.kind === 'hearing'
          ? t('hearingHere')
          : people > 0
            ? t('speakers', { count: people })
            : '',
      ]}
    >
      {said.map((key) => (
        <p key={key} className="vn-line" role="status">
          {t(key)}
        </p>
      ))}
      {view.saveError !== null && !view.justRecorded && (
        <div className="vn-line danger" role="alert">
          <span>{view.saveError || t('saveFailed')}</span>
          <Button onClick={() => void save()}>{t('tryAgain')}</Button>
        </div>
      )}
      <HearingBar view={view} models={models} onGetModels={() => void askForModels()} />
      <TextView view={view} />
      {view.justRecorded && (
        <SettleDialog
          added={unsavedSound === 'append'}
          saving={view.saving}
          error={
            discardError
              ? t('discardFailed')
              : view.saveError === ''
                ? t('saveFailed')
                : view.saveError
          }
          onSave={() => void save()}
          onLater={() => void later()}
          onDiscard={() => void discard()}
        />
      )}
      {getting && <ModelsDialog models={models} onClose={() => setGetting(false)} />}
    </Frame>
  )
}
