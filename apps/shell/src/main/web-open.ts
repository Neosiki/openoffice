import { writeFile } from 'node:fs/promises'
import { app, dialog, type BrowserWindow, type MessageBoxOptions } from 'electron'
import { fetchWithSsrfGuard, readBodyCapped } from '@genoffice/electron-utils'
import type { Lang } from '@genoffice/i18n'
import { webOpenText } from './web-open-strings'

/**
 * Opening documents from a web page: `ieumoffice://open?url=<https address>`,
 * with `url` repeated for several documents. Any page can navigate to such a
 * link, so the link itself is untrusted: nothing is fetched before the person
 * agrees, only public https addresses are fetched (every redirect hop too),
 * and only bytes that really are one of the document types below are saved.
 * The link carries addresses and nothing else; it cannot name a folder, start
 * the AI or change a setting.
 */

/** The link's scheme; electron-builder.cjs and build/installer.nsh register the same one. */
export const WEB_OPEN_SCHEME = 'ieumoffice'

const MAX_DOCUMENTS = 20
const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024
const DOWNLOAD_TIMEOUT_MS = 60_000
/** Downloads at a time: each is held in memory until it is saved */
const DOWNLOADS_AT_ONCE = 3
const SHOWN_ADDRESS_CHARS = 120
const MAX_NAME_CHARS = 75

type Signature = 'ole' | 'zip' | 'pdf' | 'text'

/** Document types a page may hand over: no web pages, no macro workbooks, no scripts */
const SIGNATURE_OF: Readonly<Record<string, Signature>> = {
  hwp: 'ole',
  xls: 'ole',
  hwpx: 'zip',
  docx: 'zip',
  xlsx: 'zip',
  pptx: 'zip',
  odt: 'zip',
  ods: 'zip',
  pdf: 'pdf',
  csv: 'text',
  txt: 'text',
  md: 'text',
}

export function isWebOpenLink(arg: string): boolean {
  return arg.toLowerCase().startsWith(`${WEB_OPEN_SCHEME}:`)
}

/**
 * The link this launch came with, and nothing else of the command line. A
 * program that hands a link to Windows without escaping its quotes lets the
 * page end the argument and add options of its own (`--headless-export … --out
 * …`), so a launch by a link keeps the link alone. `argv` is changed in place:
 * every later reader of `process.argv` sees the same.
 */
export function takeLaunchLink(argv: string[]): string | undefined {
  const link = argv.find(isWebOpenLink)
  if (link !== undefined) argv.splice(1, argv.length, link)
  return link
}

/** The https addresses a link names, or null when any part of the link is not acceptable */
export function parseWebOpenLink(link: string): string[] | null {
  let parsed: URL
  try {
    parsed = new URL(link)
  } catch {
    return null
  }
  if (parsed.protocol !== `${WEB_OPEN_SCHEME}:` || parsed.hostname !== 'open') return null
  const addresses: string[] = []
  for (const raw of parsed.searchParams.getAll('url')) {
    let address: URL
    try {
      address = new URL(raw)
    } catch {
      return null
    }
    if (address.protocol !== 'https:' || address.username || address.password) return null
    if (!addresses.includes(address.href)) addresses.push(address.href)
  }
  return addresses.length > 0 && addresses.length <= MAX_DOCUMENTS ? addresses : null
}

/** Control and direction characters that could make a shown name or address read as another */
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g

function decoded(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

function shownAddress(address: string): string {
  const url = new URL(address)
  const rest = decoded(url.pathname + url.search).replace(UNSAFE_CHARS, '')
  // the site is never cut: its end is what tells bank.kr from bank.kr.evil.example
  const room = Math.max(0, SHOWN_ADDRESS_CHARS - url.host.length)
  return url.host + (rest.length > room ? `${rest.slice(0, room)}…` : rest)
}

/** "Cancel" is the default and what closing the dialog means */
export function webOpenDialogOptions(lang: Lang, addresses: readonly string[]): MessageBoxOptions {
  return {
    type: 'question',
    title: webOpenText(lang, 'title'),
    message: webOpenText(lang, 'body'),
    detail: `${addresses.map(shownAddress).join('\n')}\n\n${webOpenText(lang, 'warn')}`,
    buttons: [webOpenText(lang, 'cancel'), webOpenText(lang, 'open')],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  }
}

/** The file name a response gives (Content-Disposition, else the address), made safe for any OS */
export function documentNameOf(address: string, disposition: string | null): string | null {
  const extended = /filename\*\s*=\s*utf-8''([^;]+)/i.exec(disposition ?? '')?.[1]
  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(disposition ?? '')
  const named = extended ? decoded(extended.trim()) : (plain?.[1] ?? plain?.[2]?.trim())
  const raw = named || decoded(new URL(address).pathname.split('/').pop() ?? '')
  const clean = raw
    .replace(UNSAFE_CHARS, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
  const dot = clean.lastIndexOf('.')
  if (dot < 1) return null
  const ext = clean.slice(dot + 1).toLowerCase()
  if (!Object.hasOwn(SIGNATURE_OF, ext)) return null
  const stem = clean.slice(0, dot).replace(/^[.\s]+|[.\s]+$/g, '')
  if (!stem) return null
  // a device name (CON, NUL, COM1…) is not a file on Windows
  const safe = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem) ? `_${stem}` : stem
  return `${[...safe].slice(0, MAX_NAME_CHARS).join('')}.${ext}`
}

const startsWith = (bytes: Uint8Array, head: readonly number[]): boolean =>
  head.every((byte, i) => bytes[i] === byte)

/** Whether the bytes are what the name says: an error page saved as .hwp is refused */
export function bytesMatchName(name: string, bytes: Uint8Array): boolean {
  switch (SIGNATURE_OF[name.slice(name.lastIndexOf('.') + 1).toLowerCase()]) {
    case 'ole':
      return startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
    case 'zip':
      return startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])
    case 'pdf':
      return startsWith(bytes, [0x25, 0x50, 0x44, 0x46])
    case 'text':
      return bytes.length > 0 && !bytes.subarray(0, 4096).includes(0)
    default:
      return false
  }
}

export interface WebDocument {
  name: string
  bytes: Uint8Array
}

/** One document, or null for anything that is not a whole, allowed document */
export async function fetchWebDocument(
  address: string,
  fetchImpl?: typeof fetch,
): Promise<WebDocument | null> {
  try {
    const resp = await fetchWithSsrfGuard(address, {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      headersForHop: (url) => {
        // the guard also follows http; a document the person agreed to stays on https
        if (new URL(url).protocol !== 'https:') throw new Error('redirected off https')
        return undefined
      },
      ...(fetchImpl ? { fetchImpl } : {}),
    })
    if (!resp) return null
    const name = resp.ok ? documentNameOf(address, resp.headers.get('content-disposition')) : null
    if (!name) {
      await resp.body?.cancel().catch(() => {})
      return null
    }
    const bytes = await readBodyCapped(resp, MAX_DOCUMENT_BYTES)
    return bytesMatchName(name, bytes) ? { name, bytes } : null
  } catch {
    return null
  }
}

/**
 * Mark a saved document as downloaded from the web, as browsers do: Office then
 * opens it in Protected View. Windows only, and best effort (a FAT drive has no
 * place for the mark). The address is left out.
 */
export async function markFromWeb(
  path: string,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  if (platform !== 'win32') return
  await writeFile(`${path}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n').catch(() => {})
}

export interface WebOpenDeps {
  lang(): Lang
  window(): BrowserWindow | null
  /** brings the app forward so the question is seen */
  reveal(): void
  /** writes one document under a free name and returns its path */
  save(name: string, bytes: Uint8Array): Promise<string>
  openPaths(paths: readonly string[]): void
  /** test seams */
  ask?(options: MessageBoxOptions): Promise<number>
  fetchImpl?: typeof fetch
}

export interface WebOpen {
  /** a link from the OS; kept until `start` when the app is still coming up */
  receive(link: string): void
  /** the window is up and the launch list is answered: links may ask now */
  start(): void
}

export function createWebOpen(deps: WebOpenDeps): WebOpen {
  let started = false
  let busy = false
  let waiting: string | null = null

  const ask =
    deps.ask ??
    (async (options: MessageBoxOptions): Promise<number> => {
      const win = deps.window()
      const { response } =
        win && !win.isDestroyed()
          ? await dialog.showMessageBox(win, options)
          : await dialog.showMessageBox(options)
      return response
    })

  const run = async (link: string): Promise<void> => {
    const lang = deps.lang()
    const tell = (key: 'badLink' | 'failed', detail = '') =>
      ask({ type: 'warning', message: webOpenText(lang, key), detail, noLink: true })
    deps.reveal()
    const addresses = parseWebOpenLink(link)
    if (!addresses) {
      await tell('badLink')
      return
    }
    if ((await ask(webOpenDialogOptions(lang, addresses))) !== 1) return
    const paths: string[] = []
    const failed: string[] = []
    for (let at = 0; at < addresses.length; at += DOWNLOADS_AT_ONCE) {
      const batch = addresses.slice(at, at + DOWNLOADS_AT_ONCE)
      const documents = await Promise.all(
        batch.map((address) => fetchWebDocument(address, deps.fetchImpl)),
      )
      // saved one at a time and in the link's order: two documents may share a name
      for (const [i, document] of documents.entries()) {
        try {
          if (!document) throw new Error('not a document')
          paths.push(await deps.save(document.name, document.bytes))
        } catch {
          failed.push(shownAddress(batch[i]!))
        }
      }
    }
    if (paths.length > 0) deps.openPaths(paths)
    if (failed.length > 0) await tell('failed', failed.join('\n'))
  }

  const receive = (link: string): void => {
    if (!started) {
      waiting = link
      return
    }
    // a page that fires links in a row gets one question, not a pile of them
    if (busy) return
    busy = true
    void run(link)
      .catch((error) => console.warn('[web-open] failed:', error))
      .finally(() => {
        busy = false
      })
  }

  return {
    receive,
    start: () => {
      started = true
      const link = waiting
      waiting = null
      if (link) receive(link)
    },
  }
}

/** macOS hands links over as an event, before or after the app is ready */
export function listenForWebOpenLinks(webOpen: WebOpen): void {
  app.on('open-url', (event, url) => {
    event.preventDefault()
    if (isWebOpenLink(url)) webOpen.receive(url)
  })
}
