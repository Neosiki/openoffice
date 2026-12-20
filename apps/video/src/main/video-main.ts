/**
 * The video editor, on trial: off unless a development run turns it on
 * (`videoKitDir`); a packaged app never does.
 *
 * The kit's local server runs in a utility process (`host/`). The tab is this
 * module's page: the kit's page in a frame, and the shared AI panel beside it.
 * Its session reaches only the app's own files and that server. An export of
 * cuts and captions goes straight through ffmpeg.
 */
import { existsSync, mkdirSync } from 'node:fs'
import { basename, delimiter, join, relative } from 'node:path'
import { showSaveDialogWithMemory } from '@genoffice/electron-utils'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  session,
  shell,
  utilityProcess,
  WebContentsView,
} from 'electron'
import type {
  MediaAccessPermissionRequest,
  Session,
  UtilityProcess,
  WebContents,
  WebFrameMain,
} from 'electron'
import { RENDERER_SCHEME, resolveRendererFile } from '@genoffice/electron-utils/renderer-scheme'
import { uiFontResponse } from '@genoffice/electron-utils/ui-font-response'
import { uiFontsDir } from '@genoffice/electron-utils/ui-fonts-dir'
import { getUiLang } from '@genoffice/i18n'
import { VIDEO_CHANNELS } from '../shared/ipc'
import type {
  VideoApplyResult,
  VideoExportOutcome,
  VideoProject,
  VideoSpeechResult,
  VideoStart,
  VideoUndoResult,
} from '../shared/ipc'
import { registerVideoAiIpc } from './ai-attachments'
import { rendererResponse } from './renderer-files'
import { closeFilmPages, filmPageRequest } from './film-page'
import {
  answerSpeech,
  canHearSpeech,
  hearSpeech,
  readySpeech,
  stopSpeech,
  stopSpeechOf,
  type SpeechTab,
} from './speech'
import { isAllowedVideoPermission, isAllowedVideoRequest, projectIdOf } from './video-guard'

export type { VideoProject }

/** Where the page's built files are and what the shell knows; set once at start. */
export interface VideoRuntime {
  preloadPath: string
  rendererDir: string
  /** the app's theme now: `light`, `dark` or `system` */
  theme(): string
}
let runtime: VideoRuntime | null = null
export function configureVideoRuntime(config: VideoRuntime): void {
  runtime = config
}
export interface VideoExportResult {
  out: string
  frames: number
  /** how many of them the film's page drew; the others ffmpeg read from their files */
  drawn: number
  encoder: string
  captions: number
  ms: number
  steps: Record<string, number>
}
interface Server {
  process: UtilityProcess
  origin: string
  key: string
}

const START_MS = 60_000
const HOST = 'video'

/**
 * The kit's folder when the video editor is on, else null. It is on in a
 * development run with IEUM_VIDEO=1 (the trial, `tools/video-trial.mjs`);
 * IEUM_VIDEO_KIT names another folder of the kit to try. A packaged app never
 * turns it on until the trial is over (decision 0247).
 */
export function videoKitDir(): string | null {
  if (app.isPackaged) return null
  const built = join(app.getAppPath(), '..', 'video', 'out', 'kit', 'node_modules', 'openfilm')
  const dir = process.env.IEUM_VIDEO_KIT || (process.env.IEUM_VIDEO === '1' ? built : '')
  return dir && existsSync(join(dir, 'studio/server/server.mjs')) ? dir : null
}

let server: Promise<Server> | null = null
let running: UtilityProcess | null = null
const ports = new Set<string>()
/** where the editing page itself is served; films and their pages have other origins */
let editorOrigin: string | null = null
/** addresses the tab's session refused, host only */
const refused: string[] = []
let nextId = 1
const calls = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
const progress = new Map<number, (done: number) => void>()

let videoSession: Session | null = null
function sessionOfVideo(): Session {
  if (videoSession) return videoSession
  const ses = session.fromPartition('ieum-video')
  const fontsDir = uiFontsDir({
    isPackaged: app.isPackaged,
    getAppPath: () => app.getAppPath(),
    resourcesPath: process.resourcesPath ?? '',
  })
  ses.protocol.handle(RENDERER_SCHEME, async (request) => {
    const font = await uiFontResponse(request.url, fontsDir)
    if (font) return font
    const roots = new Map([[HOST, runtime!.rendererDir]])
    return rendererResponse(resolveRendererFile(roots, request.url), request.method)
  })
  ses.webRequest.onBeforeRequest((details, callback) => {
    const allowed =
      details.url.startsWith(`${RENDERER_SCHEME}:`) || isAllowedVideoRequest(details.url, ports)
    if (!allowed) refused.push(details.url.split('?')[0]!.slice(0, 120))
    callback({ cancel: !allowed })
  })
  ses.setSpellCheckerEnabled(false)
  ses.setPermissionRequestHandler((_contents, permission, callback, details) => {
    const { mediaTypes = [], securityOrigin = '' } = details as MediaAccessPermissionRequest
    const asked = { origin: securityOrigin, media: mediaTypes }
    callback(isAllowedVideoPermission(permission, asked, editorOrigin))
  })
  ses.setPermissionCheckHandler((_contents, permission, origin, { mediaType }) =>
    isAllowedVideoPermission(
      permission,
      { origin, media: mediaType ? [mediaType] : [] },
      editorOrigin,
    ),
  )
  return (videoSession = ses)
}

/** What the tab's session refused since the app started. */
export function videoRefusedRequests(): readonly string[] {
  return refused
}

/** The folder new projects are made in. */
export function videoLibraryDir(): string {
  const dir = process.env.IEUM_VIDEO_LIBRARY ?? join(app.getPath('userData'), 'video', 'projects')
  mkdirSync(dir, { recursive: true })
  return dir
}

function serverEnv(kit: string): NodeJS.ProcessEnv {
  const home = join(app.getPath('userData'), 'video')
  const guard = join(hostDir(), 'guard.cjs').replace(/\\/g, '/')
  // the media tools to use in place of the PC's own (a folder holding ffmpeg and ffprobe)
  const tools = process.env.IEUM_VIDEO_FFMPEG
  // Windows spells it `Path`; a second spelling beside it would be a second variable
  const pathName = Object.keys(process.env).find((name) => /^path$/i.test(name)) ?? 'PATH'
  return {
    ...process.env,
    ...(tools ? { [pathName]: `${tools}${delimiter}${process.env[pathName] ?? ''}` } : {}),
    IEUM_VIDEO_KIT: kit,
    // every Node process the server starts is guarded like the server
    NODE_OPTIONS: `--require "${guard}"`,
    OPENFILM_HOME: join(home, 'home'),
    OPENFILM_SHARED_HOME: join(home, 'shared'),
    OPENFILM_LIBRARY: videoLibraryDir(),
    OPENFILM_NO_STATS: '1',
    OPENFILM_NO_BROWSER: '1',
    OPENFILM_NO_UPDATE_CHECK: '1',
    IEUM_VIDEO_LANGUAGE: getUiLang(),
    IEUM_VIDEO_THEME: runtime?.theme() ?? 'system',
    IEUM_VIDEO_SPEECH: canHearSpeech() ? '1' : '',
  }
}

// a development run only: the app's folder is apps/shell
const hostDir = (): string => join(app.getAppPath(), '..', 'video', 'host')

function startServer(kit: string): Promise<Server> {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(join(hostDir(), 'studio-host.mjs'), [], {
      env: serverEnv(kit),
      serviceName: 'ieum-video',
      stdio: 'pipe',
    })
    running = child
    child.stdout?.on('data', (chunk) => console.log(`[video] ${String(chunk).trimEnd()}`))
    child.stderr?.on('data', (chunk) => console.warn(`[video] ${String(chunk).trimEnd()}`))
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('the video editor did not start in time'))
    }, START_MS)
    child.on('message', (message) => {
      if (message.type === 'ready') {
        clearTimeout(timer)
        ports.clear()
        for (const origin of message.origins) if (origin) ports.add(new URL(origin).port)
        editorOrigin = new URL(message.origin).origin
        resolve({ process: child, origin: message.origin, key: message.key })
      } else if (message.type === 'reply') {
        const call = calls.get(message.id)
        calls.delete(message.id)
        if (message.error === undefined) call?.resolve(message.value)
        else call?.reject(Object.assign(new Error(message.error), { code: message.code }))
      } else if (message.type === 'progress') {
        progress.get(message.job)?.(message.done)
      } else if (message.type === 'ask') {
        void answer(child, message)
      }
    })
    child.on('exit', (code) => {
      clearTimeout(timer)
      if (running === child) running = null
      server = null
      const gone = new Error(`the video editor stopped (${code})`)
      for (const call of calls.values()) call.reject(gone)
      calls.clear()
      reject(gone)
    })
  })
}

async function answer(
  child: UtilityProcess,
  ask: { id: number; op: string; args: Record<string, unknown> },
): Promise<void> {
  try {
    let value: unknown = null
    if (ask.op === 'reveal') shell.showItemInFolder(String(ask.args.file))
    else if (ask.op === 'readySpeech') {
      await readySpeech(Number(ask.args.run), speechTabOf(String(ask.args.root)))
    } else if (ask.op === 'hearSpeech') {
      value = await hearSpeech(Number(ask.args.run), String(ask.args.samples))
    } else if (ask.op === 'stopSpeech') stopSpeech(Number(ask.args.run))
    else {
      // the film is served for this one export on a port of its own
      if (ask.op === 'page.open') {
        const url = new URL(String(ask.args.url))
        if (url.hostname !== '127.0.0.1') throw new Error('not a local film')
        ports.add(url.port)
      }
      value = await filmPageRequest(ask.op, ask.args, sessionOfVideo())
    }
    child.postMessage({ type: 'answer', id: ask.id, value })
  } catch (error) {
    child.postMessage({ type: 'answer', id: ask.id, error: String((error as Error).message) })
  }
}

function videoServer(): Promise<Server> {
  const kit = videoKitDir()
  if (!kit) return Promise.reject(new Error('the video editor is not turned on'))
  server ??= startServer(kit).catch((error) => {
    server = null
    throw error
  })
  return server
}

async function ask<T>(op: string, args: unknown): Promise<T> {
  const { process: child } = await videoServer()
  return new Promise<T>((resolve, reject) => {
    const id = nextId++
    calls.set(id, { resolve: (value) => resolve(value as T), reject })
    child.postMessage({ type: 'call', id, op, args })
  })
}

/** What each tab shows: the project asked for, then the one its frame shows. */
interface VideoTab {
  contents: WebContents
  name: string
  path?: string
  project: VideoProject | null
  /** the export running, and the last one's file */
  job?: number
  exported?: string
  /** where captions from speech show how far they are */
  speech: SpeechTab
}
const tabs = new Map<number, VideoTab>()
let projectHook: ((contents: WebContents, project: VideoProject) => void) | null = null
/** Told when a tab shows a project, also another one opened inside the editor. */
export function setVideoProjectHook(hook: typeof projectHook): void {
  projectHook = hook
}

/** The tab that shows the project in `root`: its person is asked, and told how far it is. */
function speechTabOf(root: string): SpeechTab {
  const tab = [...tabs.values()].find(
    ({ project }) => project && relative(project.path, root) === '',
  )
  if (!tab) throw new Error('no tab shows this project')
  return tab.speech
}

function setProject(tab: VideoTab, project: VideoProject): void {
  tab.project = project
  projectHook?.(tab.contents, project)
}

async function startTab(tab: VideoTab): Promise<VideoStart> {
  const { origin, key } = await videoServer()
  await ask('look', { language: getUiLang(), theme: runtime?.theme() ?? 'system' })
  const again = tab.project?.path ?? tab.path
  const project = again
    ? await ask<VideoProject>('openProject', { path: again })
    : await ask<VideoProject>('createProject', { name: tab.name })
  setProject(tab, project)
  const to = `/projects/${encodeURIComponent(project.id)}`
  return { url: `${origin}/open?key=${key}&to=${encodeURIComponent(to)}`, project }
}

/** The editing frame of a tab, once it shows a project. */
function editingFrame(tab: VideoTab): WebFrameMain | undefined {
  return tab.contents.mainFrame.frames.find((frame) => projectIdOf(frame.url) !== null)
}

/** Follows the project the person opens inside the frame. */
async function frameMoved(tab: VideoTab, url: string): Promise<void> {
  const id = projectIdOf(url)
  if (!id || id === tab.project?.id) return
  const project = await ask<VideoProject | null>('projectById', { id })
  if (!project || tab.contents.isDestroyed()) return
  setProject(tab, project)
  tab.contents.send(VIDEO_CHANNELS.projectChanged, project)
}

/** Runs in the frame: the clips the person has picked, and the playhead in seconds. */
const READ_SEEN = `(() => {
  const clips = [...document.querySelectorAll('[data-block-id]')]
    .filter((block) => block.querySelector('[data-block-frame]'))
    .map((block) => block.dataset.blockId)
  return { clips: [...new Set(clips)], clock: document.body.innerText.match(/\\b(\\d+):(\\d\\d):(\\d\\d):(\\d\\d)\\b/)?.slice(1, 5) ?? null }
})()`

interface Seen {
  clips: string[]
  clock: string[] | null
}

async function readVideo(tab: VideoTab): Promise<string> {
  const project = tab.project
  if (!project) throw new Error('no project is open')
  const seen = (await editingFrame(tab)
    ?.executeJavaScript(READ_SEEN)
    .catch(() => null)) as Seen | null | undefined
  const { text } = await ask<{ text: string }>('readFilm', {
    path: project.path,
    name: project.name,
    seen: seen ?? null,
  })
  return text
}

let ipcRegistered = false
function registerVideoIpc(): void {
  if (ipcRegistered) return
  ipcRegistered = true
  const tabOf = (contents: WebContents): VideoTab => {
    const tab = tabs.get(contents.id)
    if (!tab) throw new Error('not a video tab')
    return tab
  }
  const projectPath = (contents: WebContents): string => {
    const path = tabOf(contents).project?.path
    if (!path) throw new Error('no project is open')
    return path
  }
  ipcMain.handle(VIDEO_CHANNELS.start, (e) => startTab(tabOf(e.sender)))
  ipcMain.handle(VIDEO_CHANNELS.read, (e) => readVideo(tabOf(e.sender)))
  ipcMain.handle(VIDEO_CHANNELS.apply, (e, ops: unknown) =>
    ask<VideoApplyResult>('applyFilm', {
      path: projectPath(e.sender),
      ops: Array.isArray(ops) ? ops : [],
    }),
  )
  ipcMain.handle(VIDEO_CHANNELS.undo, (e, token: unknown) => {
    projectPath(e.sender)
    return ask<VideoUndoResult>('undoFilm', { token: String(token) })
  })
  ipcMain.handle(VIDEO_CHANNELS.background, (e, clip: unknown) =>
    ask<string | null>('backgroundOf', { path: projectPath(e.sender), clip: String(clip) }),
  )
  ipcMain.handle(VIDEO_CHANNELS.captionSpeech, (e, replace: unknown) =>
    ask<VideoSpeechResult>('captionSpeech', {
      ...tabOf(e.sender).project,
      path: projectPath(e.sender),
      replace: replace === true,
    }),
  )
  ipcMain.on(VIDEO_CHANNELS.captionSpeechStop, (e) => {
    const tab = tabs.get(e.sender.id)
    if (!tab?.project) return
    stopSpeechOf(tab.speech)
    void ask('stopCaptionSpeech', { path: tab.project.path }).catch(() => {})
  })
  ipcMain.on(VIDEO_CHANNELS.speechAnswer, (e, yes: unknown) => {
    const tab = tabs.get(e.sender.id)
    if (tab) answerSpeech(tab.speech, yes === true)
  })
  ipcMain.on(VIDEO_CHANNELS.speechStop, (e) => {
    const tab = tabs.get(e.sender.id)
    if (tab) stopSpeechOf(tab.speech)
  })
  ipcMain.handle(VIDEO_CHANNELS.exportRun, (e) => exportFromTab(tabOf(e.sender)))
  ipcMain.on(VIDEO_CHANNELS.exportStop, (e) => {
    const job = tabs.get(e.sender.id)?.job
    if (job !== undefined) cancelVideoExport(job)
  })
  ipcMain.on(VIDEO_CHANNELS.exportShow, (e) => {
    const file = tabs.get(e.sender.id)?.exported
    if (file) shell.showItemInFolder(file)
  })
  // a neighbor file of the film may be read by its name
  registerVideoAiIpc({
    filePathOf: (id) => {
      const path = tabs.get(id)?.project?.path
      return path && join(path, 'film.html')
    },
  })
}

export function createVideoView(name: string, path?: string): WebContentsView {
  registerVideoIpc()
  const view = new WebContentsView({
    webPreferences: {
      preload: runtime!.preloadPath,
      session: sessionOfVideo(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  const contents = view.webContents
  const speech: SpeechTab = {
    show: (state) => {
      if (!contents.isDestroyed()) contents.send(VIDEO_CHANNELS.speechState, state)
    },
  }
  const tab: VideoTab = { contents, name, path, project: null, speech }
  const { id } = contents
  tabs.set(id, tab)
  contents.once('destroyed', () => {
    tabs.delete(id)
    stopSpeechOf(speech)
  })
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  // the page stays where it is; its frame may move within the local server
  contents.on('will-navigate', (details) => details.preventDefault())
  contents.on('will-frame-navigate', (details) => {
    if (!details.isMainFrame && !isAllowedVideoRequest(details.url, ports)) details.preventDefault()
  })
  const moved = (url: string): void =>
    void frameMoved(tab, url).catch((error) => console.warn('[video]', error))
  contents.on('did-frame-navigate', (_e, url, _code, _status, isMainFrame) => {
    if (!isMainFrame) moved(url)
  })
  contents.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (!isMainFrame) moved(url)
  })
  void contents.loadURL(`${RENDERER_SCHEME}://${HOST}/index.html`)
  return view
}

/** The project the tab shows now. */
export function videoProjectOf(contents: WebContents): VideoProject | null {
  return tabs.get(contents.id)?.project ?? null
}

/** The tab's Export: asks for a place, then exports with the tab told how far it is. */
async function exportFromTab(tab: VideoTab): Promise<VideoExportOutcome> {
  const { contents, project } = tab
  if (!project || tab.job !== undefined) return { cancelled: true }
  const win = BrowserWindow.fromWebContents(contents) ?? BrowserWindow.getFocusedWindow()
  const picked = await showSaveDialogWithMemory(dialog, win ?? undefined, {
    defaultPath: `${project.name}.mp4`,
    filters: [{ name: 'MP4', extensions: ['mp4'] }],
  })
  if (picked.canceled || !picked.filePath) return { cancelled: true }
  const tell = (done: number): void => {
    if (!contents.isDestroyed()) contents.send(VIDEO_CHANNELS.exportProgress, done)
  }
  tell(0)
  try {
    const made = await exportVideo(project.path, picked.filePath, tell, (job) => {
      tab.job = job
    })
    tab.exported = made.out
    return { saved: basename(made.out) }
  } catch (error) {
    if ((error as { code?: string }).code === 'cancelled') return { cancelled: true }
    throw error
  } finally {
    tab.job = undefined
  }
}

/** Export picked in the app's menu: the same as the editor's own button. */
export function requestVideoExport(contents: WebContents): void {
  contents.send(VIDEO_CHANNELS.exportRequest)
}

/** Exports a project to an MP4; `onJob` hears the number that stops it. */
export async function exportVideo(
  path: string,
  out: string,
  onProgress: (done: number) => void = () => {},
  onJob: (job: number) => void = () => {},
): Promise<VideoExportResult> {
  const job = nextId++
  progress.set(job, onProgress)
  onJob(job)
  try {
    return await ask<VideoExportResult>('export', { path, out, job })
  } finally {
    progress.delete(job)
  }
}

/** Stops an export; `exportVideo` ends once what it wrote is taken away. */
export function cancelVideoExport(job: number): void {
  void ask('cancelExport', { job }).catch(() => {})
}

/** Ends the server and the hidden pages; called on every way out of the app. */
export function stopVideoEditor(): void {
  closeFilmPages()
  running?.kill()
  running = null
  server = null
}
