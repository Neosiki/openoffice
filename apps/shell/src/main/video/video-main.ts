/**
 * The video editor (prototype). Off unless IEUM_VIDEO_KIT names the folder of
 * the editor kit; a packaged app never turns it on.
 *
 * The kit's local server runs in a utility process (resources/video-host), the
 * tab shows its page in a session of its own that reaches only that server,
 * and an export of cuts and captions goes straight through ffmpeg.
 */
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { app, session, shell, utilityProcess, WebContentsView } from 'electron'
import type { Session, UtilityProcess, WebContents } from 'electron'
import { closeFilmPages, filmPageRequest } from './film-page'
import { isAllowedVideoRequest, projectIdOf } from './video-guard'

export interface VideoProject {
  id: string
  name: string
  path: string
}
export interface VideoExportResult {
  out: string
  frames: number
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

/** The kit's folder when the prototype is turned on, else null. */
export function videoKitDir(): string | null {
  const dir = process.env.IEUM_VIDEO_KIT
  return !app.isPackaged && dir && existsSync(join(dir, 'studio/server/server.mjs')) ? dir : null
}

let server: Promise<Server> | null = null
let running: UtilityProcess | null = null
const ports = new Set<string>()
/** addresses the tab's session refused, host only */
const refused: string[] = []
let nextId = 1
const calls = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
const progress = new Map<number, (done: number) => void>()

let videoSession: Session | null = null
function sessionOfVideo(): Session {
  if (videoSession) return videoSession
  const ses = session.fromPartition('ieum-video')
  ses.webRequest.onBeforeRequest((details, callback) => {
    const allowed = isAllowedVideoRequest(details.url, ports)
    if (!allowed) refused.push(details.url.split('?')[0]!.slice(0, 120))
    callback({ cancel: !allowed })
  })
  ses.setSpellCheckerEnabled(false)
  const granted = new Set(['clipboard-sanitized-write', 'fullscreen'])
  ses.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(granted.has(permission)),
  )
  ses.setPermissionCheckHandler((_contents, permission) => granted.has(permission))
  return (videoSession = ses)
}

/** What the tab's session refused since the app started. */
export function videoRefusedRequests(): readonly string[] {
  return refused
}

function serverEnv(kit: string): NodeJS.ProcessEnv {
  const home = join(app.getPath('userData'), 'video')
  const library = process.env.IEUM_VIDEO_LIBRARY ?? join(home, 'projects')
  mkdirSync(library, { recursive: true })
  const guard = join(hostDir(), 'guard.cjs').replace(/\\/g, '/')
  return {
    ...process.env,
    IEUM_VIDEO_KIT: kit,
    // every Node process the server starts is guarded like the server
    NODE_OPTIONS: `--require "${guard}"`,
    OPENFILM_HOME: join(home, 'home'),
    OPENFILM_SHARED_HOME: join(home, 'shared'),
    OPENFILM_LIBRARY: library,
    OPENFILM_NO_STATS: '1',
    OPENFILM_NO_BROWSER: '1',
    OPENFILM_NO_UPDATE_CHECK: '1',
  }
}

const hostDir = (): string => join(app.getAppPath(), 'resources', 'video-host')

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

/** Shows a project in the tab: the folder at `path`, or with none a new one called `name`. */
async function showProject(contents: WebContents, name: string, path?: string): Promise<void> {
  const { origin, key } = await videoServer()
  const project = path
    ? await ask<VideoProject>('openProject', { path })
    : await ask<VideoProject>('createProject', { name })
  if (contents.isDestroyed()) return
  const to = `/projects/${encodeURIComponent(project.id)}`
  await contents.loadURL(`${origin}/open?key=${key}&to=${encodeURIComponent(to)}`)
}

const FAILED_PAGE = (why: string): string =>
  `data:text/plain;charset=utf-8,${encodeURIComponent(`Video editor prototype: ${why}`)}`

export function createVideoView(name: string, path?: string): WebContentsView {
  const view = new WebContentsView({
    webPreferences: {
      session: sessionOfVideo(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  const contents = view.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (details) => {
    if (!isAllowedVideoRequest(details.url, ports)) details.preventDefault()
  })
  showProject(contents, name, path).catch((error: Error) => {
    console.error('[video]', error)
    if (!contents.isDestroyed()) void contents.loadURL(FAILED_PAGE(error.message))
  })
  return view
}

/** The project the tab shows now. */
export async function videoProjectOf(contents: WebContents): Promise<VideoProject | null> {
  const id = projectIdOf(contents.getURL())
  return id ? ask<VideoProject | null>('projectById', { id }) : null
}

/**
 * Exports a project of cuts and captions to an MP4 through ffmpeg. Rejects
 * with `code: 'needs-full-render'` when the film has anything else in it.
 */
export async function exportVideoFast(
  path: string,
  out: string,
  onProgress: (done: number) => void = () => {},
): Promise<VideoExportResult> {
  const job = nextId++
  progress.set(job, onProgress)
  try {
    return await ask<VideoExportResult>('export', { path, out, job })
  } finally {
    progress.delete(job)
  }
}

/** Ends the server and the hidden pages; called on every way out of the app. */
export function stopVideoEditor(): void {
  closeFilmPages()
  running?.kill()
  running = null
  server = null
}
