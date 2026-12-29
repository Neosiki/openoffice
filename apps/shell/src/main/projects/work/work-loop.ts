import { AgentLoop, type AgentSkill, type AgentTransport } from '@genoffice/agent-core'
import type { AiSettings } from '@genoffice/ai-provider'
import { registerAiJob } from '@genoffice/electron-utils/ai-activity'
import type { WorkAi, WorkStop } from '@genoffice/project-store/work-api'
import { failedStop } from './stops'
import { exactAi } from '../../../shared/project-ai-pick'
import { createWorkTransport } from './transport'
import type { AiTurnCaller } from '../../../../../docs/src/main/ai-turn'
import type { RunTurn } from './types'

/** What a run without a window needs to reach a model */
export interface WorkAiDeps {
  runTurn: RunTurn
  texts: AiTurnCaller['texts']
  /** The app's settings with this AI as the chosen one; names a provider, never `auto` */
  settings(ai: WorkAi | null): AiSettings
}

/**
 * The settings for the turns of one run. The AI of the first turn, its model and server
 * included, stays for the others: choosing another one in the app meanwhile must not send
 * the rest of a document somewhere else.
 */
export function settingsOfRun(deps: WorkAiDeps, ai: WorkAi | null): () => AiSettings {
  let chosen = ai
  return () => {
    const settings = deps.settings(chosen)
    chosen ??= exactAi(settings, settings.provider)
    return settings
  }
}

export type WorkEnd = { kind: 'stopped'; stop: WorkStop } | { kind: 'parked' }

export interface WorkLoopOptions {
  taskId: string
  ai: WorkAi | null
  signal: AbortSignal
  /** Whether the run may go to the model for the `n`th time */
  mayGoOn(n: number): boolean
  onTurnEnd?(): void
  /** See WorkTransportOptions */
  agentPrograms?: boolean
  /** See AgentLoopOptions */
  askForReply?: boolean
}

/** One agent run from its registration to the end of the last program it started */
export interface WorkLoop {
  /**
   * Gives the agent its tools. What comes back sends it a message and answers with its last
   * words, or with null when the run was cut short
   */
  begin(skill: AgentSkill): (text: string) => Promise<string | null>
  /** Cuts the run short; the first reason stays */
  end(end: WorkEnd): void
  ended(): WorkEnd | null
  agentTurnSince(): number | null
  /** Resolves once nothing of the run is left */
  close(): Promise<void>
}

export const stopped = (stop: WorkStop): WorkEnd => ({ kind: 'stopped', stop })

export function openWorkLoop(deps: WorkAiDeps, options: WorkLoopOptions): WorkLoop {
  const { taskId, signal } = options
  let ended: WorkEnd | null = null
  let loop: AgentLoop | null = null
  let settle: (text: string | null) => void = () => undefined
  let closed: () => void = () => undefined
  const whenClosed = new Promise<void>((resolve) => {
    closed = resolve
  })

  const end = (why: WorkEnd) => {
    ended ??= why
    loop?.cancel()
  }
  const onAbort = () => end(stopped({ why: 'person' }))
  signal.addEventListener('abort', onAbort, { once: true })
  if (signal.aborted) onAbort()
  // the run and not its turns: a turn that is cut off looks like an answer without words
  const unregister = registerAiJob({
    kind: 'document-job',
    group: `task:${taskId}`,
    stop: () => {
      end(stopped({ why: 'ai-off' }))
      return whenClosed
    },
  })

  const transport = createWorkTransport({
    runTurn: deps.runTurn,
    taskId,
    settings: settingsOfRun(deps, options.ai),
    texts: deps.texts,
    ...(options.agentPrograms === undefined ? {} : { agentPrograms: options.agentPrograms }),
  })
  let turns = 0
  const counted: AgentTransport = {
    stream(request, cb) {
      if (options.mayGoOn(++turns)) return transport.stream(request, cb)
      ended ??= stopped(failedStop('no-document', `not done after ${turns - 1} model turns`))
      cb.onError('too many model turns')
      return { cancel: () => undefined }
    },
  }
  const loopOf = (skill: AgentSkill): AgentLoop =>
    new AgentLoop({
      transport: counted,
      skill,
      // `mayGoOn` is the limit; reading for a while between two parts is no standstill
      maxTurns: Infinity,
      maxStallTurns: 0,
      compaction: { disableLlmSummary: true },
      ...(options.askForReply ? { askForReply: true } : {}),
      events: {
        onTurnEnd: () => options.onTurnEnd?.(),
        onDone: ({ text }) => settle(ended ? null : text),
        onError: (message) => {
          ended ??= stopped(transport.failure() ?? failedStop('model', message))
          settle(null)
        },
      },
    })

  return {
    begin(skill) {
      const agent = loopOf(skill)
      loop = agent
      return (text) =>
        ended
          ? Promise.resolve(null)
          : new Promise((resolve) => {
              settle = resolve
              agent.run(text)
            })
    },
    end,
    ended: () => ended,
    agentTurnSince: transport.agentTurnSince,
    async close() {
      signal.removeEventListener('abort', onAbort)
      await transport.idle()
      unregister()
      closed()
    },
  }
}
