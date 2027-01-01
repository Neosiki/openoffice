import { mkdir, readdir, readFile, rmdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { isValidProjectId, type ProjectId } from '@genoffice/project-store'
import type { CannotChange } from '@genoffice/project-store/work-api'
import type { atomicWriteFile } from '../../atomic-write'
import { isSameVersion, readDocumentFile, versionOf } from '../bundle/document-file'
import type { Reviser } from '../bundle/revise/reviser'
import { pathOnDisk } from '../bundle/standing'
import type { FileVersion } from '../bundle/types'
import { changesIn } from './apply'
import type { BaseOf, DocumentJob, MayChange, StillMay } from './types'

/**
 * The documents that work changes or copies, as they were when it began:
 * `project-work/<project id>/<job id>.base` in the app's data folder. The changes an AI makes
 * belong to these bytes, whatever the person does to the document meanwhile.
 */

export interface BasesDeps {
  /** `<app data>/project-work` */
  dir: string
  writeFile: typeof atomicWriteFile
  rootOf(projectId: ProjectId): string | null
  mayChange: MayChange
  /** An AI may see the file */
  isVisible(projectId: ProjectId, relPath: string): Promise<boolean>
  /** The document of this work where it is now, folder-relative */
  pathNow(job: DocumentJob): string | undefined
  reviser: Pick<Reviser, 'view'>
  after(ms: number, call: () => void): unknown
  log(message: string, error?: unknown): void
}

type Named = Pick<DocumentJob, 'id' | 'projectId'>

const BASE_NAME = /^([A-Za-z0-9_-]{1,64})\.base$/
const CUT_OFF = /\.base\.[0-9a-f]+\.tmp$/

/**
 * A program that saves takes the file away or holds it for a moment, and a rename inside the
 * app is told after the file has moved: it is looked at again so often, that long apart (tunable)
 */
const LOOKS = 5
const LOOK_AGAIN_MS = 500

export class Bases {
  /** On disk, as far as this app knows */
  private readonly there = new Map<ProjectId, Set<string>>()
  /** The last version of each document that was looked at and may be changed, by the work */
  private readonly allowed = new Map<string, FileVersion>()

  constructor(private readonly deps: BasesDeps) {}

  readonly baseOf: BaseOf = async (job) => {
    const { projectId, base, how } = job
    const root = this.deps.rootOf(projectId)
    if (root === null || base === undefined) return { cannot: 'gone' }
    // of every run: what the person hid meanwhile is still to be read in the bytes of before
    const why = await this.deps.mayChange(root, base, how === 'copy' ? 'copy' : 'edit')
    if (why) return { cannot: why }
    // without changes that belong to them, the bytes of now are the better ones
    const kept = changesIn(job.draft).length > 0 ? await this.kept(job) : null
    return kept ?? (await this.begin(job, root, base))
  }

  /** Cheap as long as nobody saved the document */
  readonly stillMay: StillMay = async (job) => {
    for (let look = 1; ; look++) {
      const why = await this.lookAt(job).catch((error: unknown): CannotChange => {
        this.deps.log('[work] nobody can say whether a document may still be read', error)
        return 'locked'
      })
      const mayPass = why === 'gone' || why === 'locked'
      if (!mayPass || look === LOOKS) return why
      await new Promise<void>((resolve) => this.deps.after(LOOK_AGAIN_MS, resolve))
    }
  }

  private async lookAt(job: DocumentJob): Promise<CannotChange | null> {
    const { projectId, id, how, format } = job
    const root = this.deps.rootOf(projectId)
    const base = this.deps.pathNow(job)
    const path = root === null || base === undefined ? null : await pathOnDisk(root, base)
    if (path === null) return 'gone'
    const version = await versionOf(path)
    if ('refused' in version) return version.refused
    const known = this.allowed.get(id)
    const isKnown = known !== undefined && isSameVersion(known, version)
    if (isKnown && (await this.deps.isVisible(projectId, base!))) return null

    const why = await this.deps.mayChange(root!, base!, how === 'copy' ? 'copy' : 'edit')
    if (why) return why
    // it says nothing of a file that could not be read just then
    const read = await readDocumentFile(path)
    if ('refused' in read) return read.refused
    const view = await this.deps.reviser.view(format, read.bytes!)
    if ('refused' in view) return view.refused
    this.allowed.set(id, read.version)
    return null
  }

  /** null when they are not there any more */
  async kept(job: Named): Promise<Uint8Array | null> {
    return readFile(this.pathOf(job)).then(
      (bytes) => new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length),
      () => null,
    )
  }

  private async begin(job: Named, root: string, base: string): ReturnType<BaseOf> {
    const { projectId, id } = job
    const path = await pathOnDisk(root, base)
    if (path === null) return { cannot: 'gone' }
    const read = await readDocumentFile(path)
    if ('refused' in read) return { cannot: read.refused }
    const known = this.there.get(projectId) ?? new Set()
    this.there.set(projectId, known.add(id))
    await mkdir(this.dirOf(projectId), { recursive: true })
    await this.deps.writeFile(this.pathOf(job), read.bytes!)
    // nothing of these bytes is read when they hide something
    this.allowed.set(id, read.version)
    return read.bytes!
  }

  /** Removes those of work that is over or was taken off. It asks the disk nothing */
  async tidy(projectId: ProjectId, isNeeded: (id: string) => boolean): Promise<void> {
    const known = this.there.get(projectId)
    for (const id of [...(known ?? [])]) {
      if (isNeeded(id)) continue
      known!.delete(id)
      this.allowed.delete(id)
      await this.remove(join(this.dirOf(projectId), `${id}.base`))
    }
  }

  /** The projects something is kept of beside their record */
  async projects(): Promise<ProjectId[]> {
    const entries = await readdir(this.deps.dir, { withFileTypes: true }).catch(() => [])
    return entries
      .filter((entry) => entry.isDirectory() && isValidProjectId(entry.name))
      .map(({ name }) => name)
  }

  /** Removes what an earlier run of the app left, also of a write that was cut off */
  async sweep(projectId: ProjectId, isNeeded: (id: string) => boolean): Promise<void> {
    const dir = this.dirOf(projectId)
    for (const name of await readdir(dir).catch(() => [])) {
      const id = BASE_NAME.exec(name)?.[1]
      if (id !== undefined && isNeeded(id)) {
        this.there.set(projectId, (this.there.get(projectId) ?? new Set()).add(id))
      } else if (id !== undefined || CUT_OFF.test(name)) await this.remove(join(dir, name))
    }
  }

  private async remove(path: string): Promise<void> {
    try {
      await unlink(path)
      await rmdir(join(path, '..')).catch(() => {})
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      this.deps.log('[work] the kept bytes of a document could not be removed', error)
    }
  }

  private dirOf(projectId: ProjectId): string {
    if (!isValidProjectId(projectId)) throw new Error('not a project id')
    return join(this.deps.dir, projectId)
  }

  private pathOf({ projectId, id }: Named): string {
    if (!BASE_NAME.test(`${id}.base`)) throw new Error('not an id of work')
    return join(this.dirOf(projectId), `${id}.base`)
  }
}
