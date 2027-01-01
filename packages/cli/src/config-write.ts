import {
  chmodSync,
  closeSync,
  existsSync,
  ftruncateSync,
  openSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { tempPathBeside } from '@genoffice/electron-utils/atomic-write'
import { CliError, EXIT } from './result'

/**
 * The two file helpers that agent config edits share with document output,
 * kept apart from fs.ts so the app's settings pane can import the MCP
 * registration (agent-mcp.ts) without pulling the document engines in.
 */

/** Real location of a path that may not exist yet: the nearest existing ancestor's realpath plus the rest. */
export function realizedPath(abs: string): string {
  const tail: string[] = []
  let dir = abs
  while (!existsSync(dir)) {
    tail.unshift(basename(dir))
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  const real = existsSync(dir) ? realpathSync(dir) : dir
  return tail.length ? join(real, ...tail) : real
}

/**
 * Rewrite a file that exists without ever creating one. For a Microsoft Store
 * install writing under AppData: Windows keeps every file such an app creates
 * there (a temp file renamed over the target included) in a private copy only
 * that app sees, while a change to an existing file reaches the real one.
 */
export function overwriteExisting(abs: string, content: string): void {
  const bytes = Buffer.from(content, 'utf-8')
  const fd = openSync(abs, 'r+')
  try {
    let at = 0
    while (at < bytes.length) at += writeSync(fd, bytes, at, bytes.length - at, at)
    ftruncateSync(fd, bytes.length)
  } finally {
    closeSync(fd)
  }
}

/** Windows: antivirus or the indexer briefly locks the rename target. */
const RETRYABLE_RENAME = new Set(['EPERM', 'EACCES', 'EBUSY'])
const RENAME_RETRIES = 4

/**
 * Same-directory temp file + rename. Mirrors the app's atomic-write:
 * the target's mode is kept, a locked target is retried with backoff and,
 * failing that, overwritten in place. If that fallback fails, keep the
 * completed temp as a rescue copy because the target may already be truncated,
 * and name it in the error (`detail.rescue_path`).
 */
export function writeOutput(abs: string, bytes: Uint8Array | string): void {
  const tmp = tempPathBeside(abs)
  const mode = existsSync(abs) ? statSync(abs).mode & 0o7777 : undefined
  let keepTempOnError = false
  try {
    writeFileSync(tmp, bytes, mode === undefined ? {} : { mode })
    if (mode !== undefined) {
      try {
        chmodSync(tmp, mode)
      } catch {
        // a mount without permissions (gvfs) refuses chmod; the temp was created with this mode, less the umask
      }
    }
    for (let attempt = 0; ; attempt++) {
      try {
        renameSync(tmp, abs)
        return
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code ?? ''
        if (!RETRYABLE_RENAME.has(code)) throw err
        if (attempt >= RENAME_RETRIES) {
          keepTempOnError = true
          writeFileSync(abs, bytes)
          rmSync(tmp, { force: true })
          return
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * 2 ** attempt)
      }
    }
  } catch (err) {
    if (!keepTempOnError) rmSync(tmp, { force: true })
    else if (existsSync(tmp)) {
      // the caller must learn where the finished edit went, or the rescue copy is lost too
      const why = err instanceof Error ? err.message : String(err)
      throw new CliError(EXIT.conversion, `${why}; the finished edit is kept in ${tmp}`, {
        rescue_path: tmp,
      })
    }
    throw err
  }
}
