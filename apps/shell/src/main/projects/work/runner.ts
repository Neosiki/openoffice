import {
  ASK_QUESTIONS_TOOL,
  type AgentSkill,
  type AgentToolCall,
  type ToolExecution,
} from '@genoffice/agent-core'
import type { WorkFormat } from '@genoffice/project-store/work-api'
import { createWorkQuestions } from './ask'
import { NOT_MADE_YET, openingMessage, workPrompt, type SiblingDocument } from './brief'
import { readingTools, type OpenedReading, type OpenReading } from './reading'
import { failedStop } from './stops'
import type {
  CreateWriter,
  DocumentJob,
  DocumentWriter,
  MakeDeps,
  RunDocument,
  RunOutcome,
  RunReport,
} from './types'
import { openWorkLoop, stopped, type WorkAiDeps, type WorkLoop } from './work-loop'
import { BuildFailed } from './writers/build-failed'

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

interface Writing {
  readonly writer: DocumentWriter
  execute(call: AgentToolCall, signal?: AbortSignal): Promise<ToolExecution>
  /** It wrote something in this run */
  begun(): boolean
  /** Resolves once no file is being made any more */
  idle(): Promise<unknown>
}

/** The writer of the document, its draft kept after every part and before every build */
function openWriting(
  job: DocumentJob,
  { make, writers }: RunnerDeps,
  report: RunReport,
  loop: WorkLoop,
): Writing {
  const running = new Set<Promise<unknown>>()
  let begun = false
  // a draft that cannot be kept costs the next run some work, not this one its document
  const keep = () => report.draft(writer.draft()).catch(() => undefined)
  const writer = writers[job.format](
    {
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
    },
    job.draft,
  )
  const write = async (call: AgentToolCall, signal?: AbortSignal): Promise<ToolExecution> => {
    begun = true
    report.step('writing')
    try {
      const execution = await writer.execute(call, signal)
      if (!execution.isError && !writer.made) await keep()
      return execution
    } catch (error) {
      if (error instanceof BuildFailed) loop.end(stopped(failedStop('build', error.message)))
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
    executeTool(call, signal) {
      if (questions && call.name === ASK_QUESTIONS_TOOL) return questions.executeTool(call, signal)
      if (writer.tools.some((tool) => tool.name === call.name)) return writing.execute(call, signal)
      return (
        reading.execute(call, signal) ?? {
          output: `Unknown tool: ${call.name}`,
          isError: true,
          summary: call.name,
        }
      )
    },
  }
  const say = loop.begin(skill)
  report.step('thinking')
  let said = await say(openingMessage(job.said))
  if (said !== null && !writer.made) said = await say(NOT_MADE_YET)
  if (said !== null && !writer.made) loop.end(stopped(failedStop('no-document')))
  return said?.trim() ?? ''
}

/** Writes one document from its first model turn to the bytes of its file */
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
        writing = openWriting(job, deps, report, loop)
        said = await write(job, deps, report, loop, opened, writing)
      }
    } catch (error) {
      loop.end(stopped(failedStop('model', error instanceof Error ? error.message : String(error))))
    }
    await writing?.idle()
    await loop.close()
    try {
      await opened?.close()
    } catch {
      // the scope belongs to the run; nothing of the document depends on it
    }
    const made = writing?.writer.made
    // a file that is there stays, whatever cut the last words short; only the person takes it back
    if (made && !signal.aborted) return { kind: 'made', file: made, said }
    return loop.ended() ?? stopped(failedStop('no-document'))
  }
}
