import { randomUUID } from 'node:crypto'
import {
  contextWarningFor,
  receiveStreamTurn,
  type AgentStreamRequest,
  type AgentTransport,
  type IpcStreamErrorCause,
} from '@genoffice/agent-core'
import { localContextLimit, type AiSettings } from '@genoffice/ai-provider'
import type { WorkStop } from '@genoffice/project-store/work-api'
import type { AiTurnCaller } from '../../../../../docs/src/main/ai-turn'
import { stopOfTurn } from './stops'
import type { RunTurn } from './types'

export interface WorkTransportOptions {
  runTurn: RunTurn
  /** The task the turns belong to: the shell's checks and the running-work list go by it */
  taskId: string
  /** Read before every turn; see `settingsOfRun` */
  settings(): AiSettings
  texts: AiTurnCaller['texts']
  /** False: a provider that runs only as an agent program refuses (it takes no request without a person's run) */
  agentPrograms?: boolean
}

export interface WorkTransport extends AgentTransport {
  /** Why the last turn failed; null when it did not */
  failure(): WorkStop | null
  /** When the running turn of an agent program began: it calls its tools inside one turn */
  agentTurnSince(): number | null
  /** Resolves once every turn it started is over, its program included */
  idle(): Promise<void>
}

/** Texts for the loop only: the screen words a stop from its kind */
const textOf = (cause: IpcStreamErrorCause): string => `The AI run stopped: ${cause.kind}`

/** Model turns of work the main process runs without a window, through the gate every turn passes */
export function createWorkTransport(options: WorkTransportOptions): WorkTransport {
  const sessionId = randomUUID()
  const running = new Set<Promise<void>>()
  let failure: WorkStop | null = null
  let agentSince: number | null = null

  /**
   * Nobody is there to say yes to a request close to the model's window, so it is not sent. A
   * window nobody knows is no limit: the assumed one is smaller than any prompt of a project
   */
  const tooLarge = (request: AgentStreamRequest, settings: AiSettings): boolean => {
    const limit = request.skipContextGate ? undefined : localContextLimit(settings)
    return (
      !!limit?.known &&
      !!contextWarningFor(request.system, request.messages, request.tools, limit.limit, limit.known)
    )
  }

  return {
    failure: () => failure,
    agentTurnSince: () => agentSince,
    async idle() {
      while (running.size > 0) await Promise.all(running)
    },
    stream(request, cb) {
      failure = null
      const settings = options.settings()
      const provider = settings.provider === 'auto' ? undefined : settings.provider
      if (tooLarge(request, settings)) {
        const cause: IpcStreamErrorCause = { kind: 'context-limit' }
        failure = stopOfTurn({ message: textOf(cause), cause })
        cb.onError(textOf(cause))
        return { cancel: () => undefined }
      }
      const requestId = randomUUID()
      const startedAt = Date.now()
      let controller: AbortController | null = null
      let cancelled = false
      const cancel = () => {
        cancelled = true
        controller?.abort()
      }
      const turn = receiveStreamTurn(cb, {
        cancel,
        onSettled: () => {
          agentSince = null
        },
        onFailure: (message, cause, chunk) => {
          if (request.skipContextGate) return
          failure = stopOfTurn({ message, cause, refusedBy: chunk?.refusedBy, provider })
        },
        unknownErrorText: () => 'The AI run failed',
        timeoutText: () => textOf({ kind: 'timeout' }),
        causeText: textOf,
      })
      turn.arm()
      const run = options
        .runTurn(
          {
            requestId,
            sessionId,
            settings,
            system: request.system,
            messages: request.messages,
            tools: request.tools,
            ...(request.interactive && options.agentPrograms !== false
              ? { interactive: true as const }
              : {}),
            ...(request.solarOnly ? { solarOnly: true as const } : {}),
          },
          {
            owner: { taskId: options.taskId },
            texts: options.texts,
            send: (chunk) => turn.receive(chunk),
            watch(of) {
              controller = of
              if (cancelled) of.abort()
              return () => {
                controller = null
              }
            },
            runAcpTool: (toolCall) => {
              agentSince = startedAt
              return turn.liveTool(toolCall)
            },
          },
        )
        .then(
          () => turn.fail('The AI turn ended without an answer'),
          (error: unknown) => turn.fail(error instanceof Error ? error.message : String(error)),
        )
      const tracked = run.finally(() => running.delete(tracked))
      running.add(tracked)
      return { cancel }
    },
  }
}
