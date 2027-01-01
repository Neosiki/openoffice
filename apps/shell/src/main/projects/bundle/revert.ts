import { join } from 'node:path'
import type { ProjectId } from '@genoffice/project-store'
import type {
  BundleDone,
  ChangeList,
  DocumentRefusal,
  RevertResult,
} from '@genoffice/project-store/bundle-api'
import { canonicalPath, relativeInside } from '../paths'
import type { AlignerDeps } from './aligner'
import { hasChanged, type StoredRun } from './copy-records'
import { readWithHash, type CopyStore } from './copies'
import { whyNotIn, type DocumentWriter, type WrittenChange } from './document-write'
import { bundlePath } from './file'
import { followKept } from './kept-places'
import type { AlignMarks } from './marks'
import { pathOnDisk, standing, type StandingAsk } from './standing'
import type { BundleDocument } from './types'

/**
 * What the app changed in a document, for the shared content or as an AI was asked to: shown
 * until the person confirms it, or taken back one run at a time, newest first. Taking back puts the very bytes of
 * before in place; what is there goes into a copy of its own first, so that it can be undone.
 * The shared content stays what it is.
 */

export interface ChangedParts {
  copies: CopyStore
  writer: DocumentWriter
  marks: AlignMarks
}

type Written =
  | { answer: RevertResult }
  | (WrittenChange & {
      /** What its paragraphs were and are, as hashes */
      moved: StoredRun['moved']
      /** After the tabs opened it anew and it still is what was written */
      lasted: () => Promise<void>
      /** The text of before is there again, by an editor's save or because one works on it */
      lost: () => Promise<void>
    })

const refused = (why: DocumentRefusal) => ({ answer: { status: 'refused', why } as const })
const ASK = { answer: { status: 'ask', reason: 'changed-since' } } as const
const NOTHING = { answer: { status: 'nothing' } } as const

export class ChangedDocuments {
  constructor(
    private readonly deps: AlignerDeps,
    private readonly parts: ChangedParts,
  ) {}

  async changes(projectId: ProjectId, path: string): Promise<ChangeList | null> {
    const root = this.rootOf(projectId)
    const relPath = bundlePath(path)
    if (root === undefined || relPath === null) return null
    const records = await this.parts.marks.recordsOf(projectId, root, relPath)
    const { runs, takenBack } = records
    if (runs.length === 0 && !takenBack) return null
    return {
      path: relPath,
      exists: records.path !== null,
      open: records.path !== null && this.deps.isShown(records.path),
      runs: runs.map(({ id, at, shared, places, ai }) => ({
        id,
        at,
        shared,
        places: places.map(({ where, before, was, now, after }) => ({
          where,
          before,
          was,
          now,
          after,
        })),
        ...(ai && {
          byAi: {
            summary: ai.summary,
            left: ai.left.map(({ id: left, where, now, wanted, take }) => ({
              id: left,
              where,
              now,
              wanted,
              ...(!take && { byHand: true as const }),
            })),
          },
        }),
      })),
      ...(takenBack ? { undo: { at: takenBack.at } } : {}),
    }
  }

  async confirm(projectId: ProjectId, named: string): Promise<BundleDone> {
    const root = this.rootOf(projectId)
    const relPath = bundlePath(named)
    if (relPath === null) return { status: 'invalid' }
    if (root === undefined) return { status: 'missing' }
    const path = (await pathOnDisk(root, relPath)) ?? join(root, ...relPath.split('/'))
    const { copies, marks, writer } = this.parts
    try {
      const had = await writer.locked(path, async () => {
        // what a crash cut off is known as done from then on, also without its record
        if (await copies.isUnsettled(projectId, relPath)) {
          await marks.recordsOf(projectId, root, relPath)
        }
        return copies.forget(projectId, relPath)
      })
      if (had) marks.changed(path)
      return { status: 'ok' }
    } catch (error) {
      this.deps.log('[bundle] the copies of a document could not be deleted', error)
      return { status: 'unwritable' }
    }
  }

  async revert(
    projectId: ProjectId,
    path: string,
    { force }: { force: boolean },
  ): Promise<RevertResult> {
    return this.write(projectId, path, async (ask) => {
      const { copies, writer, marks } = this.parts
      const { relPath } = ask.document
      const { runs } = await marks.recordsOf(projectId, ask.root, relPath)
      const run = runs.find(hasChanged)
      if (!run) return NOTHING
      const now = await this.present(ask, run.afterHash)
      if ('answer' in now) return now
      if (now.hash !== run.afterHash && !force) return ASK
      const bytes = await copies.bytesOf(projectId, run)
      if (!bytes) return refused('no-copy')

      const takenBack = await copies.beginTakingBack(projectId, run, now)
      if (!takenBack) return refused('no-copy')
      const next = { bytes, hash: run.beforeHash }
      const replaced = await writer.replace(ask, now.hash, next, !run.ai)
      if (!replaced.written) {
        if (replaced.untouched) await copies.abandonTakingBack(projectId, takenBack)
        else copies.leaveTakingBack(takenBack)
        return refused(replaced.why)
      }
      return {
        hash: run.beforeHash,
        before: now.bytes,
        isAligning: !run.ai,
        moved: run.moved.map(({ from, to }) => ({ from: to, to: from })),
        lasted: () => copies.finishTakingBack(projectId, takenBack),
        lost: () => copies.abandonTakingBack(projectId, takenBack),
      }
    })
  }

  async undoRevert(
    projectId: ProjectId,
    path: string,
    { force }: { force: boolean },
  ): Promise<RevertResult> {
    return this.write(projectId, path, async (ask) => {
      const { copies, writer, marks } = this.parts
      const { relPath } = ask.document
      const { takenBack } = await marks.recordsOf(projectId, ask.root, relPath)
      if (!takenBack) return NOTHING
      const { run } = takenBack
      const now = await this.present(ask, run.beforeHash)
      if ('answer' in now) return now
      if (now.hash !== run.beforeHash && !force) return ASK
      const bytes = await copies.bytesBeforeTakingBack(projectId, takenBack)
      if (!bytes || !(await copies.beginUndo(projectId, takenBack))) return refused('no-copy')

      const next = { bytes, hash: takenBack.hash }
      const replaced = await writer.replace(ask, now.hash, next, !run.ai)
      if (!replaced.written) {
        if (replaced.untouched) await copies.abandonUndo(projectId, takenBack)
        else copies.leaveUndo(takenBack)
        return refused(replaced.why)
      }
      return {
        hash: takenBack.hash,
        before: now.bytes,
        isAligning: !run.ai,
        moved: run.moved,
        lasted: () => copies.finishUndo(projectId, takenBack),
        lost: () => copies.abandonUndo(projectId, takenBack),
      }
    })
  }

  /**
   * One change of the document: `task` runs as a turn of the write lock, then the tabs open it
   * anew.
   */
  private async write(
    projectId: ProjectId,
    path: string,
    task: (ask: StandingAsk) => Promise<Written>,
  ): Promise<RevertResult> {
    const root = this.rootOf(projectId)
    if (root === undefined) return { status: 'missing' }
    const relPath = bundlePath(path)
    if (relPath === null) return { status: 'nothing' }
    const { copies, writer } = this.parts
    const onDisk = await pathOnDisk(root, relPath)
    if (onDisk === null) {
      const has =
        (await copies.runsOf(projectId, relPath)).length > 0 ||
        (await copies.takenBackOf(projectId, relPath)) !== null
      return has ? { status: 'refused', why: 'gone' } : { status: 'nothing' }
    }
    const ext = relPath.slice(relPath.lastIndexOf('.') + 1).toLowerCase()
    const document: BundleDocument = { relPath, path: onDisk, ext }
    // whose the document is does not matter any more: the record says that the app changed it
    const ask: StandingAsk = { projectId, root, document, needsRole: false }
    return writer.inTurn(onDisk, () => this.writeOnce(ask, task))
  }

  private async writeOnce(
    ask: StandingAsk,
    task: (ask: StandingAsk) => Promise<Written>,
  ): Promise<RevertResult> {
    const { writer, marks } = this.parts
    const { projectId } = ask
    const { path: onDisk, relPath } = ask.document
    let written: Written
    try {
      written = await writer.locked(onDisk, () => task(ask))
    } catch (error) {
      this.deps.log('[bundle] a change could not be taken back', error)
      return { status: 'refused', why: 'write-failed' }
    }
    if ('answer' in written) return written.answer

    const became = await writer.settle(ask, written)
    await (became.status === 'in' ? written.lasted() : written.lost())
    marks.changed(onDisk)
    if (became.status !== 'in') return { status: 'refused', why: whyNotIn(became) }
    await followKept(this.deps, projectId, relPath, written.moved)
    return { status: 'ok', ...(became.stuck ? { reopen: 'stuck' as const } : {}) }
  }

  /** The document as it is, when it may be written. `known`: the hash it has when nobody edited it */
  private async present(
    ask: StandingAsk,
    known: string,
  ): Promise<{ bytes: Uint8Array; hash: string } | { answer: RevertResult }> {
    const why = await standing(this.deps, ask)
    if (why) return refused(why)
    const now = await readWithHash(ask.document.path)
    if (!now) return refused('locked')
    if (now.hash === known) return now
    // somebody saved it since, perhaps with a password
    const look = await this.deps.reader.look(ask.document, { shared: [], kept: [], linked: [] })
    if (look.status === 'refused' && look.why === 'password') {
      await this.forgetHolders(ask.document.path)
      return refused('password')
    }
    return now
  }

  /** Saves the document as it was before its newest change where the person says */
  async exportCopy(projectId: ProjectId, path: string): Promise<BundleDone> {
    const relPath = bundlePath(path)
    if (relPath === null) return { status: 'invalid' }
    const { copies, writer } = this.parts
    const run = (await copies.runsOf(projectId, relPath)).find(hasChanged)
    if (!run) return { status: 'missing' }
    const bytes = await copies.bytesOf(projectId, run)
    if (!bytes) return { status: 'invalid' }
    const target = await this.deps.chooseExportPath(relPath.slice(relPath.lastIndexOf('/') + 1))
    if (target === null) return { status: 'ok' }
    try {
      return await writer.locked(target, async () => {
        // the text a window shows would be written over this at its next save
        if ((await this.deps.openStateOf(target)) !== 'closed') return { status: 'unwritable' }
        await this.deps.writeFile(target, bytes)
        return { status: 'ok' }
      })
    } catch (error) {
      this.deps.log('[bundle] a copy could not be saved', error)
      return { status: 'unwritable' }
    }
  }

  async forgetProtected(path: string): Promise<void> {
    await this.parts.writer.locked(path, () => this.forgetHolders(path))
  }

  /** Inside the document's write lock */
  private async forgetHolders(path: string): Promise<void> {
    let had = false
    for (const { projectId, relPath } of this.parts.marks.holdersOf(path)) {
      try {
        had = (await this.parts.copies.forget(projectId, relPath)) || had
      } catch (error) {
        this.deps.log('[bundle] the copies of a protected document could not be deleted', error)
      }
    }
    if (had) this.parts.marks.changed(path)
  }

  async moved(oldPath: string, newPath: string): Promise<void> {
    const { platform } = this.deps
    const [from, to] = [canonicalPath(oldPath), canonicalPath(newPath)]
    for (const { id, root } of this.deps.projects()) {
      const oldRel = relativeInside(root, from, platform)
      const newRel = relativeInside(root, to, platform)
      if (oldRel === null || newRel === null) continue
      try {
        await this.parts.copies.moved(id, oldRel, newRel)
      } catch (error) {
        this.deps.log('[bundle] the records of a renamed document stay under its old name', error)
      }
    }
  }

  async cleanUp(): Promise<void> {
    await this.parts.copies.cleanUp()
    for (const { id, root } of this.deps.projects()) {
      try {
        for (const relPath of Object.keys(await this.parts.copies.unconfirmed(id))) {
          if (!(await this.parts.copies.isUnsettled(id, relPath))) continue
          await this.parts.marks.recordsOf(id, root, relPath)
        }
      } catch (error) {
        this.deps.log('[bundle] the records of a project could not be read', error)
      }
    }
  }

  private rootOf(projectId: ProjectId): string | undefined {
    return this.deps.projects().find(({ id }) => id === projectId)?.root
  }
}
