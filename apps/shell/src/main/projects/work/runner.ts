import {
  ASK_QUESTIONS_TOOL,
  type AgentSkill,
  type AgentToolCall,
  type ToolExecution,
} from '@genoffice/agent-core'
import type { WorkFormat, WorkStop } from '@genoffice/project-store/work-api'
import { createWorkQuestions } from './ask'
import { NOT_MADE_YET, openingMessage, workPrompt, type SiblingDocument } from './brief'
import { hasBase, NOT_CHANGED_YET } from './brief-change'
import { readingTools, type OpenedReading, type OpenReading } from './reading'
import { failedStop } from './stops'
import type { Reviser } from '../bundle/revise/reviser'
import type {
  BaseOf,
  CreateWriter,
  DocumentJob,
  DocumentWriter,
  MadeFile,
  MakeDeps,
  RunDocument,
  RunOutcome,
  RunReport,
  StillMay,
} from './types'
import { openWorkLoop, stopped, type WorkAiDeps, type WorkLoop } from './work-loop'
import { BuildFailed } from './writers/build-failed'
import { openEditor, READ_DOCUMENT_TOOL, stopOf, Unchangeable } from './writers/edit'

/** Model turns for one document (tunable) */
export const MAX_MODEL_TURNS = 60
/** Model turns left for the last words once the file is made (tunable) */
const TURNS_AFTER_MADE = 2
/**
 * An agent program writes the whole document in one turn of at most 60 minutes
 * (ai-provider's PANEL_TURN_TIMEOUT_MS). A question still open this long after the turn
 * began outlives the program (tunable)
 */
export const PARK_AFTER_MS = 55 * 60_000

export interface RunnerDeps extends WorkAiDeps {
  openReading: OpenReading
  /** The other documents of the same message, as they stand now */
  siblings(job: DocumentJob): readonly SiblingDocument[]
  writers: Record<WorkFormat, CreateWriter>
  make: MakeDeps
  baseOf: BaseOf
  stillMay: StillMay
  reviser: Reviser
}

/** `ask` as the question tool wants it: the run ends when its program cannot wait any longer */
function askOrPark(loop: WorkLoop, report: RunReport): Parameters<typeof createWorkQuestions>[0] {
  return async (view, signal) => {
    // first of all the question is kept: a parked run is gone, its question is not
    const answer = report.ask(view)
    const since = loop.agentTurnSince()
    if (since === null) return answer
    const timer = setTimeout(
      () => loop.end({ kind: 'parked' }),
      Math.max(0, since + PARK_AFTER_MS - Date.now()),
    )
    signal?.addEventListener('abort', () => clearTimeout(timer), { once: true })
    try {
      return await answer
    } finally {
      clearTimeout(timer)
    }
  }
}

type AnyWriter = DocumentWriter<MadeFile | 'changes'>

interface Writing {
  readonly writer: AnyWriter
  execute(call: AgentToolCall, signal?: AbortSignal): Promise<ToolExecution>
  /** It wrote something in this run */
  begun(): boolean
  /** Resolves once no file is being made any more */
  idle(): Promise<unknown>
  /** The draft on record is the whole one: the changes of a document are taken from it */
  isKept(): boolean
  /**
   * Settled before anything a tool found goes to the model. Ends the run and rejects when the
   * document it changes or copies may not be read any more
   */
  look(): Promise<void>
  /** Why it ended there: nothing that was made counts then */
  refused(): WorkStop | null
}

/** The writer of a new document, or the one that changes what is there. Rejects with `Unchangeable` */
async function writerOf(
  job: DocumentJob,
  { baseOf, reviser, writers }: RunnerDeps,
  make: MakeDeps,
  report: RunReport,
  signal: AbortSignal,
): Promise<AnyWriter> {
  if (!hasBase(job)) return writers[job.format](make, job.draft)
  const bytes = await baseOf(job)
  if ('cannot' in bytes) throw new Unchangeable(stopOf(bytes.cannot))
  // a copy is written from the document as from any other file
  if (job.how === 'copy' && job.base !== undefined) await report.read(job.base)
  return openEditor(job, bytes, reviser, signal)
}

/** The writer of the document, its draft kept after every part and before every build */
async function openWriting(
  job: DocumentJob,
  deps: RunnerDeps,
  report: RunReport,
  loop: WorkLoop,
  signal: AbortSignal,
): Promise<Writing> {
  const { make } = deps
  const running = new Set<Promise<unknown>>()
  let begun = false
  let hasDraft = job.draft !== undefined
  let isKept = true
  let refused: WorkStop | null = null
  // a draft that cannot be kept costs the next run some work, not this one its new document
  const keep = async () => {
    hasDraft = true
    isKept = await report.draft(writer.draft()).then(
      () => true,
      () => false,
    )
  }
  const making: MakeDeps = {
    cli: make.cli,
    docxFromMarkdown: (...args) => make.docxFromMarkdown(...args),
    hangulFromDocx: (...args) => make.hangulFromDocx(...args),
    withTempDir: (use) => make.withTempDir(use),
    alone: async (build) => {
      await keep()
      return make.alone(() => {
        report.step('building')
        return build()
      })
    },
  }
  const writer = await writerOf(job, deps, making, report, signal)
  /** No draft at all says of a document that nothing has to change */
  const isToKeep = () =>
    hasBase(job)
      ? hasDraft || (writer.draft() as { changes: readonly unknown[] }).changes.length > 0
      : !writer.made
  const write = async (call: AgentToolCall, signal?: AbortSignal): Promise<ToolExecution> => {
    if (call.name === READ_DOCUMENT_TOOL) {
      report.step('reading', job.base)
      return writer.execute(call, signal)
    }
    begun = true
    report.step('writing')
    try {
      const execution = await writer.execute(call, signal)
      if (!execution.isError && isToKeep()) await keep()
      return execution
    } catch (error) {
      if (error instanceof BuildFailed) loop.end(stopped(failedStop('build', error.message)))
      if (error instanceof Unchangeable) loop.end(stopped(error.stop))
      throw error
    }
  }
  return {
    writer,
    begun: () => begun,
    execute(call, signal) {
      const work = write(call, signal)
      const tracked = work.catch(() => undefined).finally(() => running.delete(tracked))
      running.add(tracked)
      return work
    },
    idle: () => Promise.all(running),
    isKept: () => isKept,
    async look() {
      const why = hasBase(job) ? await deps.stillMay(job) : null
      if (!why) return
      refused ??= stopOf(why)
      loop.end(stopped(refused))
      throw new Unchangeable(refused)
    },
    refused: () => refused,
  }
}

async function write(
  job: DocumentJob,
  deps: RunnerDeps,
  report: RunReport,
  loop: WorkLoop,
  opened: OpenedReading,
  writing: Writing,
): Promise<string> {
  const { writer } = writing
  const reading = readingTools(opened.reading, {
    begins: (file) => report.step('reading', file),
    read: (path) => report.read(path),
  })
  // once per document: the answers of an earlier run are all there will be
  const questions = job.answered.length > 0 ? null : createWorkQuestions(askOrPark(loop, report))
  const answer = (call: AgentToolCall, signal?: AbortSignal) => {
    if (questions && call.name === ASK_QUESTIONS_TOOL) return questions.executeTool(call, signal)
    if (writer.tools.some((tool) => tool.name === call.name)) return writing.execute(call, signal)
    return (
      reading.execute(call, signal) ?? {
        output: `Unknown tool: ${call.name}`,
        isError: true,
        summary: call.name,
      }
    )
  }
  const skill: AgentSkill = {
    id: 'work-document',
    systemPrompt: workPrompt(job, {
      writer: writer.prompt,
      questions: questions?.systemPrompt ?? '',
      siblings: deps.siblings(job),
      ...(job.draft === undefined ? {} : { draft: writer.draft() }),
      project: reading.prompt,
    }),
    tools: [...reading.tools, ...(questions?.tools ?? []), ...writer.tools],
    prepareToolInput: (call) => questions?.prepareToolInput?.(call),
    // of every tool: each answer sends the model the whole conversation again
    async executeTool(call, signal) {
      const execution = await answer(call, signal)
      await writing.look()
      return execution
    },
  }
  const say = loop.begin(skill)
  report.step('thinking')
  let said = await say(openingMessage(job))
  if (said !== null && !writer.made) {
    said = await say(hasBase(job) ? NOT_CHANGED_YET : NOT_MADE_YET)
  }
  if (said !== null && !writer.made) loop.end(stopped(failedStop('no-document')))
  return said?.trim() ?? ''
}

/** Writes one document from its first model turn to the bytes of its file, or to all its changes */
export function createRunner(deps: RunnerDeps): RunDocument {
  return async (job, report, signal): Promise<RunOutcome> => {
    let said = ''
    let writing: Writing | null = null
    let opened: OpenedReading | null = null
    let turnsAtMade: number | null = null
    const loop = openWorkLoop(deps, {
      taskId: job.id,
      ai: job.ai,
      signal,
      mayGoOn(n) {
        if (writing?.writer.made) turnsAtMade ??= n - 1
        return n <= Math.min(MAX_MODEL_TURNS, (turnsAtMade ?? Infinity) + TURNS_AFTER_MADE)
      },
      onTurnEnd: () => report.step(writing?.begun() ? 'writing' : 'thinking'),
    })
    try {
      opened = await deps.openReading({ taskId: job.id, projectId: job.projectId })
      if (!opened) loop.end(stopped({ why: 'folder' }))
      else if (!loop.ended()) {
        writing = await openWriting(job, deps, report, loop, signal)
        if (!loop.ended()) said = await write(job, deps, report, loop, opened, writing)
      }
    } catch (error) {
      loop.end(
        stopped(
          error instanceof Unchangeable
            ? error.stop
            : failedStop('model', error instanceof Error ? error.message : String(error)),
        ),
      )
    }
    await writing?.idle()
    await loop.close()
    try {
      await opened?.close()
    } catch {
      // the scope belongs to the run; nothing of the document depends on it
    }
    const refused = writing?.refused()
    if (refused) return stopped(refused)
    const made = writing?.writer.made
    if (made && made !== 'changes' && hasBase(job) && !signal.aborted) {
      const why = await deps.stillMay(job)
      // a copy that is made needs its pattern no longer
      if (why && why !== 'gone') return stopped(stopOf(why))
    }
    // a file that is there stays, whatever cut the last words short; only the person takes it back
    if (made && !signal.aborted) {
      if (made !== 'changes') return { kind: 'made', file: made, said }
      // without all of them on record the document would be left half changed
      return writing!.isKept()
        ? { kind: 'changed', said }
        : stopped(failedStop('build', 'the changes could not be kept'))
    }
    return loop.ended() ?? stopped(failedStop('no-document'))
  }
}
