import { basename } from 'node:path'
import {
  runToolTask,
  type AgentToolCall,
  type AgentTransport,
  type ToolExecution,
} from '@genoffice/agent-core'
import { registerAiJob } from '@genoffice/electron-utils/ai-activity'
import { withoutUnsavedFiles } from '@genoffice/electron-utils/unsaved-files'
import { ATTACHABLE_EXTS } from '@genoffice/file-parse'
import type { ProjectId, ProjectReadResult } from '@genoffice/project-store'
import {
  WORK_LIMITS,
  type DraftFile,
  type RulesDraft,
  type WorkStart,
  type WorkStop,
} from '@genoffice/project-store/work-api'
import { hasAddress } from '../../../shared/rule-address'
import { documentExtension } from '../../app-routing'
import { kbReadMaxBytes } from '../../knowledge-base'
import { cutAt } from '../context'
import {
  PROJECT_CONTEXT_FILES_LIMIT,
  withCloudFlags,
  type CloudOnlyResolver,
  type VisibleFile,
  type VisibleFileLister,
} from '../project-files'
import type { ProjectGuide } from '../project-guide'
import {
  instructionFor,
  PROPOSE_RULES,
  systemFor,
  toolFor,
  type DraftMaterial,
  type ReadDocument,
} from './draft-prompt'
import { cleanRule } from './rule-text'

/** The beginning of a document shows how it is written (tunable) */
export const DRAFT_READ_CHARS = 8_000
/** Files offered for a draft, newest first (tunable) */
export const DRAFT_OFFERED = 30

export interface DraftRun {
  taskId: string
  projectId: ProjectId
}

/** The turns of one run; `createWorkTransport` makes it */
export interface DraftTransport extends AgentTransport {
  /** Why the last turn failed; null when it did not */
  failure(): WorkStop | null
  /** Resolves once every turn it started is over, its program included */
  idle(): Promise<void>
}

export interface DraftDeps {
  guide: Pick<ProjectGuide, 'aiVisibility' | 'rulesRefusal'>
  listFiles: VisibleFileLister
  resolveCloudOnly: CloudOnlyResolver
  /** `project_read` of a folder-relative path from its beginning, with all its checks */
  read(projectId: ProjectId, relPath: string): Promise<ProjectReadResult>
  /** A file's text is about to go to the model. When this fails, it does not go */
  noteRead(run: DraftRun, relPath: string): void | Promise<void>
  /** Its turns must belong to `{ taskId }` */
  transport(run: DraftRun): DraftTransport
  newId(): string
  changed(projectId: ProjectId): void
}

type ReadyDraft = Extract<RulesDraft, { state: 'ready' }>

interface Held {
  draft: RulesDraft
  stop(): Promise<void>
}

const failed = (reason: 'no-document' | 'model', detail?: string): RulesDraft => ({
  state: 'stopped',
  stop: { why: 'failed', reason, ...(detail && { detail: detail.slice(0, 300) }) },
})

const refused = (output: string): ToolExecution => ({
  output,
  isError: true,
  summary: PROPOSE_RULES,
})

const objectOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {}

/** The sentences of one call, or what the model has to do better */
function readRules(
  input: Record<string, unknown>,
  material: DraftMaterial,
): ReadyDraft['rules'] | string {
  const given = input.rules
  if (!Array.isArray(given)) return 'rules must be a list.'
  if (given.length > WORK_LIMITS.rules) return `Give at most ${WORK_LIMITS.rules} sentences.`
  const read = new Set('about' in material ? [] : material.documents.map(({ path }) => path))
  const rules: ReadyDraft['rules'] = []
  for (const [index, item] of given.entries()) {
    const { text, from } = objectOf(item)
    const rule = typeof text === 'string' ? cleanRule(text) : null
    if (!rule) {
      return `Sentence ${index + 1} must be one line of 1 to ${WORK_LIMITS.ruleChars} characters.`
    }
    const named = Array.isArray(from) ? from : []
    const known = [...new Set(named)].filter((path) => read.has(path as string)) as string[]
    if (read.size > 0 && known.length === 0) {
      return `"from" of sentence ${index + 1} must name documents you were given, by their path.`
    }
    if (rules.some((other) => other.text === rule)) continue
    rules.push({ text: rule, from: known, hasAddress: hasAddress(rule) })
  }
  return rules
}

/** One draft of the instructions for each project, kept until the person takes or drops it */
export class RulesDrafts {
  private readonly held = new Map<ProjectId, Held>()

  constructor(private readonly deps: DraftDeps) {}

  async files(projectId: ProjectId): Promise<DraftFile[]> {
    if (await this.deps.guide.rulesRefusal(projectId)) return []
    const files = await this.readable(projectId, () => true)
    return files.slice(0, DRAFT_OFFERED).map(({ relPath, ext, mtimeMs }, index) => ({
      path: relPath,
      name: basename(relPath),
      ext,
      editedAt: new Date(mtimeMs).toISOString(),
      picked: index < WORK_LIMITS.draftPicked,
    }))
  }

  /** Starts one run; one that is going on stays the only one */
  async start(
    projectId: ProjectId,
    from: { paths: readonly string[] } | { about: string },
  ): Promise<WorkStart> {
    const refusal = await this.deps.guide.rulesRefusal(projectId)
    if (refusal) return { status: refusal === 'missing' ? 'missing' : 'unwritable' }
    let begin: () => void
    if ('about' in from) {
      const about = cutAt(from.about.trim(), WORK_LIMITS.whatChars)
      if (!about) return { status: 'gone' }
      begin = () => this.begin(projectId, 0, () => Promise.resolve({ about }))
    } else {
      const wanted = new Set(from.paths.slice(0, WORK_LIMITS.draftFiles))
      const files = await this.readable(projectId, ({ relPath }) => wanted.has(relPath))
      if (files.length === 0) return { status: 'gone' }
      begin = () => this.begin(projectId, files.length, (...run) => this.read(files, ...run))
    }
    if (this.of(projectId).state !== 'running') begin()
    return { status: 'ok' }
  }

  of(projectId: ProjectId): RulesDraft {
    return this.held.get(projectId)?.draft ?? { state: 'none' }
  }

  /** Resolves once nothing of a running one is left */
  async drop(projectId: ProjectId): Promise<void> {
    const held = this.held.get(projectId)
    if (!held) return
    this.held.delete(projectId)
    this.deps.changed(projectId)
    await held.stop()
  }

  /** The app ends */
  async close(): Promise<void> {
    await Promise.all([...this.held.keys()].map((projectId) => this.drop(projectId)))
  }

  /** Files on this PC, saved, whose text can be read, newest first */
  private async readable(
    projectId: ProjectId,
    fits: (file: VisibleFile) => boolean,
  ): Promise<VisibleFile[]> {
    const visibility = await this.deps.guide.aiVisibility(projectId)
    if (!visibility) return []
    const files = (await this.deps.listFiles(visibility)).filter(
      (file) =>
        fits(file) &&
        ATTACHABLE_EXTS.has(documentExtension(file.path)) &&
        file.sizeBytes <= kbReadMaxBytes(file.path),
    )
    const saved = await withoutUnsavedFiles(files, ({ path }) => path)
    const newest = saved.slice(0, PROJECT_CONTEXT_FILES_LIMIT)
    return (await withCloudFlags(newest, this.deps.resolveCloudOnly)).filter(
      ({ cloudOnly }) => !cloudOnly,
    )
  }

  private async read(
    files: readonly VisibleFile[],
    run: DraftRun,
    signal: AbortSignal,
  ): Promise<DraftMaterial | null> {
    const documents: ReadDocument[] = []
    for (const { relPath } of files) {
      const page = await this.deps.read(run.projectId, relPath)
      if (signal.aborted) return null
      if (page.status !== 'ok' || page.text.trim() === '') continue
      try {
        await this.deps.noteRead(run, relPath)
      } catch {
        // what a run has read decides which connections may get it (decision 0085)
        continue
      }
      documents.push({ path: relPath, text: cutAt(page.text, DRAFT_READ_CHARS) })
    }
    return documents.length > 0 ? { documents } : null
  }

  private begin(
    projectId: ProjectId,
    files: number,
    materialFor: (run: DraftRun, signal: AbortSignal) => Promise<DraftMaterial | null>,
  ): void {
    const run: DraftRun = { taskId: this.deps.newId(), projectId }
    const controller = new AbortController()
    const held: Held = {
      draft: { state: 'running', files },
      stop: () => {
        controller.abort()
        return ended
      },
    }
    this.held.set(projectId, held)
    // the run and not its turns: a turn that is cut off looks like an answer without words
    const unregister = registerAiJob({
      kind: 'document-job',
      group: `task:${run.taskId}`,
      stop: held.stop,
    })
    // a file that takes long to read holds nothing up: no program runs yet
    const cutOff = new Promise<null>((resolve) =>
      controller.signal.addEventListener('abort', () => resolve(null), { once: true }),
    )
    const ended = Promise.race([materialFor(run, controller.signal), cutOff])
      .then((material) =>
        material || controller.signal.aborted
          ? this.write(run, material, controller)
          : failed('no-document'),
      )
      .catch((error: unknown) =>
        failed('model', error instanceof Error ? error.message : String(error)),
      )
      .then((draft) => {
        unregister()
        // dropped, or another one began since
        if (this.held.get(projectId) !== held) return
        held.draft = draft
        this.deps.changed(projectId)
      })
    this.deps.changed(projectId)
  }

  private async write(
    run: DraftRun,
    material: DraftMaterial | null,
    controller: AbortController,
  ): Promise<RulesDraft> {
    // a draft the person drops is held no more: what is stopped and still held, AI off stopped
    const stopped: RulesDraft = { state: 'stopped', stop: { why: 'ai-off' } }
    if (!material || controller.signal.aborted) return stopped
    const handed: { rules: ReadyDraft['rules'] | null } = { rules: null }
    const execute = (call: AgentToolCall): ToolExecution => {
      if (call.name !== PROPOSE_RULES) return refused(`Unknown tool: ${call.name}`)
      const read = readRules(call.input, material)
      if (typeof read === 'string') return refused(`Nothing was handed over. ${read}`)
      handed.rules = read
      // everything asked for is here: another turn would only use up the person's allowance
      controller.abort()
      return { output: 'Handed over.', summary: PROPOSE_RULES }
    }
    const transport = this.deps.transport(run)
    const outcome = await runToolTask({
      transport,
      system: systemFor(material),
      instruction: instructionFor(material),
      tools: [toolFor(material)],
      execute,
      signal: controller.signal,
    })
    await transport.idle()
    if (handed.rules) {
      const files = 'about' in material ? 0 : material.documents.length
      return { state: 'ready', files, rules: handed.rules }
    }
    if (outcome.status === 'stopped') return stopped
    const stop = transport.failure()
    if (stop) return { state: 'stopped', stop }
    return failed('model', outcome.status === 'failed' ? outcome.error : 'no sentences came')
  }
}
