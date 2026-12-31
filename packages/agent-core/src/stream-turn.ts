import type { AgentStreamCallbacks, AgentToolCall, AgentToolResult } from './types'
import type {
  IpcStreamChunk,
  IpcStreamErrorCause,
  IpcSubscriptionUsage,
} from './electron-transport'

/**
 * Silence watchdog of a turn: the main process re-arms it with keepalive
 * pings on wire activity, so firing means the turn is dead (main-process stall,
 * lost chunks) and the run must fail instead of leaving the UI busy forever.
 * Longer than the main-process idle timeout (180s) so that one (localized) wins.
 */
export const IPC_STREAM_SILENCE_TIMEOUT_MS = 240_000

export interface StreamTurnHooks {
  /** end the turn at its source: nothing was heard of it for too long */
  cancel(): void
  /** the turn is over; no chunk is taken any more */
  onSettled?(): void
  /** structured copy of a failure, right before `onError` gets its message */
  onFailure?(message: string, cause: IpcStreamErrorCause | undefined, chunk?: IpcStreamChunk): void
  unknownErrorText(): string
  timeoutText(): string
  causeText(cause: IpcStreamErrorCause, carried: string | undefined): string
  /** takes the result of a tool that arrived as an `acp-tool-call` chunk */
  sendLiveToolResult?(callId: string, result: AgentToolResult): Promise<unknown>
  onSubscriptionUsage?(usage: IpcSubscriptionUsage[]): void
  onInputTruncated?(): void
}

/** One model turn on the receiving side: chunks in, the loop's callbacks out */
export interface StreamTurn {
  /** start watching for silence */
  arm(): void
  receive(chunk: IpcStreamChunk): void
  fail(message: string, cause?: IpcStreamErrorCause, chunk?: IpcStreamChunk): void
  /** a tool an ACP agent waits for inside its turn; silence does not count meanwhile */
  liveTool(
    toolCall: AgentToolCall,
    deliver?: (result: AgentToolResult) => Promise<unknown>,
  ): Promise<AgentToolResult>
}

/** What every transport over `IpcStreamChunk`s shares, whether they cross a window's bridge or not */
export function receiveStreamTurn(cb: AgentStreamCallbacks, hooks: StreamTurnHooks): StreamTurn {
  let settled = false
  let silenceTimer: ReturnType<typeof setTimeout> | undefined
  let inFlightLiveTools = 0

  const settle = () => {
    settled = true
    clearTimeout(silenceTimer)
    hooks.onSettled?.()
  }
  const fail: StreamTurn['fail'] = (message, cause, chunk) => {
    if (settled) return
    settle()
    try {
      hooks.onFailure?.(message, cause, chunk)
    } catch {
      // a broken listener must not leave the run without its error
    }
    cb.onError(message)
  }
  const arm = () => {
    clearTimeout(silenceTimer)
    if (inFlightLiveTools > 0) return
    silenceTimer = setTimeout(() => {
      hooks.cancel()
      fail(hooks.timeoutText(), { kind: 'timeout' })
    }, IPC_STREAM_SILENCE_TIMEOUT_MS)
  }

  const runLiveTool = async (toolCall: AgentToolCall): Promise<AgentToolResult> => {
    const failed = (output: string): AgentToolResult => ({
      id: toolCall.id,
      name: toolCall.name,
      output,
      isError: true,
    })
    if (!cb.onLiveToolCall) return failed('Tool execution is not available in this panel')
    try {
      return await cb.onLiveToolCall(toolCall)
    } catch (err) {
      return failed(err instanceof Error ? err.message : String(err))
    }
  }
  const liveTool: StreamTurn['liveTool'] = async (toolCall, deliver) => {
    inFlightLiveTools++
    clearTimeout(silenceTimer)
    try {
      const result = await runLiveTool(toolCall)
      // a result that cannot be handed over is the agent's to miss, not the run's to fail
      await deliver?.(result).catch(() => undefined)
      return result
    } finally {
      inFlightLiveTools = Math.max(0, inFlightLiveTools - 1)
      if (!settled) arm()
    }
  }

  const receive = (chunk: IpcStreamChunk): void => {
    if (settled) return
    if (chunk.type === 'acp-tool-call') {
      const { callId, toolCall } = chunk
      if (!callId || !toolCall) return
      void liveTool(toolCall, async (result) => hooks.sendLiveToolResult?.(callId, result))
      return
    }
    if (chunk.type === 'done') {
      settle()
      if (chunk.stopReason) cb.onStopReason?.(chunk.stopReason)
      cb.onDone(
        chunk.acpNative || chunk.solar
          ? {
              ...(chunk.acpNative ? { acpNative: true } : {}),
              ...(chunk.solar ? { solar: true } : {}),
            }
          : undefined,
      )
      return
    }
    if (chunk.type === 'error') {
      if (!chunk.errorCode) {
        fail(chunk.error ?? hooks.unknownErrorText(), undefined, chunk)
        return
      }
      const cause: IpcStreamErrorCause = {
        kind: chunk.errorCode,
        ...(chunk.errorProvider ? { provider: chunk.errorProvider } : {}),
        ...(chunk.errorResetsAt !== undefined ? { resetsAt: chunk.errorResetsAt } : {}),
        ...(chunk.errorFreeCode ? { freeCode: chunk.errorFreeCode } : {}),
        ...(chunk.errorProgram ? { program: chunk.errorProgram } : {}),
      }
      fail(hooks.causeText(cause, chunk.error), cause, chunk)
      return
    }
    // Any other chunk, a 'ping' or a kind this build predates included, proves the run is alive.
    arm()
    if (chunk.type === 'delta') cb.onDelta(chunk.text ?? '')
    else if (chunk.type === 'reasoning') {
      if (chunk.text) cb.onReasoning?.(chunk.text)
    } else if (chunk.type === 'tool-call') {
      if (chunk.toolCall) cb.onToolCall(chunk.toolCall)
    } else if (chunk.type === 'usage') {
      if (chunk.usage) cb.onUsage?.(chunk.usage)
    } else if (chunk.type === 'subscription-usage') {
      if (chunk.subscriptionUsage) hooks.onSubscriptionUsage?.(chunk.subscriptionUsage)
    } else if (chunk.type === 'input-truncated') hooks.onInputTruncated?.()
  }

  return { arm, receive, fail, liveTool }
}
