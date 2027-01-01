/**
 * WebDAV in the shell's main process: the saved servers, the local copies of
 * opened files and the two-way sync of saves. The screens get server lists
 * and folder listings; passwords never leave this process.
 *
 * Only a person at the screen starts anything: there is no AI tool, terminal
 * command or MCP tool for WebDAV. The AI reads a WebDAV file only the way it
 * reads any file the person has open or attaches.
 */
import { join } from 'node:path'
import { dialog, ipcMain, safeStorage, session, webContents, type BrowserWindow } from 'electron'
import type { Lang } from '@genoffice/i18n'
import { openPlan } from '@genoffice/google-drive'
import { WebDavClient, hasDotSegment, parseServerUrl, type DavError } from '@genoffice/webdav'
import {
  MAX_WEBDAV_SERVERS,
  WEBDAV_CHANNELS,
  type WebDavAddFailure,
  type WebDavAddRequest,
  type WebDavAddResult,
  type WebDavCertificate,
  type WebDavEntry,
  type WebDavKeptCopies,
  type WebDavListResult,
  type WebDavOpenResult,
  type WebDavServerInfo,
} from '../../shared/webdav-api'
import { entryType } from '../drive/drive-ai'
import { driveTokenSeals } from '../drive/drive-vault'
import {
  WebDavFiles,
  type WebDavAnswer,
  type WebDavNotice,
  type WebDavQuestion,
} from './webdav-files'
import { WebDavConnections, isFingerprint } from './webdav-connections'
import { WebDavServers } from './webdav-servers'
import { copyFileName, webdavText } from './webdav-strings'

export interface WebDavIpcDeps {
  userData: () => string
  lang: () => Lang
  /** the window dialogs attach to */
  window: () => BrowserWindow | null
  openPath: (path: string) => boolean
  isOpen: (path: string) => boolean
}

export interface WebDavService {
  /** a local path is a copy of a server file: reopen through the server so a stale copy is refreshed */
  reopen(path: string): Promise<boolean> | null
  stop(): void
}

const ID = /^[0-9a-f-]{36}$/
const MAX_PATH = 2000

function pathOf(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > MAX_PATH || raw.includes('\0')) return null
  // a path that climbs out of the connected folder would carry the sign-in elsewhere on the server
  if (hasDotSegment(raw)) return null
  return raw.startsWith('/') ? raw : `/${raw}`
}

function addFailure(error: DavError): WebDavAddFailure {
  switch (error.kind) {
    case 'not-connected':
      return 'auth'
    case 'not-found':
      return 'not-found'
    case 'forbidden':
      return 'forbidden'
    case 'certificate':
      return 'certificate'
    default:
      return 'network'
  }
}

export function registerWebDavIpc(deps: WebDavIpcDeps): WebDavService {
  const connections = new WebDavConnections((name, options) => session.fromPartition(name, options))
  const servers = new WebDavServers(join(deps.userData(), 'webdav-servers.json'), {
    available: () => driveTokenSeals(safeStorage, process.platform),
    encrypt: (text) => safeStorage.encryptString(text),
    decrypt: (bytes) => safeStorage.decryptString(bytes),
  })
  const t = (key: Parameters<typeof webdavText>[1], params?: Record<string, string>) =>
    webdavText(deps.lang(), key, params)

  // one client per server, so a Digest sign-in is not redone for every call
  const clients = new Map<string, WebDavClient>()
  const clientFor = (id: string): WebDavClient | null => {
    const cached = clients.get(id)
    if (cached) return cached
    const secrets = servers.secrets(id)
    if (!secrets) return null
    const client = new WebDavClient({
      baseUrl: secrets.url,
      credentials: secrets.username
        ? { username: secrets.username, password: secrets.password }
        : null,
      fetch: connections.forServer(secrets.url, secrets.certificate),
      knownScheme: secrets.auth,
      onScheme: (scheme) => void servers.setAuth(id, scheme),
    })
    clients.set(id, client)
    return client
  }

  const broadcast = () => {
    const list = servers.info()
    for (const wc of webContents.getAllWebContents()) {
      if (wc.isDestroyed()) continue
      wc.send(WEBDAV_CHANNELS.serversChanged, list)
    }
  }

  const ask = async (question: WebDavQuestion): Promise<WebDavAnswer> => {
    const message =
      question.kind === 'changed'
        ? t('askChanged', { name: question.name })
        : question.kind === 'read-only'
          ? t('askReadOnly', { name: question.name })
          : t('askGone', { name: question.name })
    const answers: WebDavAnswer[] =
      question.kind === 'changed' ? ['overwrite', 'copy', 'local'] : ['copy', 'local']
    const labels = answers.map((a) =>
      a === 'overwrite' ? t('btnOverwrite') : a === 'copy' ? t('btnCopy') : t('btnLocal'),
    )
    const options = {
      type: 'warning' as const,
      title: t('dialogTitle'),
      message,
      detail: t('askDetail'),
      buttons: labels,
      defaultId: answers.indexOf('copy'),
      cancelId: answers.indexOf('local'),
      noLink: true,
    }
    const win = deps.window()
    const { response } = win
      ? await dialog.showMessageBox(win, options)
      : await dialog.showMessageBox(options)
    return answers[response] ?? 'local'
  }

  const noticeText = (notice: WebDavNotice): string => {
    switch (notice.kind) {
      case 'saved-copy':
        return t('noticeCopy', { copyName: notice.copyName })
      case 'copy-failed':
        return t('noticeCopyFailed', { name: notice.name })
      case 'sign-in':
        return t('noticeSignIn', { name: notice.name })
      case 'certificate':
        return t('noticeCertificate', { name: notice.name })
      case 'upload-failed':
        return t('noticeUploadFailed', { name: notice.name })
    }
  }

  const notify = (notice: WebDavNotice) => {
    if (notice.kind === 'sign-in' || notice.kind === 'certificate') {
      const problem = notice.kind === 'sign-in' ? 'password' : 'certificate'
      if (servers.setProblem(notice.serverId, problem)) broadcast()
    }
    const options = {
      type: notice.kind === 'saved-copy' ? ('info' as const) : ('warning' as const),
      title: t('dialogTitle'),
      message: noticeText(notice),
      buttons: [t('ok')],
      noLink: true,
    }
    const win = deps.window()
    void (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options))
  }

  const files = new WebDavFiles({
    client: clientFor,
    cacheDir: join(deps.userData(), 'webdav-cache'),
    openPath: deps.openPath,
    isOpen: deps.isOpen,
    ask,
    notify,
    reached: (id) => seen(id, { ok: true }),
    copyName: (name) => copyFileName(name, t('copySuffix')),
  })

  /** What a request says about the saved password and certificate; a server reached again gets the waiting saves */
  function seen(id: string, result: { ok: true } | { ok: false; kind: string }): void {
    if (!result.ok && result.kind !== 'not-connected' && result.kind !== 'certificate') return
    const problem = result.ok ? null : result.kind === 'certificate' ? 'certificate' : 'password'
    if (!servers.setProblem(id, problem)) return
    if (result.ok) files.reconnected(id)
    broadcast()
  }

  void servers.load().then(() => {
    if (servers.info().length > 0) void files.start()
    broadcast()
  })

  ipcMain.handle(WEBDAV_CHANNELS.servers, async (): Promise<WebDavServerInfo[]> => {
    await servers.load()
    return servers.info()
  })

  /** Check a sign-in against the server before anything is saved */
  const probe = async (
    url: string,
    username: string,
    password: string,
    trusted: string | null,
    known: { id: string; auth: 'basic' | 'digest' | null } | null = null,
  ): Promise<{ error: DavError; certificate: WebDavCertificate | null } | null> => {
    const connection = connections.forCheck(url, trusted)
    const client = new WebDavClient({
      baseUrl: url,
      credentials: username ? { username, password } : null,
      fetch: connection.fetch,
      // a server already known keeps its scheme: a new password is no reason to accept a step down
      knownScheme: known?.auth ?? null,
      ...(known ? { onScheme: (scheme) => void servers.setAuth(known.id, scheme) } : {}),
    })
    const result = await client.check()
    if (result.ok) return null
    return {
      error: result,
      certificate: result.kind === 'certificate' ? connection.refused() : null,
    }
  }

  const refusal = (problem: {
    error: DavError
    certificate: WebDavCertificate | null
  }): WebDavAddResult => ({
    ok: false,
    reason: addFailure(problem.error),
    ...(problem.certificate ? { certificate: problem.certificate } : {}),
  })

  /** Ask a saved server again, with the certificate given in place of the one trusted before */
  const probeSaved = (id: string, trusted: string | null) => {
    const info = servers.info().find((s) => s.id === id)!
    return probe(info.url, info.username, servers.secrets(id)?.password ?? '', trusted, {
      id,
      auth: servers.saved(id).auth,
    })
  }

  ipcMain.handle(WEBDAV_CHANNELS.add, async (_event, raw: unknown): Promise<WebDavAddResult> => {
    await servers.load()
    const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<WebDavAddRequest>
    const parsed = typeof r.url === 'string' ? parseServerUrl(r.url) : null
    if (!parsed) return { ok: false, reason: 'url' }
    if (parsed.insecure && r.allowInsecure !== true) return { ok: false, reason: 'insecure' }
    if (servers.info().length >= MAX_WEBDAV_SERVERS) return { ok: false, reason: 'limit' }
    const username = typeof r.username === 'string' ? r.username.trim().slice(0, 200) : ''
    const password = typeof r.password === 'string' ? r.password.slice(0, 500) : ''
    const name =
      (typeof r.name === 'string' ? r.name.trim().slice(0, 60) : '') || new URL(parsed.url).hostname
    const trusted = isFingerprint(r.trustCertificate) ? r.trustCertificate : null
    const problem = await probe(parsed.url, username, password, trusted)
    if (problem) return refusal(problem)
    const id = await servers.add({
      name,
      url: parsed.url,
      username,
      password,
      certificate: trusted,
    })
    if (!id) return { ok: false, reason: 'limit' }
    void files.start()
    broadcast()
    return { ok: true, id }
  })

  ipcMain.handle(
    WEBDAV_CHANNELS.setPassword,
    async (_event, rawId: unknown, rawPassword: unknown): Promise<WebDavAddResult> => {
      await servers.load()
      if (typeof rawId !== 'string' || !ID.test(rawId) || !servers.has(rawId)) {
        return { ok: false, reason: 'not-found' }
      }
      const password = typeof rawPassword === 'string' ? rawPassword.slice(0, 500) : ''
      const known = servers.info().find((s) => s.id === rawId)!
      const { auth, certificate } = servers.saved(rawId)
      const problem = await probe(known.url, known.username, password, certificate, {
        id: rawId,
        auth,
      })
      if (problem) {
        if (problem.error.kind === 'certificate') seen(rawId, problem.error)
        return refusal(problem)
      }
      await servers.setPassword(rawId, password)
      clients.delete(rawId)
      files.reconnected(rawId)
      broadcast()
      return { ok: true, id: rawId }
    },
  )

  ipcMain.handle(
    WEBDAV_CHANNELS.certificate,
    async (_event, rawId: unknown): Promise<WebDavCertificate | null> => {
      await servers.load()
      if (typeof rawId !== 'string' || !ID.test(rawId) || !servers.has(rawId)) return null
      const problem = await probeSaved(rawId, servers.saved(rawId).certificate)
      seen(rawId, problem ? problem.error : { ok: true })
      return problem?.certificate ?? null
    },
  )

  ipcMain.handle(
    WEBDAV_CHANNELS.trustCertificate,
    async (_event, rawId: unknown, rawFingerprint: unknown): Promise<WebDavAddResult> => {
      await servers.load()
      if (typeof rawId !== 'string' || !ID.test(rawId) || !servers.has(rawId)) {
        return { ok: false, reason: 'not-found' }
      }
      if (!isFingerprint(rawFingerprint)) return { ok: false, reason: 'certificate' }
      const problem = await probeSaved(rawId, rawFingerprint)
      // saved once the server has shown this very certificate; what it says after that is another matter
      if (problem && ['certificate', 'network'].includes(problem.error.kind)) {
        return refusal(problem)
      }
      await servers.setCertificate(rawId, rawFingerprint)
      clients.delete(rawId)
      if (problem) seen(rawId, problem.error)
      else files.reconnected(rawId)
      broadcast()
      return problem ? refusal(problem) : { ok: true, id: rawId }
    },
  )

  ipcMain.handle(
    WEBDAV_CHANNELS.kept,
    async (_event, rawId: unknown): Promise<WebDavKeptCopies> => {
      if (typeof rawId !== 'string' || !ID.test(rawId)) return { count: 0, folder: null }
      return files.keptCopies(rawId)
    },
  )

  ipcMain.handle(WEBDAV_CHANNELS.remove, async (_event, rawId: unknown): Promise<void> => {
    await servers.load()
    if (typeof rawId !== 'string' || !ID.test(rawId)) return
    await servers.remove(rawId)
    clients.delete(rawId)
    await files.forget(rawId)
    broadcast()
  })

  ipcMain.handle(
    WEBDAV_CHANNELS.list,
    async (_event, rawId: unknown, rawPath: unknown): Promise<WebDavListResult> => {
      await servers.load()
      const path = pathOf(rawPath)
      const client = typeof rawId === 'string' && ID.test(rawId) ? clientFor(rawId) : null
      if (!client || !path) return { ok: false, kind: 'not-connected' }
      const result = await client.list(path)
      seen(rawId as string, result)
      if (!result.ok) return toErrorKind(result)
      const entries: WebDavEntry[] = result.entries.map((item) => {
        const entry: WebDavEntry = {
          path: item.path,
          name: item.name,
          type: item.isCollection ? 'folder' : entryType({ name: item.name, mimeType: '' }),
          modifiedTime: item.modified,
          openable:
            !item.isCollection && openPlan({ name: item.name, mimeType: '' }).kind !== 'none',
        }
        if (item.size !== undefined) entry.size = item.size
        return entry
      })
      return { ok: true, entries }
    },
  )

  ipcMain.handle(
    WEBDAV_CHANNELS.open,
    async (_event, rawId: unknown, rawPath: unknown): Promise<WebDavOpenResult> => {
      await servers.load()
      const path = pathOf(rawPath)
      if (typeof rawId !== 'string' || !ID.test(rawId) || !path) {
        return { ok: false, kind: 'not-found' }
      }
      const result = await files.open(rawId, path)
      // an open without a client says nothing about the password
      if (clientFor(rawId)) seen(rawId, result)
      if (result.ok) return result
      if (result.kind === 'unsupported' || result.kind === 'disk') {
        return { ok: false, kind: result.kind }
      }
      return toErrorKind({ ok: false, kind: result.kind })
    },
  )

  return {
    reopen(path) {
      const entry = files.entryFor(path)
      if (!entry) return null
      return files.open(entry.serverId, entry.remotePath).then((r) => r.ok || deps.openPath(path))
    },
    stop() {
      files.stop()
    },
  }
}

/** The client's error kinds the screens know; the rest read as a network problem */
function toErrorKind(error: DavError): {
  ok: false
  kind: Extract<WebDavListResult, { ok: false }>['kind']
} {
  switch (error.kind) {
    case 'not-connected':
    case 'not-found':
    case 'forbidden':
    case 'too-large':
    case 'rate-limit':
    case 'locked':
    case 'certificate':
    case 'network':
      return { ok: false, kind: error.kind }
    default:
      return { ok: false, kind: 'network' }
  }
}
