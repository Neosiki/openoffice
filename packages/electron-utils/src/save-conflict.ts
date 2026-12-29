/**
 * Same-document save guard for the editor mains (sheets, slides, PDF, markdown,
 * HTML, mindmap, HWP).
 *
 * When the same document is open in two split panes, both copies edit it. A
 * save from one copy must not silently overwrite a change the other copy made
 * on disk since this copy last read or wrote the file. So before a manual save
 * the editor asks here whether the path is open in another pane AND the disk
 * moved past the recorded state; only then does a dialog ask whether to
 * overwrite ("proceed") or keep the disk copy ("cancel"; the pane stays dirty
 * and the caller skips the write). Autosave never raises the dialog: it defers
 * silently (the caller answers `{ ok: false, reason: 'external-modified' }`).
 *
 * The guard only judges copy pairs: when the path is open nowhere else, a save
 * behaves exactly as before, whatever the disk holds. Untitled documents have
 * no path and are never judged. Pairs never engage for a path with no recorded
 * state. This module decides whether to write; it never writes.
 *
 * The Word editor keeps its own, stricter external-change check (apps/docs);
 * this module serves the editors that only guard against a sibling pane.
 */
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import type { BrowserWindow } from 'electron'
import type { OverwriteGuard } from './atomic-write'
import { saveConflictLabels } from './save-conflict-labels'

/** Tells the content of a file from any other */
export type HashFile = (path: string) => Promise<string>

/** Disk snapshot recorded when a copy last read or wrote a document path. */
export interface SaveDiskState {
  mtimeMs: number
  size: number
  hash: string
  /** How `hash` was taken, when it is not the sha256 of the content */
  hashFile?: HashFile
}

const sha256Hex = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const hashContent: HashFile = async (path) => sha256Hex(await readFile(path))

/**
 * stat + content hash of the file, or null when it is not a readable file. A
 * caller that has just read the file hands over what it read as `read`, so the
 * file is not read a second time for the hash: the content, or its hash when
 * the content went by in pieces. An editor whose files are too large to be
 * read for this has a hash of its own.
 */
export async function recordDiskState(
  path: string,
  read?: Uint8Array | string,
  hashFile?: HashFile,
): Promise<SaveDiskState | null> {
  try {
    const info = await stat(path)
    const known = typeof read === 'string' ? read : read && sha256Hex(read)
    const hash = known ?? (await (hashFile ?? hashContent)(path))
    return { mtimeMs: info.mtimeMs, size: info.size, hash, ...(hashFile ? { hashFile } : {}) }
  } catch {
    return null
  }
}

/**
 * True when the file on disk no longer matches the recorded state (same rule
 * as the Word editor's external-change check): no record or a missing file is
 * not a conflict, equal mtime+size skips the reread, and only a differing
 * mtime/size falls through to the hash comparison.
 */
export async function isModifiedSince(
  recorded: SaveDiskState | undefined,
  path: string,
): Promise<boolean> {
  if (!recorded) return false
  let current: { mtimeMs: number; size: number }
  try {
    current = await stat(path)
  } catch {
    return false
  }
  if (current.mtimeMs === recorded.mtimeMs && current.size === recorded.size) return false
  try {
    return (await (recorded.hashFile ?? hashContent)(path)) !== recorded.hash
  } catch {
    return false
  }
}

// Symbol.for: the probe survives multiple bundled copies of this module (one
// per editor), so the copy the shell fills is the one an editor main reads
const PROBE = Symbol.for('genoffice.open-path-probe')

type OpenPathProbe = (path: string) => boolean

function holder(): Record<symbol, OpenPathProbe | null | undefined> {
  return globalThis as unknown as Record<symbol, OpenPathProbe | null | undefined>
}

/** the shell's answer to "is this path open in another pane"; null removes it */
export function setOpenPathProbe(probe: OpenPathProbe | null): void {
  holder()[PROBE] = probe
}

/**
 * Whether the host says this path is open elsewhere in the app. Without a
 * probe (an editor running on its own) nothing is open elsewhere, and a broken
 * probe counts as "no sibling copy" so a normal save is never interrupted.
 */
export function isPathOpenElsewhere(path: string): boolean {
  const probe = holder()[PROBE]
  if (!probe) return false
  try {
    return probe(path) === true
  } catch {
    return false
  }
}

export interface SaveConflictOptions {
  /** the window the prompt should sit over; null shows it without a parent */
  parent: BrowserWindow | null
  path: string
  /** this copy's disk state, from its last read/write of the path */
  recorded: SaveDiskState | undefined
  lang: string
}

/**
 * Ask before a manual save overwrites a change made by the sibling pane.
 * Returns 'proceed' when nothing should stop the write — the path is open
 * nowhere else, the disk still matches the record, or the user chose to
 * overwrite — and 'cancel' when the user chose to keep the disk copy.
 */
export async function confirmOverwriteIfConflicted(
  options: SaveConflictOptions,
): Promise<'proceed' | 'cancel'> {
  if (!isPathOpenElsewhere(options.path)) return 'proceed'
  if (!(await isModifiedSince(options.recorded, options.path))) return 'proceed'
  return (await askToOverwrite(options)) ? 'proceed' : 'cancel'
}

/** The question itself: true when the person overwrites what is on disk. */
async function askToOverwrite(
  options: Pick<SaveConflictOptions, 'parent' | 'lang'>,
): Promise<boolean> {
  const labels = saveConflictLabels(options.lang)
  const { dialog } = await import('electron')
  const box = {
    type: 'warning' as const,
    message: labels.message,
    detail: labels.detail,
    buttons: [labels.overwrite, labels.cancel],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  }
  const parent = options.parent
  const { response } =
    parent && !parent.isDestroyed()
      ? await dialog.showMessageBox(parent, box)
      : await dialog.showMessageBox(box)
  return response === 0
}

/**
 * The guard of a save onto the document's own path, for `overwriteDocument`:
 * the split-copy rule above before the save starts, and for what another
 * writer of this app leaves while the save waits for its turn, whether or not
 * the path is open in a second pane. `recorded` is read each time, because an
 * earlier save of the same copy may have been the one that wrote.
 */
export function splitCopyGuard(
  options: Pick<SaveConflictOptions, 'parent' | 'path' | 'lang'> & {
    recorded: () => SaveDiskState | undefined
    auto: boolean
  },
): OverwriteGuard {
  const { path, recorded } = options
  return {
    conflicted: async () => isPathOpenElsewhere(path) && (await isModifiedSince(recorded(), path)),
    changed: () => isModifiedSince(recorded(), path),
    ask: options.auto ? null : () => askToOverwrite(options),
  }
}

/**
 * Whether a silent (auto) save must be skipped: true exactly when a manual
 * save would raise the prompt. Autosave never raises it — the caller leaves
 * the renderer dirty and answers `{ ok: false, reason: 'external-modified' }`.
 */
export async function shouldDeferAutoSave(
  path: string,
  recorded: SaveDiskState | undefined,
): Promise<boolean> {
  if (!isPathOpenElsewhere(path)) return false
  return isModifiedSince(recorded, path)
}
