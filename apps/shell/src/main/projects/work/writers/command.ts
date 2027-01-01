import { readFile } from 'node:fs/promises'
import type { AgentToolCall, ToolExecution } from '@genoffice/agent-core'
import { cliErrorMessage, type CliJsonOk } from '../../../mcp/cli-runner'
import type { MakeDeps } from '../types'
import { reachesOutside } from './finished-file'

/** What the writers that build with the bundled command share. */

/** Long for a slow PC: a run takes about a second and a half on an ordinary one */
const COMMAND_TIMEOUT_MS = 90_000

/** The command did not do its work. The message is for the model and names no path of this PC */
export class CommandFailed extends Error {}

export interface Command {
  /** A file of this conversion's own folder */
  path(name: string): string
  /** Rejects with `CommandFailed` */
  run(args: string[], timeoutMs?: number): Promise<CliJsonOk>
}

/**
 * `make` when it is its turn in the app. A stop does not wait for the turn: another document
 * may be converted for minutes
 */
export function inTurn<T>(
  { alone }: Pick<MakeDeps, 'alone'>,
  signal: AbortSignal | undefined,
  make: () => Promise<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal?.reason)
    signal?.addEventListener('abort', onAbort, { once: true })
    alone(async () => {
      signal?.removeEventListener('abort', onAbort)
      signal?.throwIfAborted()
      return make()
    }).then(resolve, reject)
  })
}

/** One conversion: its folder, its turn in the app and its command. An abort ends the command */
export function withCommand<T>(
  deps: Pick<MakeDeps, 'cli' | 'withTempDir' | 'alone'>,
  signal: AbortSignal | undefined,
  make: (command: Command) => Promise<T>,
): Promise<T> {
  return inTurn(deps, signal, () =>
    deps.withTempDir((dir) =>
      make({
        path: (name) => `${dir}/${name}`,
        async run(args, timeoutMs = COMMAND_TIMEOUT_MS) {
          signal?.throwIfAborted()
          const outcome = await deps.cli.run(args, {
            timeoutMs,
            ...(signal ? { signal } : {}),
          })
          signal?.throwIfAborted()
          if (outcome.ok && outcome.json?.status === 'ok') return outcome.json
          // without an answer of the command itself, its output is a crash with paths in it
          throw new CommandFailed(
            outcome.json?.status === 'error'
              ? withoutFolder(cliErrorMessage(outcome), dir)
              : 'the app could not run the conversion',
          )
        },
      }),
    ),
  )
}

/** The finished file, once nothing in it acts by itself */
export async function safeBytes(command: Command, name: string): Promise<Uint8Array> {
  const bytes = await readFile(command.path(name)).catch(() => null)
  if (!bytes?.length) throw new CommandFailed('the conversion gave no file')
  const outside = await reachesOutside(bytes)
  if (outside) throw new CommandFailed(`the file would hold ${outside}`)
  return new Uint8Array(bytes)
}

function withoutFolder(message: string, dir: string): string {
  const slashed = dir.replaceAll('\\', '/')
  return [dir, slashed, slashed.replaceAll('/', '\\')].reduce(
    (text, folder) => text.replaceAll(`${folder}\\`, '').replaceAll(`${folder}/`, ''),
    message,
  )
}

/** Answers of the writers' tools. Nobody sees them: the work shows its own lines */
export function answers(call: AgentToolCall) {
  const of = (output: string, more: Partial<ToolExecution>): ToolExecution => ({
    output,
    summary: call.name,
    ...more,
  })
  return {
    ok: (output: string) => of(output, { mutated: true }),
    say: (output: string) => of(output, { mutated: false }),
    refuse: (output: string) => of(output, { isError: true, mutated: false }),
  }
}

const SHOWN_PROBLEMS = 20

/** The first ones, one line each */
export function listed(problems: readonly string[]): string {
  const more = problems.length - SHOWN_PROBLEMS
  return (
    problems
      .slice(0, SHOWN_PROBLEMS)
      .map((problem) => `- ${problem}`)
      .join('\n') + (more > 0 ? `\n- and ${more} more` : '')
  )
}

/** A list some models pass as JSON text */
export function listOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  if (typeof value !== 'string') return []
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}
