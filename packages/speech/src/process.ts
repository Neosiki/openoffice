/** Runs one step of a job in a process of its own (host/run.mjs) and passes on what it says. */
import { constants, setPriority } from 'node:os'
import { SpeechError } from './error'
import { effortOf } from './effort'
import type { Message, Task, Work } from './messages'

/** The part of a child process that is needed, the same for Electron's and Node's. */
export interface HostProcess {
  pid(): number | undefined
  onSpawn(handler: () => void): void
  send(task: Task): void
  onMessage(handler: (message: Message) => void): void
  onExit(handler: (code: number | null) => void): void
  kill(): void
}

export type StartHost = (script: string) => HostProcess

export type Answer = Exclude<Message, { kind: 'end' } | { kind: 'error' }>

/** A process that was killed is given this long to be gone. */
const GONE_MS = 5000

/** Below what the person works with; still lower while a recording must not miss a thing. */
const priorityOf = (recording: boolean): number =>
  recording ? constants.priority.PRIORITY_LOW : constants.priority.PRIORITY_BELOW_NORMAL

export class Hosts {
  private recording = false
  private readonly running = new Set<HostProcess>()

  constructor(
    private readonly start: StartHost,
    private readonly script: string,
  ) {}

  /** Whether a recording is going on, now and for what starts later. */
  setRecording(recording: boolean): void {
    this.recording = recording
    for (const host of this.running) this.lower(host)
  }

  private lower(host: HostProcess): void {
    const pid = host.pid()
    try {
      if (pid !== undefined) setPriority(pid, priorityOf(this.recording))
    } catch {
      // Mac and Linux do not let a program take back a lower priority. The next one starts right.
    }
  }

  /**
   * Resolves when the step is done and its process is gone, with its memory.
   * Stopping ends the process at once; the tool it reads sound through ends
   * with it, since nobody takes what it writes.
   */
  async run(work: Work, signal: AbortSignal, onAnswer: (answer: Answer) => void): Promise<void> {
    signal.throwIfAborted()
    const host = this.start(this.script)
    this.running.add(host)
    const gone = new Promise<number | null>((done) => host.onExit(done))
    let resolve = () => {}
    let reject = (_error: unknown) => {}
    const ended = new Promise<void>((yes, no) => {
      resolve = yes
      reject = no
    })
    let over = false
    const stop = () => reject(signal.reason as Error)
    signal.addEventListener('abort', stop, { once: true })
    host.onMessage((message) => {
      if (signal.aborted || over) return
      if (message.kind === 'end') resolve()
      else if (message.kind === 'error') {
        reject(new SpeechError(message.code, `hearing failed: ${message.why}`))
      } else onAnswer(message)
    })
    void gone.then((code) =>
      reject(new SpeechError('engine', `the process that hears ended (${code})`)),
    )
    host.onSpawn(() => this.lower(host))
    try {
      host.send({ ...work, ...effortOf(this.recording) })
      await ended
    } finally {
      signal.removeEventListener('abort', stop)
      host.kill()
      let timer: NodeJS.Timeout | undefined
      const late = new Promise<void>((done) => (timer = setTimeout(done, GONE_MS)))
      await Promise.race([gone, late])
      clearTimeout(timer)
      this.running.delete(host)
      over = true
    }
  }
}
