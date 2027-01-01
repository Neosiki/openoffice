import { mkdir, readdir, readFile, rmdir, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { isValidProjectId, type ProjectId } from '@genoffice/project-store'
import type { DocumentRow } from '@genoffice/project-store/bundle-api'
import { samePath } from '../paths'
import type { AlignerDeps } from './aligner'
import {
  hasChanged,
  landingOf,
  newestFirst,
  objectOf,
  runOf,
  takenBackOf,
  type Landing,
  type Raw,
  type StoredLeft,
  type StoredRun,
  type TakenBack,
} from './copy-records'

/**
 * What makes a change of a document by the app (an alignment, or what an AI was asked for)
 * something to take back: the bytes of the document before it, and a record of what was
 * changed. Both stay on this PC, in `project-copies/<project id>/` of the app's data folder:
 *
 * - `<id>.json` and `<id>.copy`: one run, which is one change of one document. The record is
 *   written before the document is replaced and marked finished after.
 * - `<id>.undo.json` and `<id>.copy`: the document as it was before it was taken back, with
 *   the record of the run that comes back when that is undone. The copy of that run stays
 *   meanwhile.
 * - `<id>.work.json`: that the changes of some work were put in by the run `<id>`, for as long
 *   as copies are kept, whatever became of the run.
 *
 * A record that was not marked finished (the app was gone too early) is settled by what the
 * document holds now. While a run or a taking back is made, its files are `inWork`: they are
 * neither shown nor settled nor cleaned away.
 */

export const COPIES_KEPT_DAYS = 30
const COPIES_KEPT_MS = COPIES_KEPT_DAYS * 86_400_000
const COPIES_DIR = 'project-copies'
const RECORD_VERSION = 1

export type NewRun = Omit<StoredRun, 'id' | 'at' | 'finished'> & { before: Uint8Array }

interface ProjectRecords {
  runs: StoredRun[]
  takenBack: TakenBack[]
  landings: Landing[]
}

export type CopyDeps = Pick<AlignerDeps, 'dataDir' | 'platform' | 'now' | 'newId' | 'log'> & {
  reader: Pick<AlignerDeps['reader'], 'hashOf'>
  writeFile: AlignerDeps['writeFile']
}

const FILE_NAME = /^([A-Za-z0-9_-]{1,64})(\.json|\.undo\.json|\.work\.json|\.copy)$/

const recordName = (id: string) => `${id}.json`
const undoName = (id: string) => `${id}.undo.json`
const workName = (id: string) => `${id}.work.json`
const copyName = (id: string) => `${id}.copy`

const errorCode = (error: unknown): string => (error as NodeJS.ErrnoException).code ?? ''

/** SHA-256 worked out away from the main thread: a document may be 200 MB */
async function hashOfBytes(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)
  return Buffer.from(digest).toString('hex')
}

/** What a file holds and its hash, belonging together; null when it cannot be read */
export async function readWithHash(
  path: string,
): Promise<{ bytes: Uint8Array; hash: string } | null> {
  try {
    const bytes = await readFile(path)
    return { bytes, hash: await hashOfBytes(bytes) }
  } catch {
    return null
  }
}

export class CopyStore {
  private readonly loaded = new Map<ProjectId, Promise<ProjectRecords>>()
  /** Ids of runs and takings back whose document is being written right now */
  private readonly inWork = new Set<string>()

  constructor(private readonly deps: CopyDeps) {}

  // ────────────────────────── what there is ──────────────────────────

  /** The runs of a document that nobody confirmed, newest first */
  async runsOf(projectId: ProjectId, relPath: string): Promise<StoredRun[]> {
    const { runs } = await this.records(projectId)
    return this.of(runs, relPath).sort(newestFirst)
  }

  async takenBackOf(projectId: ProjectId, relPath: string): Promise<TakenBack | null> {
    const { runs, takenBack } = await this.records(projectId)
    const last = this.of(takenBack, relPath).sort(newestFirst)[0]
    // changed again since, and the app was gone before it could take this away
    const isPast = this.of(runs, relPath).some(
      (run) => last && run.id !== last.run.id && hasChanged(run) && newestFirst(run, last) < 0,
    )
    return last && !isPast ? last : null
  }

  /** What the row of a document tells of its unconfirmed changes when an AI made some of them */
  async byAi(projectId: ProjectId): Promise<Record<string, NonNullable<DocumentRow['byAi']>>> {
    const { runs } = await this.records(projectId)
    const found: Record<string, NonNullable<DocumentRow['byAi']>> = {}
    const own = runs.filter(({ id }) => !this.inWork.has(id)).sort(newestFirst)
    for (const { ai, path } of own) {
      if (!ai) continue
      const isUnchanged = own.every((run) => run.path !== path || run.places.length === 0)
      const known = (found[path] ??= { summary: ai.summary, left: 0, onlyLeft: isUnchanged })
      known.left += ai.left.length
    }
    return found
  }

  /**
   * Changed places per document, over all its runs. Where there is none, the places an AI's
   * changes were left at: the person has not seen those either
   */
  async unconfirmed(projectId: ProjectId): Promise<Record<string, number>> {
    const { runs } = await this.records(projectId)
    const own = runs.filter(({ id }) => !this.inWork.has(id))
    const count = (numberOf: (run: StoredRun) => number) => {
      const counts: Record<string, number> = {}
      for (const run of own) counts[run.path] = (counts[run.path] ?? 0) + numberOf(run)
      return counts
    }
    const left = count(({ ai }) => ai?.left.length ?? 0)
    const changed = count(({ places }) => places.length)
    return Object.fromEntries(Object.entries(changed).map(([path, n]) => [path, n || left[path]!]))
  }

  /** What became of the changes of some work, or null when they were never put in */
  async landingOf(projectId: ProjectId, work: string): Promise<Landing | null> {
    const { landings } = await this.records(projectId)
    return landings.find((one) => one.work === work) ?? null
  }

  /** The paragraphs that taking back, or undoing that, may bring into the document, as hashes */
  async mayComeBack(projectId: ProjectId, relPath: string): Promise<Set<string>> {
    const { runs, takenBack } = await this.records(projectId)
    const own = [...runs, ...takenBack.map(({ run }) => run)].filter(({ path }) =>
      this.isSame(path, relPath),
    )
    return new Set(own.flatMap(({ moved }) => moved.flatMap(({ from, to }) => [from, to])))
  }

  /** Every document of which a copy from before some change is on this PC */
  async copied(projectId: ProjectId): Promise<string[]> {
    const { runs, takenBack } = await this.records(projectId)
    return [...new Set([...runs, ...takenBack].map(({ path }) => path))]
  }

  /** The document as it was before a run; null when the copy is not exactly that any more */
  async bytesOf(projectId: ProjectId, run: StoredRun): Promise<Uint8Array | null> {
    return this.copyOf(projectId, run.id, run.beforeHash)
  }

  async bytesBeforeTakingBack(
    projectId: ProjectId,
    takenBack: TakenBack,
  ): Promise<Uint8Array | null> {
    return this.copyOf(projectId, takenBack.id, takenBack.hash)
  }

  // ────────────────────────── a run ──────────────────────────

  /**
   * The copy, then the record, both before the document is touched. Null when either could
   * not be made: then the document must stay as it is.
   */
  async begin(projectId: ProjectId, input: NewRun): Promise<StoredRun | null> {
    const { before, ...about } = input
    const id = this.deps.newId()
    this.inWork.add(id)
    try {
      const records = await this.records(projectId)
      const at = this.timeAfter(this.of(records.runs, input.path))
      const run: StoredRun = { ...about, id, at, finished: false }
      await this.writeCopy(projectId, id, before, input.beforeHash)
      await this.writeRecord(projectId, recordName(id), run)
      records.runs.push(run)
      return run
    } catch (error) {
      this.deps.log('[bundle] no copy of a document could be made', error)
      await this.unlink(projectId, [recordName(id), copyName(id)])
      this.inWork.delete(id)
      return null
    }
  }

  /**
   * The document has its new bytes, and what was taken back before cannot be undone any more;
   * or every place was left as it was, and there is only something to look at
   */
  async finish(projectId: ProjectId, run: StoredRun): Promise<void> {
    if (run.takes) return this.finishTaking(projectId, run, run.takes)
    // first: a run that is finished is never looked at again
    if (run.ai?.work !== undefined) await this.noteLanding(projectId, run, run.ai.work)
    await this.markFinished(projectId, run)
    if (hasChanged(run)) await this.dropTakenBack(projectId, run.path)
  }

  private async noteLanding(projectId: ProjectId, run: StoredRun, work: string): Promise<void> {
    const { id, at, places, beforeHash, afterHash } = run
    const counts = { made: places.length, left: run.ai!.left.length }
    const landing: Landing = { id, work, at, ...counts, beforeHash, afterHash }
    const records = await this.records(projectId)
    records.landings = [...records.landings.filter((one) => one.work !== work), landing]
    await this.attempt(() => this.writeRecord(projectId, workName(id), landing))
  }

  private async markFinished(projectId: ProjectId, run: StoredRun): Promise<void> {
    run.finished = true
    this.inWork.delete(run.id)
    await this.attempt(() => this.writeRecord(projectId, recordName(run.id), run))
  }

  /** The document was not written */
  async drop(projectId: ProjectId, run: StoredRun): Promise<void> {
    const records = await this.records(projectId)
    records.landings = records.landings.filter(({ id }) => id !== run.id)
    await this.unlink(projectId, [workName(run.id)])
    await this.discard(projectId, run)
  }

  /** Nothing of the run is there any more; that its work was done is still known */
  private async discard(projectId: ProjectId, run: StoredRun): Promise<void> {
    await this.removeRun(projectId, run)
    await this.unlink(projectId, [copyName(run.id)])
    this.inWork.delete(run.id)
  }

  /** Nobody can say whether the document was written: `settle` will */
  leave(run: StoredRun): void {
    this.inWork.delete(run.id)
  }

  // ────────────────────────── places an AI's changes were left at ──────────────────────────

  /**
   * A left place reads differently than it was shown (`now`), or is none any more (null).
   * Rejects when that could not be written.
   */
  async changeLeft(
    projectId: ProjectId,
    run: StoredRun,
    id: string,
    now: StoredLeft | null,
  ): Promise<void> {
    if (!run.ai) return
    const left = run.ai.left.flatMap((one) => (one.id === id ? (now ?? []) : [one]))
    if (left.length === 0 && !hasChanged(run)) return this.discard(projectId, run)
    const next = { ...run, ai: { ...run.ai, left } }
    await this.writeRecord(projectId, recordName(run.id), next)
    run.ai = next.ai
  }

  /** May be done again after it was cut off: a place that is not left any more was taken */
  private async finishTaking(
    projectId: ProjectId,
    run: StoredRun,
    { run: id, left, joins }: NonNullable<StoredRun['takes']>,
  ): Promise<void> {
    const { runs } = await this.records(projectId)
    const from = runs.find((one) => one.id === id)
    // taken back or confirmed meanwhile, and this with it
    if (joins && !from?.ai) return this.drop(projectId, run)
    await this.dropTakenBack(projectId, run.path)
    try {
      if (from?.ai?.left.some((one) => one.id === left)) {
        if (joins) await this.join(projectId, from, left, run)
        else await this.changeLeft(projectId, from, left, null)
      }
      if (joins) return await this.drop(projectId, run)
    } catch (error) {
      this.deps.log('[bundle] a place stays among those that were left', error)
    }
    delete run.takes
    await this.markFinished(projectId, run)
  }

  private async join(
    projectId: ProjectId,
    from: StoredRun,
    left: string,
    run: StoredRun,
  ): Promise<void> {
    const next: StoredRun = {
      ...from,
      // else the person edited it in between, and is asked before that is taken back too
      ...(from.afterHash === run.beforeHash && { afterHash: run.afterHash }),
      places: [...from.places, ...run.places],
      moved: [...from.moved, ...run.moved],
      ai: { ...from.ai!, left: from.ai!.left.filter(({ id }) => id !== left) },
    }
    await this.writeRecord(projectId, recordName(from.id), next)
    Object.assign(from, next)
  }

  // ────────────────────────── taking back ──────────────────────────

  /** Keeps the document as it is now, before `run` is taken back; null when that failed */
  async beginTakingBack(
    projectId: ProjectId,
    run: StoredRun,
    now: { bytes: Uint8Array; hash: string },
  ): Promise<TakenBack | null> {
    const id = this.deps.newId()
    this.inWork.add(id)
    try {
      const records = await this.records(projectId)
      const at = this.timeAfter([run, ...this.of(records.takenBack, run.path)])
      const takenBack: TakenBack = { id, path: run.path, at, hash: now.hash, run }
      await this.writeCopy(projectId, id, now.bytes, now.hash)
      await this.writeRecord(projectId, undoName(id), takenBack)
      records.takenBack.push(takenBack)
      return takenBack
    } catch (error) {
      this.deps.log('[bundle] no copy of a document could be made', error)
      await this.unlink(projectId, [undoName(id), copyName(id)])
      this.inWork.delete(id)
      return null
    }
  }

  /** The document has the bytes from before the run again */
  async finishTakingBack(projectId: ProjectId, takenBack: TakenBack): Promise<void> {
    await this.dropTakenBack(projectId, takenBack.path)
    await this.removeRun(projectId, takenBack.run)
    this.inWork.delete(takenBack.id)
  }

  /** The taking back did not happen, or did not last: the run is there as before */
  async abandonTakingBack(projectId: ProjectId, takenBack: TakenBack): Promise<void> {
    if (await this.bringBack(projectId, takenBack)) {
      await this.removeTakenBack(projectId, takenBack, [copyName(takenBack.id)])
    }
    this.inWork.delete(takenBack.id)
  }

  /** Nobody can say whether the document was written: `settle` will */
  leaveTakingBack(takenBack: TakenBack): void {
    this.inWork.delete(takenBack.id)
  }

  /** Puts the record of the run back, before the document gets its other bytes again */
  async beginUndo(projectId: ProjectId, takenBack: TakenBack): Promise<boolean> {
    this.inWork.add(takenBack.run.id)
    if (await this.bringBack(projectId, takenBack)) return true
    this.inWork.delete(takenBack.run.id)
    return false
  }

  /** Nobody can say whether the document was written: both records are there until `settle` */
  leaveUndo(takenBack: TakenBack): void {
    this.inWork.delete(takenBack.run.id)
  }

  /** The document was written, and the run is in force again */
  async finishUndo(projectId: ProjectId, takenBack: TakenBack): Promise<void> {
    // `settle` may have been given a hash from before the write
    if (await this.bringBack(projectId, takenBack)) {
      await this.removeTakenBack(projectId, takenBack, [copyName(takenBack.id)])
    }
    this.inWork.delete(takenBack.run.id)
  }

  /** The undoing did not happen, or did not last */
  async abandonUndo(projectId: ProjectId, takenBack: TakenBack): Promise<void> {
    const records = await this.records(projectId)
    // one of the two has to stay, whoever was here in the meantime
    if (records.takenBack.includes(takenBack)) await this.removeRun(projectId, takenBack.run)
    this.inWork.delete(takenBack.run.id)
  }

  // ────────────────────────── keeping order ──────────────────────────

  /** It is known by now that a guessed run did write the document */
  async confirmGuess(projectId: ProjectId, run: StoredRun): Promise<void> {
    if (!run.ai) return
    delete run.ai.guessed
    await this.attempt(() => this.writeRecord(projectId, recordName(run.id), run))
  }

  /** Whether something of the document waits for `settle` */
  async isUnsettled(projectId: ProjectId, relPath: string): Promise<boolean> {
    const { runs, takenBack } = await this.records(projectId)
    const own = this.of(runs, relPath)
    return (
      own.some(({ finished }) => !finished) ||
      this.of(takenBack, relPath).some(({ run }) => own.some(({ id }) => id === run.id))
    )
  }

  /**
   * Decides what became of work that was cut off, by the hash of the document as it is now.
   * Null (it cannot be read) decides nothing.
   */
  async settle(projectId: ProjectId, relPath: string, hash: string | null): Promise<void> {
    if (hash === null) return
    const { runs, takenBack } = await this.records(projectId)
    for (const run of this.of(runs, relPath)) {
      if (run.finished) continue
      if (hash === run.beforeHash && hash !== run.afterHash) await this.drop(projectId, run)
      else {
        if (run.ai && hasChanged(run) && hash !== run.afterHash) run.ai.guessed = true
        await this.finish(projectId, run)
      }
    }
    for (const undo of this.of(takenBack, relPath)) {
      const run = this.of(runs, relPath).find(({ id }) => id === undo.run.id)
      if (!run) continue
      // the run is in force again, or it is taken back (and the document perhaps edited since)
      if (hash === undo.hash) await this.removeTakenBack(projectId, undo, [copyName(undo.id)])
      else await this.removeRun(projectId, run)
    }
  }

  /** Every copy and record of the document. Rejects when one of them could not be deleted */
  async forget(projectId: ProjectId, relPath: string): Promise<boolean> {
    const records = await this.records(projectId)
    const runs = this.of(records.runs, relPath)
    const undos = this.of(records.takenBack, relPath)
    if (runs.length + undos.length === 0) return false
    await this.unlinkOrThrow(projectId, [
      ...runs.flatMap(({ id }) => [copyName(id), recordName(id)]),
      ...undos.flatMap(({ id, run }) => [copyName(id), copyName(run.id), undoName(id)]),
    ])
    records.runs = records.runs.filter((run) => !runs.includes(run))
    records.takenBack = records.takenBack.filter((undo) => !undos.includes(undo))
    return true
  }

  /** A document, or a folder with all below it, has another path in the project */
  async moved(projectId: ProjectId, oldPath: string, newPath: string): Promise<string[]> {
    const { runs, takenBack } = await this.records(projectId)
    const gone = `${oldPath}/`
    const pathNow = (path: string): string | null => {
      if (this.isSame(path, oldPath)) return newPath
      const isBelow =
        path.length > gone.length && this.isSame(path.slice(0, gone.length - 1), oldPath)
      return isBelow && path[gone.length - 1] === '/'
        ? `${newPath}/${path.slice(gone.length)}`
        : null
    }
    const paths = new Set<string>()
    const written: Promise<void>[] = []
    // the paths first and all at once, so that nobody meets a document under two names
    for (const run of runs) {
      const path = pathNow(run.path)
      if (path === null) continue
      run.path = path
      paths.add(path)
      written.push(this.attempt(() => this.writeRecord(projectId, recordName(run.id), run)))
    }
    for (const undo of takenBack) {
      const path = pathNow(undo.path)
      if (path === null) continue
      undo.path = path
      undo.run.path = path
      paths.add(path)
      written.push(this.attempt(() => this.writeRecord(projectId, undoName(undo.id), undo)))
    }
    await Promise.all(written)
    return [...paths]
  }

  /**
   * Once when the app starts: copies past their time go, whether or not their project is
   * still on the list, and so does what a crash left without a record.
   */
  async cleanUp(): Promise<void> {
    const base = join(this.deps.dataDir, COPIES_DIR)
    for (const entry of await readdir(base, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isDirectory() || !isValidProjectId(entry.name)) continue
      await this.attempt(() => this.cleanProject(entry.name))
    }
  }

  private async cleanProject(projectId: ProjectId): Promise<void> {
    const records = await this.records(projectId)
    const oldest = this.deps.now() - COPIES_KEPT_MS
    const isOld = ({ id, at }: { id: string; at: string }) =>
      Date.parse(at) < oldest && !this.inWork.has(id)
    for (const run of records.runs.filter(isOld)) await this.drop(projectId, run)
    for (const undo of records.takenBack.filter(isOld)) {
      await this.removeTakenBack(projectId, undo, [copyName(undo.id), copyName(undo.run.id)])
    }
    const past = records.landings.filter(isOld)
    records.landings = records.landings.filter((landing) => !past.includes(landing))
    await this.unlink(
      projectId,
      past.map(({ id }) => workName(id)),
    )

    const dir = this.dir(projectId)
    const names = new Set(await readdir(dir))
    const known = new Set([
      ...this.inWork,
      ...records.runs.map(({ id }) => id),
      ...records.takenBack.flatMap(({ id, run }) => [id, run.id]),
    ])
    for (const name of names) {
      const [, id, ending] = FILE_NAME.exec(name) ?? []
      if (id && known.has(id)) continue
      if (ending === '.work.json' && records.landings.some((landing) => landing.id === id)) continue
      const isHalf = name.startsWith('.') && name.endsWith('.tmp')
      const isLonely =
        ending === '.copy' && !names.has(recordName(id!)) && !names.has(undoName(id!))
      // a file being written has such a name for a moment
      if (isHalf ? this.inWork.size > 0 : !isLonely && !(await this.isOldFile(join(dir, name)))) {
        continue
      }
      await this.unlink(projectId, [name])
    }
    await rmdir(dir).catch(() => undefined)
    if (!(await readdir(dir).catch(() => null))) this.loaded.delete(projectId)
  }

  private async isOldFile(path: string): Promise<boolean> {
    try {
      return (await stat(path)).mtimeMs < this.deps.now() - COPIES_KEPT_MS
    } catch {
      return false
    }
  }

  // ────────────────────────── the files ──────────────────────────

  private dir(projectId: ProjectId): string {
    if (!isValidProjectId(projectId)) throw new Error('not a project id')
    return join(this.deps.dataDir, COPIES_DIR, projectId)
  }

  private isSame(a: string, b: string): boolean {
    return samePath(a, b, this.deps.platform)
  }

  /** Those of one document that nobody is working on */
  private of<T extends { id: string; path: string }>(list: readonly T[], relPath: string): T[] {
    return list.filter(({ id, path }) => !this.inWork.has(id) && this.isSame(path, relPath))
  }

  /** Now, or a moment after the newest of `earlier` when the clock says less */
  private timeAfter(earlier: readonly { at: string }[]): string {
    const last = Math.max(0, ...earlier.map(({ at }) => Date.parse(at)))
    return new Date(Math.max(this.deps.now(), last + 1)).toISOString()
  }

  private records(projectId: ProjectId): Promise<ProjectRecords> {
    let loading = this.loaded.get(projectId)
    if (!loading) {
      loading = this.load(projectId)
      this.loaded.set(projectId, loading)
      // a folder that could not be listed is asked again next time
      loading.catch(() => this.loaded.delete(projectId))
    }
    return loading
  }

  private async load(projectId: ProjectId): Promise<ProjectRecords> {
    const dir = this.dir(projectId)
    let names: string[]
    try {
      names = await readdir(dir)
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') throw error
      names = []
    }
    const present = new Set(names)
    const records: ProjectRecords = { runs: [], takenBack: [], landings: [] }
    for (const name of names) {
      const [, id, ending] = FILE_NAME.exec(name) ?? []
      if (!id || ending === '.copy') continue
      if (ending !== '.work.json' && !present.has(copyName(id))) continue
      const value = await this.readRecord(join(dir, name))
      if (ending === '.work.json') {
        const landing = landingOf(value, id)
        if (landing) records.landings.push(landing)
      } else if (ending === '.json') {
        const run = runOf(value, id)
        if (run) records.runs.push(run)
      } else {
        const undo = takenBackOf(value, id)
        if (undo && present.has(copyName(undo.run.id))) records.takenBack.push(undo)
      }
    }
    return records
  }

  /** What a record file holds, without its version; null when this app cannot read it */
  private async readRecord(path: string): Promise<Raw | null> {
    try {
      const raw = objectOf(JSON.parse(await readFile(path, 'utf8')))
      if (raw?.version !== RECORD_VERSION) return null
      const { version: _version, ...record } = raw
      return record
    } catch {
      return null
    }
  }

  private async writeCopy(
    projectId: ProjectId,
    id: string,
    bytes: Uint8Array,
    hash: string,
  ): Promise<void> {
    const path = join(this.dir(projectId), copyName(id))
    await mkdir(this.dir(projectId), { recursive: true })
    await this.deps.writeFile(path, bytes)
    // what is on disk counts, and that these are the bytes the change was worked out from
    if ((await this.deps.reader.hashOf(path)) !== hash) throw new Error('the copy differs')
  }

  private async writeRecord(projectId: ProjectId, name: string, record: object): Promise<void> {
    const text = `${JSON.stringify({ version: RECORD_VERSION, ...record })}\n`
    await this.deps.writeFile(join(this.dir(projectId), name), Buffer.from(text, 'utf8'))
  }

  private async copyOf(projectId: ProjectId, id: string, hash: string): Promise<Uint8Array | null> {
    const copy = await readWithHash(join(this.dir(projectId), copyName(id)))
    return copy?.hash === hash ? copy.bytes : null
  }

  private async bringBack(projectId: ProjectId, { run }: TakenBack): Promise<boolean> {
    const records = await this.records(projectId)
    if (records.runs.some(({ id }) => id === run.id)) return true
    records.runs.push(run)
    try {
      await this.writeRecord(projectId, recordName(run.id), run)
      return true
    } catch (error) {
      this.deps.log('[bundle] the record of an alignment could not be written', error)
      records.runs = records.runs.filter(({ id }) => id !== run.id)
      return false
    }
  }

  /** The record only: its copy may still be needed */
  private async removeRun(projectId: ProjectId, run: StoredRun): Promise<void> {
    const records = await this.records(projectId)
    records.runs = records.runs.filter(({ id }) => id !== run.id)
    await this.unlink(projectId, [recordName(run.id)])
  }

  private async removeTakenBack(
    projectId: ProjectId,
    undo: TakenBack,
    copies: readonly string[],
  ): Promise<void> {
    const records = await this.records(projectId)
    records.takenBack = records.takenBack.filter(({ id }) => id !== undo.id)
    await this.unlink(projectId, [undoName(undo.id), ...copies])
  }

  /** Every earlier taking back of the document, with both copies it held */
  private async dropTakenBack(projectId: ProjectId, relPath: string): Promise<void> {
    const { runs, takenBack } = await this.records(projectId)
    for (const undo of this.of(takenBack, relPath)) {
      const inForce = runs.some(({ id }) => id === undo.run.id)
      const copies = inForce ? [undo.id] : [undo.id, undo.run.id]
      await this.removeTakenBack(projectId, undo, copies.map(copyName))
    }
  }

  private async unlinkOrThrow(projectId: ProjectId, names: readonly string[]): Promise<void> {
    for (const name of names) {
      try {
        await unlink(join(this.dir(projectId), name))
      } catch (error) {
        if (errorCode(error) !== 'ENOENT') throw error
      }
    }
  }

  /** A file that stays behind is found by `cleanUp` */
  private async unlink(projectId: ProjectId, names: readonly string[]): Promise<void> {
    for (const name of names) await this.attempt(() => this.unlinkOrThrow(projectId, [name]))
  }

  private async attempt(task: () => Promise<void>): Promise<void> {
    try {
      await task()
    } catch (error) {
      this.deps.log('[bundle] a file of the copies could not be changed', error)
    }
  }
}
