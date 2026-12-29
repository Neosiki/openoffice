import type { AgentToolCall, AgentToolDef, ToolExecution } from '@genoffice/agent-core'
import { PROJECT_TOOL_NAMES, type ProjectId } from '@genoffice/project-store'
import type { ProjectReading } from './types'

/** The project as one run may read it: its scope is open until `close` */
export interface OpenedReading {
  reading: ProjectReading
  close(): void | Promise<void>
}

/** null: the project's folder is not there any more */
export type OpenReading = (run: {
  taskId: string
  projectId: ProjectId
}) => Promise<OpenedReading | null>

/** Whatever else the project's part offers in a panel, a run without a window only reads */
const READING_TOOLS: readonly string[] = [
  PROJECT_TOOL_NAMES.listFiles,
  PROJECT_TOOL_NAMES.search,
  PROJECT_TOOL_NAMES.read,
]

export interface ReadingTools {
  /** As it was when the run began: a prompt that changes between turns begins every program anew */
  readonly prompt: string
  readonly tools: readonly AgentToolDef[]
  /** undefined: not one of these tools */
  execute(call: AgentToolCall, signal?: AbortSignal): Promise<ToolExecution> | undefined
}

export interface ReadingWatch {
  /** A reading tool begins; `file` for the one it reads */
  begins(file?: string): void
  /** It read this file. The model gets the text only after this is settled */
  read(path: string): Promise<void>
}

const relativePath = (path: unknown): string =>
  typeof path === 'string'
    ? path
        .trim()
        .replace(/\\/g, '/')
        .replace(/^(?:\.?\/)+/, '')
    : ''

/** The reading tools of a project, and nothing else of it */
export function readingTools(reading: ProjectReading, watch: ReadingWatch): ReadingTools {
  const tools = reading.tools.filter((tool) => READING_TOOLS.includes(tool.name))
  const run = async (call: AgentToolCall, signal?: AbortSignal): Promise<ToolExecution> => {
    const path = call.name === PROJECT_TOOL_NAMES.read ? relativePath(call.input.path) : ''
    watch.begins(path || undefined)
    const execution = await reading.executeTool(call, signal)
    if (!path || execution.isError) return execution
    try {
      await watch.read(path)
    } catch {
      // what a run has read decides which connections may get it (decision 0085)
      return {
        output: `${path} was read, but the app could not record that, so its text is withheld. Go on without it.`,
        isError: true,
        summary: call.name,
      }
    }
    return execution
  }
  return {
    prompt: reading.systemPrompt,
    tools,
    execute: (call, signal) =>
      tools.some((tool) => tool.name === call.name) ? run(call, signal) : undefined,
  }
}
