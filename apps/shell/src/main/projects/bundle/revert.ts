import { join } from 'node:path'
import type { ProjectId } from '@genoffice/project-store'
import type {
  BundleDone,
  ChangeList,
  DocumentRefusal,
  RevertResult,
  StoredKeptPlace,
} from '@genoffice/project-store/bundle-api'
import { canonicalPath, relativeInside, samePath } from '../paths'
import type { AlignerDeps } from './aligner'
import { readWithHash, type AlignRun, type CopyStore } from './copies'
import type { DocumentWriter } from './document-write'
import { bundlePath } from './file'
import type { AlignMarks } from './marks'
import { pathOnDisk, standing, type StandingAsk } from './standing'
import type { BundleDocument } from './types'

/**
 * The changed places of a document after an alignment: shown until the person confirms them,
 * or taken back one alignment at a time, newest first. Taking back puts the very bytes of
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
  | {
      /** Of the document as it was written */
      hash: string
      /** What its paragraphs were and are, as hashes */
      moved: AlignRun['moved']
      /** After the tabs opened it anew and it still is what was written */
      lasted?: () => Promise<void>
      /** An editor's waiting save was faster, and its text stays */
      overwritten: () => Promise<void>
    }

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
      runs: runs.map(({ id, at, shared, places }) => ({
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
    try {
      const had = await this.parts.writer.locked(path, () =>
        this.parts.copies.forget(projectId, relPath),
      )
      if (had) this.parts.marks.changed(path)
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
      const run = runs[0]
      if (!run) return NOTHING
      const now = await this.present(ask, run.afterHash)
      if ('answer' in now) return now
      if (now.hash !== run.afterHash && !force) return ASK
      const bytes = await copies.bytesOf(projectId, run)
      if (!bytes) return refused('no-copy')

      const takenBack = await copies.beginTakingBack(projectId, run, now)
      if (!takenBack) return refused('no-copy')
      const replaced = await writer.replace(ask, now.hash, { bytes, hash: run.beforeHash })
      if (!replaced.written) {
        if (replaced.untouched) await copies.abandonTakingBack(projectId, takenBack)
        else copies.leaveTakingBack(takenBack)
        return refused(replaced.why)
      }
      await copies.finishTakingBack(projectId, takenBack)
      return {
        hash: run.beforeHash,
        moved: run.moved.map(({ from, to }) => ({ from: to, to: from })),
        overwritten: () => copies.abandonTakingBack(projectId, takenBack),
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

      const replaced = await writer.replace(ask, now.hash, { bytes, hash: takenBack.hash })
      if (!replaced.written) {
        if (replaced.untouched) await copies.abandonUndo(projectId, takenBack)
        else copies.leaveUndo(takenBack)
        return refused(replaced.why)
      }
      copies.leaveUndo(takenBack)
      return {
        hash: takenBack.hash,
        moved: run.moved,
        lasted: () => copies.finishUndo(projectId, takenBack),
        overwritten: () => copies.abandonUndo(projectId, takenBack),
      }
    })
  }

  /**
   * One write of the document: `task` runs as its turn of the write lock, then the tabs open
   * it anew.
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
    const { copies, writer, marks } = this.parts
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

    let written: Written
    try {
      written = await writer.locked(onDisk, () => task(ask))
    } catch (error) {
      this.deps.log('[bundle] an alignment could not be taken back', error)
      return { status: 'refused', why: 'write-failed' }
    }
    if ('answer' in written) return written.answer

    const shown = await writer.showAnew(onDisk, written.hash)
    await (shown.overwritten ? written.overwritten() : written.lasted?.())
    marks.changed(onDisk)
    if (shown.overwritten) return { status: 'refused', why: 'changed-since' }
    await this.moveKept(projectId, relPath, written.moved)
    return { status: 'ok', ...(shown.stuck ? { reopen: 'stuck' as const } : {}) }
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

  /** The kept places of a paragraph go with it. They stay under the other hash as well, for the way back */
  private async moveKept(
    projectId: ProjectId,
    relPath: string,
    moved: AlignRun['moved'],
  ): Promise<void> {
    try {
      await this.deps.updateBundle(projectId, (bundle) => {
        const has = (kept: readonly StoredKeptPlace[], entry: StoredKeptPlace) =>
          kept.some(
            ({ path, id, value, text }) =>
              path === entry.path &&
              id === entry.id &&
              value === entry.value &&
              text === entry.text,
          )
        const added: StoredKeptPlace[] = []
        for (const entry of bundle.kept) {
          if (!samePath(entry.path, relPath, this.deps.platform)) continue
          for (const { from, to } of moved) {
            const next = { ...entry, text: to }
            if (entry.text === from && !has(bundle.kept, next) && !has(added, next)) {
              added.push(next)
            }
          }
        }
        return added.length > 0 ? { ...bundle, kept: [...bundle.kept, ...added] } : null
      })
    } catch (error) {
      this.deps.log('[bundle] kept places were not remembered', error)
    }
  }

  /** Saves the document as it was before its newest alignment where the person says */
  async exportCopy(projectId: ProjectId, path: string): Promise<BundleDone> {
    const relPath = bundlePath(path)
    if (relPath === null) return { status: 'invalid' }
    const { copies, writer } = this.parts
    const run = (await copies.runsOf(projectId, relPath))[0]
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
