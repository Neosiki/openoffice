/**
 * The shell's side of dictation in the AI panels: who may open the microphone,
 * and the engine that writes down what is said (`packages/speech`).
 *
 * The microphone is one for the whole app. A page has it from the moment the
 * person pressed the button until the last word is written down, and loses it
 * however that ends. No sound and no word is written to a file or a log.
 */
import {
  app,
  ipcMain,
  net,
  powerMonitor,
  systemPreferences,
  utilityProcess,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron'
import {
  DICTATION_CHANNELS,
  type DictationEvent,
  type DictationFailure,
  type DictationResult,
  type DictationState,
} from '@genoffice/electron-utils/dictation'
import {
  grantMicrophone,
  isMicrophoneLent,
  onMicrophoneGranted,
  returnMicrophone,
} from '@genoffice/electron-utils/microphone-grant'
import {
  appSpeech,
  SPEECH_LANGUAGES,
  SpeechError,
  speechLanguage,
  transcribeModel,
  type Dictating,
} from '@genoffice/speech'

/** The page sends a tenth of a second at a time; nothing that is much more comes from it. */
const MOST_SAMPLES = 16_000

interface Session {
  page: WebContents
  dictating: Dictating
  stop: AbortController
}

const speech = () => appSpeech({ app, net, utilityProcess })

/** Null: nobody can be heard in that language. */
function modelFor(code: unknown) {
  const language = typeof code === 'string' ? speechLanguage(code) : null
  return language === null ? null : transcribeModel(language)
}

const REASONS: Partial<Record<SpeechError['code'], DictationFailure>> = {
  busy: 'busy',
  'no-model': 'no-model',
  // it is there and cannot be loaded: fetching it again is what helps
  model: 'no-model',
  connection: 'connection',
  'no-space': 'no-space',
}
const reasonOf = (error: unknown): DictationFailure =>
  (error instanceof SpeechError && REASONS[error.code]) || 'failed'

/** The page itself, not a frame in it. */
const isPage = ({ sender, senderFrame }: IpcMainEvent | IpcMainInvokeEvent): boolean =>
  senderFrame !== null && senderFrame === sender.mainFrame

async function mayUseMicrophone(): Promise<boolean> {
  // on a Mac the person is asked, the first time
  if (process.platform === 'darwin') return systemPreferences.askForMediaAccess('microphone')
  if (process.platform !== 'win32') return true
  const status = systemPreferences.getMediaAccessStatus('microphone')
  return status !== 'denied' && status !== 'restricted'
}

export function registerDictationIpc(): void {
  let current: Session | null = null
  const downloads = new Map<number, AbortController>()

  const tell = (page: WebContents, event: DictationEvent): void => {
    if (!page.isDestroyed()) page.send(DICTATION_CHANNELS.event, event)
  }
  const sessionOf = (event: IpcMainEvent): Session | null =>
    current?.page === event.sender ? current : null

  ipcMain.handle(DICTATION_CHANNELS.state, async (_event, code): Promise<DictationState> => {
    const available = speech().canWrite()
    const model = modelFor(code)
    const isMissing = available && model && (await speech().models.find(model)) === null
    return { available, missingBytes: isMissing ? model.bytes : 0, languages: SPEECH_LANGUAGES }
  })

  ipcMain.handle(DICTATION_CHANNELS.getModel, async (event, code): Promise<DictationResult> => {
    const { sender } = event
    const model = modelFor(code)
    if (!isPage(event) || !model) return { ok: false, reason: 'failed' }
    const stop = new AbortController()
    downloads.get(sender.id)?.abort()
    downloads.set(sender.id, stop)
    const gone = () => stop.abort()
    sender.once('destroyed', gone)
    try {
      await speech().models.get([model], {
        signal: stop.signal,
        onProgress: (done) => {
          if (!sender.isDestroyed()) sender.send(DICTATION_CHANNELS.modelProgress, done)
        },
      })
      return { ok: true }
    } catch (error) {
      return { ok: false, reason: stop.signal.aborted ? 'canceled' : reasonOf(error) }
    } finally {
      if (!sender.isDestroyed()) sender.removeListener('destroyed', gone)
      if (downloads.get(sender.id) === stop) downloads.delete(sender.id)
    }
  })
  ipcMain.on(DICTATION_CHANNELS.cancelModel, ({ sender }) => downloads.get(sender.id)?.abort())

  ipcMain.handle(
    DICTATION_CHANNELS.start,
    async (event, code: unknown): Promise<DictationResult> => {
      const page = event.sender
      const model = modelFor(code)
      if (!isPage(event) || !model) return { ok: false, reason: 'failed' }
      if (isMicrophoneLent((id) => id !== current?.page.id)) return { ok: false, reason: 'busy' }
      if ((await speech().models.find(model)) === null) {
        return { ok: false, reason: 'no-model' }
      }
      if (!(await mayUseMicrophone())) return { ok: false, reason: 'denied' }
      if (page.isDestroyed()) return { ok: false, reason: 'failed' }
      const stop = new AbortController()
      let dictating: Dictating
      try {
        dictating = speech().dictate(String(code), {
          signal: stop.signal,
          onSaying: ({ settled, loose }) => tell(page, { kind: 'saying', settled, loose }),
          onSaid: ({ text }) => tell(page, { kind: 'said', text }),
        })
      } catch (error) {
        return { ok: false, reason: reasonOf(error) }
      }
      const session: Session = { page, dictating, stop }
      const gone = () => stop.abort()
      page.once('destroyed', gone)
      page.once('did-navigate', gone)
      const over = (event_: DictationEvent | null) => {
        if (!page.isDestroyed()) {
          page.removeListener('destroyed', gone)
          page.removeListener('did-navigate', gone)
        }
        // the same page may have begun another one meanwhile
        if (current === session) current = null
        if (current?.page !== page) returnMicrophone(page)
        if (event_ && !stop.signal.aborted) tell(page, event_)
      }
      dictating.ended.then(
        () => over({ kind: 'ended' }),
        (error) => over({ kind: 'ended', reason: reasonOf(error) }),
      )
      current = session
      grantMicrophone(page)
      return { ok: true }
    },
  )

  ipcMain.on(DICTATION_CHANNELS.sound, (event, samples: unknown) => {
    if (!(samples instanceof Int16Array) || samples.length > MOST_SAMPLES) return
    sessionOf(event)?.dictating.add(samples)
  })
  ipcMain.on(DICTATION_CHANNELS.finish, (event) => sessionOf(event)?.dictating.finish())
  ipcMain.on(DICTATION_CHANNELS.drop, (event) => sessionOf(event)?.stop.abort())

  // A narration that begins has the microphone for itself.
  onMicrophoneGranted((id) => {
    if (current && current.page.id !== id) current.dictating.finish()
  })
  powerMonitor.on('suspend', () => current?.dictating.finish())
}
