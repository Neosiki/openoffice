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
import type {
  CannotChange,
  ChangedCount,
  WaitsForDocument,
  WorkAi,
  WorkFormat,
  WorkHow,
  WorkState,
  WorkStop,
} from '@genoffice/project-store/work-api'
import type { AiTurnCaller } from '../../../../../docs/src/main/ai-turn'
import type { CliRunner } from '../../mcp/cli-runner'
import type { FileVersion } from '../bundle/types'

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
export interface DocumentWriter<Made = MadeFile> {
  /** What the model is told about writing this format */
  readonly prompt: string
  readonly tools: readonly AgentToolDef[]
  execute(call: AgentToolCall, signal?: AbortSignal): Promise<ToolExecution>
  /** Set once the last part came and the file was made */
  readonly made: Made | null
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

/** A file a document was written from, which reads differently since */
export interface SourceChange {
  /** Folder-relative */
  path: string
  /** Lines that went, each behind `-`, and lines that came, behind `+`; kept short by who makes it */
  difference: string
  /** Which version of the file it leads to, and the hash of its text; absent: nobody could say */
  now?: { version: FileVersion; hash: string }
}

export interface AnsweredQuestion {
  view: QuestionSurfaceView
  answer: QuestionCardAnswer
}

/** Everything a run needs to begin, or to go on after it was stopped */
export interface DocumentJob {
  id: string
  projectId: ProjectId
  /** Absent: `new` */
  how?: WorkHow
  /** The document to change or to copy, folder-relative; absent for `new` */
  base?: string
  /** What will be different, in one line; absent for `new` */
  summary?: string
  /** Of an `edit` that only brings in what became different in these */
  sourceChanges?: readonly SourceChange[]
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
  /**
   * Of an `edit` only: its changes are the draft it reported last, `{ changes: Change[] }`. No
   * draft, or one without a change, means that nothing has to change. They are put into the
   * document by `ApplyChanges`
   */
  | { kind: 'changed'; said: string }
  | { kind: 'stopped'; stop: WorkStop }
  /** The program was let go while the question is still open; the answer begins a new run */
  | { kind: 'parked' }

/**
 * The bytes of `job.base` as they were when its work began, the same for every run that goes on
 * from a draft: the numbers of the lines belong to them. `cannot`: the document may not be
 * changed (or copied) any more, or it is gone. Rejects when they could not be kept
 */
export type BaseOf = (job: DocumentJob) => Promise<Uint8Array | { cannot: CannotChange }>

/**
 * Why a run may not go on with the bytes it began with, or null: the person may have hidden
 * something in the document since, and those bytes still show it
 */
export type StillMay = (job: DocumentJob) => Promise<CannotChange | null>

/** What became of the changes of one document */
export type Applied =
  /**
   * `path`: where the document is now, folder-relative. Nothing to change: both counts are 0.
   * `reopen`: an open tab still shows the text of before
   */
  | ({ status: 'done'; path: string; reopen?: 'stuck' } & ChangedCount)
  /** Nothing was written; it is tried again when the document may be free */
  | { status: 'wait'; for: WaitsForDocument }
  | { status: 'stop'; stop: WorkStop }

/**
 * Puts the changes in `job.draft` into the document `job.base` as it is now. Asks no model. It
 * may be called again for changes that are in the document already, when the app ended before it
 * could note that, and must not make them twice
 */
export type ApplyChanges = (job: DocumentJob) => Promise<Applied>

/** What keeps the document from being changed at this moment; null when it is free */
export type HeldBy = (projectId: ProjectId, path: string) => Promise<WaitsForDocument | null>

/**
 * Why a document may not be changed or copied at all, or null. What passes by itself, such as
 * changes that are not saved, is `HeldBy`'s to say. `path` is relative to `root`
 */
export type MayChange = (
  root: string,
  path: string,
  how: 'edit' | 'copy',
) => Promise<CannotChange | null>

/** Never rejects. An abort ends every program it started before it resolves */
export type RunDocument = (
  job: DocumentJob,
  report: RunReport,
  signal: AbortSignal,
) => Promise<RunOutcome>
