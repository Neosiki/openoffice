/**
 * Fits one free AI request inside the service's limits before it is sent.
 *
 * The service refuses a request whose `messages` has more than 200 entries
 * (`400 invalid_request`, shown as "the request could not be processed") and
 * a body over 1 MiB (`413 request_too_large`), and asks the app to shorten
 * the conversation itself. A long editing run grows past 200 entries on its
 * own: every tool result is an entry of its own, and the loop trims its
 * history only between runs.
 *
 * What is left out: whole tool steps (an assistant message that called tools
 * with the results of those calls), oldest first, so every remaining call
 * keeps its result. Person messages and plain answers stay. The person
 * message a left-out step belonged to says how many steps went and which
 * tools they called, so the model does not start over. Steps are left out in
 * chunks: the shortened beginning then stays the same for the next calls of
 * the run, which keeps the service's prompt cache useful. The newest steps
 * are always kept; a request that still does not fit is sent as it is and
 * the service's answer is shown.
 */
import type { AgentMessage, AgentToolDef } from '@genoffice/agent-core'

/** the service's cap on `messages`, the system message included */
export const FREE_PARTNER_MAX_MESSAGES = 200
/** the service's cap on the request body */
export const FREE_PARTNER_MAX_BODY_BYTES = 1_048_576

/** room for the service's own two system messages and a margin */
const MESSAGE_BUDGET = FREE_PARTNER_MAX_MESSAGES - 10
/** the body is estimated, not measured: keep well under the cap */
const BODY_BUDGET = Math.floor(FREE_PARTNER_MAX_BODY_BYTES * 0.85)
/** steps left out at a time */
const FOLD_CHUNK = 20
/** the newest steps, always sent */
const KEEP_RECENT_STEPS = 6

export interface FreePartnerFit {
  messages: AgentMessage[]
  /** tool steps left out; 0 when the request was sent whole */
  foldedSteps: number
}

/** entries of `messages` on the wire: the system message, one per message, one per tool result */
export function freePartnerWireCount(messages: readonly AgentMessage[]): number {
  let count = 1
  for (const m of messages) count += m.role === 'tool' ? m.results.length : 1
  return count
}

const encoder = new TextEncoder()
const bytesOf = (value: unknown): number => encoder.encode(JSON.stringify(value)).length

/** an estimate of the body: system, tools and messages as JSON */
export function freePartnerBodyEstimate(
  system: string,
  messages: readonly AgentMessage[],
  tools: readonly AgentToolDef[],
): number {
  let bytes = bytesOf(system) + 512
  for (const t of tools)
    bytes += bytesOf(t.name) + bytesOf(t.description) + bytesOf(t.inputSchema) + 64
  for (const m of messages) bytes += bytesOf(m) + 64
  return bytes
}

/** start indexes of the tool steps: an assistant message with calls, with the tool message that follows */
function stepStarts(messages: readonly AgentMessage[]): number[] {
  const starts: number[] = []
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!
    if (m.role === 'assistant' && m.toolCalls?.length && messages[i + 1]?.role === 'tool') {
      starts.push(i)
      i++
    }
  }
  return starts
}

function foldNote(steps: number, tools: Map<string, number>): string {
  const called = [...tools.entries()]
    .map(([name, n]) => (n > 1 ? `${name} ×${n}` : name))
    .join(', ')
  return (
    `[Note from the app: ${steps} earlier tool step${steps === 1 ? '' : 's'} of this request ` +
    `were left out to fit the free AI's limits (tools called: ${called}). ` +
    'Any edits they made are already in the document. Read the document again if you need its ' +
    'current state, and do not repeat edits that were already made.]'
  )
}

/** the conversation without the oldest `count` tool steps, notes added to their person messages */
function withoutSteps(messages: readonly AgentMessage[], starts: readonly number[], count: number) {
  const dropped = new Set<number>()
  for (const start of starts.slice(0, count)) {
    dropped.add(start)
    dropped.add(start + 1)
  }
  const out: AgentMessage[] = []
  // the person message that owns the steps being read, and what was left out of it
  let owner = -1
  const folded = new Map<number, { steps: number; tools: Map<string, number> }>()
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!
    if (m.role === 'user') {
      owner = out.length
      out.push(m)
      continue
    }
    if (!dropped.has(i)) {
      out.push(m)
      continue
    }
    if (m.role !== 'assistant' || owner < 0) continue
    const entry = folded.get(owner) ?? { steps: 0, tools: new Map<string, number>() }
    entry.steps++
    for (const call of m.toolCalls ?? [])
      entry.tools.set(call.name, (entry.tools.get(call.name) ?? 0) + 1)
    folded.set(owner, entry)
  }
  for (const [index, entry] of folded) {
    const m = out[index] as Extract<AgentMessage, { role: 'user' }>
    out[index] = { ...m, text: `${m.text}\n\n${foldNote(entry.steps, entry.tools)}` }
  }
  return out
}

export function fitFreePartnerRequest(
  system: string,
  messages: AgentMessage[],
  tools: readonly AgentToolDef[],
): FreePartnerFit {
  const fits = (list: readonly AgentMessage[]) =>
    freePartnerWireCount(list) <= MESSAGE_BUDGET &&
    freePartnerBodyEstimate(system, list, tools) <= BODY_BUDGET
  if (fits(messages)) return { messages, foldedSteps: 0 }
  const starts = stepStarts(messages)
  const foldable = Math.max(0, starts.length - KEEP_RECENT_STEPS)
  if (foldable === 0) return { messages, foldedSteps: 0 }
  let count = Math.min(FOLD_CHUNK, foldable)
  let fitted = withoutSteps(messages, starts, count)
  while (!fits(fitted) && count < foldable) {
    count = Math.min(count + FOLD_CHUNK, foldable)
    fitted = withoutSteps(messages, starts, count)
  }
  return { messages: fitted, foldedSteps: count }
}
