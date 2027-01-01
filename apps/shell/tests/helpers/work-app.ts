/**
 * The whole work of the projects over a real folder, guide, chat store, tools and shared
 * content. Only the model is played: each of its turns passes the same resolution and the same
 * checks as `runAiTurn`, then `model` answers.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {
  defaultAiSettings,
  type AiSettings,
  type AiStreamRequest,
  type AiSubscriptionStatuses,
} from '@genoffice/ai-provider'
import { aiRunRefusedBy } from '@genoffice/electron-utils/ai-run-guard'
import type { ProjectChatMessage } from '@genoffice/project-store'
import type {
  CannotChange,
  RequestedDocument,
  WaitsForDocument,
  WorkDocument,
  WorkNote,
} from '@genoffice/project-store/work-api'
import { resolveAiRun } from '../../../docs/src/main/ai-run'
import type { AiTurnCaller } from '../../../docs/src/main/ai-turn'
import { atomicWriteFile } from '../../src/main/atomic-write'
import { KbRunScopes } from '../../src/main/knowledge-base'
import { ProjectChatStore } from '../../src/main/projects/chat-store'
import { NewDocumentPlacer } from '../../src/main/projects/new-documents'
import { createContextFiles, createCachedFileLister } from '../../src/main/projects/project-files'
import { ProjectFolderTools } from '../../src/main/projects/project-tools'
import { ProjectWork, type ProjectWorkDeps } from '../../src/main/projects/work'
import type { WorkEvent } from '../../src/main/projects/work/events'
import { createTextWriter } from '../../src/main/projects/work/writers/text'
import { reviserOver } from '../../src/main/projects/bundle/revise/reviser'
import type { RunSheet } from '../../src/main/projects/bundle/revise/sheet-ops'
import type { LandAsk, Landed } from '../../src/main/projects/bundle/revisions'
import type { BundleService } from '../../src/main/projects/bundle/service'
import type { FileVersion } from '../../src/main/projects/bundle/types'
import type { OpenTab } from '../../src/main/projects/work/notices'
import { ServiceWorld } from './bundle-service'
import { fakeMake, texts } from './work-fakes'

export interface Turn {
  request: AiStreamRequest
  caller: AiTurnCaller
  provider: string
  /** The document its prompt asks for; null for another run */
  name: string | null
  signal: AbortSignal
  say(text: string): void
  call(name: string, input: Record<string, unknown>): void
  fail(chunk: { error: string; errorCode?: string; errorResetsAt?: number }): void
  /** Resolves when the turn is cut off */
  hang(): Promise<void>
  /** Results the model was given last; null at the beginning */
  results: string[] | null
}

/** Writes the document in one part, then says a word */
export const writes: (turn: Turn) => void = ({ name, results, say, call }) => {
  if (results) say(`${name} is there`)
  else if (name) call('write_document', { content: `# ${name}`, more: false })
  else say('the closing words')
}

export const TAB = 1
export const settingsFor = (provider: string, more: Partial<AiSettings> = {}): AiSettings => {
  const settings = defaultAiSettings()
  const id = provider as 'anthropic'
  return {
    ...settings,
    subscriptionNoticeSeen: true,
    subscriptionNoticeVersion: 2,
    provider: id,
    providers: { ...settings.providers, [id]: { apiKey: 'k', model: 'model-1' } },
    ...more,
  }
}

export const landed = (path: string, made: number, left = 0): Landed => ({
  ...{ status: 'done', path, made, left, beforeHash: 'a', afterHash: 'b' },
})

const versionOf = (path: string): FileVersion | null => {
  if (!existsSync(path)) return null
  const { mtimeMs, size } = statSync(path)
  return { mtimeMs, size }
}
const isSame = (a: FileVersion | null, b: FileVersion): boolean =>
  a?.mtimeMs === b.mtimeMs && a.size === b.size

export class WorkApp extends ServiceWorld {
  settings: AiSettings = settingsFor('anthropic')
  statuses: AiSubscriptionStatuses = {}
  isAiOn = true
  model: (turn: Turn) => void | Promise<void> = writes
  turns: Turn[] = []
  events: WorkEvent[] = []
  shownChanged: string[] = []
  written: string[] = []
  /** Whether documents are free and take changes is played too, unless a test sets this */
  hasRealDocuments = false
  /** Documents that are not free, by path */
  heldBy = new Map<string, WaitsForDocument>()
  references = new Set<string>()
  mayChange = async (path: string, how: 'edit' | 'copy'): Promise<CannotChange | null> =>
    how === 'edit' && this.references.has(path) ? 'reference' : null
  land = async ({ path }: LandAsk): Promise<Landed> => landed(path, 2)
  setRoles: BundleService['setRoles'] = async (_id, documents) => {
    for (const { path } of documents) this.references.delete(path)
    return { status: 'ok' }
  }
  /** The bundled command that changes workbooks */
  runSheet: RunSheet = async () => ({ problem: 'there is no command' })
  /** What the search index has: every file as it is now, but for these */
  unindexed = new Set<string>()
  extractor = 1
  tabs: OpenTab[] = []
  shownChanges: string[] = []
  driveCopies = new Set<string>()
  driveWindows = new Set<number>()
  answering = false
  active = 0
  declined: string[] = []
  scopes!: KbRunScopes
  chats!: ProjectChatStore
  tools!: ProjectFolderTools
  work!: ProjectWork
  private calls = 0

  /** The app begins anew over what is on disk */
  async launch(extra: Partial<ProjectWorkDeps> = {}): Promise<void> {
    const reviser = reviserOver(this.thread, { runSheet: (...about) => this.runSheet(...about) })
    this.start({
      reviser,
      documentsRead: (id, folder) => void this.work.documentsRead(id, folder),
      aligning: (id, path) => this.work.aligning(id, path),
    })
    this.service.freed.onFreed(() => this.work.documentFreed())
    const files = createCachedFileLister({ ttlMs: 0 })
    const resolveCloudOnly = this.deps.resolveCloudOnly
    // what the guide gets from the app
    Object.assign((this.guide as unknown as { deps: object }).deps, {
      contextFiles: createContextFiles({ resolveCloudOnly, list: files }),
      workNow: (id: string) => this.work.now(id),
    })
    this.scopes = new KbRunScopes()
    this.chats = new ProjectChatStore({ guide: this.guide, trash: async () => {} })
    this.tools = new ProjectFolderTools({
      guide: this.guide,
      scopes: this.scopes,
      store: () => null,
      listFiles: files,
      resolveCloudOnly,
      askDownload: async () => false,
      noteGiven: (owner, paths) => this.work.noteGiven(owner, paths),
    })
    this.work = new ProjectWork({
      userData: this.userData,
      settingsPath: this.settingsPath,
      platform: process.platform,
      writeFile: atomicWriteFile,
      guide: this.guide,
      chats: this.chats,
      tools: this.tools,
      bundles: () => this.bundles(),
      placer: new NewDocumentPlacer({
        guide: this.guide,
        windowProject: async () => null,
        documentOf: () => null,
      }),
      listFiles: files,
      resolveCloudOnly,
      runTurn: (request, caller) => this.turn(request, caller),
      texts,
      ai: () => ({ settings: this.settings, statuses: this.statuses, isOn: this.isAiOn }),
      writers: {
        md: createTextWriter('md'),
        docx: createTextWriter('docx'),
        hwpx: createTextWriter('hwpx'),
        hwp: createTextWriter('hwp'),
      },
      make: fakeMake(),
      reviser,
      sourceReader: {
        extractor: this.extractor,
        refresh: () => undefined,
        indexed: (path, version) => {
          const isRead = !this.unindexed.has(path) && isSame(versionOf(path), version)
          return isRead ? readFileSync(path, 'utf8') : null
        },
        textOf: async (path) => {
          const version = versionOf(path)
          return version && { version, text: readFileSync(path, 'utf8') }
        },
      },
      openTabs: () => this.tabs,
      showChanges: (_id, path) => void this.shownChanges.push(path),
      noticesChanged: () => {},
      memory: () => ({ freeMB: 20_000, totalMB: 32_000 }),
      language: () => this.language,
      isAnswering: () => this.answering,
      chatsChanged: () => {},
      instructionsChanged: () => {},
      changed: (id) => void this.shownChanged.push(id),
      happened: (event) => void this.events.push(event),
      documentWritten: (path) => void this.written.push(path),
      isDriveCopy: (path) => this.driveCopies.has(path),
      windowHoldsDrive: (window) => this.driveWindows.has(window),
      markWindow: (window) => void this.driveWindows.add(window),
      log: (message, error) => void this.logged.push(`${message} ${String(error ?? '')}`),
      ...extra,
    })
    await this.work.load()
  }

  private bundles(): BundleService {
    const { service } = this
    if (this.hasRealDocuments) return service
    const played: Partial<BundleService> = {
      revisions: {
        mayChange: (_root, path, how) => this.mayChange(path, how),
        heldBy: async (_id, path) => this.heldBy.get(path) ?? null,
        land: (ask) => this.land(ask),
      },
      setRoles: (...about) => this.setRoles(...about),
    }
    return Object.assign(Object.create(service), played) as BundleService
  }

  /** Adds the folder and begins */
  static async open(files: Record<string, string> = { 'old.md': 'what was' }): Promise<WorkApp> {
    const app = new WorkApp()
    for (const [path, text] of Object.entries(files)) app.write(path, text)
    await app.add()
    await app.launch()
    return app
  }

  private async turn(request: AiStreamRequest, caller: AiTurnCaller): Promise<void> {
    const { requestId } = request
    const target = resolveAiRun(request.settings, this.statuses, texts)
    if (!target.ok) return caller.send({ requestId, type: 'error', ...target.refusal })
    const { provider, config } = target
    const refused = aiRunRefusedBy({ ...caller.owner, provider, model: config.model })
    if (refused) {
      return caller.send({ requestId, type: 'error', error: refused.text, refusedBy: refused.by })
    }
    const controller = new AbortController()
    const unwatch = caller.watch(controller)
    const last = request.messages.at(-1)
    let isOver = false
    const turn: Turn = {
      ...{ request: structuredClone(request), caller, provider },
      name: /<work-document>\nName: (.*)/.exec(request.system)?.[1] ?? null,
      signal: controller.signal,
      results: last?.role === 'tool' ? last.results.map(({ output }) => output) : null,
      say: (text) => caller.send({ requestId, type: 'delta', text }),
      call: (name, input) =>
        caller.send({
          ...{ requestId, type: 'tool-call' },
          toolCall: { id: `call${++this.calls}`, name, input },
        }),
      fail: (chunk) => {
        isOver = true
        caller.send({ requestId, type: 'error', ...chunk } as never)
      },
      hang: () =>
        controller.signal.aborted
          ? Promise.resolve()
          : new Promise((resolve) =>
              controller.signal.addEventListener('abort', () => resolve(), { once: true }),
            ),
    }
    this.turns.push(turn)
    this.active += 1
    try {
      await this.model(turn)
      if (!isOver) caller.send({ requestId, type: 'done' })
    } finally {
      this.active -= 1
      unwatch()
    }
  }

  // ---- what the person and the AI of the tab do ----

  chatId = ''

  /** The person's message in the project's tab, recorded as the panel records it */
  async say(said = 'please write them'): Promise<{ scope: string; chatId: string; said: string }> {
    this.chatId ||= (await this.chats.newChat(this.id)).chatId
    const ref = { projectId: this.id, chatId: this.chatId }
    const sender = { editor: 'home', docPath: null, key: TAB } as const
    await this.chats.append({ ...ref, role: 'user', text: said }, sender)
    return { scope: await this.tools.openScope(TAB, { projectId: this.id }), ...ref, said }
  }

  async request(
    documents: (string | Partial<RequestedDocument>)[],
    more: { values?: unknown[]; answer?: string; said?: string } = {},
  ) {
    const { said, ...rest } = more
    const run = await this.say(said)
    return this.work.service.request({
      ...{ window: TAB, projectId: this.id, values: [], ...run },
      documents: documents.map((given) => ({
        ...{ name: '', format: 'md', what: 'write it' },
        ...(typeof given === 'string' ? { name: given } : given),
      })),
      ...(rest as object),
    })
  }

  async plan() {
    const plan = this.work.service.open(this.id)?.plan
    if (!plan) throw new Error('there is no plan')
    return plan
  }

  async startPlan(mode: 'turn' | 'together' = 'turn') {
    const { id: planId } = await this.plan()
    return this.work.service.start(this.id, { planId, mode, ask: true })
  }

  // ---- what there is ----

  documents(): WorkDocument[] {
    return this.work.service.open(this.id)?.documents ?? []
  }

  standing(): Record<string, string> {
    return Object.fromEntries(
      this.documents().map(({ name, state }) => [
        name,
        state.kind === 'stopped' ? `stopped: ${state.stop.why}` : state.kind,
      ]),
    )
  }

  /** Waits until it holds; a test that never gets there fails with what there is */
  async until(holds: () => unknown, ms = 15_000): Promise<void> {
    for (const end = Date.now() + ms; !holds();) {
      if (Date.now() > end) {
        throw new Error(
          `never: ${holds}\n${JSON.stringify(this.standing())}\n${this.logged.join('\n')}`,
        )
      }
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  }

  happened = (kind: WorkEvent['kind']) => this.events.filter((event) => event.kind === kind)

  async messages(chatId = this.chatId): Promise<ProjectChatMessage[]> {
    const opened = await this.chats.openChat({ projectId: this.id, chatId })
    return opened.status === 'ok' ? opened.messages : []
  }

  async notes(chatId = this.chatId): Promise<WorkNote[]> {
    return (await this.messages(chatId)).flatMap(({ tools }) =>
      (tools ?? [])
        .filter(({ name }) => name === 'project_work')
        .map(({ output }) => JSON.parse(output!) as WorkNote),
    )
  }

  /** Lines are written after the work itself */
  async untilNotes(count: number): Promise<void> {
    for (let tries = 0; (await this.notes()).length < count; tries += 1) {
      if (tries > 400)
        throw new Error(`never ${count} lines: ${JSON.stringify(await this.notes())}`)
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  }

  /** Every word that went to a model */
  sent(): string {
    return JSON.stringify(this.turns.map(({ request }) => [request.system, request.messages]))
  }

  disk(name: string): string | null {
    const path = join(this.root, name)
    return existsSync(path) ? readFileSync(path, 'utf8') : null
  }

  files(): string[] {
    return readdirSync(this.root).filter((name) => !name.startsWith('.'))
  }

  async end(): Promise<void> {
    await this.work.close()
    // lines that are still being written
    await new Promise((resolve) => setTimeout(resolve, 30))
    this.dispose()
  }
}
