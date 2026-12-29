/**
 * The question panel in a project's own tab (spec 5.3.8, 5.5),
 * kept free of React so the decisions can be tested on their own: how a run
 * opens its knowledge scope, how a failed open is worded, and what a stored
 * chat message shows and what a run records.
 */
import {
  CREATE_DOCUMENT_TOOL,
  USE_SKILL_TOOL,
  USER_SKILL_TOOL_NAMES,
  type AgentToolCall,
  type ToolExecution,
} from '@genoffice/agent-core'
import type { ProjectId, ToolActivity } from '@genoffice/project-store'
import { WORK_NOTE_TOOL, type WorkNote } from '@genoffice/project-store/work-api'
import {
  PROJECT_TOOLS,
  placeRemoteEntries,
  proposalIdOf,
  ruleIdOf,
  type ProjectChatEntry,
} from '@genoffice/ui'
import type { HomeApi } from '../../shared/home-api'

/** one tool a turn used, badge-shaped; the icon follows the kind */
export interface ToolNote {
  label: string
  /**
   * 'skill': "<title> skill used"; 'create': a new document is being made;
   * 'refused': documents or a rule that could not be handed over
   */
  kind: 'search' | 'read' | 'skill' | 'create' | 'refused'
}

/** what `kb:open-scope` takes from the home ask with a project chosen (see parseKbOpenScope in main) */
export interface KbProjectScopeRequest {
  /** the starred part: one group, or null for every starred file */
  group: string | null
  projectId: ProjectId
}

/**
 * The knowledge scope of one ask. Without a project: none for "All" (an
 * unscoped ask, as before) or the group's scope. With a project: always a
 * scope, covering the project folder plus the starred part (All or the
 * group), so every knowledge call of the run can also reach the folder.
 * Main's `kb:open-scope` takes `{ group, projectId }` for that (parseKbOpenScope).
 */
export async function openAskScope(
  api: Pick<HomeApi, 'kbOpenScope'>,
  group: string | null,
  projectId: ProjectId | null,
): Promise<string | undefined> {
  if (projectId === null) return group === null ? undefined : api.kbOpenScope(group)
  const request: KbProjectScopeRequest = { group, projectId }
  return api.kbOpenScope(request)
}

/** main's refusal of a group with no starred files (KB_GROUP_EMPTY in knowledge-base.ts) */
const GROUP_EMPTY_TEXT = 'group has no starred files'

/**
 * Why a scope could not be opened: the chosen group has no starred files any
 * more, or (with a project) the project's folder is gone or it left the list.
 */
export function askScopeFailure(
  error: unknown,
  projectId: ProjectId | null,
): 'group-gone' | 'project-missing' {
  if (projectId === null) return 'group-gone'
  const message = error instanceof Error ? error.message : String(error)
  return message.includes(GROUP_EMPTY_TEXT) ? 'group-gone' : 'project-missing'
}

const PROJECT_TOOL_NAMES = new Set<string>(Object.values(PROJECT_TOOLS))

/** what a project tool brought up instead of a line: a memory line, a card, a plan */
const SHOWS_ITSELF = new Set<string>([
  PROJECT_TOOLS.remember,
  PROJECT_TOOLS.proposeShared,
  PROJECT_TOOLS.makeDocuments,
  PROJECT_TOOLS.proposeRule,
])

/** the project tools show their own line once they ran (a memory line, the card of a proposal) */
export function isProjectTool(name: string): boolean {
  return PROJECT_TOOL_NAMES.has(name)
}

/**
 * The badge a finished project tool shows (its summary is already worded in
 * the UI language, failures included); null for one that went through and shows as
 * a memory line, a card or a plan instead.
 */
export function projectToolNote(name: string, summary: string, isError?: boolean): ToolNote | null {
  if (SHOWS_ITSELF.has(name) && !isError) return null
  if (name === PROJECT_TOOLS.makeDocuments || name === PROJECT_TOOLS.proposeRule) {
    return { label: summary, kind: 'refused' }
  }
  return { label: summary, kind: name === PROJECT_TOOLS.search ? 'search' : 'read' }
}

/** the panel's words for the knowledge tools */
export interface AskToolLabels {
  search: string
  read: string
  create: string
}

/** the badge of a knowledge, document or other tool as it starts */
export function startedToolNote(name: string, labels: AskToolLabels): ToolNote {
  if (name === 'search_knowledge_base') return { label: labels.search, kind: 'search' }
  if (name === CREATE_DOCUMENT_TOOL) return { label: labels.create, kind: 'create' }
  return { label: labels.read, kind: 'read' }
}

/** the badges of a stored message's tool records, as the panel showed them when they ran */
export function storedToolNotes(
  tools: readonly ToolActivity[] | undefined,
  labels: AskToolLabels,
): ToolNote[] {
  const notes: ToolNote[] = []
  for (const tool of tools ?? []) {
    if (isProjectTool(tool.name)) {
      const note = projectToolNote(tool.name, tool.summary, tool.isError)
      if (note) notes.push(note)
    } else if (USER_SKILL_TOOL_NAMES.has(tool.name)) {
      if (tool.name === USE_SKILL_TOOL && !tool.isError) {
        notes.push({ label: tool.summary, kind: 'skill' })
      }
    } else {
      notes.push(startedToolNote(tool.name, labels))
    }
  }
  return notes
}

/** the proposals a stored message shows a card for */
export function storedProposals(tools: readonly ToolActivity[] | undefined): string[] {
  return (tools ?? []).flatMap((tool) => proposalIdOf(tool) ?? [])
}

/** the rules for the instructions a stored message shows a card for */
export function storedRules(tools: readonly ToolActivity[] | undefined): string[] {
  return (tools ?? []).flatMap((tool) => ruleIdOf(tool) ?? [])
}

/**
 * What the project chat keeps of a tool's output: the memory change, from which
 * its line is rebuilt when the chat is opened again, and the number of a
 * proposal or a rule, which stay on this PC with what they say. What the knowledge and project tools
 * read stays out of the chat file, which lives in the person's folder.
 */
function keptOutput({ name }: AgentToolCall, { output, isError }: ToolExecution): string {
  if (name === PROJECT_TOOLS.remember) return output
  // the number is its first line
  const tool = { name, output, isError }
  return proposalIdOf(tool) || ruleIdOf(tool) ? output.split('\n', 1)[0]! : ''
}

/** One tool record of a run as the project chat keeps it */
export function toolRecordOf(call: AgentToolCall, execution: ToolExecution): ToolActivity {
  const output = keptOutput(call, execution)
  return {
    name: call.name,
    summary: execution.summary,
    ...(execution.isError ? { isError: true } : {}),
    ...(output ? { output } : {}),
  }
}

/** A line the app wrote about documents handed over to it. No AI said it, and none gets it */
export interface AppLine {
  /** null: a newer app wrote it */
  note: WorkNote | null
  /** the line as it was written, in the language of that moment */
  summary: string
}

export function appLineOf(entry: ProjectChatEntry): AppLine | null {
  if (entry.work) return { note: entry.work, summary: '' }
  const record = entry.tools?.find(({ name }) => name === WORK_NOTE_TOOL)
  return record ? { note: null, summary: record.summary } : null
}

interface Placed {
  role: 'user' | 'assistant'
  streaming?: boolean
  line?: AppLine
}

/** The place of the newest message that is not a line of the app: the answer on its way, if any */
export function lastSaid(messages: readonly Placed[]): number {
  return messages.map((message) => !message.line).lastIndexOf(true)
}

/**
 * The messages with one that came from elsewhere. While an answer is on its way, a line of the
 * app goes after it, and what another window recorded before its question.
 */
export function withRemote<T extends Placed>(
  messages: readonly T[],
  message: T,
  running: boolean,
): T[] {
  if (message.line || !running) return [...messages, message]
  const end = lastSaid(messages) + 1
  return [...placeRemoteEntries(messages.slice(0, end), [message], true), ...messages.slice(end)]
}
