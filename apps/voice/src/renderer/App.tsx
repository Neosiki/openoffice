/** A tab of voice notes shows one of these screens, whichever the main process says. */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from 'react'
import { useSplitPaneFocusPing } from '@genoffice/ui'
import type { LiveRecording, VoiceScreen } from '../shared/ipc'
import { Button } from './components/controls'
import { Frame } from './components/Frame'
import { sizeText } from './format'
import { useI18n } from './i18n/locale'
import { NoteTab } from './note/NoteTab'
import { OpenNote } from './note/open-note'
import { RecordScreen } from './record/RecordScreen'
import { StartScreen } from './start/StartScreen'

const LOOK_AT_SPACE_MS = 30_000

type Shown = Exclude<VoiceScreen, { screen: 'note' }> | { screen: 'note'; open: OpenNote }

/** Asks what to show, and again whenever the main process says that it has changed. */
function useScreen(): Shown | null {
  const [shown, setShown] = useState<Shown | null>(null)
  const open = useRef<OpenNote | null>(null)
  useEffect(() => {
    const { voiceApi } = window
    let asked = 0
    const show = async () => {
      const mine = ++asked
      // What was typed a moment ago comes back with the note.
      await open.current?.writeDraft()
      const screen = await voiceApi
        .load()
        .catch((): VoiceScreen => ({ screen: 'failed', error: '' }))
      if (mine !== asked) return
      open.current = screen.screen === 'note' ? new OpenNote(voiceApi, screen) : null
      setShown(open.current ? { screen: 'note', open: open.current } : (screen as Shown))
    }
    const stops = [
      voiceApi.onReload(() => void show()),
      voiceApi.onSaveRequest(async (mode) => {
        const saved = await open.current?.save(mode)
        voiceApi.sendSaveRequestAck(saved?.ok === true)
      }),
      voiceApi.onDraftNow(async () => {
        await open.current?.writeDraft()
        voiceApi.sendDraftNowDone()
      }),
      voiceApi.onFileRenamed((filePath) => open.current?.renamed(filePath)),
      voiceApi.onMenuCommand((command) => {
        if (command === 'undo') open.current?.undoStep()
        if (command === 'redo') open.current?.redoStep()
      }),
      voiceApi.onHearing((state) => open.current?.hears(state)),
      voiceApi.onHeard(({ record, again }) => open.current?.heardRecord(record, again)),
    ]
    void show()
    return () => stops.forEach((stop) => stop())
  }, [])
  return shown
}

function Note({ open }: { open: OpenNote }): ReactElement {
  const view = useSyncExternalStore(open.subscribe, open.getView)
  return <NoteTab open={open} view={view} />
}

function useFreeSpace(): string {
  const { lang, t } = useI18n()
  const [bytes, setBytes] = useState<number | null>(null)
  useEffect(() => {
    const look = () => void window.voiceApi.freeSpace().then(setBytes, () => {})
    look()
    const timer = setInterval(look, LOOK_AT_SPACE_MS)
    return () => clearInterval(timer)
  }, [])
  return bytes === null ? '' : t('freeSpace', { size: sizeText(bytes, lang) })
}

const isWriting = ({ status, trouble }: Pick<LiveRecording, 'status' | 'trouble'>): boolean =>
  status.state === 'recording' && trouble !== 'lost' && trouble !== 'restarting'

function Recording({
  screen,
}: {
  screen: Extract<VoiceScreen, { screen: 'recording' }>
}): ReactElement {
  const { t } = useI18n()
  const space = useFreeSpace()
  const [writes, setWrites] = useState(isWriting(screen))
  useEffect(() => window.voiceApi.onStatus((live) => setWrites(isWriting(live))), [])
  return (
    <Frame status={[t(writes ? 'writingHere' : 'notWriting'), space]}>
      <RecordScreen screen={screen} />
    </Frame>
  )
}

export default function App(): ReactElement | null {
  const { t } = useI18n()
  const shown = useScreen()
  useSplitPaneFocusPing()
  switch (shown?.screen) {
    case undefined:
      return null
    case 'start':
      return (
        <Frame status={[t('notSaved'), '']}>
          <StartScreen nothingRecorded={shown.nothingRecorded} />
        </Frame>
      )
    case 'recording':
      return <Recording key={shown.session} screen={shown} />
    case 'note':
      return <Note open={shown.open} />
    case 'open-elsewhere':
      return (
        <main className="vn-quiet">
          <h1>{t('openElsewhere')}</h1>
          <Button kind="primary" onClick={() => window.voiceApi.goToOpenTab()}>
            {t('goToTab')}
          </Button>
        </main>
      )
    case 'failed':
      return (
        <main className="vn-quiet">
          <h1>{t('cannotOpen')}</h1>
          {shown.error && <p>{shown.error}</p>}
        </main>
      )
  }
}
