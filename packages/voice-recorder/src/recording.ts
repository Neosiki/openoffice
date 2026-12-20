import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { recorderEnv } from './app'
import { errorOfExit, RecorderError, type RecorderErrorCode } from './errors'
import { Line, readReach, type Attached, type Reach } from './line'
import type { Command, Finished, Notice, RecorderMessage, RecordingStatus } from './protocol'

/** What has to be known to start a recorder. */
export interface RecorderHost {
  /**
   * The app's folder for voice notes. A recording lies in `sessions/<name>`, and
   * beside that the recorder keeps `recorder.json` and `recorder.lock`.
   */
  home: string
  /** from `findRecorderProgram` and `readyRecorderProgram` */
  program: string
  /** from `relaunchCommand` */
  relaunch: string[]
  /** from `mayUseMicrophone` */
  mayUseMicrophone(): Promise<boolean>
}

export interface RecordingOrder {
  /** the name of the folder: letters, digits and hyphens, a UUID for example */
  session: string
  /**
   * The id of the microphone the screen shows as the one to be used. A recording
   * that lost it goes back to it when it returns. Null is whatever the system
   * offers, and then there is none to go back to.
   */
  microphone: string | null
}

interface RecordingEvents {
  /** ten times a second */
  status: [RecordingStatus]
  notice: [Notice]
  /** the last one; the recorder has gone, or is about to */
  finished: [Finished]
  /** the recorder died, and is being started again */
  interrupted: []
  resumed: []
  /** It could not be started again. What was recorded is in the folder. */
  lost: [RecorderErrorCode]
  /** the recorder has been silent for longer than it should, or speaks again */
  stalled: [boolean]
}

const START_WITHIN_MS = 30_000
/** How long after its death, and after each failure, a recorder is started again. */
const REVIVE_AFTER_MS = [0, 300, 1_000, 2_000, 3_000, 5_000, 5_000, 5_000, 5_000]
const LOOK_EVERY_MS = 5_000
/** More than one look without a word: that one may be the computer waking up. */
const TOO_QUIET = 3

/** Starts the program and waits until it can be reached. */
async function launch(host: RecorderHost, order: RecordingOrder, resume: boolean): Promise<Reach> {
  const args = ['record', '--home', host.home, '--session', order.session]
  args.push('--app', String(process.pid), '--relaunch', JSON.stringify(host.relaunch))
  if (order.microphone !== null) args.push('--microphone', order.microphone)
  if (resume) args.push('--resume')
  const child = spawn(host.program, args, {
    // Together with the second start the program makes by itself, this is what
    // lets it outlive the app.
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    cwd: host.home,
    env: recorderEnv(process.env),
  })
  child.unref()
  const error = await new Promise<RecorderErrorCode | null>((resolve) => {
    const timer = setTimeout(() => resolve('unreachable'), START_WITHIN_MS)
    const end = (error: RecorderErrorCode | null): void => {
      clearTimeout(timer)
      resolve(error)
    }
    child.once('error', () => end('unreachable'))
    child.once('exit', (code) => end(code === 0 ? null : errorOfExit(code)))
  })
  if (error) throw new RecorderError(error)
  const reach = await readReach(host.home)
  if (reach?.session !== order.session) throw new RecorderError('unreachable')
  return reach
}

/**
 * Begins a recording in a folder that holds none yet. Rejects with a
 * `RecorderError`: `busy` when another one runs, `not-allowed` when the app may
 * not use the microphone.
 */
export async function startRecording(
  host: RecorderHost,
  order: RecordingOrder,
): Promise<Recording> {
  if (!(await host.mayUseMicrophone())) throw new RecorderError('not-allowed')
  return Recording.attach(host, await launch(host, order, false))
}

/**
 * The recording that is running, or null. Call it when the app starts: the
 * recorder may have outlived the last one, and may have started this one.
 * Rejects with `unreachable` when there is one that does not answer.
 */
export async function findRecording(host: RecorderHost): Promise<Recording | null> {
  const reach = await readReach(host.home)
  if (!reach) return null
  for (let tries = 1; ; tries++) {
    try {
      return await Recording.attach(host, reach)
    } catch (e) {
      if ((e instanceof RecorderError && e.nobody) || !isRunning(reach.pid)) return null
      if (tries === 3) throw e
    }
  }
}

/**
 * Goes on in the folder of a recorder that died. A running `Recording` does this
 * by itself; this is for a person who asks for it after `lost`.
 */
export async function resumeRecording(
  host: RecorderHost,
  order: RecordingOrder,
): Promise<Recording> {
  if (!(await host.mayUseMicrophone())) throw new RecorderError('not-allowed')
  return Recording.attach(host, await launch(host, order, true))
}

/**
 * A recording that is running, seen from the app. It goes on without this
 * object, and when its recorder dies this object starts another one.
 */
export class Recording extends EventEmitter<RecordingEvents> {
  readonly session: string
  /** the newest one */
  status: RecordingStatus
  /** set once it has ended */
  ended: Finished | null = null
  private readonly order: RecordingOrder
  private over = false
  /** looks since the last word of the recorder */
  private quiet = 0
  private readonly watch: NodeJS.Timeout

  private constructor(
    private readonly host: RecorderHost,
    private line: Line,
    private pid: number,
    attached: Attached,
  ) {
    super()
    this.session = attached.session
    this.status = attached.status
    this.order = { session: attached.session, microphone: attached.microphone }
    this.watch = setInterval(() => this.look(), LOOK_EVERY_MS)
    this.watch.unref()
  }

  static async attach(host: RecorderHost, reach: Reach): Promise<Recording> {
    const { line, attached } = await Line.attach(reach)
    const recording = new Recording(host, line, attached.pid, attached)
    // After whoever waits for it had the time to listen.
    setImmediate(() => recording.hear(line))
    return recording
  }

  pause(): Promise<void> {
    return this.ask({ type: 'pause' })
  }

  /**
   * Goes on after a pause or the question after a long sleep, or tries the
   * microphone again at once.
   */
  resume(): Promise<void> {
    return this.ask({ type: 'resume' })
  }

  /** Ends it and keeps everything. It has ended when `finished` comes. */
  finish(): Promise<void> {
    return this.ask({ type: 'finish' })
  }

  /** The answers to `ask-after-break`, with the `confirmFromMs` that was shown. */
  keepRecording(confirmFromMs: number): Promise<void> {
    return this.ask({ type: 'keep-recording', confirmFromMs })
  }

  discardAndFinish(confirmFromMs: number): Promise<void> {
    return this.ask({ type: 'discard-and-finish', confirmFromMs })
  }

  /**
   * The app is about to end on purpose. The recording goes on for ten minutes
   * and is then finished, and the app is not started again.
   */
  async leave(): Promise<void> {
    // a recorder that is gone starts nothing either
    await this.ask({ type: 'leave' }).catch(() => {})
    this.detach()
  }

  /** Stops listening. The recording goes on. */
  detach(): void {
    this.over = true
    clearInterval(this.watch)
    this.line.close()
  }

  private ask(command: Command): Promise<void> {
    return this.line.ask(command)
  }

  private hear(line: Line): void {
    if (this.over) return
    line.listen({
      message: (message) => this.take(message),
      closed: () => void this.cutOff(),
    })
  }

  private take(message: RecorderMessage): void {
    if (this.quiet >= TOO_QUIET) this.emit('stalled', false)
    this.quiet = 0
    if (message.type === 'status') {
      this.status = message.status
      this.emit('status', message.status)
    } else if (message.type === 'notice') {
      this.emit('notice', message.notice)
    } else if (message.type === 'finished') {
      this.end({ reason: message.reason, complete: message.complete })
    }
  }

  private end(finished: Finished): void {
    if (this.over) return
    this.detach()
    this.ended = finished
    this.status = { ...this.status, state: 'finished', saving: false }
    this.emit('finished', finished)
  }

  private look(): void {
    this.quiet++
    if (this.quiet === TOO_QUIET) this.emit('stalled', true)
  }

  /** The line closed, and nobody said why. */
  private async cutOff(): Promise<void> {
    let error: RecorderErrorCode = 'unreachable'
    for (const [tries, wait] of REVIVE_AFTER_MS.entries()) {
      await pause(wait)
      const finished = await this.readEnd()
      if (this.over) return
      if (finished) return this.end(finished)
      if (tries === 0) this.emit('interrupted')
      try {
        const { line, attached } = await Line.attach(await this.reachAgain())
        if (this.over) return line.close()
        this.line = line
        this.pid = attached.pid
        this.status = attached.status
        this.emit('resumed')
        return this.hear(line)
      } catch (e) {
        error = e instanceof RecorderError ? e.code : 'internal'
      }
    }
    this.detach()
    this.emit('lost', error)
  }

  /** The recorder that still lives and only lost the line, or a new one. */
  private async reachAgain(): Promise<Reach> {
    const reach = await readReach(this.host.home)
    if (reach?.session === this.session && reach.pid === this.pid && isRunning(reach.pid)) {
      return reach
    }
    return launch(this.host, this.order, true)
  }

  /** It may have finished just as the line closed. */
  private async readEnd(): Promise<Finished | null> {
    try {
      const path = join(this.host.home, 'sessions', this.session, 'session.json')
      const session = JSON.parse(await readFile(path, 'utf8')) as {
        state?: string
        finishReason?: Finished['reason']
      }
      if (session.state !== 'finished') return null
      return { reason: session.finishReason ?? 'recovered', complete: true }
    } catch {
      return null
    }
  }
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
