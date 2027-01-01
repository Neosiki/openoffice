import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm, rmdir, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { gunzip, gzip } from 'node:zlib'
import { isValidProjectId, type ProjectId } from '@genoffice/project-store'
import type { atomicWriteFile } from '../../atomic-write'
import type { FileVersion } from '../bundle/types'
import { plainText } from './source-difference'

/**
 * What the documents of a project were written from, as it read then, in
 * `project-work/<project id>/sources/` of the app's data folder: `index.json`, and each text
 * once, compressed, under its hash.
 */

/** A longer text is kept by its beginning; whether it changed is still told by all of it */
export const TEXT_KEPT_CHARS = 200_000
/** The search index has no more of a file than this (`MAX_BODY_CHARS`) */
const COMPARED_CHARS = 1_000_000

const VERSION = 1
const INDEX = 'index.json'
const TEXT_NAME = /^([0-9a-f]{64})\.gz$/

const [pack, unpack] = [promisify(gzip), promisify(gunzip)]

/** One file as it read when a document was written from it */
export interface Basis {
  /** Folder-relative */
  path: string
  version: FileVersion
  /** Of its whole text, whatever the blanks in it */
  hash: string
  /** Of what read it: a text another one gives says nothing of a change */
  extractor: number
  /** It held Google Drive content then */
  drive?: true
}

export interface WatchedDocument {
  /** Folder-relative */
  path: string
  sources: Basis[]
}

export interface ProjectSources {
  documents: WatchedDocument[]
  /** What the work on a document read so far, by the id of the work */
  reads: Record<string, Basis[]>
}

export interface SourceTextsDeps {
  /** `<app data>/project-work` */
  dir: string
  writeFile: typeof atomicWriteFile
  log(message: string, error?: unknown): void
}

type Raw = Record<string, unknown>
const objectOf = (value: unknown): Raw =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {}
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

function basisOf(value: unknown): Basis[] {
  const { path, version, hash, extractor, drive } = objectOf(value)
  const { mtimeMs, size } = objectOf(version)
  const isWhole =
    typeof path === 'string' &&
    typeof hash === 'string' &&
    TEXT_NAME.test(`${hash}.gz`) &&
    [mtimeMs, size, extractor].every((one) => typeof one === 'number')
  if (!isWhole) return []
  const at = { mtimeMs: mtimeMs as number, size: size as number }
  const own = { path, hash, version: at, extractor: extractor as number }
  return [{ ...own, ...(drive === true && { drive }) }]
}

function readIndex(text: string): ProjectSources {
  const raw = objectOf(JSON.parse(text))
  if (raw.version !== VERSION) return { documents: [], reads: {} }
  return {
    documents: listOf(raw.documents).flatMap((one) => {
      const { path, sources } = objectOf(one)
      return typeof path === 'string' ? [{ path, sources: listOf(sources).flatMap(basisOf) }] : []
    }),
    reads: Object.fromEntries(
      Object.entries(objectOf(raw.reads)).map(([id, all]) => [id, listOf(all).flatMap(basisOf)]),
    ),
  }
}

const basesIn = ({ documents, reads }: ProjectSources): Basis[] => [
  ...documents.flatMap(({ sources }) => sources),
  ...Object.values(reads).flat(),
]

export const hashOfText = (text: string): string =>
  createHash('sha256')
    .update(plainText(text.slice(0, COMPARED_CHARS)))
    .digest('hex')

export class SourceTexts {
  private readonly slots = new Map<ProjectId, Promise<void>>()

  constructor(private readonly deps: SourceTextsDeps) {}

  dirOf(projectId: ProjectId): string {
    if (!isValidProjectId(projectId)) throw new Error('not a project id')
    return join(this.deps.dir, projectId, 'sources')
  }

  async load(projectId: ProjectId): Promise<ProjectSources> {
    try {
      return readIndex(await readFile(join(this.dirOf(projectId), INDEX), 'utf8'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.deps.log('[work] what documents were written from could not be read', error)
      }
      return { documents: [], reads: {} }
    }
  }

  /** Before `save` names it. A text that is there already is not written again */
  async keep(projectId: ProjectId, hash: string, text: string): Promise<void> {
    const dir = this.dirOf(projectId)
    await mkdir(dir, { recursive: true })
    const packed = await pack(Buffer.from(text.slice(0, TEXT_KEPT_CHARS), 'utf8'))
    await this.inTurn(projectId, () => this.deps.writeFile(join(dir, `${hash}.gz`), packed))
  }

  /** null when it was not kept */
  async textOf(projectId: ProjectId, hash: string): Promise<string | null> {
    try {
      const packed = await readFile(join(this.dirOf(projectId), `${hash}.gz`))
      return (await unpack(packed)).toString('utf8')
    } catch {
      return null
    }
  }

  /** Writes what `current` gives once its turn comes */
  save(projectId: ProjectId, current: () => ProjectSources): Promise<void> {
    return this.inTurn(projectId, async () => {
      const dir = this.dirOf(projectId)
      const now = current()
      if (basesIn(now).length === 0) return this.remove(projectId)
      await mkdir(dir, { recursive: true })
      const text = JSON.stringify({ version: VERSION, ...now })
      await this.deps.writeFile(join(dir, INDEX), Buffer.from(text, 'utf8'))
    })
  }

  /** Texts nothing names any more, and what a write left when the app ended in the middle of it */
  tidy(projectId: ProjectId, current: () => ProjectSources): Promise<void> {
    return this.inTurn(projectId, async () => {
      const dir = this.dirOf(projectId)
      const names = await readdir(dir).catch(() => [])
      const named = new Set(basesIn(current()).map(({ hash }) => hash))
      const isLeft = (name: string) => {
        const hash = TEXT_NAME.exec(name)?.[1]
        return hash ? !named.has(hash) : name.endsWith('.tmp')
      }
      for (const name of names.filter(isLeft)) await unlink(join(dir, name)).catch(() => {})
    })
  }

  forget(projectId: ProjectId): Promise<void> {
    return this.inTurn(projectId, () => this.remove(projectId))
  }

  private async remove(projectId: ProjectId): Promise<void> {
    const dir = this.dirOf(projectId)
    await rm(dir, { recursive: true, force: true })
    // only when nothing else of the project is in there
    await rmdir(dirname(dir)).catch(() => {})
  }

  private inTurn<T>(projectId: ProjectId, task: () => Promise<T>): Promise<T> {
    const turn = (this.slots.get(projectId) ?? Promise.resolve()).then(task)
    const settled = turn.then(
      () => undefined,
      () => undefined,
    )
    this.slots.set(projectId, settled)
    return turn
  }
}
