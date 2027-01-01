import type { ProjectId } from '@genoffice/project-store'
import type {
  DocumentRefusal,
  SharedCellRef,
  StoredBundle,
} from '@genoffice/project-store/bundle-api'
import type { Aligner } from './aligner'
import type { CloudVerdicts } from './cloud'
import {
  extOf,
  pathKeys,
  type BundleGuide,
  type Located,
  type MadeDocument,
  type ProjectFolder,
} from './documents'
import { itemsWrittenIn } from './for-ai'
import { readLinks, withMovedCells, type LinkReading } from './links'
import { lookForOf } from './preview'
import { pathOnDisk } from './standing'
import type { BundleState } from './state'
import { amountsToConfirm, suggest, type Suggestion } from './suggest'
import { tallyOf, type Tally } from './tally'
import type { BundleDocument, BundleReader, DocumentValues, LookResult } from './types'
import { sameValue } from './values'

/**
 * One reading after the other of a project's documents: where the shared content is written,
 * what its linked cells say, what the documents repeat. Only what changed since the last
 * reading is opened. What was found stays until the next reading found something else, so
 * that a screen always has an answer.
 */

const AT_ONCE = 2

/** What is known of a project right now. A reading adds to it as it goes */
export interface Found {
  folder: ProjectFolder
  /** The made documents in the lists, in the order of `bundle.json` */
  made: MadeDocument[]
  /** By folder-relative path; a document nobody read yet has none */
  looks: Map<string, LookResult>
  /** Of `looks`; made anew when somebody asks after they changed (`tallyIn`) */
  tally: Tally | null
  /** Why a document that holds old values cannot be written now */
  blocked: Map<string, DocumentRefusal>
  links: ReadonlyMap<string, LinkReading>
  /** Shared items that no AI gets, with the document that is why */
  heldBack: ReadonlyMap<string, string>
  /** Changed places nobody confirmed, by path, also of documents that are gone */
  unconfirmed: Record<string, number>
  /** Of those, what AIs did */
  byAi: Awaited<ReturnType<Aligner['byAi']>>
  values: Map<string, DocumentValues>
  suggestions: Suggestion[]
}

export interface ReadingDeps {
  platform: NodeJS.Platform
  reader: BundleReader
  state: BundleState
  cloud: CloudVerdicts
  guide: Pick<BundleGuide, 'updateBundle'>
  aligner: Pick<Aligner, 'whyNot' | 'unconfirmed' | 'byAi' | 'copied' | 'forgetProtected'>
  /** The folder and its made documents as they are now; null when the project is gone */
  documentsOf(projectId: ProjectId): Promise<{ folder: ProjectFolder; located: Located } | null>
  /** A document is another file now: everything that names it follows */
  renamed(folder: ProjectFolder, from: string, to: string): Promise<void>
  /** Something more is known */
  progress(projectId: ProjectId): void
  log(message: string, error?: unknown): void
}

/** How often the shared content is written, as far as the documents were read */
export function tallyIn(found: Found): Tally {
  found.tally ??= tallyOf(
    [...found.looks].flatMap(([path, result]) =>
      result.status === 'ok' ? [[path, result.look] as const] : [],
    ),
  )
  return found.tally
}

async function eachOf<T>(items: readonly T[], work: (item: T) => Promise<void>): Promise<void> {
  const waiting = [...items]
  const one = async () => {
    for (let item = waiting.shift(); item !== undefined; item = waiting.shift()) await work(item)
  }
  await Promise.all(Array.from({ length: AT_ONCE }, one))
}

export class ProjectReading {
  /** Null before the first reading, and when the project is gone */
  found: Found | null = null
  /** Why the last reading could not be done; `found` is what an earlier one found */
  failure: unknown = null
  private running: Promise<void> | null = null
  private next: Promise<void> | null = null
  private begun: Promise<void> = Promise.resolve()
  /** Protected versions whose copies were deleted */
  private readonly forgotten = new Set<string>()
  private lastSuggested: { from: readonly unknown[]; suggestions: Suggestion[] } | null = null

  constructor(
    private readonly id: ProjectId,
    private readonly deps: ReadingDeps,
  ) {}

  get isRunning(): boolean {
    return this.running !== null
  }

  /** A first reading began at some time */
  isStarted = false

  /** Done when a reading that began after this call has ended. Never rejects */
  again(): Promise<void> {
    if (!this.running) return this.start()
    this.next ??= this.running.then(() => {
      this.next = null
      return this.start()
    })
    return this.next
  }

  /** Done as soon as the folder is known: its documents can be shown before they are read */
  async known(): Promise<void> {
    if (!this.found) await this.begun
  }

  /** The end of what is going on, if anything is */
  async current(): Promise<void> {
    await (this.next ?? this.running)
  }

  private start(): Promise<void> {
    this.isStarted = true
    let begin = (): void => {}
    this.begun = new Promise((resolve) => (begin = resolve))
    this.running = this.read(begin)
      .then(() => {
        this.failure = null
      })
      .catch((error: unknown) => {
        this.deps.log("[bundle] a project's documents could not be read", error)
        this.failure = error ?? true
      })
      .finally(() => {
        begin()
        this.running = null
      })
    return this.running
  }

  private async read(begin: () => void): Promise<void> {
    const { deps, id } = this
    const { aligner } = deps
    let now = await deps.documentsOf(id)
    if (now && now.located.renamed.length > 0 && !now.folder.newer) {
      for (const { from, to } of now.located.renamed) await deps.renamed(now.folder, from, to)
      now = await deps.documentsOf(id)
    }
    if (!now) {
      this.found = null
      return
    }
    const { folder, located } = now
    const listed = located.made.filter(({ file }) => file !== null)
    const before = this.found
    const paths = new Set(listed.map(({ document }) => document.relPath))
    const kept = <T>(known: ReadonlyMap<string, T> | undefined) =>
      new Map([...(known ?? [])].filter(([path]) => paths.has(path)))
    const found: Found = {
      folder,
      made: listed,
      looks: kept(before?.looks),
      tally: null,
      blocked: kept(before?.blocked),
      links: before?.links ?? new Map(),
      heldBack: before?.heldBack ?? new Map(),
      unconfirmed: await aligner.unconfirmed(id),
      byAi: await aligner.byAi(id),
      values: kept(before?.values),
      suggestions: before?.suggestions ?? [],
    }
    this.found = found
    begin()

    await this.readCells(found)
    const away = await deps.cloud.among(located.made.map(({ document }) => document.path))
    const heldBack = new Map<string, string>()
    await eachOf(located.made, async ({ document, file }) => {
      const look = away.has(document.path)
        ? ({ status: 'refused', why: 'cloud-only', version: null } as const)
        : await this.look(document, folder.bundle)
      if (look.status === 'ok' && look.look.hides) {
        const written = await itemsWrittenIn(deps.reader, document, folder.bundle.shared)
        for (const item of written ?? [])
          if (!heldBack.has(item)) heldBack.set(item, document.relPath)
      }
      if (file === null) return
      found.looks.set(document.relPath, look)
      if (look.status === 'ok') {
        const values = await deps.reader.values(document)
        if (values.status === 'ok') found.values.set(document.relPath, values.found)
      } else {
        found.values.delete(document.relPath)
      }
      found.tally = null
      deps.progress(id)
    })
    found.heldBack = heldBack

    found.blocked = new Map()
    for (const { document } of listed) {
      if (!tallyIn(found).documents.get(document.relPath)?.oldPlaces) continue
      const why = await aligner.whyNot(id, document)
      if (why) found.blocked.set(document.relPath, why)
    }
    found.suggestions = await this.suggestions(found, away)
    await this.lookAtCopied(located, folder.root)
    // a document that has a password now has no copies any more
    found.unconfirmed = await aligner.unconfirmed(id)
    found.byAi = await aligner.byAi(id)
    this.remember(found)
  }

  private async look(document: BundleDocument, bundle: StoredBundle): Promise<LookResult> {
    const { cloud, reader, state } = this.deps
    const { path, relPath } = document
    const result = await reader.look(document, lookForOf(bundle, relPath))
    if (result.status === 'ok') {
      cloud.isHere(path)
      const { version, hash, hides } = result.look
      state.noteRead(this.id, relPath, { ...version, hash, hides })
    } else await this.forgetProtected(path, result)
    return result
  }

  private async forgetProtected(path: string, result: LookResult): Promise<void> {
    if (result.status === 'ok' || result.why !== 'password') return
    const version = `${path} ${result.version?.mtimeMs} ${result.version?.size}`
    if (!this.forgotten.has(version)) await this.deps.aligner.forgetProtected(path)
    this.forgotten.add(version)
  }

  /**
   * A document the app changed may be a reference one by now, which no reading opens. While a
   * copy of it is kept, a password on it still has to be noticed.
   */
  private async lookAtCopied({ made }: Located, root: string): Promise<void> {
    const { aligner, cloud, platform, reader } = this.deps
    const keyOf = pathKeys(platform)
    const wasRead = new Set(made.map(({ document }) => keyOf(document.relPath)))
    const documents: BundleDocument[] = []
    for (const relPath of await aligner.copied(this.id)) {
      if (wasRead.has(keyOf(relPath))) continue
      const path = await pathOnDisk(root, relPath)
      if (path !== null) documents.push({ relPath, path, ext: extOf(relPath) })
    }
    const away = await cloud.among(documents.map(({ path }) => path))
    await eachOf(documents, async (document) => {
      if (away.has(document.path)) return
      const result = await reader.look(document, { shared: [], kept: [], linked: [] })
      await this.forgetProtected(document.path, result)
    })
  }

  // ────────────────────────── linked cells ──────────────────────────

  private async readCells(found: Found): Promise<void> {
    const { cloud, guide, platform, reader } = this.deps
    const { bundle, files, id } = found.folder
    const keyOf = pathKeys(platform)
    const linked = new Set(bundle.shared.flatMap(({ from }) => (from ? [keyOf(from.path)] : [])))
    const workbooks = new Map(
      files
        .filter(({ relPath }) => linked.has(keyOf(relPath)))
        .map((file) => [keyOf(file.relPath), file]),
    )
    const away = await cloud.among([...workbooks.values()].map(({ path }) => path))
    const readings = await readLinks(reader, bundle, (relPath) => {
      const file = workbooks.get(keyOf(relPath))
      if (!file) return null
      return away.has(file.path) ? 'away' : { relPath, path: file.path, ext: extOf(relPath) }
    })
    found.links = readings
    if (found.folder.newer || !withMovedCells(bundle, readings, bundle)) return
    const done = await guide.updateBundle(id, (now) => withMovedCells(now, readings, bundle))
    if (done.status === 'ok') found.folder.bundle = done.bundle
  }

  // ────────────────────────── suggestions ──────────────────────────

  private async suggestions(found: Found, away: ReadonlySet<string>): Promise<Suggestion[]> {
    const { shared, dismissed } = found.folder.bundle
    const documents = found.made.flatMap(({ document }) => {
      const values = found.values.get(document.relPath)
      return values ? [{ path: document.relPath, found: values, document }] : []
    })
    // answers of the reader are the same objects as long as the documents are
    const from = [
      JSON.stringify([shared, dismissed, documents.map(({ path }) => path)]),
      ...documents.map((each) => each.found),
    ]
    const last = this.lastSuggested
    if (
      last &&
      last.from.length === from.length &&
      last.from.every((each, n) => each === from[n])
    ) {
      return last.suggestions
    }
    const amounts = documents.length > 1 ? amountsToConfirm(documents) : []
    const cells: (SharedCellRef & { value: number })[] = []
    if (amounts.length > 0) {
      for (const { document } of documents) {
        if (away.has(document.path)) continue
        const own = await this.deps.reader.amountCells(document, amounts)
        for (const cell of own) cells.push({ ...cell, path: document.relPath })
      }
    }
    const suggestions = documents.length > 1 ? suggest({ documents, cells, shared, dismissed }) : []
    this.lastSuggested = { from, suggestions }
    return suggestions
  }

  // ────────────────────────── what stays for the next run ──────────────────────────

  private remember(found: Found): void {
    const { folder, links, unconfirmed } = found
    const { state } = this.deps
    const { bundle } = folder
    const known = state.of(this.id)
    const counts = {
      old: [...tallyIn(found).documents.values()].reduce(
        (sum, { oldPlaces }) => sum + oldPlaces,
        0,
      ),
      unconfirmed: Object.values(unconfirmed).filter((places) => places > 0).length,
    }
    const madePaths = new Set(
      bundle.documents.flatMap(({ path, role }) => (role === 'made' ? [path] : [])),
    )
    const items = new Map(bundle.shared.map((item) => [item.id, item]))
    const documents = Object.fromEntries(
      Object.entries(known.documents).filter(([path]) => madePaths.has(path)),
    )
    const differs = known.differs.filter((entry) => {
      const item = items.get(entry.id)
      return item && madePaths.has(entry.path) && !sameValue(item.kind, item, entry)
    })
    // a cell that agrees with the shared value is settled with it
    const cells = Object.fromEntries(
      bundle.shared.flatMap(({ id, from, value }) => {
        const settled = links.get(id)?.value === value ? value : known.cells[id]
        return from && settled !== undefined ? [[id, settled]] : []
      }),
    )
    const next = { counts, documents, differs, cells }
    const { counts: c, documents: d, differs: f, cells: l } = known
    if (
      JSON.stringify(next) === JSON.stringify({ counts: c, documents: d, differs: f, cells: l })
    ) {
      return
    }
    state.change(this.id, (project) => void Object.assign(project, next))
  }
}
