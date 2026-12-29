import { readFileSync } from 'node:fs'
import { isValidProjectId, type ProjectId } from '@genoffice/project-store'
import type { SharedKind } from '@genoffice/project-store/bundle-api'
import { bundlePath } from './file'
import type { FileVersion } from './types'
import type { HeldValue } from './values/types'

/**
 * What this PC remembers of the projects' linked documents between two runs of the app
 * (`project-bundle-state.json` in the app's data folder): numbers, versions and hashes, what
 * the person was told or asked, and never a sentence of a document. What cannot be read is
 * nothing remembered: everything here can be found out again or is asked once more.
 */

export const STATE_FILE = 'project-bundle-state.json'
/** Raise it when documents have to be looked through again for what they hide */
const STATE_VERSION = 1
export const PROPOSALS_KEPT = 200
const WRITE_AFTER_MS = 500

/** What the last reading of a document said, valid for that version of it only */
export interface ReadDocumentState extends FileVersion {
  /** SHA-256 of the bytes; '' when only the text was known */
  hash: string
  /** It holds a mark that hides something from AIs, or nobody can say that it holds none */
  hides: boolean
}

/** A document in which the person wrote another value than the shared one */
export interface DiffersState extends HeldValue {
  path: string
  /** Shared item id */
  id: string
  /** The paragraph that holds it, as `StoredKeptPlace.text` names it */
  text: string
}

export interface ProposedItem extends HeldValue {
  /** The item it changes; absent for a new one */
  id?: string
  name: string
  kind: SharedKind
  /** The file the AI read it in, as it named it */
  from?: string
}

export interface ProposalState {
  id: string
  state: 'open' | 'applied' | 'dismissed'
  items: ProposedItem[]
}

/** One sentence for the instructions an AI proposed (`work/rule-cards.ts`) */
export interface RuleState {
  id: string
  state: 'open' | 'taken' | 'dismissed'
  text: string
}

export interface LastCounts {
  /** Places that hold an old value */
  old: number
  /** Documents with changed places nobody confirmed */
  unconfirmed: number
}

export interface ProjectState {
  counts: LastCounts | null
  /** By folder-relative path; the documents the person makes only */
  documents: Record<string, ReadDocumentState>
  differs: DiffersState[]
  /** The value each linked cell had when the shared value was last settled with it, by item id */
  cells: Record<string, string | number>
  /** Documents the app moved to the made ones, as long as nobody was told */
  moves: string[]
  /** Oldest first */
  proposals: ProposalState[]
  /** Oldest first */
  rules: RuleState[]
}

export interface StateDeps {
  path: string
  /** `writeJsonAtomic` of the app */
  write(path: string, value: unknown): void
  log(message: string, error?: unknown): void
}

type Raw = Record<string, unknown>

const objectOf = (value: unknown): Raw =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {}
const listOf = (value: unknown): Raw[] => (Array.isArray(value) ? value.map(objectOf) : [])
const isText = (value: unknown): value is string => typeof value === 'string'
const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0
const isPath = (value: unknown): value is string => bundlePath(value) === value
const isValue = (value: unknown): value is string | number =>
  isText(value) || typeof value === 'number'
const isKind = (value: unknown): value is SharedKind =>
  value === 'date' || value === 'time' || value === 'amount' || value === 'text'
const isAbsentOr = (value: unknown, fits: (value: unknown) => boolean) =>
  value === undefined || fits(value)
const isHeld = ({ value, currency, short }: Raw) =>
  isValue(value) && isAbsentOr(currency, isText) && isAbsentOr(short, isText)

/** The entries of a table whose key and value are what they should be */
function tableOf<T>(
  raw: unknown,
  fits: (key: string, value: unknown) => boolean,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(objectOf(raw)).filter(([key, value]) => fits(key, value)),
  ) as Record<string, T>
}

const isRead = (value: unknown) => {
  const { mtimeMs, size, hash, hides } = objectOf(value)
  return typeof mtimeMs === 'number' && isCount(size) && isText(hash) && typeof hides === 'boolean'
}

const isProposal = ({ id, state, items }: Raw) =>
  isValidProjectId(id) &&
  (state === 'open' || state === 'applied' || state === 'dismissed') &&
  Array.isArray(items) &&
  listOf(items).every(
    (item) =>
      isAbsentOr(item.id, isValidProjectId) &&
      isText(item.name) &&
      isKind(item.kind) &&
      isHeld(item) &&
      isAbsentOr(item.from, isText),
  )

const isRule = ({ id, state, text }: Raw) =>
  isValidProjectId(id) &&
  (state === 'open' || state === 'taken' || state === 'dismissed') &&
  isText(text)

function projectOf(value: unknown): ProjectState {
  const raw = objectOf(value)
  const { old, unconfirmed } = objectOf(raw.counts)
  return {
    counts: isCount(old) && isCount(unconfirmed) ? { old, unconfirmed } : null,
    documents: tableOf(raw.documents, (path, read) => isPath(path) && isRead(read)),
    differs: listOf(raw.differs).filter(
      (entry) =>
        isPath(entry.path) && isValidProjectId(entry.id) && isHeld(entry) && isText(entry.text),
    ) as unknown as DiffersState[],
    cells: tableOf(raw.cells, (id, cell) => isValidProjectId(id) && isValue(cell)),
    moves: Array.isArray(raw.moves) ? raw.moves.filter(isPath) : [],
    proposals: listOf(raw.proposals).filter(isProposal) as unknown as ProposalState[],
    rules: listOf(raw.rules).filter(isRule) as unknown as RuleState[],
  }
}

export class BundleState {
  private loaded: Map<ProjectId, ProjectState> | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private isClosed = false

  constructor(private readonly deps: StateDeps) {}

  /** What is remembered of a project; change it through `change` only */
  of(projectId: ProjectId): Readonly<ProjectState> {
    return this.projects().get(projectId) ?? projectOf(null)
  }

  /** `change` edits the project's state in place; it is written a moment later */
  change(projectId: ProjectId, change: (state: ProjectState) => void): void {
    const projects = this.projects()
    const state = projects.get(projectId) ?? projectOf(null)
    projects.set(projectId, state)
    change(state)
    state.proposals.splice(0, state.proposals.length - PROPOSALS_KEPT)
    state.rules.splice(0, state.rules.length - PROPOSALS_KEPT)
    this.writeSoon()
  }

  /** The projects something is remembered of */
  ids(): ProjectId[] {
    return [...this.projects().keys()]
  }

  forget(projectId: ProjectId): void {
    if (this.projects().delete(projectId)) this.writeSoon()
  }

  private writeSoon(): void {
    if (this.timer || this.isClosed) return
    this.timer = setTimeout(() => this.flush(), WRITE_AFTER_MS)
    // waiting to write keeps no app open: it is written when that ends
    this.timer.unref?.()
  }

  noteRead(projectId: ProjectId, path: string, read: ReadDocumentState): void {
    const known = this.of(projectId).documents[path]
    const isSame =
      known?.mtimeMs === read.mtimeMs &&
      known.size === read.size &&
      known.hash === read.hash &&
      known.hides === read.hides
    if (!isSame) this.change(projectId, (state) => void (state.documents[path] = read))
  }

  /** Writes what waits to be written, now */
  flush(): void {
    if (!this.timer) return
    clearTimeout(this.timer)
    this.timer = null
    try {
      const projects = Object.fromEntries(this.projects())
      this.deps.write(this.deps.path, { version: STATE_VERSION, projects })
    } catch (error) {
      this.deps.log('[bundle] what is remembered of the projects could not be written', error)
    }
  }

  /** The app ends: a reading that is still going on writes nothing any more */
  close(): void {
    this.flush()
    this.isClosed = true
  }

  private projects(): Map<ProjectId, ProjectState> {
    this.loaded ??= this.load()
    return this.loaded
  }

  private load(): Map<ProjectId, ProjectState> {
    let raw: Raw
    try {
      raw = objectOf(JSON.parse(readFileSync(this.deps.path, 'utf8')))
    } catch {
      return new Map()
    }
    if (raw.version !== STATE_VERSION) return new Map()
    return new Map(
      Object.entries(objectOf(raw.projects)).flatMap(([id, state]) =>
        isValidProjectId(id) ? [[id, projectOf(state)]] : [],
      ),
    )
  }
}
