import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { writeJsonAtomic } from '@genoffice/electron-utils/atomic-write'
import type {
  AlignPreview,
  BundleSnapshot,
  PreviewPlace,
  StoredBundle,
} from '@genoffice/project-store/bundle-api'
import { vi } from 'vitest'
import { atomicWriteFile } from '../../src/main/atomic-write'
import { readProjectsSettings } from '../../src/main/app-settings'
import type { OpenState } from '../../src/main/projects/bundle/aligner'
import {
  createBundleService,
  type BundleService,
  type BundleServiceDeps,
} from '../../src/main/projects/bundle/service'
import { reviserOver } from '../../src/main/projects/bundle/revise/reviser'
import { STATE_FILE } from '../../src/main/projects/bundle/state'
import type { BundleReader } from '../../src/main/projects/bundle/types'
import { createCachedFileLister } from '../../src/main/projects/project-files'
import { ProjectGuide, type ContextAsking } from '../../src/main/projects/project-guide'
import { readerWithoutThreads, SameThread } from './bundle-reader'

/**
 * The service over real project folders, the real project guide and the real reader (without
 * its threads), with an app of plain values around it.
 */

// real files, and many of them: a busy PC takes its time
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

/** What an AI window without a document says of itself */
export const TAB: ContextAsking = { kind: 'home', docPath: null, hiding: false }

export class ServiceWorld {
  readonly base = realpathSync.native(mkdtempSync(join(tmpdir(), 'bundle-service-')))
  readonly userData = join(this.base, 'appdata')
  readonly settingsPath = join(this.userData, 'app-settings.json')
  readonly statePath = join(this.userData, STATE_FILE)
  readonly root = join(this.base, 'project')
  readonly thread = new SameThread()
  readonly logged: string[] = []
  readonly changed: string[] = []
  readonly opened: string[] = []
  readonly reopened: string[] = []
  /** documents whose tabs do not open them again */
  readonly stuck = new Set<string>()
  readonly states = new Map<string, OpenState>()
  readonly cloudOnly = new Set<string>()
  readonly sources = new Map<string, string[]>()
  readonly indexed = new Map<string, string>()
  recent: string[] = []
  /** documents the person checked the changes of */
  readonly confirmed: string[] = []
  unsaved: string[] | 'unknown' = []
  language: 'ko' | 'en' | 'ja' = 'ko'
  time = Date.now()
  id = ''
  reader!: BundleReader
  guide!: ProjectGuide
  service!: BundleService
  deps!: BundleServiceDeps
  /** Runs before a document gets its new bytes */
  beforeReplace: ((path: string) => void) | null = null
  private ids = 0

  constructor() {
    for (const dir of [this.userData, this.root]) mkdirSync(dir)
    this.start()
  }

  /** The app started anew: nothing in memory, everything on disk as it is */
  start(more: Partial<BundleServiceDeps> = {}): void {
    this.service?.close()
    this.reader = readerWithoutThreads({}, this.thread)
    this.guide = new ProjectGuide({
      settingsPath: this.settingsPath,
      homeDir: join(this.base, 'home'),
      userData: this.userData,
      defaultParentDir: () => this.base,
      env: {},
      sharedForAi: (project, asking) => this.service.sharedForAi(project, asking),
    })
    this.deps = {
      guide: this.guide,
      reader: this.reader,
      reviser: reviserOver(this.thread),
      dataDir: this.userData,
      statePath: this.statePath,
      writeState: writeJsonAtomic,
      platform: process.platform,
      now: () => this.time,
      newId: () => `id-${process.pid}-${Date.now()}-${++this.ids}`,
      projects: () =>
        readProjectsSettings(this.settingsPath)
          .list.filter(({ path }) => existsSync(path))
          .map(({ id, path }) => ({ id, root: path })),
      // every walk is a new one: tests change files faster than a list grows old
      files: createCachedFileLister({ ttlMs: 0 }),
      filesChanged: () => {},
      fileWritten: () => {},
      resolveCloudOnly: async (paths) =>
        new Map(paths.map((path) => [path, this.cloudOnly.has(path)])),
      indexedText: (path) => this.indexed.get(path) ?? null,
      sourcesOf: (path) => this.sources.get(path) ?? [],
      recentFiles: () => this.recent,
      isShown: (path) => this.states.has(path),
      areSaved: async (paths) =>
        this.unsaved !== 'unknown' && !paths.some((path) => this.unsaved.includes(path)),
      openStateOf: (path) => this.states.get(path) ?? 'closed',
      leftoverCopyOf: () => false,
      openPathsOf: () => [],
      reopenFile: async (path) => {
        this.reopened.push(path)
        if (this.stuck.has(path)) return 'stuck'
        return this.states.has(path) ? 'ok' : 'none'
      },
      openDocument: async (path) => this.opened.push(path) > 0,
      openWorkspace: () => ({ status: 'ok' }),
      changesConfirmed: (_id, path) => void this.confirmed.push(path),
      chooseExportPath: async () => null,
      language: () => this.language,
      changed: (id) => void this.changed.push(id),
      log: (message, error) => void this.logged.push(`${message} ${String(error ?? '')}`),
      writeFile: (path, bytes, last) =>
        atomicWriteFile(path, bytes, async () => {
          this.beforeReplace?.(path)
          await last?.()
        }),
      ...more,
    }
    this.service = createBundleService(this.deps)
  }

  /** Puts the folder on the list, used with its instructions */
  async add(root = this.root, answer: 'use' | 'without' = 'use'): Promise<string> {
    const added = await this.guide.addFolder(root, async () => answer)
    if (added.status !== 'added') throw new Error(JSON.stringify(added))
    if (root === this.root) this.id = added.project.id
    return added.project.id
  }

  path(relPath: string, root = this.root): string {
    return join(root, ...relPath.split('/'))
  }

  /** `daysAgo`: when it was last edited, by the world's clock */
  write(relPath: string, data: string | Uint8Array, daysAgo = 0): string {
    const path = this.path(relPath)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, data)
    const at = this.time / 1000 - daysAgo * 86_400
    // two writes within a moment are two versions
    utimesSync(path, at + ++this.ids / 100, at + this.ids / 100)
    return path
  }

  read(relPath: string): string {
    return readFileSync(this.path(relPath), 'utf8')
  }

  rename(from: string, to: string): void {
    mkdirSync(dirname(this.path(to)), { recursive: true })
    renameSync(this.path(from), this.path(to))
  }

  bundlePath(root = this.root): string {
    return join(root, '.ieumoffice', 'bundle.json')
  }

  bundle(root = this.root): StoredBundle {
    return JSON.parse(readFileSync(this.bundlePath(root), 'utf8')) as StoredBundle
  }

  /** `bundle.json` as somebody else wrote it */
  writeBundle(bundle: Partial<StoredBundle>, root = this.root): void {
    mkdirSync(join(root, '.ieumoffice'), { recursive: true })
    const all = { version: 1, shared: [], documents: [], kept: [], dismissed: [], ...bundle }
    writeFileSync(this.bundlePath(root), JSON.stringify(all))
  }

  /** The person picks these documents */
  async make(...paths: string[]): Promise<void> {
    const documents = paths.map((path) => ({ path, role: 'made' as const }))
    const done = await this.service.setRoles(this.id, documents)
    if (done.status !== 'ok') throw new Error(done.status)
  }

  /** The project's tab once everything is read */
  async snapshot(id = this.id): Promise<BundleSnapshot> {
    // a screen that asks because it was told gets what was read then; this one looks anew
    this.time += 5_000
    for (;;) {
      const told = this.changed.length
      const answer = await this.service.open(id)
      if (answer.status !== 'ok') throw new Error(answer.status)
      if (!answer.counting) return answer
      while (this.changed.length === told) await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }

  async preview(only: { shared?: string[]; path?: string } = {}): Promise<AlignPreview> {
    const preview = await this.service.preview(this.id, only)
    if (preview.status !== 'ok') throw new Error(preview.status)
    return preview
  }

  /** Every sure place, unless `pick` says otherwise */
  async align(pick: (place: PreviewPlace) => boolean = ({ tier }) => tier === 'sure') {
    const preview = await this.preview()
    const ids = preview.documents.flatMap(({ places }) => places.filter(pick).map(({ id }) => id))
    return this.service.apply(this.id, preview.previewId, ids)
  }

  dispose(): void {
    this.service.close()
    // the time a project was used is written later, into a folder that is gone then
    this.guide.flushTouches()
    rmSync(this.base, { recursive: true, force: true })
  }
}
