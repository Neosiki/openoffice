import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ProjectId } from '@genoffice/project-store'
import type { WorkSnapshot } from '@genoffice/project-store/work-api'
import { isSameVersion } from '../bundle/document-file'
import { pathKeys, rebased } from '../bundle/documents'
import { bundlePath } from '../bundle/file'
import type { ReadFolder } from '../bundle/service'
import { pathOnDisk } from '../bundle/standing'
import type { FileVersion } from '../bundle/types'
import type { VisibleFile } from '../project-files'
import {
  hashOfText,
  type Basis,
  type ProjectSources,
  type SourceTexts,
  type WatchedDocument,
} from './source-texts'
import type { DocumentJob, SourceChange } from './types'

/**
 * Whether the files a document was written from read differently since (spec 3.7). A document
 * made or changed by the work keeps for each of them how it read then. They are compared when
 * the project's tab reads its documents, and only by the text the search index has: no file is
 * opened for it, and none is downloaded.
 */

/** The index reads a file that was just saved a moment later: then it is looked at again (tunable) */
const LOOK_AGAIN_MS = [2_000, 1_000, 2_000, 5_000, 15_000, 60_000]

export interface SourceReader {
  /** The text of a file as a run reads it, with its version. It may open the file */
  textOf(path: string): Promise<{ text: string; version: FileVersion } | null>
  /** The same as far as the search index has this version; opens nothing */
  indexed(path: string, version: FileVersion): string | null
  /** The index has another version of a file than there is: it is to go over the files soon */
  refresh(): void
  /** Another number: the same file may give another text now */
  extractor: number
}

export interface SourcesDeps {
  texts: SourceTexts
  reader: SourceReader
  platform: NodeJS.Platform
  rootOf(projectId: ProjectId): string | null
  isDriveFile(path: string): boolean
  /** `stale` answers something else than before */
  changed(projectId: ProjectId): void
  after(ms: number, call: () => void): () => void
  log(message: string, error?: unknown): void
}

type Job = Pick<DocumentJob, 'id' | 'projectId'>
/** A source as it is now */
export type Found = Pick<Basis, 'path' | 'version' | 'hash'>

export interface Watched extends WatchedDocument {
  changed: readonly Found[]
}

interface Project {
  documents: WatchedDocument[]
  reads: Map<string, Basis[]>
  /** Sources that read differently, by the key of the document */
  stale: Map<string, Found[]>
  /** Documents that were not there the last time: a program that saves takes a file away shortly */
  missed: Set<string>
  files: ReadonlyMap<string, VisibleFile>
  callOff: (() => void) | null
}

export const versionAt = (path: string): Promise<FileVersion | null> =>
  stat(path).then(
    ({ mtimeMs, size }) => ({ mtimeMs, size }),
    () => null,
  )

export class Sources {
  private readonly projects = new Map<ProjectId, Promise<Project>>()
  /** Loaded ones, for what is asked at once */
  private readonly known = new Map<ProjectId, Project>()
  private readonly turns = new Map<ProjectId, Promise<unknown>>()
  /** Of the version of a file that was compared last, by its path */
  private readonly hashes = new Map<string, { version: FileVersion; hash: string }>()
  private readonly keyOf: (relPath: string) => string

  constructor(private readonly deps: SourcesDeps) {
    this.keyOf = pathKeys(deps.platform)
  }

  // ────────────────────────── a run ──────────────────────────

  /** A run that begins anew reads anew; one that goes on has written from what was read before */
  async begins({ projectId, id, draft }: Job & Pick<DocumentJob, 'draft'>): Promise<void> {
    if (draft !== undefined) return
    const project = await this.of(projectId)
    if (project.reads.delete(id)) await this.save(projectId, project)
  }

  /** The run was given text of this file */
  async read({ projectId, id }: Job, named: string): Promise<void> {
    const root = this.deps.rootOf(projectId)
    const relPath = bundlePath(named)
    if (root === null || relPath === null) return
    const project = await this.of(projectId)
    const isKnown = () => project.reads.get(id)?.some(({ path }) => this.isSame(path, relPath))
    if (isKnown()) return
    const path = join(root, ...relPath.split('/'))
    const got = await this.deps.reader.textOf(path)
    // what a later part of it says may be another text already: the first one counts
    if (!got || isKnown()) return
    await this.noteRead(projectId, id, this.basisOf(relPath, path, got), got.text)
  }

  /** The run is told what became different in these files, so it has them as they are now */
  async took({ projectId, id }: Job, changes: readonly SourceChange[]): Promise<void> {
    const root = this.deps.rootOf(projectId)
    if (root === null) return
    for (const { path: relPath, now } of changes) {
      if (!now) continue
      const path = join(root, ...relPath.split('/'))
      const text = this.deps.reader.indexed(path, now.version)
      const { extractor } = this.deps.reader
      const drive = this.deps.isDriveFile(path) && { drive: true as const }
      await this.noteRead(projectId, id, { path: relPath, ...now, extractor, ...drive }, text)
    }
  }

  /**
   * The document is written: what was read for it is what it goes by from now on. `without` are
   * files nobody has to be told about; `isNew`: what stood there before was another document
   */
  landed(
    { projectId, id }: Job,
    path: string,
    { without, isNew }: { without: readonly string[]; isNew: boolean },
  ): Promise<void> {
    return this.inTurn(projectId, async (project) => {
      const read = (project.reads.get(id) ?? []).filter(
        (basis) => ![path, ...without].some((one) => this.isSame(one, basis.path)),
      )
      const before = isNew ? undefined : this.documentAt(project, path)
      const isRead = (own: { path: string }) => read.some((one) => this.isSame(one.path, own.path))
      const sources = [...(before?.sources ?? []).filter((own) => !isRead(own)), ...read]
      project.reads.delete(id)
      project.documents = project.documents.filter((one) => !this.isSame(one.path, path))
      if (sources.length > 0) project.documents.push({ path, sources })
      const key = this.keyOf(path)
      const left = isNew ? [] : (project.stale.get(key) ?? []).filter((own) => !isRead(own))
      this.setStale(projectId, project, key, left)
      await this.save(projectId, project)
      await this.deps.texts.tidy(projectId, () => stored(project))
    })
  }

  /** Forgets what was read for work that is over or was taken off */
  async sweep(projectId: ProjectId, isNeeded: (id: string) => boolean): Promise<void> {
    await this.inTurn(projectId, async (project) => {
      const over = [...project.reads.keys()].filter((id) => !isNeeded(id))
      if (over.length === 0) return
      for (const id of over) project.reads.delete(id)
      await this.save(projectId, project)
      await this.deps.texts.tidy(projectId, () => stored(project))
    })
  }

  // ────────────────────────── the project's tab ──────────────────────────

  /** The documents whose sources read differently, as far as that was looked at */
  stale(projectId: ProjectId): NonNullable<WorkSnapshot['stale']> {
    const project = this.known.get(projectId)
    if (!project) return []
    return project.documents.flatMap(({ path }) => {
      const found = project.stale.get(this.keyOf(path)) ?? []
      return found.length > 0 ? [{ path, sources: found.map((one) => one.path) }] : []
    })
  }

  /** The tab read its documents */
  look(projectId: ProjectId, { files, made }: ReadFolder): Promise<void> {
    return this.inTurn(projectId, async (project) => {
      project.files = new Map(files.map((file) => [this.keyOf(file.relPath), file]))
      if (project.documents.length === 0) return
      await this.dropLeft(projectId, project, new Set(made.map(this.keyOf)))
      await this.compare(projectId, project, 0)
    })
  }

  /** A document that is no longer one the person makes, or is gone, takes what is kept of it along */
  private async dropLeft(
    projectId: ProjectId,
    project: Project,
    made: ReadonlySet<string>,
  ): Promise<void> {
    const root = this.deps.rootOf(projectId)
    const missed = new Set<string>()
    const left = new Set<string>()
    for (const { path } of project.documents) {
      const key = this.keyOf(path)
      const isThere =
        made.has(key) &&
        (project.files.has(key) || (root !== null && (await pathOnDisk(root, path)) !== null))
      if (isThere) continue
      if (project.missed.has(key)) left.add(key)
      else missed.add(key)
    }
    project.missed = missed
    if (left.size === 0) return
    project.documents = project.documents.filter(({ path }) => !left.has(this.keyOf(path)))
    for (const key of left) this.setStale(projectId, project, key, [])
    await this.save(projectId, project)
    await this.deps.texts.tidy(projectId, () => stored(project))
  }

  private async compare(projectId: ProjectId, project: Project, tries: number): Promise<void> {
    const { extractor } = this.deps.reader
    project.callOff?.()
    project.callOff = null
    let isUnread = false
    let isMoved = false
    for (const document of project.documents) {
      const key = this.keyOf(document.path)
      const before = project.stale.get(key) ?? []
      const found: Found[] = []
      for (const [n, basis] of document.sources.entries()) {
        // gone, or hidden from AIs by now: there is nothing to tell
        const file = project.files.get(this.keyOf(basis.path))
        // the list may be some seconds old, and nobody comes back for what it did not have yet
        const version = file && (await versionAt(file.path))
        if (!version || isSameVersion(version, basis.version)) continue
        const hash = await this.hashAt(file.path, version)
        if (hash === null) {
          isUnread = true
          found.push(...before.filter(({ path }) => this.isSame(path, basis.path)))
        } else if (basis.extractor !== extractor || hash === basis.hash) {
          if (hash !== basis.hash) await this.keepText(projectId, file.path, version, hash)
          document.sources[n] = { ...basis, version, hash, extractor }
          isMoved = true
        } else {
          found.push({ path: basis.path, version, hash })
        }
      }
      this.setStale(projectId, project, key, found)
    }
    if (isMoved) await this.save(projectId, project)
    const wait = LOOK_AGAIN_MS[tries]
    if (!isUnread || wait === undefined) return
    // it watches the folders of home only, and a project may lie elsewhere
    if (tries === 0) this.deps.reader.refresh()
    project.callOff = this.deps.after(wait, () => {
      void this.inTurn(projectId, (now) => this.compare(projectId, now, tries + 1))
    })
  }

  /** The person leaves the document as it is: its sources count as the tab showed them */
  keepAsIs(projectId: ProjectId, path: string): Promise<void> {
    return this.inTurn(projectId, async (project) => {
      const root = this.deps.rootOf(projectId)
      const document = this.documentAt(project, path)
      const found = document && project.stale.get(this.keyOf(document.path))
      if (root === null || !document || !found) return
      const { extractor } = this.deps.reader
      for (const [n, basis] of document.sources.entries()) {
        const now = found.find((one) => this.isSame(one.path, basis.path))
        if (!now) continue
        const at = join(root, ...now.path.split('/'))
        const drive = this.deps.isDriveFile(at) && { drive: true as const }
        document.sources[n] = { ...now, extractor, ...drive }
        await this.keepText(projectId, at, now.version, now.hash)
      }
      this.setStale(projectId, project, this.keyOf(document.path), [])
      await this.save(projectId, project)
      await this.deps.texts.tidy(projectId, () => stored(project))
    })
  }

  /** The document as it is watched, with the sources that read differently; null when it is not */
  async watched(projectId: ProjectId, path: string): Promise<Watched | null> {
    const project = await this.of(projectId)
    const document = this.documentAt(project, path)
    return document
      ? { ...document, changed: project.stale.get(this.keyOf(document.path)) ?? [] }
      : null
  }

  // ────────────────────────── what the app itself does ──────────────────────────

  /**
   * The app is about to write other shared values into a document. That is no change of a source:
   * the documents written from it get the same values. The call that comes back is for right
   * after the write; a source that read differently before that stays as it is
   */
  async aligning(projectId: ProjectId, relPath: string): Promise<() => Promise<void>> {
    const root = this.deps.rootOf(projectId)
    const project = await this.of(projectId)
    const isIt = ({ path }: Basis) => this.isSame(path, relPath)
    const watched = project.documents.flatMap(({ sources }) => sources.filter(isIt))
    if (root === null || watched.length === 0) return async () => {}
    const path = join(root, ...relPath.split('/'))
    const version = await versionAt(path)
    const hash = version && (await this.hashAt(path, version))
    const isAsRead = (basis: Basis) =>
      version !== null && (isSameVersion(basis.version, version) || basis.hash === hash)
    const asRead = new Set(watched.filter(isAsRead).map((basis) => basis.hash))
    if (asRead.size === 0) return async () => {}
    return async () => {
      const written = await versionAt(path)
      void this.inTurn(projectId, async (now) => {
        const got = await this.deps.reader.textOf(path)
        // somebody saved it since: that is a change
        if (!got || !written || !isSameVersion(got.version, written)) return
        const basis = this.basisOf(relPath, path, got)
        for (const document of now.documents) {
          document.sources = document.sources.map((own) =>
            isIt(own) && asRead.has(own.hash) ? { ...basis, path: own.path } : own,
          )
        }
        await this.deps.texts.keep(projectId, basis.hash, got.text)
        await this.save(projectId, now)
        await this.deps.texts.tidy(projectId, () => stored(now))
      })
    }
  }

  /** A document or a folder of the project has another path */
  moved(projectId: ProjectId, from: string, to: string): Promise<void> {
    return this.inTurn(projectId, async (project) => {
      const now = (path: string) => rebased(path, from, to, this.keyOf) ?? path
      const isHit = ({ path }: { path: string }) => now(path) !== path
      const moved = new Set(
        project.documents.filter(isHit).map(({ path }) => this.keyOf(now(path))),
      )
      const inside = <T extends { path: string }>(one: T): T => ({ ...one, path: now(one.path) })
      const stale = new Map(
        project.documents.flatMap(({ path }) => {
          const found = project.stale.get(this.keyOf(path))
          return found ? [[this.keyOf(now(path)), found.map(inside)] as const] : []
        }),
      )
      project.documents = project.documents
        // what stood at the new path was replaced
        .filter((one) => isHit(one) || !moved.has(this.keyOf(one.path)))
        .map((one) => ({ path: now(one.path), sources: one.sources.map(inside) }))
      project.reads = new Map([...project.reads].map(([id, all]) => [id, all.map(inside)]))
      project.stale = stale
      await this.save(projectId, project)
    })
  }

  /** The project left the list */
  async forget(projectId: ProjectId): Promise<void> {
    this.known.get(projectId)?.callOff?.()
    this.projects.delete(projectId)
    this.known.delete(projectId)
    await this.deps.texts.forget(projectId)
  }

  /** What was begun is done; for the end of the app */
  async idle(): Promise<void> {
    for (const project of this.known.values()) project.callOff?.()
    await Promise.all(this.turns.values())
  }

  // ────────────────────────── what they share ──────────────────────────

  isSame(a: string, b: string): boolean {
    return this.keyOf(a) === this.keyOf(b)
  }

  private documentAt(project: Project, path: string): WatchedDocument | undefined {
    return project.documents.find((one) => this.isSame(one.path, path))
  }

  private basisOf(
    relPath: string,
    path: string,
    { text, version }: { text: string; version: FileVersion },
  ): Basis {
    const { extractor } = this.deps.reader
    const drive = this.deps.isDriveFile(path) && { drive: true as const }
    return { path: relPath, version, hash: hashOfText(text), extractor, ...drive }
  }

  private async noteRead(
    projectId: ProjectId,
    id: string,
    basis: Basis,
    text: string | null,
  ): Promise<void> {
    const project = await this.of(projectId)
    const others = (project.reads.get(id) ?? []).filter(
      ({ path }) => !this.isSame(path, basis.path),
    )
    project.reads.set(id, [...others, basis])
    if (text !== null) await this.deps.texts.keep(projectId, basis.hash, text)
    await this.save(projectId, project)
  }

  private async keepText(
    projectId: ProjectId,
    path: string,
    version: FileVersion,
    hash: string,
  ): Promise<void> {
    const text = this.deps.reader.indexed(path, version)
    if (text !== null) await this.deps.texts.keep(projectId, hash, text)
  }

  /** null: the index does not have this version */
  async hashAt(path: string, version: FileVersion): Promise<string | null> {
    const known = this.hashes.get(path)
    if (known && isSameVersion(known.version, version)) return known.hash
    // a project may have many of them, and each is a long text
    await new Promise((resolve) => setImmediate(resolve))
    const text = this.deps.reader.indexed(path, version)
    if (text === null) return null
    const hash = hashOfText(text)
    this.hashes.set(path, { version, hash })
    return hash
  }

  private setStale(
    projectId: ProjectId,
    project: Project,
    key: string,
    found: readonly Found[],
  ): void {
    const names = (all: readonly Found[] = []) => all.map(({ path }) => path).join('\n')
    const isOther = names(project.stale.get(key)) !== names(found)
    if (found.length > 0) project.stale.set(key, [...found])
    else project.stale.delete(key)
    if (isOther) this.deps.changed(projectId)
  }

  private save(projectId: ProjectId, project: Project): Promise<void> {
    return this.deps.texts.save(projectId, () => stored(project))
  }

  private of(projectId: ProjectId): Promise<Project> {
    const known = this.projects.get(projectId)
    if (known) return known
    const project = this.deps.texts.load(projectId).then(({ documents, reads }) => {
      const loaded: Project = {
        documents,
        reads: new Map(Object.entries(reads)),
        stale: new Map(),
        missed: new Set(),
        files: new Map(),
        callOff: null,
      }
      this.known.set(projectId, loaded)
      return loaded
    })
    this.projects.set(projectId, project)
    return project
  }

  /** One after another for a project. Never rejects: no document fails for what is kept beside it */
  private inTurn(projectId: ProjectId, task: (project: Project) => Promise<void>): Promise<void> {
    const before = this.turns.get(projectId) ?? Promise.resolve()
    const turn = before
      .then(async () => task(await this.of(projectId)))
      .catch((error: unknown) =>
        this.deps.log('[work] what a document was written from could not be kept', error),
      )
    this.turns.set(projectId, turn)
    return turn
  }
}

const stored = ({ documents, reads }: Project): ProjectSources => ({
  documents,
  reads: Object.fromEntries(reads),
})
