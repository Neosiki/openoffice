import { readFile, stat } from 'node:fs/promises'
import { isValidProjectId, PROJECT_FOLDER_NAMES } from '@genoffice/project-store'
import {
  BUNDLE_FILE,
  BUNDLE_FORMAT_VERSION,
  BUNDLE_LIMITS,
  SHARED_LIMITS,
  type HeldValue,
  type SharedCellRef,
  type SharedKind,
  type StoredBundle,
  type StoredBundleDocument,
  type StoredKeptPlace,
  type StoredSharedItem,
} from '@genoffice/project-store/bundle-api'
import { plainFileIn } from '../folder-files'
import { isPlainSegment } from '../paths'
import type { HeldDataFile } from '../write-guard'

/**
 * `.ieumoffice/bundle.json` (decision 0287): the project's shared content, the role of its
 * documents, and what the person left as it is.
 *
 * The file travels with the folder, so it may come from another PC, a newer app or an
 * editor. What the app does not understand it does not use, and leaves in the file: keys
 * stay on the entries they came with and entries keep their place. Only a path that leads
 * out of the folder is thrown away. A change is made to the file as it is right before the
 * write (`changeBundleFile`, inside the write guard), never to an earlier reading.
 */

/** An amount that does not name its currency */
const DEFAULT_CURRENCY = 'KRW'

const KINDS: readonly SharedKind[] = ['date', 'time', 'amount', 'text']

const LISTS = ['shared', 'documents', 'kept', 'dismissed'] as const
type ListName = (typeof LISTS)[number]

const MOST: Record<ListName, number> = {
  shared: SHARED_LIMITS.items,
  documents: BUNDLE_LIMITS.documents,
  kept: BUNDLE_LIMITS.kept,
  dismissed: BUNDLE_LIMITS.dismissed,
}

export interface BundleFile {
  /** What the app can use of the file */
  bundle: StoredBundle
  /** Written by a newer app: shown as far as it can be read, never written */
  newer: boolean
  /** There is a file the app cannot read; the first write keeps it as `bundle.json.broken` */
  broken: boolean
}

type Raw = Record<string, unknown>

/** Entries that stay in the file unused, each with its place in the list */
type Unused = { at: number; entry: unknown }[]

interface ParsedBundle extends BundleFile {
  /** The object as the file has it */
  raw: Raw
  unused: Partial<Record<ListName, Unused>>
}

function objectOf(value: unknown): Raw | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : null
}

/** One line of at most `most` characters; `least` 0 also takes an empty one */
function isLine(value: unknown, least: number, most: number): value is string {
  if (typeof value !== 'string' || /[\r\n\u2028\u2029]/.test(value)) return false
  return value.trim().length >= least && Array.from(value).length <= most
}

function isDay(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const at = new Date(`${value}T00:00:00Z`)
  // 30 February is read as a day in March
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(value)
}

/**
 * A path as the file may hold it: below the folder, `/` between the names. Null for any other,
 * also for a name some systems cannot tell apart (one that ends in a dot or holds a `:`).
 */
export function bundlePath(value: unknown): string | null {
  if (typeof value !== 'string' || value.includes('\\')) return null
  const path = value.normalize('NFC')
  return path.split('/').every(isPlainSegment) ? path : null
}

function isHeld(kind: SharedKind, { value, currency, short }: Raw): boolean {
  switch (kind) {
    case 'date':
      return isDay(value)
    case 'time':
      return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
    case 'amount':
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) return false
      return currency === undefined || (isLine(currency, 3, 3) && /^[A-Z]{3}$/.test(currency))
    case 'text':
      if (!isLine(value, 1, SHARED_LIMITS.textChars)) return false
      return (
        short === undefined || isLine(short, SHARED_LIMITS.shortMinChars, SHARED_LIMITS.shortChars)
      )
  }
}

/** `raw` as a value of this kind, with every key it has; null when it is none */
function heldOf(kind: SharedKind, raw: unknown): HeldValue | null {
  const held = objectOf(raw)
  if (!held || !isHeld(kind, held)) return null
  const unnamed = kind === 'amount' && held.currency === undefined
  return (unnamed ? { ...held, currency: DEFAULT_CURRENCY } : held) as unknown as HeldValue
}

function sharedOf(entry: unknown): StoredSharedItem | null {
  const raw = objectOf(entry)
  const kind = KINDS.find((known) => known === raw?.kind)
  if (!raw || !kind || !isValidProjectId(raw.id)) return null
  if (!isLine(raw.name, 0, SHARED_LIMITS.nameChars)) return null
  if (raw.ai !== undefined && typeof raw.ai !== 'boolean') return null
  const now = heldOf(kind, raw)
  const olds = raw.was ?? []
  if (!now || !Array.isArray(olds)) return null
  const was = olds.map((old) => heldOf(kind, old))
  if (!was.every((old) => old !== null)) return null
  const item = { ...now, was: oldValues(kind, now, was) } as StoredSharedItem
  if (raw.from !== undefined) {
    const from = objectOf(raw.from)
    const parts = [from?.path, from?.sheet, from?.cell, from?.label]
    if (!from || !parts.every((part) => typeof part === 'string')) return null
    const path = bundlePath(from.path)
    if (path === null) delete item.from
    else item.from = { ...from, path } as unknown as SharedCellRef
  }
  return item
}

function documentOf(entry: unknown): StoredBundleDocument | null | undefined {
  const raw = objectOf(entry)
  if (!raw || typeof raw.path !== 'string') return null
  const path = bundlePath(raw.path)
  if (path === null) return undefined
  if (raw.role !== 'made' && raw.role !== 'reference') return null
  if (raw.by !== 'app' && raw.by !== 'person') return null
  const madeFrom = raw.madeFrom
  if (madeFrom !== undefined && !Array.isArray(madeFrom)) return null
  return {
    ...raw,
    path,
    ...(madeFrom ? { madeFrom: madeFrom.map(bundlePath).filter((from) => from !== null) } : {}),
  } as StoredBundleDocument
}

function keptOf(entry: unknown): StoredKeptPlace | null | undefined {
  const raw = objectOf(entry)
  if (!raw || typeof raw.path !== 'string') return null
  const path = bundlePath(raw.path)
  if (path === null) return undefined
  const isValue = (value: unknown) => typeof value === 'string' || typeof value === 'number'
  if (!isValidProjectId(raw.id) || !isValue(raw.value) || !isValue(raw.against)) return null
  if (typeof raw.text !== 'string' || !/^[0-9a-f]{16}$/.test(raw.text)) return null
  return { ...raw, path } as StoredKeptPlace
}

/**
 * One list of the file. `read` answers null for an entry the app cannot use, which stays in
 * the file, and undefined for one to throw away. `again` is what a second entry of the same
 * key is.
 */
function listOf<T>(
  raw: unknown,
  most: number,
  read: (entry: unknown) => T | null | undefined,
  keyOf: (item: T) => string,
  again: null | undefined,
): { used: T[]; unused: Unused } {
  const used: T[] = []
  const unused: Unused = []
  const seen = new Set<string>()
  for (const [at, entry] of (Array.isArray(raw) ? raw : []).entries()) {
    let item = read(entry)
    if (item && seen.has(keyOf(item))) item = again
    if (item === undefined) continue
    if (item === null || used.length === most) {
      unused.push({ at, entry })
      continue
    }
    seen.add(keyOf(item))
    used.push(item)
  }
  return { used, unused }
}

function emptyBundle(broken: boolean): ParsedBundle {
  const bundle = {
    version: BUNDLE_FORMAT_VERSION,
    shared: [],
    documents: [],
    kept: [],
    dismissed: [],
  }
  return { bundle, newer: false, broken, raw: {}, unused: {} }
}

function parse(text: string | null): ParsedBundle {
  if (text === null || text.trim() === '') return emptyBundle(false)
  let raw: Raw | null
  try {
    raw = objectOf(JSON.parse(text))
  } catch {
    raw = null
  }
  const version = raw?.version ?? BUNDLE_FORMAT_VERSION
  if (!raw || typeof version !== 'number') return emptyBundle(true)
  const newer = version > BUNDLE_FORMAT_VERSION
  // writing would replace a list the app cannot make out
  if (!newer && LISTS.some((name) => raw[name] !== undefined && !Array.isArray(raw[name]))) {
    return emptyBundle(true)
  }
  const shared = listOf(raw.shared, MOST.shared, sharedOf, (item) => item.id, null)
  const documents = listOf(
    raw.documents,
    MOST.documents,
    documentOf,
    (document) => document.path,
    undefined,
  )
  const kept = listOf(
    raw.kept,
    MOST.kept,
    keptOf,
    ({ path, id, value, text: hash }) => JSON.stringify([path, id, value, hash]),
    undefined,
  )
  const dismissed = listOf(
    raw.dismissed,
    MOST.dismissed,
    (entry) => (typeof entry === 'string' ? entry : null),
    (key) => key,
    undefined,
  )
  return {
    bundle: {
      version,
      shared: shared.used,
      documents: documents.used,
      kept: kept.used,
      dismissed: dismissed.used,
    },
    newer,
    broken: false,
    raw,
    unused: {
      shared: shared.unused,
      documents: documents.unused,
      kept: kept.unused,
      dismissed: dismissed.unused,
    },
  }
}

const withoutMark = (text: string): string => (text.startsWith('\uFEFF') ? text.slice(1) : text)

/** What a text of `bundle.json` holds; null is no file, and as good as an empty one */
export function parseBundle(text: string | null): BundleFile {
  const { bundle, newer, broken } = parse(text === null ? null : withoutMark(text))
  return { bundle, newer, broken }
}

async function load(root: string): Promise<{ text: string | null; tooLarge: boolean }> {
  const path = await plainFileIn(root, [PROJECT_FOLDER_NAMES.dataDir, BUNDLE_FILE])
  if (!path) return { text: null, tooLarge: false }
  if ((await stat(path)).size > BUNDLE_LIMITS.fileBytes) return { text: null, tooLarge: true }
  return { text: withoutMark(await readFile(path, 'utf8')), tooLarge: false }
}

/** The text the trust record hashes; null when there is none the app reads */
export async function readBundleText(root: string): Promise<string | null> {
  try {
    return (await load(root)).text
  } catch {
    return null
  }
}

/** `bundle.json` of a project folder as it is now. Rejects when a file that is there cannot be read */
export async function readBundle(root: string): Promise<BundleFile> {
  const { text, tooLarge } = await load(root)
  return tooLarge ? { ...parseBundle(null), broken: true } : parseBundle(text)
}

/** The bundle as it should read, or null to leave it as it is. Gets it as it is right before the write */
export type BundleChange = (bundle: StoredBundle) => StoredBundle | null

export type BundleFileChange =
  /** `wrote` is absent when nothing had to be written; `before` is null for a file set aside */
  | { status: 'ok'; bundle: StoredBundle; wrote?: { before: string | null; after: string } }
  | { status: 'newer' | 'full' | 'invalid' }

function textOf(now: ParsedBundle, next: StoredBundle): string {
  const out: Raw = { ...now.raw, version: BUNDLE_FORMAT_VERSION }
  for (const name of LISTS) {
    const list: unknown[] = [...next[name]]
    for (const { at, entry } of now.unused[name] ?? []) {
      list.splice(Math.min(at, list.length), 0, entry)
    }
    out[name] = list
  }
  return `${JSON.stringify(out, null, 2)}\n`
}

/** One read, change and write of the file, while the write guard holds it */
export async function changeBundleFile(
  file: HeldDataFile,
  change: BundleChange,
): Promise<BundleFileChange> {
  const info = await file.stat()
  // the same file a reader takes: one name, within the size
  const readable = info !== null && info.nlink <= 1 && info.size <= BUNDLE_LIMITS.fileBytes
  const before = readable ? withoutMark(await file.read()) : null
  const now = parse(before)
  if (now.newer) return { status: 'newer' }

  const next = change(now.bundle)
  if (next === null) return { status: 'ok', bundle: now.bundle }
  if (LISTS.some((name) => next[name].length > MOST[name])) return { status: 'full' }
  const after = textOf(now, next)
  if (Buffer.byteLength(after, 'utf8') > BUNDLE_LIMITS.fileBytes) return { status: 'full' }
  // an entry that would not be read again would be lost without a word
  const { bundle } = parse(after)
  if (LISTS.some((name) => bundle[name].length < next[name].length)) return { status: 'invalid' }
  if (after === before) return { status: 'ok', bundle }

  const aside = info !== null && (!readable || now.broken)
  if (aside) await file.setAside(`${BUNDLE_FILE}.broken`)
  await file.write(after)
  return { status: 'ok', bundle, wrote: { before: aside ? null : before, after } }
}

// ────────────────────────── old values ──────────────────────────

function isSame(kind: SharedKind, a: HeldValue, b: HeldValue): boolean {
  if (a.value !== b.value) return false
  if (kind === 'amount') {
    return (a.currency ?? DEFAULT_CURRENCY) === (b.currency ?? DEFAULT_CURRENCY)
  }
  // the same text under another short form: the documents still hold the old short form
  return !a.short || !b.short || a.short === b.short
}

/** Old values as they are kept: newest first, each once, ten at most, never the current one */
function oldValues(kind: SharedKind, now: HeldValue, was: readonly HeldValue[]): HeldValue[] {
  const kept: HeldValue[] = []
  for (const old of was) {
    if (isSame(kind, old, now) || kept.some((other) => isSame(kind, old, other))) continue
    kept.push(old)
  }
  return kept.slice(0, SHARED_LIMITS.oldValues)
}

/** Whether the documents the person makes hold the value that is about to change */
export interface ValueSearch {
  /** Some document holds it, in whatever place */
  found: boolean
  /** Some document could not be read, so not finding it says nothing */
  unread: boolean
}

/**
 * `item` with a new current value. The one before becomes its newest old value, unless no
 * document ever held it (a slip put right before anything was aligned).
 */
export function withNewValue(
  item: StoredSharedItem,
  next: HeldValue,
  search: ValueSearch,
): StoredSharedItem {
  const { value, currency, short } = item
  const before = { value, ...(currency ? { currency } : {}), ...(short ? { short } : {}) }
  const out: StoredSharedItem = { ...item, value: next.value }
  if (next.currency) out.currency = next.currency
  else delete out.currency
  if (next.short) out.short = next.short
  else delete out.short
  const was = search.found || search.unread ? [before, ...item.was] : item.was
  return { ...out, was: oldValues(item.kind, next, was) }
}

/** `item` with what the person says the documents hold now as its newest old value */
export function withOldValue(item: StoredSharedItem, old: HeldValue): StoredSharedItem {
  return { ...item, was: oldValues(item.kind, item, [old, ...item.was]) }
}
