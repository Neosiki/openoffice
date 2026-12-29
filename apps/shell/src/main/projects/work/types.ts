import type {
  AgentSkill,
  AgentToolCall,
  AgentToolDef,
  QuestionCardAnswer,
  QuestionSurfaceView,
  ToolExecution,
} from '@genoffice/agent-core'
import type { AiStreamRequest } from '@genoffice/ai-provider'
import type { ProjectId } from '@genoffice/project-store'
import type { WorkAi, WorkFormat, WorkState, WorkStop } from '@genoffice/project-store/work-api'
import type { AiTurnCaller } from '../../../../../docs/src/main/ai-turn'
import type { CliRunner } from '../../mcp/cli-runner'

/**
 * What the parts of the work share. Nothing in this folder imports Electron: windows,
 * notifications, sleep and the model come in as functions.
 */

/** `runAiTurn`: the one gate every model call passes */
export type RunTurn = (request: AiStreamRequest, caller: AiTurnCaller) => Promise<void>

/** A finished file, not on disk yet */
export interface MadeFile {
  bytes: Uint8Array
  /** `hwpx` for an asked `hwp` that could not be made */
  format: WorkFormat
}

/** Collects the content of one document from the model's calls and makes its file */
export interface DocumentWriter {
  /** What the model is told about writing this format */
  readonly prompt: string
  readonly tools: readonly AgentToolDef[]
  execute(call: AgentToolCall, signal?: AbortSignal): Promise<ToolExecution>
  /** Set once the last part came and the file was made */
  readonly made: MadeFile | null
  /** What is written so far, as JSON: a later run goes on from it */
  draft(): unknown
}

/** Making files, off the main thread. An abort ends a converter at once, and its call rejects */
export interface MakeDeps {
  cli: CliRunner
  docxFromMarkdown(markdown: string, signal: AbortSignal): Promise<Uint8Array>
  /** Rejects when the engine refuses the document in this format */
  hangulFromDocx(docx: Uint8Array, format: 'hwp' | 'hwpx', signal: AbortSignal): Promise<Uint8Array>
  /** A new empty folder for `make`, removed after it */
  withTempDir<T>(make: (dir: string) => Promise<T>): Promise<T>
  /** One conversion at a time in the whole app */
  alone<T>(make: () => Promise<T>): Promise<T>
}

/** `draft` is what an earlier writer of the same format gave; anything else is ignored */
export type CreateWriter = (deps: MakeDeps, draft?: unknown) => DocumentWriter

/** The project's part of a run without a window: its prompt section and its reading tools */
export type ProjectReading = Pick<AgentSkill, 'systemPrompt' | 'tools' | 'executeTool'>

// ────────────────────────────────────────────────────────────
// One document: the queue starts it, the runner writes it
// ────────────────────────────────────────────────────────────

export interface AnsweredQuestion {
  view: QuestionSurfaceView
  answer: QuestionCardAnswer
}

/** Everything a run needs to begin, or to go on after it was stopped */
export interface DocumentJob {
  id: string
  projectId: ProjectId
  /** With its extension */
  name: string
  format: WorkFormat
  /** What the AI that split the work asks for: material, never the person's words */
  what: string
  /** The person's own message */
  said: string
  /** Folder-relative */
  from: readonly string[]
  /** Values of this work the AI may know, one line each */
  values: readonly string[]
  /** null: the AI chosen in the app's settings */
  ai: WorkAi | null
  answered: readonly AnsweredQuestion[]
  draft?: unknown
}

/** What a run tells while it goes on. Each is kept on disk before the call returns */
export interface RunReport {
  step(step: Extract<WorkState, { kind: 'writing' }>['step'], file?: string): void
  /** Folder-relative path of a file it read */
  read(path: string): Promise<void>
  draft(draft: unknown): Promise<void>
  /**
   * The document gives up its place while it waits; the answer comes once there is a
   * place again. Rejects when the run is stopped meanwhile
   */
  ask(view: QuestionSurfaceView): Promise<QuestionCardAnswer>
}

export type RunOutcome =
  /** `said`: the AI's short last words, for the conversation of the document */
  | { kind: 'made'; file: MadeFile; said: string }
  | { kind: 'stopped'; stop: WorkStop }
  /** The program was let go while the question is still open; the answer begins a new run */
  | { kind: 'parked' }

/** Never rejects. An abort ends every program it started before it resolves */
export type RunDocument = (
  job: DocumentJob,
  report: RunReport,
  signal: AbortSignal,
) => Promise<RunOutcome>
