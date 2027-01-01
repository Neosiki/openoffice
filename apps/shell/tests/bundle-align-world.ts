import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { alignMarkAt } from '@genoffice/project-store/align-marks'
import type {
  AlignPreview,
  PreviewPlace,
  StoredBundle,
  StoredSharedItem,
} from '@genoffice/project-store/bundle-api'
import { atomicWriteFile } from '../src/main/atomic-write'
import { createAligner, type Aligner, type OpenState } from '../src/main/projects/bundle/aligner'
import { lookForOf } from '../src/main/projects/bundle/preview'
import { reviserOver } from '../src/main/projects/bundle/revise/reviser'
import type { RunSheet } from '../src/main/projects/bundle/revise/sheet-ops'
import type { RevisionDeps } from '../src/main/projects/bundle/revisions'
import type {
  BundleDocument,
  BundleReader,
  ChangedPlace,
  DocumentLook,
  LookFor,
  LookPlace,
  LookResult,
  RewriteResult,
} from '../src/main/projects/bundle/types'
import { findNear, findPlaces } from '../src/main/projects/bundle/values'
import { SameThread } from './helpers/bundle-reader'
import { standIn } from './helpers/bundle-sheet-command'

/** A project folder, the app's data folder and an app around them, for the aligner's tests */

export const PROJECT = 'spring'

export const DATE: StoredSharedItem = {
  id: 'date',
  name: 'Date',
  kind: 'date',
  value: '2027-03-21',
  was: [{ value: '2027-03-13' }],
}
export const HALL: StoredSharedItem = {
  id: 'hall',
  name: 'Place',
  kind: 'text',
  value: 'Culture Center',
  was: [{ value: 'Town Hall' }],
}

export const sha = (data: string | Uint8Array): string =>
  createHash('sha256').update(data).digest('hex')
export const lineHash = (line: string): string => sha(line).slice(0, 16)

const EMPTY = { mtimeMs: 0, size: 0 }

/**
 * Reads text files: every line is a unit. A line that starts with `=` stands for a formula,
 * a first line `#tracked` for change tracking, a file that starts with `PASSWORD` for one
 * with an opening password.
 */
class LineReader implements BundleReader {
  /** Runs when `rewrite` was asked, before it answers */
  duringRewrite: (() => void | Promise<void>) | null = null
  rewriteAnswer: RewriteResult | null = null
  looks = 0

  async look(document: BundleDocument, what: LookFor): Promise<LookResult> {
    this.looks++
    let bytes: Buffer
    try {
      bytes = await readFile(document.path)
    } catch {
      return { status: 'refused', why: 'gone', version: null }
    }
    const { mtimeMs, size } = await stat(document.path)
    const version = { mtimeMs, size }
    const text = bytes.toString('utf8')
    if (text.startsWith('PASSWORD')) return { status: 'refused', why: 'password', version }
    const lines = text.split('\n')
    const look: DocumentLook = {
      version,
      hash: sha(bytes),
      tracked: lines[0] === '#tracked',
      hides: false,
      places: [],
      near: [],
      keptGone: what.kept.flatMap(({ text: hash }) =>
        lines.some((line) => lineHash(line) === hash) ? [] : [hash],
      ),
    }
    const where = { area: 'body' } as const
    for (const [index, line] of lines.entries()) {
      const found = findPlaces(line, what.shared)
      const hash = lineHash(line)
      for (const { start, end, ...place } of found) {
        const kept = what.kept.filter(
          (entry) =>
            entry.id === place.sharedId && entry.value === place.held && entry.text === hash,
        )
        const now = what.shared.find((item) => item.id === place.sharedId)!.value
        const isKept = !place.current && kept.some((entry) => entry.against === now)
        const keptBefore = !place.current && !isKept && kept.length > 0
        const manual = line.startsWith('=') ? ('formula' as const) : undefined
        look.places.push({
          ...place,
          ...(keptBefore ? { tier: 'check' as const, reason: 'kept-before' as const } : {}),
          where,
          before: line.slice(0, start),
          after: line.slice(end),
          kept: isKept,
          text: hash,
          ...(manual ? { manual } : {}),
          ...(manual || place.current
            ? {}
            : { edit: { text: { unitId: `line ${index}`, start, end, text: place.now } } }),
        })
      }
      for (const near of findNear(line, what.shared, found)) {
        look.near.push({
          sharedId: near.sharedId,
          where,
          before: line.slice(0, near.start),
          text: near.text,
          after: line.slice(near.end),
        })
      }
    }
    return { status: 'ok', look }
  }

  async rewrite(
    document: BundleDocument,
    { hash, places }: { hash: string; places: readonly LookPlace[] },
  ): Promise<RewriteResult> {
    const before = await readFile(document.path)
    await this.duringRewrite?.()
    if (this.rewriteAnswer) return this.rewriteAnswer
    if (sha(before) !== hash) return { status: 'changed-since' }
    const lines = before.toString('utf8').split('\n')
    const byLine = new Map<number, LookPlace[]>()
    for (const place of places) {
      const at = Number(textEdit(place).unitId.slice(5))
      byLine.set(at, [...(byLine.get(at) ?? []), place])
    }
    const changed = new Map<LookPlace, ChangedPlace>()
    const moved: { from: string; to: string }[] = []
    for (const [at, own] of byLine) {
      const was = lines[at]!
      let line = ''
      let from = 0
      const spans: [LookPlace, number, number][] = []
      for (const place of own.sort((a, b) => textEdit(a).start - textEdit(b).start)) {
        const edit = textEdit(place)
        if (edit.start < from) return { status: 'check-failed', why: 'overlap' }
        line += was.slice(from, edit.start)
        spans.push([place, line.length, line.length + edit.text.length])
        line += edit.text
        from = edit.end
      }
      line += was.slice(from)
      lines[at] = line
      if (line !== was) moved.push({ from: lineHash(was), to: lineHash(line) })
      for (const [place, start, end] of spans) {
        changed.set(place, {
          sharedId: place.sharedId,
          where: place.where,
          before: line.slice(0, start),
          was: place.was,
          now: place.now,
          after: line.slice(end),
          mark: alignMarkAt(line, start, end),
        })
      }
    }
    const after = Buffer.from(lines.join('\n'), 'utf8')
    return {
      status: 'ok',
      before,
      after,
      afterHash: sha(after),
      changed: places.map((place) => changed.get(place)!),
      moved,
    }
  }

  async hashOf(path: string): Promise<string | null> {
    try {
      return sha(await readFile(path))
    } catch {
      return null
    }
  }

  values = async () => ({ status: 'refused' as const, why: 'damaged' as const, version: EMPTY })
  amountCells = async () => []
  readCells = async () => null
  holdOld = async (texts: readonly string[]) => texts.map(() => false)
  close(): void {}
}

function textEdit(place: LookPlace) {
  if (!place.edit || !('text' in place.edit)) throw new Error('no text edit')
  return place.edit.text
}

export class World {
  readonly base = realpathSync.native(mkdtempSync(join(tmpdir(), 'bundle-align-')))
  readonly root = join(this.base, 'project')
  readonly outside = join(this.base, 'outside')
  readonly dataDir = join(this.base, 'data')
  readonly reader = new LineReader()
  readonly states = new Map<string, OpenState>()
  readonly references = new Set<string>()
  /** Nobody decided about these */
  readonly undecided = new Set<string>()
  readonly hidden = new Set<string>()
  readonly cloudOnly = new Set<string>()
  readonly leftovers = new Set<string>()
  readonly spellings = new Map<string, string[]>()
  readonly reopened: string[] = []
  readonly noted: string[] = []
  readonly logged: string[] = []
  readonly marksChanged: string[] = []
  bundle: StoredBundle = {
    version: 1,
    shared: [DATE, HALL],
    documents: [],
    kept: [],
    dismissed: [],
  }
  projects = [{ id: PROJECT, root: this.root }]
  time = Date.parse('2027-03-01T09:00:00Z')
  exportTo: string | null = null
  onReopen: ((path: string) => 'ok' | 'stuck' | 'none' | Promise<'ok' | 'stuck' | 'none'>) | null =
    null
  /** Stands in the way of a write: throws, or does something first */
  onWrite: ((path: string) => void | Promise<void>) | null = null
  /** Runs when the new bytes are beside the file and the last look at it comes */
  beforeReplace: ((path: string) => void | Promise<void>) | null = null
  aligner: Aligner
  private readonly links: string[] = []
  private ids = 0

  constructor() {
    for (const dir of [this.root, this.outside, this.dataDir]) mkdirSync(dir)
    this.aligner = this.start()
  }

  /** The command for the cells and rows of workbooks */
  runSheet: RunSheet = standIn().run
  readonly deps: RevisionDeps = {
    reader: this.reader,
    reviser: reviserOver(new SameThread(), {
      runSheet: (draft, run) => this.runSheet(draft, run),
    }),
    dataDir: this.dataDir,
    platform: process.platform,
    now: () => this.time,
    newId: () => `id-${++this.ids}`,
    projects: () => this.projects,
    readBundle: async () => this.bundle,
    updateBundle: async (_id, change) => {
      const next = change(structuredClone(this.bundle))
      if (next) this.bundle = next
      return { status: 'ok', bundle: this.bundle }
    },
    roleOf: (_id, relPath) => {
      if (this.undecided.has(relPath)) return null
      return this.references.has(relPath) ? 'reference' : 'made'
    },
    visibility: (_id, relPath) => !this.hidden.has(relPath),
    isCloudOnly: (path) => this.cloudOnly.has(path),
    openStateOf: (path) => this.states.get(path) ?? 'closed',
    leftoverCopyOf: (path) => this.leftovers.has(path),
    isShown: (path) => this.states.has(path),
    openPathsOf: (path) => this.spellings.get(path) ?? [],
    reopenFile: async (path) => {
      this.reopened.push(path)
      if (this.onReopen) return this.onReopen(path)
      return this.states.has(path) ? 'ok' : 'none'
    },
    noteWritten: (path) => void this.noted.push(path),
    chooseExportPath: async () => this.exportTo,
    log: (message) => void this.logged.push(message),
    writeFile: async (path, data, last) => {
      await this.onWrite?.(path)
      await atomicWriteFile(path, data, async () => {
        await this.beforeReplace?.(path)
        await last?.()
      })
    },
  }

  /** The app started anew: nothing in memory, everything on disk as it is */
  start(): Aligner {
    this.aligner = createAligner(this.deps)
    this.aligner.onMarksChanged((path) => this.marksChanged.push(path))
    return this.aligner
  }

  path(relPath: string): string {
    return join(this.root, ...relPath.split('/'))
  }

  write(relPath: string, text: string): string {
    const path = this.path(relPath)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
    return path
  }

  read(relPath: string): string {
    return readFileSync(this.path(relPath), 'utf8')
  }

  document(relPath: string): BundleDocument {
    return { relPath, path: this.path(relPath), ext: relPath.split('.').pop()! }
  }

  /** What the service does: look at the documents and hand the looks over */
  async preview(relPaths: string[], only?: { shared?: string[] }): Promise<AlignPreview> {
    const sources = []
    for (const relPath of relPaths) {
      const document = this.document(relPath)
      const refused = await this.aligner.whyNot(PROJECT, document)
      const result = await this.reader.look(document, lookForOf(this.bundle, relPath))
      sources.push({
        document,
        open: this.states.has(document.path),
        look: result.status === 'ok' ? result.look : null,
        ...(result.status === 'refused' || refused
          ? { refused: result.status === 'refused' ? result.why : refused! }
          : {}),
      })
    }
    return this.aligner.preview(PROJECT, {
      sources,
      shared: this.bundle.shared,
      references: 0,
      ...(only?.shared ? { only: only.shared } : {}),
    })
  }

  /** Preview, tick every sure place (`also`: more of them, `not`: fewer), and press the button */
  async align(
    relPaths: string[],
    pick: (place: PreviewPlace) => boolean = (place) => place.tier === 'sure',
  ) {
    const preview = await this.preview(relPaths)
    const ids = preview.documents.flatMap((d) => d.places.filter(pick).map((place) => place.id))
    return this.aligner.apply(PROJECT, preview.previewId, ids)
  }

  /** A new current value for an item, the one before becoming its newest old one */
  setShared(id: string, value: string): void {
    this.bundle = {
      ...this.bundle,
      shared: this.bundle.shared.map((item) =>
        item.id === id ? { ...item, value, was: [{ value: item.value }, ...item.was] } : item,
      ),
    }
  }

  copiesDir(): string {
    return join(this.dataDir, 'project-copies', PROJECT)
  }

  copies(): string[] {
    return existsSync(this.copiesDir()) ? readdirSync(this.copiesDir()).sort() : []
  }

  /** A link that `dispose` takes away by itself: a recursive delete must never walk through it */
  link(target: string, path: string, kind: 'junction' | 'file'): boolean {
    try {
      symlinkSync(target, path, kind === 'junction' && process.platform !== 'win32' ? 'dir' : kind)
    } catch {
      return false
    }
    this.links.push(path)
    return true
  }

  dispose(): void {
    for (const link of this.links) {
      if (!lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) continue
      try {
        rmdirSync(link)
      } catch {
        unlinkSync(link)
      }
    }
    rmSync(this.base, { recursive: true, force: true })
  }
}
