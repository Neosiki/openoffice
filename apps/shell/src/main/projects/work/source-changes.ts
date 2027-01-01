import { join } from 'node:path'
import type { ProjectId } from '@genoffice/project-store'
import { isSameVersion } from '../bundle/document-file'
import { differenceOf } from './source-difference'
import { TEXT_KEPT_CHARS, type Basis, type SourceTexts } from './source-texts'
import { versionAt, type Found, type SourceReader, type Sources } from './sources'
import type { DocumentJob, SourceChange } from './types'

/** What a run is told that brings a document up to date with its sources */

export interface SourceChangesDeps {
  sources: Pick<Sources, 'watched' | 'hashAt' | 'isSame'>
  texts: Pick<SourceTexts, 'textOf'>
  reader: Pick<SourceReader, 'indexed'>
  rootOf(projectId: ProjectId): string | null
  /** An AI may see the file */
  isVisible(projectId: ProjectId, relPath: string): Promise<boolean>
}

/** In place of a difference nobody can tell */
const UNKNOWN = '(The app cannot say which lines are different. Read the file.)'

export class SourceChanges {
  constructor(private readonly deps: SourceChangesDeps) {}

  /** `document`: its path as it is watched; null when none of its sources reads differently */
  async of(
    projectId: ProjectId,
    path: string,
  ): Promise<{ document: string; changes: SourceChange[] } | null> {
    const watched = await this.deps.sources.watched(projectId, path)
    const root = this.deps.rootOf(projectId)
    if (!watched || root === null || watched.changed.length === 0) return null
    const changes: SourceChange[] = []
    for (const now of watched.changed) {
      const basis = this.basisIn(watched.sources, now.path)
      const at = join(root, ...now.path.split('/'))
      if (basis) changes.push(await this.changeOf(projectId, basis, at, now))
    }
    return { document: watched.path, changes }
  }

  /**
   * Those of a plan, right before a run gets them: time went by, and the person may have changed
   * a source again or hidden something of it from AIs. `drive`: text of Google Drive is among them
   */
  async now({
    projectId,
    base,
    sourceChanges = [],
  }: DocumentJob): Promise<{ changes: SourceChange[]; drive: boolean }> {
    const { sources, rootOf, isVisible } = this.deps
    const root = rootOf(projectId)
    if (root === null || base === undefined) return { changes: [], drive: false }
    const watched = await sources.watched(projectId, base)
    const changes: SourceChange[] = []
    let drive = false
    for (const asked of sourceChanges) {
      const path = join(root, ...asked.path.split('/'))
      const version = await versionAt(path)
      if (!version || !(await isVisible(projectId, asked.path))) continue
      const basis = this.basisIn(watched?.sources ?? [], asked.path)
      drive ||= basis?.drive === true
      if (asked.now && isSameVersion(asked.now.version, version)) {
        changes.push(asked)
        continue
      }
      const hash = await sources.hashAt(path, version)
      if (!basis || hash === null) changes.push({ path: asked.path, difference: UNKNOWN })
      else if (hash !== basis.hash) {
        changes.push(await this.changeOf(projectId, basis, path, { version, hash }))
      }
    }
    return { changes, drive }
  }

  private basisIn(all: readonly Basis[], path: string): Basis | undefined {
    return all.find((one) => this.deps.sources.isSame(one.path, path))
  }

  private async changeOf(
    projectId: ProjectId,
    basis: Basis,
    at: string,
    { version, hash }: Omit<Found, 'path'>,
  ): Promise<SourceChange> {
    const was = await this.deps.texts.textOf(projectId, basis.hash)
    const text = this.deps.reader.indexed(at, version)
    const isCut = was !== null && was.length >= TEXT_KEPT_CHARS
    const difference = was === null || text === null ? '' : differenceOf(was, text, isCut)
    return { path: basis.path, difference: difference || UNKNOWN, now: { version, hash } }
  }
}
