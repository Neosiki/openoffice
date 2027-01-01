/**
 * Work handed to the AI in a project (decision 0287, stage 2): the contract between
 * the shell's main process, which writes the documents, and the screens that show how
 * far they are, the project's tab and home's project list.
 *
 * One message of the person can ask for several new documents. The AI in the project's
 * tab splits them, the person sees the plan and starts it, and main writes them one
 * after another or together. Nothing here changes a document that exists.
 *
 * Types and constants only: no Electron, no file system. Main identifies the calling
 * window from the IPC sender and never trusts a path or an id it did not give out.
 */
import type { ProjectId, ProjectIdArgs } from './folder-api.js'
import type { BundleDone, DocumentRefusal, ProposedShared, SharedKind } from './bundle-api.js'

/**
 * `edit` changes a document that exists, `copy` changes a copy of one under a new name and
 * leaves the original as it is
 */
export type WorkHow = 'new' | 'edit' | 'copy'

export type WorkFormat = 'hwpx' | 'hwp' | 'docx' | 'xlsx' | 'pptx' | 'md'

/** One document after another, or together */
export type WorkMode = 'turn' | 'together'

/** How many at once while together; `auto` goes by the free memory of the PC */
export type WorkCap = 'auto' | 2 | 3

export const WORK_LIMITS = {
  documents: 12,
  values: 8,
  nameChars: 120,
  whatChars: 4_000,
  from: 20,
  summaryChars: 80,
  /** Files read for a draft of the instructions */
  draftFiles: 10,
  draftPicked: 5,
  rules: 10,
  ruleChars: 300,
} as const

// ────────────────────────────────────────────────────────────
// One document that is asked for
// ────────────────────────────────────────────────────────────

/** `kind` is ai-provider's AiRunErrorKind; `resetsAt` is in epoch milliseconds */
interface StoppedRun {
  kind: string
  provider?: string
  resetsAt?: number
  /** Why Solar Free stopped, on kind `free-ai` */
  freeCode?: string
}

export type WorkStop =
  | { why: 'person' | 'app-closed' | 'ai-off' | 'folder' }
  /** The document to change is not there any more */
  | { why: 'gone' }
  /** The document cannot be changed (or copied) as it is now. It stops that document only */
  | { why: 'cannot'; cannot: CannotChange }
  /** Holds Drive content, which this connection does not get */
  | { why: 'drive' }
  /** The limit of the connection is used up: every document written with it stops */
  | ({ why: 'limit' } & StoppedRun)
  /** The connection cannot go on for another reason, such as a login that ended */
  | ({ why: 'connection' } & StoppedRun)
  /** This document only */
  | { why: 'failed'; reason: 'no-document' | 'build' | 'model'; detail?: string }

/** What keeps a document that exists from being changed for now; it goes on by itself after */
export type WaitsForDocument =
  /** Changes nobody saved yet */
  | 'unsaved'
  /** Another program has it open */
  | 'held'
  /** Open in a window of its own */
  | 'detached'
  /** An AI answers in its tab */
  | 'ai-busy'
  /** A recovery copy the person has to decide about */
  | 'recovery'
  /** Other work changes the same document */
  | 'same-document'

export type WorkState =
  | {
      kind: 'waiting'
      /** `turn`: comes after it in the order; `after`: needs it; absent: starts at any moment */
      for?:
        | { how: 'turn' | 'after'; name: string }
        | { how: 'memory' | 'connection' }
        /** `ready`: its changes are made and wait for the document to be free */
        | { how: WaitsForDocument; ready: boolean }
    }
  | {
      kind: 'writing'
      step: 'thinking' | 'reading' | 'writing' | 'building'
      /** The file it reads, folder-relative */
      file?: string
    }
  | { kind: 'asking'; count: number }
  /**
   * `started`: it was being written, else it had not begun; `ready`: its changes are made and
   * only have to get into the document, which needs no AI
   */
  | { kind: 'stopped'; stop: WorkStop; started: boolean; ready?: true }
  /** `path` is folder-relative; `seen`: the person opened it since */
  | { kind: 'done'; path: string; seen: boolean; changed?: ChangedCount }

/** For a document that existed. Nothing changed: `made` and `left` are 0 */
export interface ChangedCount {
  made: number
  /** Places the person changed meanwhile, where theirs stayed */
  left: number
}

export interface PlannedDocument {
  id: string
  /** Absent: `new` */
  how?: WorkHow
  /**
   * The document to change or to copy, folder-relative. A `new` one of a plan has it when the
   * person chose to have it written anew instead of copied, and may choose the copy again
   */
  base?: string
  /** What will be different, in one short line of the AI */
  summary?: string
  /** File name with its extension */
  name: string
  format: WorkFormat
  /** What it is written from: folder-relative paths */
  from: string[]
  /** Ids of the documents that must be done first */
  after: string[]
}

export interface WorkDocument extends PlannedDocument {
  state: WorkState
}

// ────────────────────────────────────────────────────────────
// The plan
// ────────────────────────────────────────────────────────────

/** A shared value as the plan shows it */
export interface WorkValue {
  /** The same as long as the plan is there, whatever comes or goes around it */
  id: string
  /** The item of the shared content; absent for a new one */
  sharedId?: string
  name: string
  kind: SharedKind
  /** The current value in words; absent for a new item */
  now?: string
  /** The value to take over, in words; absent: it stays as it is */
  to?: string
  currency?: string
  short?: string
  /** Never told to an AI: a change goes to the shared content only */
  keptFromAi?: true
}

/** Why a document that was asked for is not changed (or not copied) */
export type CannotChange = 'reference' | 'tracked' | 'hides' | DocumentRefusal

export interface WorkPlan {
  id: string
  /** Asked for, and not possible; `reference` ones can be moved up (`editPlan`) */
  cannot?: { id: string; path: string; how: 'edit' | 'copy'; why: CannotChange }[]
  /** In the order of writing */
  documents: PlannedDocument[]
  /** Taken off by the person, may come back */
  left: PlannedDocument[]
  values: WorkValue[]
  /** The AI answers once more after the last document */
  answersAfter: boolean
  /** With this connection the plan is always shown, and one document is written at a time */
  alwaysAsks: boolean
  /** One document at a time whatever the mode (a free connection, a local AI, `alwaysAsks`) */
  oneAtATime: boolean
}

// ────────────────────────────────────────────────────────────
// Settings, on this PC only
// ────────────────────────────────────────────────────────────

/** Exactly what the person picked: a model or a server changed elsewhere never moves it */
export interface WorkAi {
  provider: string
  model?: string
  /** For a server of the person's own */
  endpointId?: string
  /**
   * Hash of the address the pick was made with; absent: the company's own. Another address is
   * another server, although the entry of the settings has the same id
   */
  server?: string
}

export interface WorkSettings {
  /** Show the plan before the start */
  ask: boolean
  mode: WorkMode
  cap: WorkCap
  /** Keep the PC from sleeping while a document is written */
  stayAwake: boolean
  /** System notifications while the app is not in front */
  notify: boolean
  /** null: the AI chosen in the app's settings */
  talkAi: WorkAi | null
  /** null: the same as the conversation */
  writeAi: WorkAi | null
}

export const DEFAULT_WORK_SETTINGS: WorkSettings = {
  ask: true,
  mode: 'turn',
  cap: 'auto',
  stayAwake: true,
  notify: true,
  talkAi: null,
  writeAi: null,
}

// ────────────────────────────────────────────────────────────
// What the project's tab shows
// ────────────────────────────────────────────────────────────

export interface WorkSnapshot {
  plan: WorkPlan | null
  /**
   * The documents of work that is not over, made ones included, in the order of their
   * plans; then the made ones of finished work nobody opened yet
   */
  documents: WorkDocument[]
  /** Over all work that is not over; null when there is none */
  progress: {
    total: number
    done: number
    writing: number
    waiting: number
    asking: number
    stopped: number
  } | null
  /** Documents taken off by [Give up] that [Undo] brings back */
  dropped: number
  /** Documents whose sources read differently since: folder-relative paths */
  stale?: { path: string; sources: string[] }[]
  settings: WorkSettings
}

/** Whether work could begin: the gate of the AI panels, then what only work needs */
export type WorkStart =
  | { status: 'ok' }
  /** `checking`: the state of the connection is not known yet, ask again when it is */
  | {
      status:
        | 'checking'
        | 'not-connected'
        | 'notice-due'
        | 'no-tools'
        | 'ai-off'
        | 'unwritable'
        | 'missing'
        /** The plan or the document is not there any more, or nothing of the plan is left to do */
        | 'gone'
        /** A document of the plan cannot be changed any more: the plan says which, nothing began */
        | 'changed'
    }
  /** The value of the plan with this id cannot be read */
  | { status: 'invalid'; value: string }

/** One document as the AI asks for it; main checks everything */
export interface RequestedDocument {
  /** `new` when absent */
  how?: string
  /** The document to change or to copy: a path of the file list */
  path?: string
  /** Not for `edit`: it keeps its name */
  name: string
  /** Only for `new` */
  format: string
  what: string
  /** What the person reads in the plan and beside the changes */
  summary?: string
  from?: string[]
  /** Names of documents of the same request */
  after?: string[]
}

/** Goes back to the AI */
export type RequestResult =
  /** `cannot`: asked for as well, and not among the `count` */
  | {
      status: 'planned'
      count: number
      cannot?: { path: string; how: 'edit' | 'copy'; why: CannotChange }[]
    }
  /** `proposalId`: the values wait on a card of the shared content */
  | { status: 'started'; count: number; proposalId?: string }
  | { status: 'invalid'; why: string }

export interface WorkQuestion {
  /** The document it is about */
  name: string
  /** agent-core's QuestionSurfaceView */
  view: unknown
}

export interface WorkCounts {
  asking: number
  stopped: number
  writing: number
  /** Made and not opened yet, without documents that existed before */
  made: number
}

// ────────────────────────────────────────────────────────────
// Lines the app writes into the conversation
// ────────────────────────────────────────────────────────────

/** Tool record that carries a `WorkNote` as JSON in its output; its summary is the line itself */
export const WORK_NOTE_TOOL = 'project_work'

/** The panel words it in its own language. It never goes to a model */
export type WorkNote =
  /** `changed`: how many of them exist and are changed; absent for none */
  | { note: 'started'; count: number; changed?: number }
  /** `asHwpx`: an .hwp was asked for and could not be made */
  | { note: 'made'; id: string; path: string; asHwpx?: true }
  | { note: 'asking'; id: string; name: string; count: number }
  | { note: 'stopped'; count: number; stop: WorkStop }
  /** `changed`: how many of them existed and were changed; absent when none existed */
  | { note: 'all-made'; count: number; changed?: number }
  | { note: 'changed'; id: string; path: string; made: number; left: number }
  | { note: 'waits'; id: string; name: string; for: WaitsForDocument }
  | { note: 'answer-failed' }

// ────────────────────────────────────────────────────────────
// Instructions: a draft from the documents, a rule said in the conversation
// ────────────────────────────────────────────────────────────

export interface DraftFile {
  path: string
  name: string
  ext: string
  editedAt: string
  /** Ticked when the list opens */
  picked: boolean
}

export type RulesDraft =
  | { state: 'none' }
  | { state: 'running'; files: number }
  | {
      state: 'ready'
      files: number
      rules: { text: string; from: string[]; hasAddress: boolean }[]
    }
  | { state: 'stopped'; stop: WorkStop }

export type ProposeRuleResult =
  { status: 'ok'; ruleId: string } | { status: 'invalid'; why: string }

/** The card of one rule the AI proposes */
export interface RuleCard {
  id: string
  /** `unknown`: made on another PC, or too long ago */
  state: 'open' | 'taken' | 'dismissed' | 'unknown'
  text: string
  hasAddress: boolean
}

// ────────────────────────────────────────────────────────────
// The bridge
// ────────────────────────────────────────────────────────────

export interface WorkRef extends ProjectIdArgs {
  id: string
}

export type WorkView = 'documents' | 'plan' | 'question'

export interface ProjectWorkApi {
  // ---- the project's tab ----
  open(args: ProjectIdArgs): Promise<WorkSnapshot | null>
  editPlan(
    args: ProjectIdArgs & {
      planId: string
      /**
       * `value`: the id of a value of the plan. `way`: whether a document to copy is copied or
       * written anew from it. `move`: the path of a reference document the plan cannot change;
       * it becomes one the person makes and goes up into the plan
       */
      edit:
        | { remove: string }
        | { restore: true }
        | { value: string; raw: string; short?: string }
        | { way: { id: string; how: 'new' | 'copy' } }
        | { move: string }
    },
    /**
     * `invalid`: it cannot be read; `gone`: the plan has no such value or document any more;
     * `failed`: the document could not be moved
     */
  ): Promise<{ plan: WorkPlan | null; invalid?: true; gone?: true; failed?: true }>
  /**
   * Makes a plan to bring what changed in its sources into this `stale` document, without a
   * model. `ok`: the plan waits for [Start]
   */
  reflect(args: ProjectIdArgs & { path: string }): Promise<WorkStart>
  /** A `stale` document stays as it is: its sources count as they are now */
  keepAsIs(args: ProjectIdArgs & { path: string }): Promise<BundleDone>
  /** The person pressed [Start] */
  start(args: ProjectIdArgs & { planId: string; mode: WorkMode; ask: boolean }): Promise<WorkStart>
  discardPlan(args: ProjectIdArgs): Promise<void>
  /** One document, or all of them */
  stop(args: ProjectIdArgs & { id?: string }): Promise<void>
  /** The person pressed [Go on] for one document, or for all */
  resume(args: ProjectIdArgs & { id?: string }): Promise<WorkStart>
  /** Takes one document off; without an id every one that waits or stopped */
  remove(args: ProjectIdArgs & { id?: string }): Promise<void>
  undoRemove(args: ProjectIdArgs): Promise<void>
  question(args: WorkRef): Promise<WorkQuestion | null>
  /** `answer` is agent-core's QuestionCardAnswer; main checks it */
  answer(args: WorkRef & { answer: unknown }): Promise<WorkStart>
  setSettings(args: ProjectIdArgs & { settings: Partial<WorkSettings> }): Promise<WorkSettings>

  draftFiles(args: ProjectIdArgs): Promise<DraftFile[]>
  startDraft(args: ProjectIdArgs & ({ paths: string[] } | { about: string })): Promise<WorkStart>
  draft(args: ProjectIdArgs): Promise<RulesDraft>
  /** Stops a running draft and forgets it */
  dropDraft(args: ProjectIdArgs): Promise<void>
  /** Writes the picked sentences at the end of the instructions */
  addRules(args: ProjectIdArgs & { rules: string[] }): Promise<BundleDone>
  rules(args: ProjectIdArgs & { ids: string[] }): Promise<RuleCard[]>
  settleRule(args: WorkRef & { take: boolean }): Promise<BundleDone>

  // ---- one AI run of the project's tab: the scope main minted, never a project id ----
  request(args: {
    scope: string
    chatId: string
    /** The person's message this run answers */
    said: string
    documents: RequestedDocument[]
    values?: ProposedShared[]
    /** What to answer once all documents are done */
    answer?: string
  }): Promise<RequestResult>
  proposeRule(args: { scope: string; rule: string }): Promise<ProposeRuleResult>

  // ---- home ----
  counts(): Promise<Record<ProjectId, WorkCounts>>

  // ---- events ----
  /** Something shown may have changed: call `open` again (home: `counts`) */
  onChanged(listener: (event: ProjectIdArgs) => void): () => void
  /** A notification or a line of the conversation asks for a view */
  onShowWork(listener: (event: ProjectIdArgs & { view: WorkView; id?: string }) => void): () => void
}

export type ProjectWorkEventMethod = 'onChanged' | 'onShowWork'

export const PROJECT_WORK_EVENTS = {
  onChanged: 'projectWork:event:changed',
  onShowWork: 'projectWork:event:show',
} as const satisfies Record<ProjectWorkEventMethod, `projectWork:event:${string}`>

export const PROJECT_WORK_CHANNELS = {
  open: 'projectWork:open',
  editPlan: 'projectWork:editPlan',
  reflect: 'projectWork:reflect',
  keepAsIs: 'projectWork:keepAsIs',
  start: 'projectWork:start',
  discardPlan: 'projectWork:discardPlan',
  stop: 'projectWork:stop',
  resume: 'projectWork:resume',
  remove: 'projectWork:remove',
  undoRemove: 'projectWork:undoRemove',
  question: 'projectWork:question',
  answer: 'projectWork:answer',
  setSettings: 'projectWork:setSettings',
  draftFiles: 'projectWork:draftFiles',
  startDraft: 'projectWork:startDraft',
  draft: 'projectWork:draft',
  dropDraft: 'projectWork:dropDraft',
  addRules: 'projectWork:addRules',
  rules: 'projectWork:rules',
  settleRule: 'projectWork:settleRule',
  request: 'projectWork:request',
  proposeRule: 'projectWork:proposeRule',
  counts: 'projectWork:counts',
} as const satisfies Record<
  Exclude<keyof ProjectWorkApi, ProjectWorkEventMethod>,
  `projectWork:${string}`
>

/** The only request home's window may make; the rest belong to the project's own tab */
export const PROJECT_WORK_HOME_METHODS = [
  'counts',
] as const satisfies readonly (keyof typeof PROJECT_WORK_CHANNELS)[]

/** The global name the shell's preload exposes the bridge under (`window.projectWorkApi`) */
export const PROJECT_WORK_BRIDGE_KEY = 'projectWorkApi'
