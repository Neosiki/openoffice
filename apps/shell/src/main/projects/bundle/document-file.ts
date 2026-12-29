/** A document's bytes with the version they belong to */
import { stat, open, type FileHandle } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import type { DocumentRefusal } from '@genoffice/project-store/bundle-api'
import { MAX_FILE_BYTES } from './files/zip'
import type { FileVersion } from './types'

export interface Refused {
  refused: DocumentRefusal
  /** null when the file could not even be looked up */
  version: FileVersion | null
  /** A `damaged` one: a mark that hides something was found in it all the same */
  hides?: true
}

/** `bytes` is null when the caller has read this version before */
export type ReadFile = { version: FileVersion; bytes: Uint8Array | null } | Refused

const TRIES = 3

export const isSameVersion = (a: FileVersion, b: FileVersion): boolean =>
  a.mtimeMs === b.mtimeMs && a.size === b.size

const versionIn = ({ mtimeMs, size }: FileVersion): FileVersion => ({ mtimeMs, size })

/** Any failure that is not "no such file" may pass: another program holds it, or a drive is slow */
function refusalOf(error: unknown): 'gone' | 'locked' {
  const code = (error as NodeJS.ErrnoException).code ?? ''
  return ['ENOENT', 'ENOTDIR', 'EISDIR', 'ELOOP'].includes(code) ? 'gone' : 'locked'
}

/** What the disk says about a file without opening it */
export async function versionOf(path: string): Promise<FileVersion | Refused> {
  try {
    const info = await stat(path)
    if (!info.isFile()) return { refused: 'gone', version: null }
    const version = versionIn(info)
    return info.size > MAX_FILE_BYTES ? { refused: 'too-large', version } : version
  } catch (error) {
    return { refused: refusalOf(error), version: null }
  }
}

/**
 * Reads a file in one go. The version is that of the open file before and after, so that it
 * is the version of these bytes. `isKnown`: the caller needs no bytes for this version.
 */
export async function readDocumentFile(
  path: string,
  isKnown: (version: FileVersion) => boolean = () => false,
): Promise<ReadFile> {
  let file: FileHandle
  try {
    file = await open(path, 'r')
  } catch (error) {
    const found = await versionOf(path)
    return { refused: refusalOf(error), version: 'refused' in found ? found.version : found }
  }
  let version: FileVersion | null = null
  try {
    for (let n = 0; n < TRIES; n++) {
      const info = await file.stat()
      if (!info.isFile()) return { refused: 'gone', version: null }
      version = versionIn(info)
      if (info.size > MAX_FILE_BYTES) return { refused: 'too-large', version }
      if (isKnown(version)) return { version, bytes: null }
      // no `Buffer`: its `slice` is no copy, and small ones share their memory
      const bytes = new Uint8Array(info.size)
      let at = 0
      while (at < bytes.length) {
        const { bytesRead } = await file.read(bytes, at, bytes.length - at, at)
        if (bytesRead === 0) break
        at += bytesRead
      }
      if (at === bytes.length && isSameVersion(version, await file.stat())) {
        return { version, bytes }
      }
    }
    // somebody is writing it
    return { refused: 'locked', version }
  } catch (error) {
    return { refused: refusalOf(error), version }
  } finally {
    await file.close().catch(() => {})
  }
}

const CHUNK = 1024 * 1024

/** SHA-256 of a file of any size, hex; null when it cannot be read */
export async function hashFile(path: string): Promise<string | null> {
  let file: FileHandle | null = null
  try {
    file = await open(path, 'r')
    const hash = createHash('sha256')
    const chunk = Buffer.alloc(CHUNK)
    for (;;) {
      const { bytesRead } = await file.read(chunk, 0, CHUNK, null)
      if (bytesRead === 0) return hash.digest('hex')
      hash.update(chunk.subarray(0, bytesRead))
    }
  } catch {
    return null
  } finally {
    await file?.close().catch(() => {})
  }
}
