import { realpath, type Stats } from 'node:fs'
import { lstat, open, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { PROJECT_FOLDER_NAMES, type ProjectId } from '@genoffice/project-store'
import type { DocumentRefusal } from '@genoffice/project-store/bundle-api'
import type { WaitsForDocument } from '@genoffice/project-store/work-api'
import { relativeInside, samePath } from '../paths'
import type { AlignerDeps, OpenState } from './aligner'
import { bundlePath } from './file'
import type { BundleDocument } from './types'

/**
 * May the app write this document now? Asked inside every write of a document, right before
 * the file is replaced, whatever a screen showed or a caller checked before: the answer
 * changes when a person starts typing, an AI starts to work or a folder becomes a link.
 */

const realpathNative = promisify(realpath.native)

export interface StandingAsk {
  projectId: ProjectId
  /** Canonical folder of the project */
  root: string
  document: BundleDocument
  /** An alignment changes only documents the person makes; taking back has a record instead */
  needsRole: boolean
}

export type StandingDeps = Pick<
  AlignerDeps,
  'platform' | 'roleOf' | 'visibility' | 'isCloudOnly' | 'openStateOf' | 'leftoverCopyOf'
>

const OPEN_REFUSALS: Record<OpenState, DocumentRefusal | null> = {
  closed: null,
  clean: null,
  dirty: 'unsaved',
  busy: 'ai-busy',
  detached: 'detached',
}

const errorCode = (error: unknown): string => (error as NodeJS.ErrnoException).code ?? ''

async function lstatOrNull(path: string): Promise<Stats | null> {
  try {
    return await lstat(path)
  } catch {
    return null
  }
}

/** What is wrong with the way to `root/segments`: every step a real one, no link among them */
async function wayRefusal(
  root: string,
  segments: readonly string[],
  platform: NodeJS.Platform,
): Promise<DocumentRefusal | null> {
  let path = root
  for (const [index, segment] of [null, ...segments].entries()) {
    if (segment !== null) path = join(path, segment)
    const info = await lstatOrNull(path)
    if (!info) return 'gone'
    if (info.isSymbolicLink()) return 'linked-file'
    if (!(index === segments.length ? info.isFile() : info.isDirectory())) return 'gone'
  }
  try {
    // what `lstat` does not tell: a mount or a folder above the project that became a link
    return samePath(await realpathNative(path), path, platform) ? null : 'linked-file'
  } catch {
    return 'gone'
  }
}

/** Opens the file for writing without writing: tells who else has it, and how many names it has */
async function fileRefusal(
  path: string,
  platform: NodeJS.Platform,
): Promise<DocumentRefusal | null> {
  try {
    const file = await open(path, 'r+')
    try {
      const info = await file.stat()
      if (info.nlink > 1) return 'linked-file'
      return info.isFile() ? null : 'gone'
    } finally {
      await file.close()
    }
  } catch (error) {
    const code = errorCode(error)
    if (code === 'ENOENT') return 'gone'
    if (code === 'EROFS') return 'read-only'
    // Windows says the same of a file another program holds; the read-only mark was seen before
    return platform === 'win32' || code === 'EBUSY' ? 'locked' : 'read-only'
  }
}

/**
 * Why the document is not there for the app at all, or null: outside of the folder, hidden,
 * behind a link, not on this PC
 */
export async function reaching(
  deps: StandingDeps,
  { projectId, root, document, needsRole }: StandingAsk,
): Promise<DocumentRefusal | null> {
  const { platform } = deps
  const { path } = document
  const relPath = bundlePath(document.relPath)
  const below = relativeInside(root, path, platform)
  if (relPath === null || below === null || !samePath(below, relPath, platform)) {
    return 'linked-file'
  }
  const segments = below.split('/')
  if (segments[0]!.toLowerCase() === PROJECT_FOLDER_NAMES.dataDir) return 'hidden-file'
  if (needsRole && (await deps.roleOf(projectId, relPath)) !== 'made') return 'not-made'
  if (!(await deps.visibility(projectId, relPath))) return 'hidden-file'

  const way = await wayRefusal(root, segments, platform)
  if (way) return way
  // before anything opens the file: opening one that is not here downloads it
  return (await deps.isCloudOnly(path)) ? 'cloud-only' : null
}

/** Why the document may not be written at this moment, or null when it may */
export async function standing(
  deps: StandingDeps,
  ask: StandingAsk,
): Promise<DocumentRefusal | null> {
  const { platform } = deps
  const { path } = ask.document
  const reach = await reaching(deps, ask)
  if (reach) return reach
  const info = await lstatOrNull(path)
  if (!info) return 'gone'
  if ((info.mode & 0o222) === 0) return 'read-only'
  const file = await fileRefusal(path, platform)
  if (file) return file

  // last, and without waiting for anything after it
  const open = OPEN_REFUSALS[await deps.openStateOf(path)]
  // an editor keeps a copy of what is not saved yet: that is no question to anybody
  return open ?? (deps.leftoverCopyOf(path) ? 'recovery' : null)
}

/** What passes by itself: a person, an AI or another program lets go of the document some time */
const PASSING: Partial<Record<DocumentRefusal, WaitsForDocument>> = {
  unsaved: 'unsaved',
  locked: 'held',
  detached: 'detached',
  'ai-busy': 'ai-busy',
  recovery: 'recovery',
}

const DENIED_LOOKS = 3
const DENIED_WAIT_MS = 100

/**
 * Whether nobody may write the file, as its rights say. Windows calls a file that another
 * program holds busy, and one that is only being deleted denied: that one is gone in a moment.
 */
async function isDenied(path: string): Promise<boolean> {
  for (let look = 1; ; look++) {
    try {
      await (await open(path, 'r+')).close()
      return false
    } catch (error) {
      if (!['EPERM', 'EACCES'].includes(errorCode(error))) return false
    }
    if (look === DENIED_LOOKS) return true
    await new Promise((resolve) => setTimeout(resolve, DENIED_WAIT_MS))
  }
}

/** Whether a refusal of `standing`, or of a write, is one to wait for or one for good */
export async function judged(
  path: string,
  why: DocumentRefusal,
): Promise<{ waits: WaitsForDocument } | { why: DocumentRefusal }> {
  if (why === 'locked' && (await isDenied(path))) return { why: 'read-only' }
  const waits = PASSING[why]
  return waits ? { waits } : { why }
}

/**
 * Where a document of the project is on disk, by the path the app keeps (`/` separated, NFC):
 * a folder from another system may hold its Hangul names decomposed. Null when it is not there.
 */
export async function pathOnDisk(root: string, relPath: string): Promise<string | null> {
  let path = root
  for (const segment of relPath.split('/')) {
    let next = join(path, segment)
    if (!(await lstatOrNull(next))) {
      const names = await readdir(path).catch(() => [])
      const same = names.find((name) => name.normalize('NFC') === segment)
      if (same === undefined) return null
      next = join(path, same)
    }
    path = next
  }
  return (await lstatOrNull(path))?.isFile() ? path : null
}
