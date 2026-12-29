import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { ProjectId } from '@genoffice/project-store'
import type { NewDocumentPlacer } from '../new-documents'
import type { ProjectGuide } from '../project-guide'
import { ProjectWriteRefused } from '../write-guard'
import type { RunsDeps } from './runs'
import type { DocumentJob } from './types'

/** Where the files of the work go: the top of the project's folder, beside what is there */

export interface LandingDeps {
  guide: Pick<ProjectGuide, 'projectRoot'>
  placer: Pick<NewDocumentPlacer, 'write'>
  /**
   * The file is there now. The document counts as made once this is settled; what it does must
   * not fail the document
   */
  landed(job: DocumentJob, path: string): Promise<void>
}

/** The folder takes files, only not this one */
export class FileRefused extends Error {}

const OF_THE_FILE: ReadonlySet<string> = new Set([
  ...['ENAMETOOLONG', 'EINVAL', 'EILSEQ', 'EBUSY', 'EFBIG'],
  // the folder itself is looked at first
  'ENOENT',
])

/**
 * Whatever is not known to be the file's own trouble counts as the folder's: each further
 * document would be paid for and then not be written either
 */
function isOfTheFile(error: unknown): boolean {
  if (error instanceof ProjectWriteRefused) return ['bad-path', 'exists'].includes(error.reason)
  return OF_THE_FILE.has((error as NodeJS.ErrnoException).code ?? '')
}

const NUMBER = / \((\d+)\)$/

async function hashOf(path: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

/** `name` itself first, then its numbered ones as `numberedFileName` gives them */
function numberOf(entry: string, name: string): number | null {
  const [own, wanted] = [entry, name].map((each) => {
    const dot = each.lastIndexOf('.')
    return { base: each.slice(0, dot).normalize('NFC'), ext: each.slice(dot).toLowerCase() }
  }) as [{ base: string; ext: string }, { base: string; ext: string }]
  if (own.ext !== wanted.ext) return null
  if (own.base === wanted.base) return 1
  const number = NUMBER.exec(own.base)
  return number && own.base.slice(0, number.index) === wanted.base ? Number(number[1]) : null
}

export function createLanding(deps: LandingDeps): Pick<RunsDeps, 'land' | 'landed'> {
  const rootOf = async (projectId: ProjectId): Promise<string | null> => {
    const root = deps.guide.projectRoot(projectId)
    const isThere =
      root !== null &&
      (await stat(root)
        .then((at) => at.isDirectory())
        .catch(() => false))
    return isThere ? root : null
  }
  return {
    async land(job, { bytes }) {
      const root = await rootOf(job.projectId)
      if (root === null) throw new Error('the folder of the project is not there')
      const { projectId } = job
      let path: string
      try {
        path = await deps.placer.write({ projectId, root, dir: root }, job.name, bytes)
      } catch (error) {
        if (isOfTheFile(error) && (await rootOf(projectId)) !== null) {
          throw new FileRefused('this file could not be written', { cause: error })
        }
        throw error
      }
      await deps.landed(job, path)
      return {
        path: path
          .slice(root.length)
          .replace(/^[\\/]+/, '')
          .normalize('NFC'),
      }
    },
    async landed(job, { name, hash }) {
      const root = await rootOf(job.projectId)
      if (root === null) return null
      const entries = await readdir(root, { withFileTypes: true })
      const alike = entries
        .filter((entry) => entry.isFile())
        .flatMap((entry) => {
          const number = numberOf(entry.name, name)
          return number === null ? [] : [{ name: entry.name, number }]
        })
        .sort((a, b) => a.number - b.number)
      for (const entry of alike) {
        const path = join(root, entry.name)
        if ((await hashOf(path).catch(() => null)) !== hash) continue
        await deps.landed(job, path)
        return entry.name.normalize('NFC')
      }
      return null
    },
  }
}
