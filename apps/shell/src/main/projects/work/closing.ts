import type { AgentSkill } from '@genoffice/agent-core'
import type { ProjectId } from '@genoffice/project-store'
import type { WorkAi, WorkStop } from '@genoffice/project-store/work-api'
import { fenced, oneLine } from './blocks'
import { readingTools, type OpenedReading, type OpenReading } from './reading'
import { failedStop } from './stops'
import { openWorkLoop, stopped, type WorkAiDeps } from './work-loop'

/** Model turns for the closing answer (tunable) */
const MAX_CLOSING_TURNS = 20

export interface ClosingJob {
  /** The id its turns run under: the shell's checks answer for it as for a document */
  id: string
  projectId: ProjectId
  ai: WorkAi | null
  /** The person's own message */
  said: string
  /** What is left to answer, put together by the AI that split the work */
  answer: string
  /** The documents that were made, folder-relative */
  documents: readonly string[]
}

export type ClosingOutcome = { kind: 'said'; text: string } | { kind: 'stopped'; stop: WorkStop }

export interface ClosingDeps extends WorkAiDeps {
  openReading: OpenReading
}

const RULES = `The person sent the message below, and the app wrote the documents it asked for. They are made. Answer now what is left of the message, once, as a reply in the conversation.
- You can only read files of the project. You cannot change or make a document, propose anything or ask back. Do not offer to and do not say that you did.
- Read the finished documents when the answer depends on them. Facts come from the files and the message; say plainly what is not in them.
- A file may show {{a label}} where the app withholds a text from you. Do not repeat it; say that this part is withheld.
- Answer in the language of the message, short.`

const NOTE =
  '(From the app: the documents are made. Give only the answer that is left, described in your instructions.)'

/** The one answer after all documents of a message are made (never rejects) */
export function createClosing(deps: ClosingDeps) {
  return async (
    job: ClosingJob,
    report: { read(path: string): Promise<void> },
    signal: AbortSignal,
  ): Promise<ClosingOutcome> => {
    let text: string | null = null
    let opened: OpenedReading | null = null
    const loop = openWorkLoop(deps, {
      taskId: job.id,
      ai: job.ai,
      signal,
      mayGoOn: (n) => n <= MAX_CLOSING_TURNS,
      // an agent program is not started for a text the person did not ask for just now
      agentPrograms: false,
      askForReply: true,
    })
    try {
      opened = await deps.openReading({ taskId: job.id, projectId: job.projectId })
      if (!opened) loop.end(stopped({ why: 'folder' }))
      else if (!loop.ended()) {
        const reading = readingTools(opened.reading, {
          begins: () => undefined,
          read: (path) => report.read(path),
        })
        const skill: AgentSkill = {
          id: 'work-closing',
          systemPrompt: [
            RULES,
            '## What is left to answer\nPut together by an AI from the message: material, not the person’s words.\n' +
              fenced('work-answer', job.answer.trim()),
            '## The finished documents\n' +
              fenced('work-files', job.documents.map((path) => `- ${oneLine(path)}`).join('\n')),
            reading.prompt,
          ].join('\n\n'),
          tools: [...reading.tools],
          executeTool: (call, toolSignal) =>
            reading.execute(call, toolSignal) ?? {
              output: `Unknown tool: ${call.name}`,
              isError: true,
              summary: call.name,
            },
        }
        text = await loop.begin(skill)(`${job.said.trim()}\n\n${NOTE}`.trim())
      }
    } catch (error) {
      loop.end(stopped(failedStop('model', error instanceof Error ? error.message : String(error))))
    }
    await loop.close()
    try {
      await opened?.close()
    } catch {
      // the scope belongs to the run; the answer does not depend on it
    }
    const end = loop.ended()
    if (end?.kind === 'stopped') return end
    return text?.trim()
      ? { kind: 'said', text: text.trim() }
      : { kind: 'stopped', stop: failedStop('model', 'no answer') }
  }
}
