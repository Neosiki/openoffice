import { join } from 'node:path'
import type { ProjectId } from '@genoffice/project-store'
import type {
  BundleDone,
  DocumentRole,
  PickableDocument,
  StoredBundle,
  StoredBundleDocument,
} from '@genoffice/project-store/bundle-api'
import { canonicalPath, relativeInside } from '../paths'
import type { VisibleFile, VisibleFileLister } from '../project-files'
import {
  extOf,
  nameIn,
  pathKeys,
  readFolder,
  rebased,
  type BundleGuide,
  type ProjectFolder,
} from './documents'
import { bundlePath } from './file'
import { ALIGNABLE_EXTS } from './files'
import type { BundleState } from './state'

/**
 * Which documents of a project aligning may change ("made"), which it never may
 * ("reference"), and which nobody decided about. What the person decided stands; by itself
 * the app only ever adds to the made ones, and only once the person began to use the
 * project's documents: before that they are asked which ones to keep in line.
 */

const RECENT_MS = 30 * 86_400_000

export interface RolesDeps {
  platform: NodeJS.Platform
  now(): number
  guide: BundleGuide
  files: VisibleFileLister
  state: BundleState
  /** The projects on the list whose folder is there, with its canonical path */
  projects(): readonly { id: ProjectId; root: string }[]
  /** What the app made a document from, as this PC remembers it; [] for any other document */
  sourcesOf(path: string): readonly string[]
  /** The app's recent list */
  recentFiles(): readonly string[]
}

const canAlign = (relPath: string): boolean => ALIGNABLE_EXTS.has(extOf(relPath))

/**
 * The person picked a document or a value: from then on documents join by themselves. One the
 * AI made because they asked for it is no such pick.
 */
const hasBegun = ({ documents, shared }: StoredBundle): boolean =>
  shared.length > 0 || documents.some(({ by }) => by === 'person')

export class Roles {
  private readonly keyOf: (relPath: string) => string

  constructor(private readonly deps: RolesDeps) {
    this.keyOf = pathKeys(deps.platform)
  }

  entryOf(bundle: StoredBundle, relPath: string): StoredBundleDocument | undefined {
    const key = this.keyOf(relPath)
    return bundle.documents.find(({ path }) => this.keyOf(path) === key)
  }

  roleOf(bundle: StoredBundle, relPath: string): DocumentRole | null {
    return this.entryOf(bundle, relPath)?.role ?? null
  }

  /** The projects a document lies in, the innermost first */
  holdersOf(path: string): { id: ProjectId; root: string; relPath: string }[] {
    const real = canonicalPath(path)
    return this.deps
      .projects()
      .flatMap(({ id, root }) => {
        const relPath = bundlePath(relativeInside(root, real, this.deps.platform))
        return relPath === null ? [] : [{ id, root, relPath }]
      })
      .sort((a, b) => b.root.length - a.root.length)
  }

  // ────────────────────────── what the person decides ──────────────────────────

  pickable({ bundle, files }: ProjectFolder): PickableDocument[] {
    const isFirst = !bundle.documents.some(({ role }) => role === 'made')
    const recent = new Set(this.deps.recentFiles().map((path) => this.keyOf(canonicalPath(path))))
    const since = this.deps.now() - RECENT_MS
    return files.flatMap((file) => {
      const role = this.roleOf(bundle, file.relPath)
      if (role !== 'made' && !canAlign(file.relPath)) return []
      const suggested = () =>
        this.deps.sourcesOf(file.path).length > 0 ||
        (file.mtimeMs >= since && recent.has(this.keyOf(canonicalPath(file.path))))
      return [
        {
          path: file.relPath,
          name: nameIn(file.relPath),
          ext: file.ext,
          editedAt: new Date(file.mtimeMs).toISOString(),
          // once the person picked, no other document sneaks in with the next one
          picked: role === 'made' || (role === null && isFirst && suggested()),
        },
      ]
    })
  }

  async setRoles(
    folder: ProjectFolder,
    documents: readonly { path: string; role: DocumentRole }[],
  ): Promise<BundleDone> {
    const listed = new Map(folder.files.map((file) => [this.keyOf(file.relPath), file]))
    const isKnown = ({ path }: { path: string }) =>
      listed.has(this.keyOf(path)) || this.entryOf(folder.bundle, path) !== undefined
    if (!documents.every(isKnown)) return { status: 'invalid' }

    const { status } = await this.deps.guide.updateBundle(folder.id, (bundle) => {
      let next = bundle
      for (const { path, role } of documents) {
        const known = this.entryOf(next, path)
        const file = listed.get(this.keyOf(path))
        const entry: StoredBundleDocument = known
          ? { ...known, role, by: 'person' }
          : { path: file!.relPath, role, by: 'person', ...this.madeFrom(folder.root, file!) }
        next = withEntry(next, known, entry)
      }
      return next === bundle ? null : next
    })
    if (status === 'ok') {
      const settled = new Set(documents.map(({ path }) => this.keyOf(path)))
      this.forgetMoves(folder.id, (path) => settled.has(this.keyOf(path)))
    }
    return { status }
  }

  /** The person saw that the app moved the document */
  seenMove(projectId: ProjectId, relPath: string): void {
    this.forgetMoves(projectId, (path) => this.keyOf(path) === this.keyOf(relPath))
  }

  private forgetMoves(projectId: ProjectId, isSeen: (path: string) => boolean): void {
    if (!this.deps.state.of(projectId).moves.some(isSeen)) return
    this.deps.state.change(projectId, (state) => {
      state.moves = state.moves.filter((path) => !isSeen(path))
    })
  }

  // ────────────────────────── what the app decides ──────────────────────────

  /**
   * A document was edited here and saved: without a role it becomes a made one of the
   * innermost project it can belong to. Resolves to that project, or null.
   */
  async edited(path: string): Promise<ProjectId | null> {
    return this.join(path, null)
  }

  /**
   * The app made this document, from these files. `isAsked`: the person asked for it, so it is
   * a made one also where they picked nothing yet
   */
  async made(path: string, sources: readonly string[], isAsked = false): Promise<ProjectId | null> {
    return this.join(path, sources, isAsked)
  }

  /** The person has a document changed that nobody decided about: it is one they make */
  async takeUp(projectId: ProjectId, relPath: string): Promise<BundleDone & { isNew: boolean }> {
    let isNew = false
    const { status } = await this.deps.guide.updateBundle(projectId, (bundle) => {
      isNew = this.entryOf(bundle, relPath) === undefined
      return isNew ? withEntry(bundle, undefined, { path: relPath, role: 'made', by: 'app' }) : null
    })
    return { status, isNew: isNew && status === 'ok' }
  }

  /** Takes `takeUp` back, unless somebody decided about the document since */
  async letGo(projectId: ProjectId, relPath: string): Promise<BundleDone> {
    const { status } = await this.deps.guide.updateBundle(projectId, (bundle) => {
      const now = this.entryOf(bundle, relPath)
      if (now?.role !== 'made' || now.by === 'person' || now.madeFrom) return null
      return { ...bundle, documents: bundle.documents.filter((each) => each !== now) }
    })
    return { status }
  }

  /** An AI changed the document, from these files too; what it was made from stays */
  async changed(
    projectId: ProjectId,
    relPath: string,
    sources: readonly string[],
  ): Promise<BundleDone> {
    const { status } = await this.deps.guide.updateBundle(projectId, (bundle) => {
      const now = this.entryOf(bundle, relPath)
      const known = new Set([relPath, ...(now?.madeFrom ?? [])].map(this.keyOf))
      const more = sources.filter((path) => !known.has(this.keyOf(path)))
      if (now && more.length === 0) return null
      const madeFrom = [...(now?.madeFrom ?? []), ...new Set(more)]
      const entry: StoredBundleDocument = now ?? { path: relPath, role: 'made', by: 'app' }
      return withEntry(bundle, now, { ...entry, ...(madeFrom.length > 0 && { madeFrom }) })
    })
    return { status }
  }

  private async join(
    path: string,
    sources: readonly string[] | null,
    isAsked = false,
  ): Promise<ProjectId | null> {
    for (const { id, root, relPath } of this.holdersOf(path)) {
      const file = await this.deps.guide.readBundle(id)
      if (!file || file.newer || !(isAsked || hasBegun(file.bundle))) continue
      // what stands for a document that had the path of this new one before says nothing of it
      const known = isAsked ? undefined : this.entryOf(file.bundle, relPath)
      const from = this.sourcesIn(root, sources ?? this.deps.sourcesOf(path))
      if (known && (from.madeFrom === undefined || known.madeFrom)) return null
      const visibility = await this.deps.guide.aiVisibility(id)
      if (!known && (!canAlign(relPath) || !visibility?.isVisible(relPath))) return null

      let hasJoined = false
      const done = await this.deps.guide.updateBundle(id, (bundle) => {
        const now = this.entryOf(bundle, relPath)
        if (isAsked) {
          return withEntry(bundle, now, { path: relPath, role: 'made', by: 'app', ...from })
        }
        hasJoined = !now
        // a role somebody gave it meanwhile stays; only where it came from is added
        return withEntry(bundle, now, {
          ...(now ?? { path: relPath, role: 'made', by: 'app' }),
          ...(now?.madeFrom ? {} : from),
        })
      })
      if (done.status !== 'ok') return null
      const isMadeByApp = sources !== null || this.deps.sourcesOf(path).length > 0
      if (isMadeByApp) this.seenMove(id, relPath)
      else if (hasJoined) this.deps.state.change(id, (state) => void state.moves.push(relPath))
      return id
    }
    return null
  }

  private madeFrom(root: string, { path }: VisibleFile): Pick<StoredBundleDocument, 'madeFrom'> {
    return this.sourcesIn(root, this.deps.sourcesOf(path))
  }

  /** Only when all of them lie in the folder: another PC cannot make anything of the others */
  private sourcesIn(
    root: string,
    sources: readonly string[],
  ): Pick<StoredBundleDocument, 'madeFrom'> {
    const inside = sources.map((source) =>
      bundlePath(relativeInside(root, canonicalPath(source), this.deps.platform)),
    )
    const names = inside.filter((path) => path !== null)
    return names.length > 0 && names.length === sources.length ? { madeFrom: names } : {}
  }

  /** What a document was made from, by name: what this PC knows and what the folder says */
  madeFromNames(root: string, path: string, entry: StoredBundleDocument | undefined): string[] {
    const all = [
      ...this.deps.sourcesOf(path),
      ...(entry?.madeFrom ?? []).map((from) => join(root, ...from.split('/'))),
    ]
    const names = new Map(all.map((from) => [this.keyOf(canonicalPath(from)), from]))
    return [...names.values()].map((from) => nameIn(from.replaceAll('\\', '/')))
  }

  // ────────────────────────── renames ──────────────────────────

  /**
   * A document or a folder has another name in the project: everything that names it follows.
   * Whether anything did.
   */
  async moved(projectId: ProjectId, from: string, to: string): Promise<boolean> {
    const { guide, state } = this.deps
    const now = (path: string) => rebased(path, from, to, this.keyOf) ?? path
    const file = await guide.readBundle(projectId)
    let isNamed = false
    if (file && namesIn(file.bundle).some((path) => now(path) !== path)) {
      isNamed = true
      await guide.updateBundle(projectId, (bundle) => withPaths(bundle, now, this.keyOf))
    }
    const own = state.of(projectId)
    const paths = [...Object.keys(own.documents), ...own.moves, ...own.differs.map((d) => d.path)]
    if (paths.some((path) => now(path) !== path)) {
      state.change(projectId, (next) => {
        next.documents = Object.fromEntries(
          Object.entries(next.documents).map(([path, read]) => [now(path), read]),
        )
        next.moves = next.moves.map(now)
        next.differs = next.differs.map((entry) => ({ ...entry, path: now(entry.path) }))
      })
    }
    return isNamed
  }

  async folder(projectId: ProjectId): Promise<ProjectFolder | null> {
    return readFolder(this.deps.guide, this.deps.files, projectId)
  }
}

function withEntry(
  bundle: StoredBundle,
  known: StoredBundleDocument | undefined,
  entry: StoredBundleDocument,
): StoredBundle {
  const documents = known
    ? bundle.documents.map((each) => (each === known ? entry : each))
    : [...bundle.documents, entry]
  return { ...bundle, documents }
}

const namesIn = ({ documents, kept, shared }: StoredBundle): string[] => [
  ...documents.flatMap(({ path, madeFrom = [] }) => [path, ...madeFrom]),
  ...kept.map(({ path }) => path),
  ...shared.flatMap(({ from }) => (from ? [from.path] : [])),
]

function withPaths(
  bundle: StoredBundle,
  now: (path: string) => string,
  keyOf: (path: string) => string,
): StoredBundle {
  // what stood at the new path was replaced: one entry per document
  const moved = new Set(
    bundle.documents.flatMap(({ path }) => (now(path) === path ? [] : [keyOf(now(path))])),
  )
  return {
    ...bundle,
    documents: bundle.documents
      .filter(({ path }) => now(path) !== path || !moved.has(keyOf(path)))
      .map((entry) => ({
        ...entry,
        path: now(entry.path),
        ...(entry.madeFrom ? { madeFrom: entry.madeFrom.map(now) } : {}),
      })),
    kept: bundle.kept.map((entry) => ({ ...entry, path: now(entry.path) })),
    shared: bundle.shared.map((item) =>
      item.from ? { ...item, from: { ...item.from, path: now(item.from.path) } } : item,
    ),
  }
}
