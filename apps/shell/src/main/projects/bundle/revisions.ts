import { lstat } from 'node:fs/promises'
import type { ProjectId } from '@genoffice/project-store'
import type { DocumentRefusal, TakeLeftResult } from '@genoffice/project-store/bundle-api'
import type { CannotChange, WaitsForDocument, WorkStop } from '@genoffice/project-store/work-api'
import type { AlignerDeps } from './aligner'
import { hasChanged, type Landing, type StoredLeft, type StoredRun } from './copy-records'
import { readWithHash, type CopyStore } from './copies'
import { whyNotIn, type DocumentWriter, type Replaced, type WrittenChange } from './document-write'
import { extOf } from './documents'
import { bundlePath } from './file'
import { samePath } from '../paths'
import { followKept } from './kept-places'
import type { AlignMarks } from './marks'
import type { Reviser } from './revise/reviser'
import type { Change, LeftChange, Revised } from './revise/types'
import { isRevisable } from './revise/view'
import { wasWritten } from './was-written'
import { judged, pathOnDisk, reaching, standing, type StandingAsk } from './standing'
import type { BundleDocument } from './types'

/**
 * Puts what an AI was asked to change into a document of a project, after the person started
 * that work. Whatever was found out before, all of it is looked at again right before the
 * write: whose document it is, whether it hides or tracks something, who has it open, and what
 * the person wrote into it since the AI read it.
 */

export interface RevisionDeps extends AlignerDeps {
  reviser: Reviser
}

export interface RevisionParts {
  copies: CopyStore
  writer: DocumentWriter
  marks: AlignMarks
}

export interface LandAsk {
  projectId: ProjectId
  /** Folder-relative */
  path: string
  /** Names the work: whatever it asks for is put in once, however often it is asked for */
  workId: string
  /** The bytes the numbers of the changes belong to */
  base: Uint8Array
  changes: readonly Change[]
  /** What the person reads above the changed places */
  summary: string
  /** Settled before the document or what is kept beside it gets any of the new text */
  beforeWrite?(): Promise<void>
}

/** Nothing was written, but for a `done` whose two hashes differ */
export type Landed =
  | {
      status: 'done'
      /** Where the document is now, folder-relative */
      path: string
      made: number
      /** Places the person had changed meanwhile */
      left: number
      /** Which version it was, and which one was written; the same when nothing was */
      beforeHash: string
      afterHash: string
      /** An open tab still shows the text of before */
      reopen?: 'stuck'
    }
  /** To be asked again once the document is free */
  | { status: 'wait'; for: WaitsForDocument }
  /** `cannot`: it was possible when the work began */
  | { status: 'stop'; stop: WorkStop | { why: 'cannot'; cannot: CannotChange } }

type Project = { id: ProjectId; root: string }
type Answer<T> = { answer: T }
type Written = WrittenChange & { run: StoredRun }
/** One version of a document */
type Version = { bytes: Uint8Array; hash: string }
/**
 * What the changes make of one version. It is worked out before the write lock is taken: the
 * command for a workbook may take minutes, and a save of the person would wait for it
 */
type Drafted = { now: Version; revised: Extract<Revised, { status: 'ok' | 'nothing' }> }
type Takeable = StoredLeft & { take: NonNullable<StoredLeft['take']> }
/**
 * `reads`: the place as it is now, when that is not what the person was shown; null when it says
 * what the AI wanted already
 */
type Taken = Extract<Revised, { status: 'ok' }> | { reads: StoredLeft | null }
type DraftedLeft = { now: Version; left: Takeable; taken: Taken }

/** A document that is saved again and again is one another program works on */
const TRIES = 3
const NOTHING_SHARED = { shared: [], kept: [], linked: [] }

const refusedFor = (why: TakeRefusal): Answer<TakeLeftResult> => ({
  answer: { status: 'refused', why },
})
type TakeRefusal = Extract<TakeLeftResult, { status: 'refused' }>['why']

const failed = (detail: string): Landed => ({
  status: 'stop',
  stop: { why: 'failed', reason: 'build', detail },
})
const cannot = (why: CannotChange): Landed => ({
  status: 'stop',
  stop: { why: 'cannot', cannot: why },
})
const GONE: Landed = { status: 'stop', stop: { why: 'gone' } }

export class Revisions {
  constructor(
    private readonly deps: RevisionDeps,
    private readonly parts: RevisionParts,
  ) {}

  // ────────────────────────── before the work ──────────────────────────

  /**
   * Why a document cannot be changed or copied however long one waits, or null. One whose role
   * nobody decided may be: it becomes one the person makes before the work begins. `root` is the
   * folder of a project
   */
  async mayChange(root: string, path: string, how: 'edit' | 'copy'): Promise<CannotChange | null> {
    const { platform } = this.deps
    const project = this.deps.projects().find((one) => samePath(one.root, root, platform))
    const document = project && (await this.documentAt(project.root, path))
    if (!document) return 'gone'
    const { relPath, path: at } = document
    if (how === 'edit' && (await this.deps.roleOf(project.id, relPath)) === 'reference') {
      return 'reference'
    }
    const ask: StandingAsk = { ...askOf(project, document), needsRole: false }
    const why = await (how === 'edit' ? standing : reaching)(this.deps, ask)
    const found = why && (await judged(at, why))
    if (found && 'why' in found) return found.why
    // `standing` looks at this, too, but only where it may write
    if (how === 'copy' && (await hasSecondName(at))) return 'linked-file'

    if (!isRevisable(document.ext)) return 'unsupported'
    const look = await this.deps.reader.look(document, NOTHING_SHARED)
    // another program holds it: that is looked at again before anything is written
    if (look.status === 'refused') return look.why === 'locked' ? null : look.why
    if (look.look.tracked) return 'tracked'
    return look.look.hides ? 'hides' : null
  }

  /** What a document has to be let go of before it can be changed, or null. Opens no document */
  async heldBy(projectId: ProjectId, path: string): Promise<WaitsForDocument | null> {
    const project = this.project(projectId)
    const document = project && (await this.documentAt(project.root, path))
    if (!document) return null
    const why = await standing(this.deps, { ...askOf(project, document), needsRole: false })
    const found = why && (await judged(document.path, why))
    return found && 'waits' in found ? found.waits : null
  }

  // ────────────────────────── putting changes in ──────────────────────────

  /**
   * Puts the changes of some work into its document. It may be asked for again when the app was
   * gone before it could note the answer: what is in already is told and not put in twice, also
   * when the person edited, confirmed or took it back since.
   */
  async land(ask: LandAsk): Promise<Landed> {
    const { projectId, workId } = ask
    const { copies } = this.parts
    for (let tries = 0; tries < TRIES; tries++) {
      const project = this.project(projectId)
      if (!project) return { status: 'stop', stop: { why: 'folder' } }
      const document = await this.documentAt(project.root, ask.path)
      if (!document) {
        const landing = await copies.landingOf(projectId, workId)
        return landing ? doneWith(landing, ask.path) : GONE
      }
      const landed = await this.landOnce(ask, askOf(project, document))
      if (landed) return landed
    }
    return { status: 'wait', for: 'held' }
  }

  /** Null: somebody saved the document meanwhile, and it is to be read again */
  private async landOnce(asked: LandAsk, ask: StandingAsk): Promise<Landed | null> {
    const { writer } = this.parts
    const { path } = ask.document
    // only what comes before the write rejects
    const untouched = (error: unknown): Answer<Landed> => {
      this.deps.log('[bundle] a document could not be changed', error)
      return { answer: failed('the document could not be written') }
    }
    const drafted = await this.draft(asked, ask).catch(untouched)
    if ('answer' in drafted) return drafted.answer
    return writer.inTurn(path, async () => {
      const written = await writer
        .locked(path, () => this.write(asked, ask, drafted))
        .catch(untouched)
      if (!written) return null
      return 'answer' in written ? written.answer : this.landed(asked, ask, written)
    })
  }

  /** After the lock was let go. Null as for `landOnce` */
  private async landed(
    { workId }: LandAsk,
    ask: StandingAsk,
    written: Written,
  ): Promise<Landed | null> {
    const { copies, marks, writer } = this.parts
    const { projectId, document } = ask
    const { run } = written
    const became = await writer.settle(ask, written)
    // the text of a save is from before: nothing of this run is in the document
    await (became.status === 'in' ? copies.finish(projectId, run) : copies.drop(projectId, run))
    marks.changed(document.path)
    if (became.status === 'taken-out') return this.refusal(document.path, became.why)
    if (became.status === 'overwritten') return null
    await followKept(this.deps, projectId, run.path, run.moved)
    const landing = await copies.landingOf(projectId, workId)
    return { ...doneWith(landing!, run.path), ...(became.stuck && { reopen: 'stuck' as const }) }
  }

  /** What became of the work when it was put in before, after a crash was settled */
  private async before(
    { workId }: LandAsk,
    { projectId, root, document }: StandingAsk,
  ): Promise<Landed | null> {
    const { copies, marks } = this.parts
    const { relPath, path, ext } = document
    // a record that a crash left open is about the document as it still is
    if (await copies.isUnsettled(projectId, relPath)) {
      await marks.recordsOf(projectId, root, relPath)
    }
    const landing = await copies.landingOf(projectId, workId)
    if (!landing) return null
    const run = (await copies.runsOf(projectId, relPath)).find(({ id }) => id === landing.id)
    if (run?.ai?.guessed) {
      const now = await readWithHash(path)
      if (!now) return this.refusal(path, 'locked')
      const copy = await copies.bytesOf(projectId, run)
      const isIn = copy && (await wasWritten(this.deps.reviser, ext, run, copy, now.bytes))
      if (isIn === null) return failed('nobody can say whether the changes are in the document')
      if (!isIn) {
        await copies.drop(projectId, run)
        marks.changed(path)
        return null
      }
      await copies.confirmGuess(projectId, run)
    }
    return doneWith(landing, relPath)
  }

  /** What there is to say before anything is worked out or written, or null */
  private async answerBefore(asked: LandAsk, ask: StandingAsk): Promise<Answer<Landed> | null> {
    const before = await this.before(asked, ask)
    if (before) return { answer: before }
    const why = await standing(this.deps, ask)
    return why && { answer: await this.refusal(ask.document.path, why) }
  }

  /** The changes in the document as it is now. Only its reading takes the write lock */
  private async draft(asked: LandAsk, ask: StandingAsk): Promise<Answer<Landed> | Drafted> {
    const { writer } = this.parts
    const { path, ext } = ask.document
    const now = await writer.inTurn(path, () =>
      writer.locked(
        path,
        async () => (await this.answerBefore(asked, ask)) ?? (await readWithHash(path)),
      ),
    )
    if (!now) return { answer: await this.refusal(path, 'locked') }
    if ('answer' in now) return now
    const { base, changes } = asked
    const revised = await this.deps.reviser.revise({ ext, base, now: now.bytes, changes })
    if (revised.status === 'ok' || revised.status === 'nothing') return { now, revised }
    if (revised.status === 'refused') return { answer: await this.refusal(path, revised.why) }
    this.logUnfit(revised)
    return { answer: failed('the changes do not fit the document') }
  }

  /**
   * Inside the document's write lock. Null: it is not the version of the draft any more. The
   * record of a run that was written is finished by the caller
   */
  private async write(
    asked: LandAsk,
    ask: StandingAsk,
    { now, revised }: Drafted,
  ): Promise<Answer<Landed> | Written | null> {
    const { projectId, document } = ask
    const { path, relPath } = document
    const answer = await this.answerBefore(asked, ask)
    if (answer) return answer
    const hash = await this.deps.reader.hashOf(path)
    if (hash === null) return { answer: await this.refusal(path, 'locked') }
    if (hash !== now.hash) return null

    const { summary, workId } = asked
    const isWritten = revised.status === 'ok'
    const left = revised.left.map(storedLeft)
    const hashes = { beforeHash: now.hash, afterHash: isWritten ? revised.afterHash : now.hash }
    if (!isWritten && left.length === 0) {
      return { answer: doneWith({ made: 0, left: 0, ...hashes }, relPath) }
    }

    await asked.beforeWrite?.()
    const { copies } = this.parts
    const run = await copies.begin(projectId, {
      path: relPath,
      before: now.bytes,
      ...hashes,
      shared: [],
      places: isWritten ? revised.made : [],
      moved: isWritten ? revised.moved : [],
      ai: { summary, work: workId, left },
    })
    if (!run) return { answer: failed('no copy of the document could be kept') }
    if (!isWritten) {
      await copies.finish(projectId, run)
      return { answer: doneWith({ made: 0, left: left.length, ...hashes }, relPath) }
    }
    const after = { bytes: revised.after, hash: revised.afterHash }
    const replaced = await this.parts.writer.replace(ask, now.hash, after)
    if (!replaced.written) {
      await this.letGo(projectId, run, replaced)
      if (replaced.why === 'changed-since') return null
      return { answer: await this.refusal(path, replaced.denied ? 'read-only' : replaced.why) }
    }
    return { run, hash: after.hash, before: now.bytes }
  }

  // ────────────────────────── a place that was left ──────────────────────────

  /**
   * Puts one text in where the person's own stayed, while the place reads as the person was
   * shown. It belongs to the run that left it, unless something else changed the document since.
   */
  async takeLeft(
    projectId: ProjectId,
    named: string,
    runId: string,
    leftId: string,
  ): Promise<TakeLeftResult> {
    const project = this.project(projectId)
    if (!project) return { status: 'missing' }
    const document = await this.documentAt(project.root, named)
    if (!document) return { status: 'refused', why: 'gone' }
    for (let tries = 0; tries < TRIES; tries++) {
      const taken = await this.takeOnce(askOf(project, document), runId, leftId)
      if (taken) return taken
    }
    return { status: 'refused', why: 'changed-since' }
  }

  /** Null as for `landOnce` */
  private async takeOnce(
    ask: StandingAsk,
    runId: string,
    leftId: string,
  ): Promise<TakeLeftResult | null> {
    const { writer } = this.parts
    const { path } = ask.document
    const untouched = (error: unknown): Answer<TakeLeftResult> => {
      this.deps.log('[bundle] a place could not be changed', error)
      return refusedFor('write-failed')
    }
    const drafted = await this.draftLeft(ask, runId, leftId).catch(untouched)
    if ('answer' in drafted) return drafted.answer
    return writer.inTurn(path, async () => {
      const written = await writer
        .locked(path, () => this.writeLeft(ask, runId, drafted))
        .catch(untouched)
      if (!written) return null
      return 'answer' in written ? written.answer : this.tookLeft(ask, written)
    })
  }

  /** After the lock was let go */
  private async tookLeft(ask: StandingAsk, written: Written): Promise<TakeLeftResult> {
    const { copies, marks, writer } = this.parts
    const { projectId } = ask
    const { path, relPath } = ask.document
    const { run } = written
    const became = await writer.settle(ask, written)
    await (became.status === 'in' ? copies.finish(projectId, run) : copies.drop(projectId, run))
    marks.changed(path)
    if (became.status !== 'in') return { status: 'refused', why: whyNotIn(became) }
    await followKept(this.deps, projectId, relPath, run.moved)
    return { status: 'ok', ...(became.stuck && { reopen: 'stuck' as const }) }
  }

  /** A place that is left still, in a document that may be written now */
  private async leftOf(
    ask: StandingAsk,
    runId: string,
    leftId: string,
  ): Promise<Answer<TakeLeftResult> | { from: StoredRun; left: Takeable; joins: boolean }> {
    const { projectId, root, document } = ask
    const why = await standing(this.deps, ask)
    if (why) return refusedFor(why)
    const { runs } = await this.parts.marks.recordsOf(projectId, root, document.relPath)
    const index = runs.findIndex(({ id }) => id === runId)
    const from = runs[index]
    const left = from?.ai?.left.find(({ id }) => id === leftId)
    if (!from || !left?.take) return { answer: { status: 'nothing' } }
    const joins = !runs.slice(0, index).some(hasChanged)
    return { from, left: { ...left, take: left.take }, joins }
  }

  /** The text in the document as it is now. Only its reading takes the write lock */
  private async draftLeft(
    ask: StandingAsk,
    runId: string,
    leftId: string,
  ): Promise<Answer<TakeLeftResult> | DraftedLeft> {
    const { copies, writer } = this.parts
    const { path, ext } = ask.document
    const read = await writer.inTurn(path, () =>
      writer.locked(path, async () => {
        const found = await this.leftOf(ask, runId, leftId)
        if ('answer' in found) return found
        const copy = await copies.bytesOf(ask.projectId, found.from)
        if (!copy) return refusedFor('no-copy')
        const now = await readWithHash(path)
        return now ? { left: found.left, copy, now } : refusedFor('locked')
      }),
    )
    if ('answer' in read) return read
    const { left, copy, now } = read
    const taken = await this.taken(ext, copy, now.bytes, left)
    if ('reads' in taken || taken.status === 'ok') return { left, now, taken }
    if (taken.status === 'refused') return refusedFor(taken.why)
    this.logUnfit(taken)
    return refusedFor('check-failed')
  }

  /**
   * Inside the document's write lock. Null as for `write`. The record of the new run is finished
   * by the caller
   */
  private async writeLeft(
    ask: StandingAsk,
    runId: string,
    { left, now, taken }: DraftedLeft,
  ): Promise<Answer<TakeLeftResult> | Written | null> {
    const { projectId, document } = ask
    const { path, relPath } = document
    const { copies, writer } = this.parts
    const leftId = left.id
    const found = await this.leftOf(ask, runId, leftId)
    if ('answer' in found) return found
    const { from, joins } = found
    const hash = await this.deps.reader.hashOf(path)
    if (hash === null) return refusedFor('locked')
    if (hash !== now.hash || found.left.now !== left.now) return null
    if ('reads' in taken) {
      await copies.changeLeft(projectId, from, leftId, taken.reads)
      return taken.reads ? refusedFor('changed-since') : { answer: { status: 'ok' } }
    }
    const run = await copies.begin(projectId, {
      path: relPath,
      before: now.bytes,
      beforeHash: now.hash,
      afterHash: taken.afterHash,
      shared: [],
      places: taken.made,
      moved: taken.moved,
      ai: { summary: from.ai!.summary, left: [] },
      takes: { run: runId, left: leftId, joins },
    })
    if (!run) return refusedFor('no-copy')
    const after = { bytes: taken.after, hash: taken.afterHash }
    const replaced = await writer.replace(ask, now.hash, after)
    if (!replaced.written) {
      await this.letGo(projectId, run, replaced)
      return replaced.why === 'changed-since' ? null : refusedFor(replaced.why)
    }
    return { run, hash: after.hash, before: now.bytes }
  }

  /** The document with a left text in it */
  private async taken(
    ext: string,
    copy: Uint8Array,
    now: Uint8Array,
    left: Takeable,
  ): Promise<Revised | Taken> {
    const { reviser } = this.deps
    const { take } = left
    const revised = await reviser.revise({ ext, base: copy, now, changes: [take.change] })
    if (revised.status === 'ok') {
      // it reads as it did then, which may not be what the person was shown last
      return left.now === take.reads ? revised : { reads: { ...left, now: take.reads } }
    }
    if (revised.status !== 'nothing') return revised
    const [found] = revised.left
    if (!found) return { reads: null }
    if (found.take && found.now === left.now) {
      return reviser.revise({ ext, base: now, now, changes: [found.take] })
    }
    const { take: _take, ...rest } = left
    const { where } = found
    return { reads: { ...rest, where, now: found.now, ...(found.take && { take }) } }
  }

  // ────────────────────────── what they share ──────────────────────────

  private project(projectId: ProjectId): Project | undefined {
    return this.deps.projects().find(({ id }) => id === projectId)
  }

  private async documentAt(root: string, named: string): Promise<BundleDocument | null> {
    const relPath = bundlePath(named)
    const path = relPath === null ? null : await pathOnDisk(root, relPath)
    return path === null ? null : { relPath: relPath!, path, ext: extOf(relPath!) }
  }

  private async letGo(
    projectId: ProjectId,
    run: StoredRun,
    { untouched }: Extract<Replaced, { written: false }>,
  ): Promise<void> {
    if (untouched) await this.parts.copies.drop(projectId, run)
    else this.parts.copies.leave(run)
  }

  private async refusal(path: string, why: DocumentRefusal | 'tracked' | 'hides'): Promise<Landed> {
    if (why === 'gone') return GONE
    if (why === 'not-made') return cannot('reference')
    if (why === 'tracked' || why === 'hides') return cannot(why)
    if (why === 'write-failed') return failed('the document could not be written')
    const found = await judged(path, why)
    return 'waits' in found ? { status: 'wait', for: found.waits } : cannot(found.why)
  }

  /** Never with the text of a document: a reason may name it */
  private logUnfit(revised: Exclude<Revised, { status: 'ok' | 'refused' }>): void {
    const what = revised.status === 'check-failed' ? revised.why : revised.status
    this.deps.log(`[bundle] the changes of a document did not pass: ${what}`)
  }
}

const hasSecondName = (path: string): Promise<boolean> =>
  lstat(path).then(
    ({ nlink }) => nlink > 1,
    () => false,
  )

const askOf = ({ id, root }: Project, document: BundleDocument): StandingAsk => ({
  projectId: id,
  root,
  document,
  needsRole: true,
})

const doneWith = (
  { made, left, beforeHash, afterHash }: Omit<Landing, 'id' | 'work' | 'at'>,
  path: string,
): Extract<Landed, { status: 'done' }> => ({
  status: 'done',
  path,
  made,
  left,
  beforeHash,
  afterHash,
})

const storedLeft = ({ take, ...left }: LeftChange, n: number): StoredLeft => ({
  ...left,
  id: String(n + 1),
  ...(take && { take: { change: take, reads: left.now } }),
})
