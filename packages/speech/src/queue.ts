/**
 * One thing is written down at a time in the whole app, whoever asked: notes
 * and the video editor's captions stand in the same line.
 */

export interface QueueOptions {
  signal: AbortSignal
  /** How many are ahead, at once and whenever it changes. 0: it is this one's turn. */
  onPlace?: (ahead: number) => void
}

interface Waiting {
  go: () => void
  onPlace: (ahead: number) => void
  stop: AbortController
}

export class SpeechQueue {
  /** The first one is running. */
  private readonly line: Waiting[] = []
  private idle: (() => void)[] = []

  /** Runs `work` when its turn comes. The next begins only when its promise has settled. */
  async add<T>(
    work: (signal: AbortSignal) => Promise<T>,
    { signal, onPlace = () => {} }: QueueOptions,
  ): Promise<T> {
    signal.throwIfAborted()
    const stop = new AbortController()
    const pass = () => stop.abort(signal.reason)
    signal.addEventListener('abort', pass, { once: true })
    const one: Waiting = { go: () => {}, onPlace, stop }
    this.line.push(one)
    try {
      if (this.line[0] !== one) {
        const turn = new Promise<void>((go, reject) => {
          one.go = go
          stop.signal.addEventListener('abort', () => reject(stop.signal.reason as Error), {
            once: true,
          })
        })
        onPlace(this.line.indexOf(one))
        await turn
      }
      onPlace(0)
      stop.signal.throwIfAborted()
      return await work(stop.signal)
    } finally {
      signal.removeEventListener('abort', pass)
      this.leave(one)
    }
  }

  /** Ends what is running and what waits; resolves when all of it has ended. */
  async stopAll(): Promise<void> {
    if (this.line.length === 0) return
    const ended = new Promise<void>((done) => this.idle.push(done))
    for (const { stop } of [...this.line].reverse()) {
      stop.abort(new DOMException('Writing down speech was stopped', 'AbortError'))
    }
    await ended
  }

  private leave(one: Waiting): void {
    const at = this.line.indexOf(one)
    this.line.splice(at, 1)
    if (at === 0) this.line[0]?.go()
    for (let i = Math.max(at, 1); i < this.line.length; i++) this.line[i]!.onPlace(i)
    if (this.line.length > 0) return
    for (const done of this.idle) done()
    this.idle = []
  }
}
