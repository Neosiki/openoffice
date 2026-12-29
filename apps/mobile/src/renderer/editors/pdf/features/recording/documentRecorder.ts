// Recording while the open PDF is written on: the app's recorder (pdfRecorder.ts) joined to the
// edit session. The sound becomes an edit when the recording ends, in edit mode or not, and the
// recorder's copy goes once a saved file holds it. No React; the parts of the voice notes load with
// the first recording.
import type { RecorderRequest, RecorderStatus } from '@genoffice/mobile-bridge/voice'
import type { Lang } from '@genoffice/i18n'
import { formatNoteTime } from '@genoffice/voice-note'
import type { MobileStringKey } from '../../../../i18n/strings'
import type { EditorHost } from '../../../editorKind'
import type { PdfEditSession } from '../../edit/editSession'
import { endSoundTurn } from '../../edit/soundTurn'
import { namesOwnKey } from '../../edit/studyParts'
import type { PdfEditServices } from '../../edit/types'
import type { InkRecordTime } from '../ink/types'
import type { EndedRecording, PdfRecorder, PdfRecorderVoice, PdfRecorderView } from './pdfRecorder'
import { recordedSize } from './recordingText'
import { setStrokeStamp, type RecordingStamp } from './strokeStamp'

/** A save ends within seconds; the sound waits for it. */
const SAVE_LOOK_MS = 100
/** Leaving waits for the end of the recording, unless the recorder stops answering. */
const LEAVE_WAIT_MS = 30_000

/** What a screen shows of the recording, the time left out: this changes a few times in all. */
export interface RecordingPhase {
  readonly state: PdfRecorderView['state']
  /** It stands still until the person says so; a lost microphone is waited for by itself. */
  readonly stands: boolean
  /** It waits for the person, and not for a microphone. */
  readonly waitsForPerson: boolean
  /** The recorder asks whether what came after a break is kept. */
  readonly asks: boolean
}

export const RECORDING_OFF: RecordingPhase = {
  state: 'off',
  stands: false,
  waitsForPerson: false,
  asks: false,
}

export interface DocumentRecorder {
  readonly subscribe: (listener: () => void) => () => void
  /** The same object until something of it changes. */
  readonly getPhase: () => RecordingPhase
  /** How long the recording is ("12:04"); the same object for the life of the document. */
  readonly time: InkRecordTime
  status(): RecorderStatus | null
  /** Begins at once; why it did not is told in a toast. */
  begin(lang: Lang): Promise<void>
  send(request: RecorderRequest): Promise<void>
  /**
   * Ends a running recording and puts it into the document; null when there is nothing to wait
   * for. One that is only being started is taken back.
   */
  settle(): Promise<void> | null
  dispose(): void
}

interface VoiceParts {
  readonly voice: PdfRecorderVoice & {
    readonly bridge: { openSettings(): Promise<unknown> }
  }
  readonly create: (...args: ConstructorParameters<typeof PdfRecorder>) => PdfRecorder
  /** What kept a recording from beginning, in the person's words. */
  readonly whyNot: (error: unknown) => MobileStringKey
  readonly when: (createdAt: string) => string
  /** The app's language, which the phone's notices of the recording speak */
  readonly speak: (lang: Lang) => void
}

async function loadVoice(host: EditorHost): Promise<VoiceParts> {
  const [{ setVoiceLanguage, voiceService }, { whyNotRecording, recordingWhen }, own] =
    await Promise.all([
      import('../../../voice/host/service'),
      import('../../../voice/document'),
      import('./pdfRecorder'),
    ])
  return {
    voice: voiceService(host.client.transport),
    create: (...args) => new own.PdfRecorder(...args),
    whyNot: (error) =>
      error instanceof own.RecorderBusy ? 'pdfRecordBusy' : whyNotRecording(error),
    when: recordingWhen,
    speak: setVoiceLanguage,
  }
}

const recorders = new WeakMap<PdfEditServices, DocumentRecorder>()

/** The recorder of the document with these services; null in a build without voice notes. */
export const documentRecorderOf = (services: PdfEditServices): DocumentRecorder | null =>
  recorders.get(services) ?? null

export function createDocumentRecorder(
  host: EditorHost,
  session: PdfEditSession,
  load: (host: EditorHost) => Promise<VoiceParts> = loadVoice,
): DocumentRecorder {
  const { services, store } = session
  const t = services.translate
  const listeners = new Set<() => void>()
  let parts: Promise<VoiceParts> | null = null
  let recorder: PdfRecorder | null = null
  let phase = RECORDING_OFF
  let text = formatNoteTime(0)
  /** Sound on its way into the document. */
  let putting: Promise<void> | null = null
  let disposed = false
  /** Pressed, and its parts are still loading; `recalled` when the document is left meanwhile */
  let loading: { recalled: boolean } | null = null
  let language: Lang = 'en'

  const look = () => {
    const own = recorder?.view ?? { state: 'off' as const }
    const view = loading && own.state === 'off' ? { state: 'starting' as const } : own
    if ('durationMs' in view) text = formatNoteTime(view.durationMs)
    else if (view.state === 'starting') text = formatNoteTime(0)
    const status = recorder?.status() ?? null
    const stands = status?.state === 'paused' || status?.state === 'waiting-user'
    const asks = (status?.confirmFromMs ?? null) !== null && view.state !== 'ending'
    const waitsForPerson = status?.state === 'waiting-user' || status?.state === 'asking'
    const now: RecordingPhase = { state: view.state, stands, waitsForPerson, asks }
    if (Object.entries(now).some(([key, value]) => phase[key as keyof RecordingPhase] !== value)) {
      phase = now
    }
    for (const listener of [...listeners]) listener()
  }

  const put = async ({ recording, failed, why }: EndedRecording): Promise<void> => {
    const early = why && t(why.reason === 'disk' ? 'voiceEndedDisk' : 'voiceBrokeOffTitle')
    const say = (key: MobileStringKey, params?: Record<string, string>, tone?: 'error') =>
      host.showToast({
        message: [early, t(key, params)].filter(Boolean).join(' '),
        ...(tone || early ? { tone: 'error' as const } : {}),
      })
    if (!recording) return say(failed ? 'pdfRecordFailed' : 'voiceNothingRecorded', {}, 'error')
    while (session.isSaving() && !disposed) await new Promise((r) => setTimeout(r, SAVE_LOOK_MS))
    const plan =
      disposed || session.isLost() ? null : services.dispatch([{ op: 'addRecording', recording }])
    if (!plan || plan.failures.length > 0) {
      recorder?.letGo([recording.id])
      return say('pdfRecordFailed', {}, 'error')
    }
    const { durationMs, bytes } = recording
    say('pdfRecordAdded', {
      time: formatNoteTime(durationMs),
      size: recordedSize(bytes.length, language),
    })
  }

  const recorderOf = ({ voice, create, when }: VoiceParts): PdfRecorder => {
    recorder ??= create(
      voice,
      (end) => {
        const work = put(end).finally(() => {
          if (putting === work) putting = null
        })
        putting = work
      },
      (startedMs) => t('voiceRecordingName', { when: when(new Date(startedMs).toISOString()) }),
    )
    recorder.subscribe(look)
    return recorder
  }

  // a save has put another model in place, and the edits it wrote are still in the store
  const unsubscribeModel = session.subscribeModel(() => {
    const held = new Set(recorder?.held())
    if (session.isLost()) return recorder?.letGo([...held])
    const written = (store.getSnapshot().recordings?.added ?? [])
      .map(({ id }) => id)
      .filter((id) => held.has(id))
    if (written.length === 0) return
    // a copy made without the notes has no recording in it either
    if (namesOwnKey(session.getModel(), 'recordings')) void recorder?.saved(written)
    else recorder?.letGo(written)
  })

  const own: DocumentRecorder = {
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getPhase: () => phase,
    time: {
      subscribe: (listener) => own.subscribe(listener),
      read: () => text,
    },
    status: () => recorder?.status() ?? null,
    async begin(lang) {
      if (phase.state !== 'off') return
      language = lang
      // the microphone would hear it
      endSoundTurn()
      const start = (loading = { recalled: false })
      look()
      let voice: VoiceParts | null = null
      try {
        voice = await (parts ??= load(host))
        if (disposed || start.recalled) return
        voice.speak(lang)
        await recorderOf(voice).begin()
      } catch (error) {
        if (!voice) parts = null
        if (start.recalled) return
        const key = voice?.whyNot(error) ?? 'voiceFailStart'
        const { bridge } = voice?.voice ?? {}
        host.showToast({
          message: t(key),
          tone: 'error',
          ...(key === 'voiceFailNotAllowed' && bridge
            ? {
                action: {
                  label: t('voiceOpenSettings'),
                  onPress: () => void bridge.openSettings().catch(() => {}),
                },
              }
            : {}),
        })
      } finally {
        if (loading === start) loading = null
        look()
      }
    },
    async send(request) {
      try {
        await recorder?.send(request)
      } catch {
        host.showToast({
          message: t(request.type === 'finish' ? 'voiceFinishFailed' : 'voiceCommandFailed'),
          tone: 'error',
        })
      }
    },
    settle() {
      if (phase.state === 'starting') {
        if (loading) loading.recalled = true
        loading = null
        recorder?.recall()
        look()
      }
      if (phase.state === 'off' && !putting) return null
      return (async () => {
        const over = new Promise<void>((done) => {
          const see = () => {
            if (phase.state !== 'off') return
            stop()
            done()
          }
          const stop = own.subscribe(see)
          see()
        })
        if (phase.state !== 'off' && phase.state !== 'ending')
          await recorder?.send({ type: 'finish' })
        let timer: ReturnType<typeof setTimeout> | undefined
        await Promise.race([over, new Promise((done) => (timer = setTimeout(done, LEAVE_WAIT_MS)))])
        clearTimeout(timer)
        await putting
      })()
    },
    dispose() {
      disposed = true
      unsubscribeModel()
      listeners.clear()
      recorders.delete(services)
      void recorder?.close()
    },
  }
  recorders.set(services, own)
  setStrokeStamp(services, (): RecordingStamp | null => recorder?.stamp() ?? null)
  return own
}
