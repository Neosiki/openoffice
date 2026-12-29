/**
 * The checks the shell puts in front of every editor's AI run (decision 0085).
 * The editors' main code asks once a request's provider is known; the shell
 * answers with a refusal to show, or null to let the run go. Each check has a
 * name, so the shell's parts set and clear their own without dropping the
 * others: today "drive" refuses a free connection for a tab whose document
 * is a copy of a Google Drive file (a free tier may train on what it gets),
 * and "ai-off" refuses every run while AI is turned off in Settings. With no
 * check set (an editor running on its own) every run goes.
 *
 * A run belongs to the app screen that sent it, or to a task the main process
 * runs with no screen of its own; a check has to answer for both. Work the
 * terminal command or MCP starts does not pass through here.
 */

/** Who a run belongs to: the webContents that sent the request, or a task */
export type AiRunOwner =
  { senderId: number; taskId?: undefined } | { taskId: string; senderId?: undefined }

export type AiRunGuardInput = AiRunOwner & {
  /** the provider the run would use */
  provider: string
  /** its model, '' when the provider's default */
  model: string
  /** files of this PC whose content goes along, besides what the owner holds already */
  files?: readonly string[]
}

export type AiRunGuard = (input: AiRunGuardInput) => string | null

/** in the order they were first set; setting a name again keeps its place */
const guards = new Map<string, AiRunGuard>()

/** Set the check called `name`, or clear it with null */
export function setAiRunGuard(name: string, next: AiRunGuard | null): void {
  if (next) guards.set(name, next)
  else guards.delete(name)
}

/** The first refusal any check gives for this run with the check's name, or null when it may go */
export function aiRunRefusedBy(input: AiRunGuardInput): { by: string; text: string } | null {
  for (const [by, guard] of guards) {
    const text = guard(input)
    if (text) return { by, text }
  }
  return null
}

/** The text of the first refusal, or null when the run may go */
export function aiRunRefusal(input: AiRunGuardInput): string | null {
  return aiRunRefusedBy(input)?.text ?? null
}

/**
 * A tool's result on its way to an ACP agent, which takes it inside the turn
 * already running. The checks are asked again here, since the tool may have
 * read what this provider may not get (a Drive file for Copilot); the refusal
 * then goes in place of the text.
 */
export function checkedToolResult<T extends { id: string; name: string }>(
  input: AiRunGuardInput,
  result: T,
): T | { id: string; name: string; output: string; isError: true } {
  const refusal = aiRunRefusal(input)
  if (!refusal) return result
  return { id: result.id, name: result.name, output: refusal, isError: true }
}
