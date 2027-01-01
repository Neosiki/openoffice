/**
 * WebDAV between the shell's main process and its screens. Settings adds,
 * lists and removes servers; the home screen browses a server's folders and
 * opens its files. Passwords go in through `add` and never come back: a
 * screen only learns whether a server has one.
 */

export const WEBDAV_CHANNELS = {
  servers: 'webdav:servers',
  serversChanged: 'webdav:servers-changed',
  add: 'webdav:add',
  setPassword: 'webdav:set-password',
  remove: 'webdav:remove',
  kept: 'webdav:kept',
  certificate: 'webdav:certificate',
  trustCertificate: 'webdav:trust-certificate',
  list: 'webdav:list',
  open: 'webdav:open',
} as const

/**
 * One saved server. hasPassword false on a server that needs one: the PC
 * could not keep it encrypted (or it was lost), so it is asked for again.
 * persisted false: this PC cannot encrypt, so the password lasts until the
 * app closes.
 */
export interface WebDavServerInfo {
  id: string
  name: string
  url: string
  username: string
  /** the server needs no sign-in (an empty user name) */
  open: boolean
  hasPassword: boolean
  persisted: boolean
  insecure: boolean
  /** the server refused the saved password since the app started: a new one is asked for */
  refused: boolean
  /** the person checked this server's own certificate and chose to trust it */
  trustsCertificate: boolean
  /** the server showed a certificate this PC does not trust since the app started */
  distrusted: boolean
}

/** A certificate the system does not vouch for, for the person to compare and decide on */
export interface WebDavCertificate {
  /** as main compares it; sent back when the person trusts it */
  fingerprint: string
  /** SHA-256, "F7:95:…" as browsers and NAS screens show it */
  fingerprintHex: string
  subject: string
  issuer: string
  /** ISO time or '' */
  expires: string
}

export interface WebDavAddRequest {
  name: string
  url: string
  username: string
  password: string
  /** the person confirmed that plain HTTP is meant (the password crosses the network readable) */
  allowInsecure: boolean
  /** the fingerprint of the certificate the person was shown and chose to trust */
  trustCertificate?: string
}

/**
 * url: not a usable http(s) address; insecure: plain HTTP without the
 * person's confirmation; auth: the server refused the sign-in; not-found: the
 * folder is not on that server; forbidden; certificate: this PC does not trust
 * the server's certificate; network: nothing answered; limit: too many servers.
 */
export type WebDavAddFailure =
  'url' | 'insecure' | 'auth' | 'not-found' | 'forbidden' | 'certificate' | 'network' | 'limit'

/** `certificate` comes with reason 'certificate' when the person may choose to trust it */
export type WebDavAddResult =
  | { ok: true; id: string }
  | { ok: false; reason: WebDavAddFailure; certificate?: WebDavCertificate }

export type WebDavErrorKind =
  | 'not-connected'
  | 'not-found'
  | 'forbidden'
  | 'too-large'
  | 'rate-limit'
  | 'locked'
  | 'certificate'
  | 'network'

export type WebDavEntryType =
  | 'folder'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'pdf'
  | 'markdown'
  | 'html'
  | 'mindmap'
  | 'hwp'
  | 'epub'
  | 'diagram'
  | 'whiteboard'
  | 'other'

export interface WebDavEntry {
  /** the path inside the server's connected folder, beginning with "/" */
  path: string
  name: string
  type: WebDavEntryType
  /** ISO time or '' */
  modifiedTime: string
  size?: number
  /** an editor here opens it */
  openable: boolean
}

/**
 * What removing a server leaves on this PC: copies with an edit that never
 * went up, copies kept here by choice and copies still open. `folder` is
 * where they are (null when none).
 */
export interface WebDavKeptCopies {
  count: number
  folder: string | null
}

export type WebDavListResult =
  { ok: true; entries: WebDavEntry[] } | { ok: false; kind: WebDavErrorKind }

export type WebDavOpenResult =
  { ok: true } | { ok: false; kind: WebDavErrorKind | 'unsupported' | 'disk' }

/** The screens' window.aiOfficeWebDav */
export interface WebDavApi {
  servers(): Promise<WebDavServerInfo[]>
  onServersChanged(listener: (servers: WebDavServerInfo[]) => void): () => void
  add(request: WebDavAddRequest): Promise<WebDavAddResult>
  setPassword(id: string, password: string): Promise<WebDavAddResult>
  /** the certificate a saved server shows now, when this PC does not trust it; null when it does */
  certificate(id: string): Promise<WebDavCertificate | null>
  /** trust exactly this certificate for this server from now on */
  trustCertificate(id: string, fingerprint: string): Promise<WebDavAddResult>
  /** what removing this server would leave on this PC, to say so before the person confirms */
  keptCopies(id: string): Promise<WebDavKeptCopies>
  remove(id: string): Promise<void>
  list(id: string, path: string): Promise<WebDavListResult>
  open(id: string, path: string): Promise<WebDavOpenResult>
}

/** The most servers one person connects; keeps the lists and the cache bounded */
export const MAX_WEBDAV_SERVERS = 10
