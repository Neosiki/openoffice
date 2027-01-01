/**
 * Which AI wrote what a conversation holds. Only one thing is asked of it:
 * whether every AI answer in the conversation is known to be Upstage Solar's.
 * Solar Free may keep a request for its own improvement only then (and only
 * with the person's consent); another company's answers must not go along.
 *
 * Everything here fails closed: an answer without a mark, a tool that asks
 * another AI, and a tool of a server the person added all count as "not known
 * to be Solar's".
 */
import type { AgentMessage } from './types'
import { isMcpToolName } from './user-mcp/names'

/** The mark an answer is kept with when the whole conversation up to it was Solar's */
export type AnswerAi = 'solar'

/** The mark as a field of a kept message */
export interface AnswerMark {
  ai?: AnswerAi
}

/** A message read back from where a conversation is kept. The mark is never sent to a model. */
export type KeptAgentMessage = AgentMessage & { ai?: AnswerAi | undefined }

/** Tools whose result comes from an AI of their own, not from the one answering */
const AI_BACKED_TOOLS: ReadonlySet<string> = new Set([
  'analyze_media',
  'analyze_picture',
  'generate_image',
])

/** Whether the result of a tool may hold what another AI made */
export function isAiBackedTool(name: string): boolean {
  return AI_BACKED_TOOLS.has(name) || isMcpToolName(name)
}

/** Whether every AI answer among kept messages carries the mark (a kept tool result carries none) */
export function onlySolarAnswers(messages: readonly KeptAgentMessage[]): boolean {
  return messages.every((m) => m.role === 'user' || (m.role === 'assistant' && m.ai === 'solar'))
}

/**
 * What the answer a loop just finished is kept with: the mark, or nothing.
 * Only for the loop's own answer; other text a panel keeps goes without it.
 */
export function answerMark(loop: { readonly solarOnly: boolean } | null | undefined): AnswerMark {
  return loop?.solarOnly ? { ai: 'solar' } : {}
}

/** A kept message as `AgentLoop.restore` takes it: role, text and the mark */
export function keptAnswer(m: {
  role: 'user' | 'assistant'
  text: string
  ai?: unknown
}): KeptAgentMessage {
  return {
    role: m.role,
    text: m.text,
    ...(m.role === 'assistant' && m.ai === 'solar' ? { ai: 'solar' as const } : {}),
  }
}
