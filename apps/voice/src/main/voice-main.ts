/**
 * Main-process host of voice notes (`@genoffice/voice`): the tabs, what their
 * pages ask for, and what the shell has to know about a recording that runs.
 *
 * The recording belongs to the app and not to a tab (`RecordingDesk`); a note
 * that is open belongs to its tab (`NoteDoc`). No sound, no text of a note and
 * no path of a person's file is written to a log here or anywhere below.
 */
import { basename, dirname, extname, join, resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  net,
  Notification,
  shell,
  systemPreferences,
  utilityProcess,
  WebContentsView,
  type NativeImage,
  type WebContents,
} from 'electron'
import {
  configuredDefaultSaveDir,
  promptRecoveryForFile,
  showOpenDialogWithMemory,
  showSaveDialogWithMemory,
} from '@genoffice/electron-utils'
import { rendererUrl } from '@genoffice/electron-utils/renderer-scheme'
import { getUiLang } from '@genoffice/i18n'
import { appSpeech, SPEECH_MODELS, SpeechError, type Speech } from '@genoffice/speech'
import { createNote, noteTextForAi, VoiceNoteError } from '@genoffice/voice-note'
import {
  findRecorderProgram,
  mayUseMicrophone,
  MicrophoneMeter,
  readyRecorderProgram,
  RecorderError,
  relaunchCommand,
  type RecorderHost,
} from '@genoffice/voice-recorder'
import {
  VOICE_CHANNELS,
  type EditedNote,
  type MeterEvent,
  type ModelsResult,
  type RecordingCommand,
  type SaveMode,
  type SaveRequest,
  type SaveResult,
  type StartResult,
  type VoiceMenuCommand,
  type VoiceScreen,
} from '../shared/ipc'
import { noteLabels } from '../shared/labels'
import { draftOf } from './compose'
import { tm } from './i18n-main'
import { DocError, NoteDoc, type DocHost, type NoteKey } from './note-doc'
import { diskFullMessage, lostMessage, messageOf, type Message } from './notices'
import {
  askAboutChanges,
  askAboutRecording,
  askForAnotherName,
  askToDiscard,
  askToSettle,
  tell,
} from './questions'
import { RecordingDesk, type Ended } from './recording-desk'
import { canHideWindow, RecordingTray, trayEntryOf, type TrayEntry } from './recording-tray'
import { SoundServer } from './sound-server'
import { UnsavedRecordings, type UnsavedRecording } from './unsaved'
import { voiceSession } from './voice-session'
import { toolBeside, VoiceTool } from './voice-tool'
import { WorkFolders, type FolderNote } from './work-folders'

export type { UnsavedRecording } from './unsaved'
export type { TrayEntry } from './recording-tray'

export const VOICE_NOTE_EXT = '.voicenote'
/** The application id in the package of the Microsoft Store. */
const STORE_APPLICATION = 'IeumOffice'

// ---- what the shell gives ------------------------------------------------------

export interface VoiceRuntime {
  preloadPath: string
  rendererDir: string
}

export interface VoiceShell {
  /** Brings the window and the tab of the recording to the front; `contents` is null when it has none. */
  showRecording(session: string, contents: WebContents | null): void
  /** Brings a tab that is already there to the front. */
  showTab(contents: WebContents): void
  fileSaved(contents: WebContents, filePath: string): void
  /** The tab has a name but no file. */
  titleChanged(contents: WebContents, title: string): void
  /** The folder a new note of this tab is meant for, or null. */
  folderFor(contents: WebContents): string | null
  trayIcon(): NativeImage | null
}

let runtime: VoiceRuntime | null = null
let shellSide: VoiceShell = {
  showRecording: () => {},
  showTab: () => {},
  fileSaved: () => {},
  titleChanged: () => {},
  folderFor: () => null,
  trayIcon: () => null,
}

export function configureVoiceRuntime(config: VoiceRuntime): void {
  runtime = config
}

export function setVoiceShell(hooks: VoiceShell): void {
  shellSide = hooks
}

// ---- the parts of the app -------------------------------------------------------

interface Parts extends DocHost {
  desk: RecordingDesk
  sound: SoundServer
  unsaved: UnsavedRecordings
  speech: Speech
  recorder(): Promise<RecorderHost>
}

let parts: Parts | null = null

/** Everything below works on these; nothing is read or started by making them. */
function voice(): Parts {
  if (parts) return parts
  const home = join(app.getPath('userData'), 'voice')
  const program = findRecorderProgram({
    ...(app.isPackaged && { resourcesPath: process.resourcesPath }),
    from: [app.getAppPath(), process.cwd()],
  })
  const recorder = async (): Promise<RecorderHost> => {
    if (!program) throw new DocError('not-possible')
    await mkdir(home, { recursive: true })
    return {
      home,
      program: await readyRecorderProgram(program, home),
      relaunch: relaunchCommand({
        platform: process.platform,
        packaged: app.isPackaged,
        execPath: process.execPath,
        args: process.argv.slice(1),
        env: process.env,
        ...(process.windowsStore && { store: { applicationId: STORE_APPLICATION } }),
      }),
      mayUseMicrophone: () => mayUseMicrophone(systemPreferences),
    }
  }
  const folders = new WorkFolders(home)
  const tool = new VoiceTool(program ? toolBeside(program) : '')
  const speech = appSpeech({ app, net, utilityProcess })
  const desk = new RecordingDesk({ folders, tool, recorder })
  const isLive = (session: string): boolean => desk.isLive(session)
  parts = {
    folders,
    tool,
    speech,
    desk,
    isLive,
    // The sound tool reads what it can by itself. AAC has to be decoded by
    // Chromium first, into `scratch` (opening sound files).
    soundForEngine: ({ place }) => Promise.resolve(place),
    recorder,
    sound: new SoundServer(tool, app.getPath('temp')),
    unsaved: new UnsavedRecordings(folders, tool, isLive),
  }
  listenToDesk(parts)
  return parts
}

// ---- tabs -----------------------------------------------------------------------

interface View {
  contents: WebContents
  /** what to open at the first load */
  wanted: NoteKey | null
  opening: Promise<NoteDoc | null> | null
  doc: NoteDoc | null
  /** it shows this recording while it runs */
  session: string | null
  justRecorded: boolean
  nothingRecorded: boolean
  /** The person said that the changes may go. */
  mayDrop: boolean
  meter: MicrophoneMeter | null
  models: AbortController | null
  saveWaiter: ((ok: boolean) => void) | null
  draftWaiter: (() => void) | null
}

const views = new Map<number, View>()
/** Notes whose tab is gone and that are still being written. */
const closing = new Set<Promise<void>>()
/** The end of the recording is being asked about by the main process, not by a page. */
let settling = false

/** The window a question belongs to. None for a hidden one: its question would be hidden too. */
function windowOf(view: View | undefined): BrowserWindow | undefined {
  const window =
    (view && BrowserWindow.fromWebContents(view.contents)) ?? BrowserWindow.getFocusedWindow()
  return window?.isVisible() ? window : undefined
}

function send(view: View, channel: string, ...args: unknown[]): void {
  if (!view.contents.isDestroyed()) view.contents.send(channel, ...args)
}

const recordingView = (session: string): View | undefined =>
  [...views.values()].find((view) => view.session === session)

const sameFile = (a: string, b: string): boolean =>
  process.platform === 'win32'
    ? resolve(a).toLowerCase() === resolve(b).toLowerCase()
    : resolve(a) === resolve(b)

const viewOfFile = (path: string): View | undefined =>
  [...views.values()].find(({ doc }) => doc?.path && sameFile(doc.path, path))

/** `Recording 2026-12-20 14.30`, in the time of this computer. */
export function recordingName(createdAt: string): string {
  const at = new Date(createdAt)
  const two = (n: number): string => String(n).padStart(2, '0')
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`
  return tm('recordingName', { when: `${day} ${two(at.getHours())}.${two(at.getMinutes())}` })
}

const nameOf = (doc: NoteDoc): string =>
  doc.path ? basename(doc.path, extname(doc.path)) : recordingName(doc.saved.manifest.createdAt)

async function openDoc(view: View, key: NoteKey, askFirst = true): Promise<NoteDoc> {
  // The same note may just be leaving another tab.
  await Promise.all(closing)
  const doc = await NoteDoc.open(voice(), key)
  if (doc.edited) {
    const parent = windowOf(view)
    const answer = askFirst
      ? await promptRecoveryForFile({
          dialog,
          ...(parent && { parent }),
          documentName: nameOf(doc),
          fileChangedAfterCopy: false,
          lang: getUiLang(),
        })
      : 'restore'
    if (answer === 'restore') doc.dirty = true
    else await doc.dropDraft()
  }
  doc.on('hearing', (state) => send(view, VOICE_CHANNELS.hearing, state))
  doc.on('record', (file, record) =>
    send(view, VOICE_CHANNELS.heard, { again: file === 'redo.json', record }),
  )
  doc.on('reloaded', () => send(view, VOICE_CHANNELS.reload))
  return doc
}

function whyNotOpen(error: unknown): string {
  if (error instanceof VoiceNoteError) {
    if (error.code === 'not-a-note') return tm('failNotANote')
    if (error.code === 'too-large') return tm('failTooLarge')
  }
  if (error instanceof DocError && error.code === 'file-gone') return tm('failGone')
  return voice().tool.program === '' ? tm('failNoRecorder') : tm('failUnreadable')
}

async function load(view: View): Promise<VoiceScreen> {
  await started
  const { desk, sound } = voice()
  const { wanted } = view
  if (wanted && 'session' in wanted && desk.isLive(wanted.session)) {
    view.session = wanted.session
    view.wanted = null
  }
  if (view.session && desk.live?.session === view.session) {
    const { session, createdAt, status, trouble, appendFromMs, items } = desk.live
    if (!view.doc?.path) shellSide.titleChanged(view.contents, recordingName(createdAt))
    tellListeners()
    return { screen: 'recording', session, createdAt, status, trouble, appendFromMs, items }
  }
  if (wanted) {
    const open =
      'path' in wanted
        ? viewOfFile(wanted.path)
        : [...views.values()].find(({ doc }) => doc?.sessions.includes(wanted.session))
    if (open && open !== view) return { screen: 'open-elsewhere' }
    try {
      view.opening ??= openDoc(view, wanted)
      view.doc = await view.opening
      view.wanted = null
    } catch (error) {
      return { screen: 'failed', error: whyNotOpen(error) }
    } finally {
      view.opening = null
    }
  }
  const { doc } = view
  if (!doc) return { screen: 'start', nothingRecorded: view.nothingRecorded }

  const title = nameOf(doc)
  if (!doc.path) shellSide.titleChanged(view.contents, title)
  doc.goOn()
  return {
    screen: 'note',
    filePath: doc.path,
    title,
    note: doc.now,
    restored: doc.edited !== null,
    heard: doc.heard,
    redo: doc.redo,
    hearing: doc.hearing.state,
    sounds: sound.addresses(doc),
    readOnly: doc.readOnly,
    issues: doc.issues,
    unsavedSound: doc.unsavedSound,
    justRecorded: view.justRecorded,
  }
}

/**
 * `open` is absent for a new note. A recording is opened by its session, also
 * the one that runs and one that was added to another note.
 */
export function createVoiceView(open?: NoteKey): WebContentsView {
  registerVoiceIpc()
  const { sound } = voice()
  const view = new WebContentsView({
    webPreferences: {
      preload: runtime!.preloadPath,
      session: voiceSession(runtime!.rendererDir, (request) => sound.respond(request)),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  const { webContents: contents } = view
  const { id } = contents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const state: View = {
    contents,
    wanted: open ?? null,
    opening: null,
    doc: null,
    session: null,
    justRecorded: false,
    nothingRecorded: false,
    mayDrop: false,
    meter: null,
    models: null,
    saveWaiter: null,
    draftWaiter: null,
  }
  views.set(id, state)
  const pageGone = (): void => {
    state.saveWaiter?.(false)
    state.draftWaiter?.()
    state.saveWaiter = state.draftWaiter = null
    stopMeter(state)
    state.models?.abort()
  }
  contents.on('render-process-gone', pageGone)
  contents.once('destroyed', () => {
    pageGone()
    views.delete(id)
    const { doc } = state
    if (doc) leaveDoc(doc, doc.dirty && !state.mayDrop)
    tellListeners()
  })
  void contents.loadURL(rendererUrl(process.env.VOICE_RENDERER_URL, 'voice'))
  return view
}

/** The tab goes at once; what is left to write is written behind it. */
function leaveDoc(doc: NoteDoc, keepDrafts: boolean): void {
  voice().sound.forget(doc)
  doc.removeAllListeners()
  const left = doc.close({ keepDrafts }).catch(() => {})
  closing.add(left)
  void left.finally(() => {
    closing.delete(left)
    tellListeners()
  })
}

// ---- the recording ----------------------------------------------------------------

const tray = new RecordingTray()
const listeners = new Set<() => void>()
const tellListeners = (): void => {
  for (const listener of listeners) listener()
}

function listenToDesk({ desk, speech }: Parts): void {
  const shown = (): View | undefined => {
    const session = desk.live?.session
    return session === undefined ? undefined : recordingView(session)
  }
  desk.on('changed', () => {
    speech.setRecording(desk.busy)
    tray.show(recordingTrayEntry(), shellSide.trayIcon)
    tellListeners()
    const view = shown()
    if (view) sendStatus(view, desk)
    if (desk.live?.trouble === 'lost') notify(lostMessage())
  })
  desk.on('status', () => {
    const view = shown()
    if (view) sendStatus(view, desk)
  })
  desk.on('items', () => {
    const view = shown()
    if (view) send(view, VOICE_CHANNELS.items, desk.live!.items)
  })
  desk.on('found', showRecording)
  desk.on('notice', (notice) => notify(messageOf(notice)))
  desk.on('ended', (ended) => void recordingEnded(ended))
}

function sendStatus(view: View, desk: RecordingDesk): void {
  const { items: _items, ...live } = desk.live!
  const { session, createdAt, status, trouble, appendFromMs } = live
  send(view, VOICE_CHANNELS.status, { session, createdAt, status, trouble, appendFromMs })
}

function showRecording(): void {
  const session = voice().desk.live?.session
  if (session === undefined) return
  shellSide.showRecording(session, recordingView(session)?.contents ?? null)
}

/** Not while the person looks at the recording: its screen says the same. */
function notify({ title, body }: Message): void {
  const session = voice().desk.live?.session
  const view = session === undefined ? undefined : recordingView(session)
  if (view && !view.contents.isDestroyed() && view.contents.isFocused()) return
  if (!Notification.isSupported()) return
  const notification = new Notification({ title, body })
  notification.on('click', showRecording)
  notification.show()
}

async function recordingEnded({ session, reason }: Ended): Promise<void> {
  if (reason === 'disk') notify(diskFullMessage())
  const view = recordingView(session)
  if (!view || settling) return
  await takeRecording(view, session).catch(() => {
    // It stays in its folder, and the tab says that it cannot be read.
    view.doc = null
    view.wanted = { session }
  })
  send(view, VOICE_CHANNELS.reload)
}

/** The tab shows the note now, with the recording at its end. */
async function takeRecording(view: View, session: string): Promise<void> {
  view.session = null
  if (view.doc) await view.doc.reload()
  else view.doc = await openDoc(view, { session }, false)
  view.justRecorded = true
  view.doc.waitForDecision(true)
  if (await dropEmpty(view.doc, session)) {
    view.justRecorded = false
    view.doc.waitForDecision(false)
    if (view.doc.unsavedSound !== null || view.doc.path) return
    view.doc = null
    view.nothingRecorded = true
  }
}

/** An Opus file that was begun and got no sound. */
const EMPTY_SOUND_BYTES = 4_096

/** A recording that was finished before any sound came in is none. */
async function dropEmpty(doc: NoteDoc, session: string): Promise<boolean> {
  const { folders, tool } = voice()
  const { durationMs } = await tool.recover(folders.dir(session))
  // Sound that cannot be measured is kept all the same.
  if (durationMs > 0 || (await folders.soundBytes(session)) > EMPTY_SOUND_BYTES) return false
  await doc.discardRecording()
  return true
}

async function start(
  view: View,
  order: { microphone: string | null; note: FolderNote },
): Promise<StartResult> {
  // The recorder gets the microphone to itself.
  await view.meter?.close()
  view.meter = null
  const { desk } = voice()
  try {
    const { session, already } = await desk.start(order.note, order.microphone)
    if (already && recordingView(session) !== view) {
      showRecording()
    } else {
      view.session = session
      view.nothingRecorded = false
      send(view, VOICE_CHANNELS.reload)
    }
    return { ok: true, already }
  } catch (error) {
    return { ok: false, why: whyNotStarted(error) }
  }
}

function whyNotStarted(error: unknown): Extract<StartResult, { ok: false }>['why'] {
  if (error instanceof RecorderError) {
    if (error.code === 'not-allowed') return 'not-allowed'
    return error.code === 'io' ? 'disk' : 'failed'
  }
  if (error instanceof DocError) return 'no-recorder'
  return (error as NodeJS.ErrnoException).syscall ? 'disk' : 'failed'
}

async function record(
  view: View,
  order: { microphone: string | null; language: string },
): Promise<StartResult> {
  // A tab that shows a note goes on with that one, or stays what it is.
  if (view.doc) return { ok: false, why: 'not-possible' }
  const { id, createdAt } = newFolder()
  const note: FolderNote = {
    id,
    kind: 'recording',
    language: order.language,
    createdAt,
    savedPath: null,
  }
  return start(view, { microphone: order.microphone, note })
}

async function recordMore(
  view: View,
  order: { microphone: string | null; unsaved: EditedNote | null },
): Promise<StartResult> {
  const { doc } = view
  if (!doc) return { ok: false, why: 'not-possible' }
  if (order.unsaved) await keepDraft(doc, order.unsaved)
  try {
    return await doc.recordMore((onto) => {
      const { createdAt } = newFolder()
      const note: FolderNote = { ...onto, kind: 'append', createdAt, savedPath: null }
      return start(view, { microphone: order.microphone, note })
    })
  } catch {
    return { ok: false, why: 'not-possible' }
  }
}

async function command(order: RecordingCommand): Promise<boolean> {
  const { desk } = voice()
  try {
    switch (order.type) {
      case 'pause':
        await desk.pause()
        break
      case 'resume':
        await desk.resume()
        break
      case 'finish':
        await desk.finish()
        break
      case 'keep-recording':
        await desk.keepRecording(order.confirmFromMs)
        break
      case 'discard-and-finish':
        await desk.discardAndFinish(order.confirmFromMs)
        break
      case 'retry':
        await desk.retry()
        break
    }
    return true
  } catch {
    return false
  }
}

async function startMeter(view: View, microphone: string | null): Promise<void> {
  stopMeter(view)
  const tellPage = (event: MeterEvent): void => send(view, VOICE_CHANNELS.meter, event)
  let meter: MicrophoneMeter
  try {
    meter = await MicrophoneMeter.start(await voice().recorder(), microphone)
  } catch (error) {
    const denied = error instanceof RecorderError && error.code === 'not-allowed'
    return tellPage({ type: 'failed', why: denied ? 'not-allowed' : 'failed' })
  }
  // The microphone is only open while somebody looks at how loud it is.
  if (view.contents.isDestroyed() || view.session || view.doc) return void meter.close()
  stopMeter(view)
  view.meter = meter
  meter.on('microphones', (microphones) => tellPage({ type: 'microphones', microphones }))
  meter.on('opened', (opened) => tellPage({ type: 'opened', microphone: opened }))
  meter.on('failed', (why) => tellPage({ type: 'failed', why }))
  meter.on('level', (level) => tellPage({ type: 'level', level }))
  meter.on('computer', (computer) => tellPage({ type: 'computer', ...computer }))
  meter.on('ended', () => tellPage({ type: 'ended' }))
}

function stopMeter(view: View): void {
  void view.meter?.close()
  view.meter = null
}

function openMicrophoneSettings(): void {
  if (process.platform === 'win32') void shell.openExternal('ms-settings:privacy-microphone')
  if (process.platform === 'darwin') {
    const pane = 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
    void shell.openExternal(pane)
  }
}

// ---- saving -----------------------------------------------------------------------

const keepDraft = (doc: NoteDoc, { tookRedo = false, ...draft }: EditedNote): Promise<void> =>
  doc.keepDraft(draft, tookRedo)

/**
 * Null: the person backed out. Never the file of a note in another tab, and with
 * `other` not the note's own.
 */
async function pickPlace(
  window: BrowserWindow | undefined,
  doc: NoteDoc,
  other: boolean,
): Promise<string | null> {
  const name = other ? `${nameOf(doc)} 2` : nameOf(doc)
  const contents = [...views.values()].find((view) => view.doc === doc)?.contents
  const wished = contents ? shellSide.folderFor(contents) : null
  const folder = doc.path ? dirname(doc.path) : (wished ?? configuredDefaultSaveDir(app))
  for (;;) {
    const picked = await showSaveDialogWithMemory(dialog, window, {
      title: tm('dlgSaveTitle'),
      defaultPath: join(folder, `${name}${VOICE_NOTE_EXT}`),
      filters: [{ name: tm('noteFiles'), extensions: [VOICE_NOTE_EXT.slice(1)] }],
    })
    if (picked.canceled || !picked.filePath) return null
    const path = picked.filePath.toLowerCase().endsWith(VOICE_NOTE_EXT)
      ? picked.filePath
      : `${picked.filePath}${VOICE_NOTE_EXT}`
    const open = viewOfFile(path)
    if (open && open.doc !== doc) await tell(window, tm('openElsewhere'))
    else if (other && doc.path && sameFile(path, doc.path)) await tell(window, tm('changedMsg'))
    else return path
  }
}

/** Where a save goes: into the note's own file, unless that would write over somebody else's version. */
async function placeToSave(
  window: BrowserWindow | undefined,
  doc: NoteDoc,
  mode: SaveRequest['mode'],
): Promise<string | null> {
  const conflict = await doc.conflict()
  if (!conflict) return mode === 'save' && doc.path ? doc.path : pickPlace(window, doc, false)
  if (!(await askForAnotherName(window, conflict))) return null
  return pickPlace(window, doc, conflict === 'changed-elsewhere')
}

function whyNotSaved(error: unknown): string {
  return (error as NodeJS.ErrnoException).code === 'ENOSPC' ? tm('failNoSpace') : tm('failSave')
}

async function save(view: View, request: SaveRequest): Promise<SaveResult> {
  const { doc } = view
  if (!doc || doc.readOnly) return { ok: false, why: 'failed', error: tm('failSave') }
  const { mode, auto = false, note } = request
  try {
    let path: string | null
    if (auto) {
      if (!doc.path || doc.unsavedSound || (await doc.conflict())) {
        return { ok: false, why: 'ask-person' }
      }
      path = doc.path
    } else {
      path = await placeToSave(windowOf(view), doc, mode)
      if (path === null) return { ok: false, why: 'canceled' }
    }
    const { tookRedo = false, ...draft } = note
    const { soundMissing } = await doc.save(draft, path, tookRedo)
    saved(view, doc)
    return { ok: true, filePath: path, soundMissing }
  } catch (error) {
    return { ok: false, why: 'failed', error: whyNotSaved(error) }
  }
}

function saved(view: View, doc: NoteDoc): void {
  doc.dirty = false
  if (view.justRecorded) {
    view.justRecorded = false
    void doc.decided()
  }
  shellSide.fileSaved(view.contents, doc.path!)
  tellListeners()
}

/** Resolves when the page has saved, or false when it did not or the person backed out. */
export function voiceTriggerSave(contents: WebContents, mode: SaveMode = 'save'): Promise<boolean> {
  const view = views.get(contents.id)
  if (!view || contents.isDestroyed()) return Promise.resolve(false)
  view.saveWaiter?.(false)
  // There is no time limit: the person may be looking for a place.
  return new Promise((done) => {
    view.saveWaiter = done
    send(view, VOICE_CHANNELS.saveRequest, mode)
  })
}

export function voiceSendMenuCommand(contents: WebContents, command: VoiceMenuCommand): void {
  if (!contents.isDestroyed()) contents.send(VOICE_CHANNELS.menuCommand, command)
}

// ---- models -----------------------------------------------------------------------

async function withModels(
  view: View,
  work: (options: { signal: AbortSignal; onProgress(done: number): void }) => Promise<unknown>,
): Promise<ModelsResult> {
  view.models?.abort()
  const stop = new AbortController()
  view.models = stop
  try {
    await work({
      signal: stop.signal,
      onProgress: (done) => send(view, VOICE_CHANNELS.modelsProgress, done),
    })
  } catch (error) {
    if (stop.signal.aborted) return { ok: false, code: 'canceled' }
    return { ok: false, code: error instanceof SpeechError ? error.code : 'storage' }
  } finally {
    if (view.models === stop) view.models = null
  }
  // Every note that waited for them, whichever tab asked.
  if ((await voice().speech.models.missing(SPEECH_MODELS)).length === 0) {
    for (const { doc } of views.values()) {
      if (doc?.hearing.state.kind === 'no-models') void doc.goOnHearing()
    }
  }
  return { ok: true }
}

async function pickModel(view: View): Promise<ModelsResult> {
  const picked = await showOpenDialogWithMemory(dialog, windowOf(view), {
    title: tm('dlgPickModel'),
    filters: [{ name: tm('modelFiles'), extensions: ['gguf'] }],
    properties: ['openFile', 'multiSelections'],
  })
  if (picked.canceled) return { ok: false, code: 'canceled' }
  return withModels(view, async (options) => {
    for (const path of picked.filePaths) await voice().speech.models.takeFile(path, options)
  })
}

// ---- closing ----------------------------------------------------------------------

/**
 * Ends the recording and settles what becomes of it with the system's dialogs.
 * False: the person backed out, and nothing is closed.
 */
async function finishAndSettle(
  window: BrowserWindow | undefined,
  view: View | undefined,
): Promise<boolean> {
  const { desk } = voice()
  const session = desk.live?.session
  if (session === undefined) return true
  settling = true
  let doc: NoteDoc | null = null
  try {
    await desk.finish()
    if (view) {
      await takeRecording(view, session)
      doc = view.doc
    } else {
      doc = await NoteDoc.open(voice(), { session })
      if (await dropEmpty(doc, session)) return true
    }
    // Nothing was recorded, and the tab shows that.
    if (!doc || (view && !view.justRecorded)) return true
    await settle(window, view, doc)
    if (view) view.justRecorded = false
    return true
  } catch {
    // The sound is in its folder and in the list of unsaved recordings.
    return true
  } finally {
    settling = false
    doc?.waitForDecision(false)
    if (view) send(view, VOICE_CHANNELS.reload)
    else await doc?.close({ keepDrafts: true }).catch(() => {})
  }
}

async function settle(
  window: BrowserWindow | undefined,
  view: View | undefined,
  doc: NoteDoc,
): Promise<void> {
  for (;;) {
    const answer = await askToSettle(window)
    if (answer === 'later') return
    if (answer === 'discard') {
      if (!(await askToDiscard(window, doc.unsavedSound === 'append'))) continue
      const left = await doc.discardRecording()
      if (view && !left) view.doc = null
      return
    }
    const path = await placeToSave(window, doc, 'save')
    if (path === null) continue
    try {
      await doc.save(draftOf(doc.now), path)
      if (view) saved(view, doc)
      return
    } catch (error) {
      await tell(window, whyNotSaved(error))
    }
  }
}

/** Asks what has to be asked before a tab closes. True when it may. */
export async function requestVoiceClose(contents: WebContents): Promise<boolean> {
  const view = views.get(contents.id)
  if (!view || contents.isDestroyed()) return true
  const window = windowOf(view)
  if (view.session && voice().desk.isLive(view.session)) {
    const answer = await askAboutRecording(window, 'tab')
    if (answer === 'finish') return finishAndSettle(window, view)
    return answer === 'keep'
  }
  const { doc } = view
  if (!doc?.dirty) return true
  const answer = await askAboutChanges(window, nameOf(doc))
  if (answer === 'cancel') return false
  if (answer === 'save') return voiceTriggerSave(contents)
  view.mayDrop = true
  return true
}

/**
 * What becomes of a window that is closed, or of an app that is ended, while a
 * recording runs. `close`: there is none any more, go on as always.
 */
export async function requestVoiceWindowClose(
  window: BrowserWindow,
): Promise<'close' | 'hide' | 'minimize' | 'stay'> {
  const desk = parts?.desk
  if (!desk?.live) return 'close'
  const parent = window.isVisible() ? window : undefined
  const leaving = (await canHideWindow()) ? 'hide' : 'minimize'
  const answer = await askAboutRecording(parent, leaving)
  if (answer === 'keep') return leaving
  if (answer === 'stay') return 'stay'
  const { session } = desk.live ?? {}
  const view = session === undefined ? undefined : recordingView(session)
  return (await finishAndSettle(parent, view)) ? 'close' : 'stay'
}

export function voiceIsDirty(webContentsId: number): boolean {
  const view = views.get(webContentsId)
  return view !== undefined && (view.doc?.dirty === true || voiceIsRecordingIn(webContentsId))
}

/** Such a tab closes only when a person says so. */
export function voiceIsRecordingIn(webContentsId: number): boolean {
  const session = views.get(webContentsId)?.session ?? null
  return session !== null && (parts?.desk.isLive(session) ?? false)
}

/**
 * What an AI program outside of the app may read of an open note: text, shown
 * names, times, marks and memos, as they are right now. Of a recording that runs
 * there are only the marks and memos.
 */
export async function voiceReadText(contents: WebContents): Promise<string> {
  const view = views.get(contents.id)
  // The tab may have come up only for this question.
  if (view?.wanted) await load(view)
  const labels = noteLabels(getUiLang())
  if (view && voiceIsRecordingIn(contents.id)) {
    const { createdAt, items, appendFromMs } = parts!.desk.live!
    const own = items.map((item) => ({ ...item, atMs: item.atMs + appendFromMs }))
    const before = view.doc?.now ?? createNote({ segments: [], createdAt })
    const notes = { ...before.notes, items: [...before.notes.items, ...own] }
    return noteTextForAi({ ...before, notes }, labels).text
  }
  if (!view?.doc) return ''
  return noteTextForAi(view.doc.now, labels).text
}

// ---- what the shell has to know ------------------------------------------------------

/**
 * Call once the app is ready: finds a recording that outlived the last app, and
 * has its tab opened. Also tidies what the last run left half deleted.
 */
export function startVoice(): Promise<void> {
  registerVoiceIpc()
  const { desk, folders, tool } = voice()
  // Without the recorder there can be no recording to find.
  if (tool.program === '') return started
  started = folders
    .finishDeletions()
    .catch(() => {})
    .then(() => desk.find())
  return started
}

/** Until then a folder may belong to a recorder nobody knows of yet. */
let started: Promise<void> = Promise.resolve()

/** The recording that runs, for the red button in the tab strip. */
export function voiceRecording(): { paused: boolean; contents: WebContents | null } | null {
  const live = parts?.desk.live
  if (!live) return null
  const { session, status } = live
  return {
    paused: status.state === 'paused',
    contents: recordingView(session)?.contents ?? null,
  }
}

/** Brings the recording that runs to the front. */
export const showVoiceRecording = showRecording

/** While this is true, no update is installed and the app is not ended without asking. */
export const voiceIsBusy = (): boolean => parts?.desk.busy ?? false

/** Nothing is recorded, and no page asks what becomes of a recording that just ended. */
export const voiceIsSettled = (): boolean =>
  !voiceIsBusy() && !settling && ![...views.values()].some(({ justRecorded }) => justRecorded)

/**
 * Told when a recording begins, ends, pauses, or gets into trouble, when its tab
 * comes or goes, and when the list of unsaved recordings may have changed.
 */
export function onVoiceChanged(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** What the icon beside the clock shows while a recording runs. */
export function recordingTrayEntry(): TrayEntry | null {
  const live = parts?.desk.live
  return live ? trayEntryOf(live, showRecording) : null
}

/** [Restart and install] during a recording: says why it waits, and returns true. */
export async function holdUpdateForRecording(window: BrowserWindow | undefined): Promise<boolean> {
  if (!voiceIsBusy()) return false
  await tell(window, tm('updateHeldMsg'))
  return true
}

/**
 * The app ends on purpose: a recording goes on for ten minutes without starting
 * it again, and text that was heard is put into its files.
 */
export async function leaveVoice(): Promise<void> {
  if (!parts) return
  const { desk, speech } = parts
  await desk.leave()
  await speech.stopAll()
  await Promise.all(closing)
}

/**
 * The computer is shutting down or the person is signing out. The recorder hears
 * of it by itself and saves; here only what the pages have not sent is fetched.
 */
export async function voiceWriteDraftsNow(withinMs = 5_000): Promise<void> {
  void parts?.desk.leave()
  const unsaved = [...views.values()].filter(({ doc }) => doc?.dirty)
  await Promise.all(
    unsaved.map(
      (view) =>
        new Promise<void>((done) => {
          const timer = setTimeout(done, withinMs)
          view.draftWaiter = () => {
            clearTimeout(timer)
            done()
          }
          send(view, VOICE_CHANNELS.draftNow)
        }),
    ),
  )
}

/** Recordings that are in no file. They are listed until a person saves or deletes them. */
export const listUnsavedRecordings = (): Promise<UnsavedRecording[]> =>
  started.then(() => voice().unsaved.list())

/** After the person was asked. False: it is open in a tab, or being recorded onto. */
export async function deleteUnsavedRecording(session: string): Promise<boolean> {
  const open = [...views.values()].some(({ doc }) => doc?.sessions.includes(session))
  if (open || voice().desk.isLive(session)) return false
  await voice().unsaved.delete(session)
  tellListeners()
  return true
}

export function voiceNotifyFileRenamed(contents: WebContents, filePath: string): void {
  const view = views.get(contents.id)
  if (!view?.doc) return
  void view.doc.renamed(filePath).catch(() => {})
  send(view, VOICE_CHANNELS.fileRenamed, filePath)
}

// ---- requests of the pages --------------------------------------------------------------

function newFolder(): { id: string; createdAt: string } {
  return { id: crypto.randomUUID(), createdAt: new Date().toISOString() }
}

let registered = false

export function registerVoiceIpc(): void {
  if (registered) return
  registered = true

  const handle = <Args extends unknown[]>(
    channel: string,
    run: (view: View, ...args: Args) => unknown,
  ): void => {
    ipcMain.handle(channel, (event, ...args) => {
      const view = views.get(event.sender.id)
      if (!view) throw new Error('not a voice note tab')
      return run(view, ...(args as Args))
    })
  }
  const on = <Args extends unknown[]>(
    channel: string,
    run: (view: View, ...args: Args) => void,
  ): void => {
    ipcMain.on(channel, (event, ...args) => {
      const view = views.get(event.sender.id)
      if (view) run(view, ...(args as Args))
    })
  }
  const docOf = (view: View): NoteDoc => {
    if (!view.doc) throw new Error('no note is open here')
    return view.doc
  }

  handle(VOICE_CHANNELS.load, load)
  on(VOICE_CHANNELS.goToOpenTab, ({ wanted }) => {
    const open =
      wanted && 'path' in wanted
        ? viewOfFile(wanted.path)
        : [...views.values()].find(({ doc }) => wanted && doc?.sessions.includes(wanted.session))
    if (open) shellSide.showTab(open.contents)
  })

  handle(VOICE_CHANNELS.meterStart, startMeter)
  on(VOICE_CHANNELS.meterChoose, ({ meter }, microphone: string | null) =>
    meter?.choose(microphone),
  )
  on(VOICE_CHANNELS.meterStop, stopMeter)
  on(VOICE_CHANNELS.microphoneSettings, openMicrophoneSettings)

  handle(VOICE_CHANNELS.record, record)
  handle(VOICE_CHANNELS.recordMore, recordMore)
  handle(VOICE_CHANNELS.command, (_view, order: RecordingCommand) => command(order))
  const { desk } = voice()
  handle(VOICE_CHANNELS.addItem, (_view, item: Parameters<RecordingDesk['addItem']>[0]) =>
    desk.addItem(item),
  )
  handle(VOICE_CHANNELS.editItem, (_view, id: string, text: string) => desk.editItem(id, text))
  handle(VOICE_CHANNELS.removeItem, (_view, id: string) => desk.removeItem(id))

  handle(VOICE_CHANNELS.keepForLater, async (view) => {
    view.justRecorded = false
    tellListeners()
    await docOf(view).decided()
  })
  handle(VOICE_CHANNELS.discardRecording, async (view) => {
    if (!view.justRecorded) throw new Error('nothing was just recorded here')
    const left = await docOf(view).discardRecording()
    view.justRecorded = false
    tellListeners()
    if (left) return
    leaveDoc(docOf(view), false)
    view.doc = null
    send(view, VOICE_CHANNELS.reload)
  })
  handle(VOICE_CHANNELS.save, save)
  on(VOICE_CHANNELS.saveRequestAck, (view, ok: boolean) => {
    view.saveWaiter?.(ok === true)
    view.saveWaiter = null
  })
  handle(VOICE_CHANNELS.draft, (view, note: EditedNote) => {
    view.mayDrop = false
    return keepDraft(docOf(view), note)
  })
  on(VOICE_CHANNELS.draftNowDone, (view) => {
    view.draftWaiter?.()
    view.draftWaiter = null
  })
  on(VOICE_CHANNELS.dirtyChanged, ({ doc }, dirty: boolean) => {
    if (!doc) return
    if (dirty) doc.dirty = true
    // Undone back to what is in the file: nothing is left to bring back.
    else if (doc.dirty) void doc.dropDraft().catch(() => {})
  })
  handle(VOICE_CHANNELS.deleteSound, async (view) => {
    try {
      await docOf(view).deleteSound()
      return { ok: true }
    } catch {
      return { ok: false, error: tm('failDeleteSound') }
    }
  })

  handle(VOICE_CHANNELS.hearGoOn, (view) => docOf(view).goOnHearing())
  handle(VOICE_CHANNELS.hearStop, (view) => docOf(view).stopHearing())
  handle(VOICE_CHANNELS.hearAgain, (view, language: string) => docOf(view).hearAgain(language))

  handle(VOICE_CHANNELS.models, async () => {
    const { speech } = voice()
    const missing = await speech.models.missing(SPEECH_MODELS)
    return {
      available: speech.available(),
      missing: missing.map(({ file, bytes }) => ({ file, bytes })),
    }
  })
  handle(VOICE_CHANNELS.modelsGet, (view) =>
    withModels(view, (options) => voice().speech.models.get(SPEECH_MODELS, options)),
  )
  handle(VOICE_CHANNELS.modelsPick, pickModel)
  on(VOICE_CHANNELS.modelsCancel, ({ models }) => models?.abort())
}
