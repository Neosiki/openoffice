import { createHash, randomUUID } from 'node:crypto'
import { constants, existsSync } from 'node:fs'
import { access, chmod, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const NAME = 'ieum-voice-recorder'

export interface ProgramPlaces {
  /** Electron's `process.resourcesPath`, for an installed app */
  resourcesPath?: string
  platform?: NodeJS.Platform
  exists?: (path: string) => boolean
  /** where the search for a build of this repository begins */
  from?: string[]
}

/** The program in an installed app, or the one built in this repository. */
export function findRecorderProgram(places: ProgramPlaces = {}): string | null {
  const exists = places.exists ?? existsSync
  const exe = (places.platform ?? process.platform) === 'win32' ? `${NAME}.exe` : NAME
  if (places.resourcesPath) {
    const installed = join(places.resourcesPath, 'native', exe)
    if (exists(installed)) return installed
  }
  const built = join('packages', 'voice-recorder', 'native', 'target', 'release', exe)
  for (const start of places.from ?? [dirname(fileURLToPath(import.meta.url)), process.cwd()]) {
    for (let dir = start; ; dir = dirname(dir)) {
      const path = join(dir, built)
      if (exists(path)) return path
      if (dirname(dir) === dir) break
    }
  }
  return null
}

/**
 * The program as it is to be started. On Linux an app may live in an image that
 * disappears with it, and a recorder that died could not be started again. There
 * it is copied beside the recordings first, under a name of its own for every
 * version, so that a running one is never written over.
 */
export async function readyRecorderProgram(
  program: string,
  home: string,
  platform: NodeJS.Platform = process.platform,
): Promise<string> {
  if (platform !== 'linux') return program
  try {
    const bytes = await readFile(program)
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16)
    const dir = join(home, 'program')
    const copy = join(dir, `${NAME}-${hash}`)
    if (!existsSync(copy)) {
      await mkdir(dir, { recursive: true, mode: 0o700 })
      const temporary = join(dir, randomUUID())
      await writeFile(temporary, bytes)
      await chmod(temporary, 0o700)
      await rename(temporary, copy)
    }
    // some home folders do not run programs
    await access(copy, constants.X_OK)
    for (const other of await readdir(dir)) {
      if (join(dir, other) !== copy) await rm(join(dir, other), { force: true })
    }
    return copy
  } catch {
    return program
  }
}
