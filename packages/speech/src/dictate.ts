/**
 * Takes down what the person at this computer is saying, as they say it. One at a
 * time in the whole app: there is one microphone. The process stays for a while
 * with its model, since whoever says one thing soon says another.
 */
import type { Said, Saying, Work } from './messages'
import type { Host, Hosts } from './process'

/** It holds some 150 MB. When nobody speaks again within this time, it goes. */
const KEPT_MS = 5 * 60_000

export interface DictateOptions {
  /** Ends it at once, and nothing more is told. What was told stays. */
  signal: AbortSignal
  onSaying: (saying: Saying) => void
  onSaid: (said: Said) => void
}

export interface Dictating {
  /** 16 kHz, one channel. May come before the model is loaded. */
  add(samples: Int16Array): void
  /** Hears what is left and ends. */
  finish(): void
  /** Settles when all is told and it is over, however it ends. */
  readonly ended: Promise<void>
}

export class Dictations {
  private host: Host | null = null
  private timer: NodeJS.Timeout | undefined
  private last: Dictating | null = null

  constructor(private readonly hosts: Hosts) {}

  /** The one before it is finished first; what is said meanwhile waits. `work` is asked for then. */
  start(work: () => Promise<Work>, { signal, onSaying, onSaid }: DictateOptions): Dictating {
    const before = this.last
    before?.finish()
    let host: Host | null = null
    let isFinished = false
    const waiting: Int16Array[] = []
    const run = async () => {
      await before?.ended.catch(() => {})
      signal.throwIfAborted()
      const task = await work()
      signal.throwIfAborted()
      clearTimeout(this.timer)
      host = this.host ??= this.hosts.open({ waitedFor: true })
      try {
        const over = host.ask(task, signal, (answer) => {
          if (answer.kind === 'saying') onSaying(answer)
          else if (answer.kind === 'said') onSaid(answer)
        })
        for (const samples of waiting.splice(0)) host.tell({ kind: 'sound', samples })
        if (isFinished) host.tell({ kind: 'finish' })
        await over
        this.timer = setTimeout(() => void this.close(), KEPT_MS)
        this.timer.unref()
      } catch (error) {
        // It is still at it, or broken: the next one gets a new process.
        await this.close()
        throw error
      } finally {
        host = null
      }
    }
    const one: Dictating = {
      add: (samples) => {
        if (isFinished) return
        if (host) host.tell({ kind: 'sound', samples })
        else waiting.push(samples)
      },
      finish: () => {
        if (isFinished) return
        isFinished = true
        host?.tell({ kind: 'finish' })
      },
      ended: run().finally(() => {
        isFinished = true
        waiting.length = 0
        if (this.last === one) this.last = null
      }),
    }
    // whoever does not ask how it ended is not told by the process
    one.ended.catch(() => {})
    return (this.last = one)
  }

  /** What was said so far is still written down. */
  finish(): void {
    this.last?.finish()
  }

  /** Ends the process and with it what is being said; resolves when it is gone. */
  async close(): Promise<void> {
    clearTimeout(this.timer)
    const { host } = this
    this.host = null
    await host?.close()
  }
}
