import { readFile } from 'node:fs/promises'
import { createConnection, type Socket } from 'node:net'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { RecorderError } from './errors'
import type { Command, RecorderMessage, RefusedWhy } from './protocol'

/** How to reach the recorder that is running: see `native/recorder/src/home.rs`. */
export interface Reach {
  session: string
  pid: number
  channel: string
}

/** `null` when none is named. One that is named may still be dead. */
export async function readReach(home: string): Promise<Reach | null> {
  try {
    const reach = JSON.parse(await readFile(join(home, 'recorder.json'), 'utf8')) as Reach
    const known =
      typeof reach.session === 'string' &&
      typeof reach.pid === 'number' &&
      typeof reach.channel === 'string'
    return known ? reach : null
  } catch {
    return null
  }
}

/** The recorder did not take a command. */
export class RefusedError extends Error {
  constructor(readonly why: RefusedWhy) {
    super(`voice recorder refused: ${why}`)
    this.name = 'RefusedError'
  }
}

export type Attached = Extract<RecorderMessage, { type: 'attached' }>

export interface LineListener {
  message(message: RecorderMessage): void
  closed(): void
}

const ATTACH_WITHIN_MS = 5_000

/** One conversation with a recorder, from the attach to the end of the line. */
export class Line {
  private listener: LineListener | null = null
  private early: RecorderMessage[] = []
  private closed = false
  private next = 1
  private readonly answers = new Map<number, (refused: RefusedWhy | 'gone' | null) => void>()

  private constructor(private readonly socket: Socket) {}

  /** Rejects with `unreachable` when nobody is there, or nobody for this recording. */
  static attach(reach: Reach): Promise<{ line: Line; attached: Attached }> {
    return new Promise((resolve, reject) => {
      const socket = createConnection(reach.channel)
      const line = new Line(socket)
      const timer = setTimeout(() => socket.destroy(), ATTACH_WITHIN_MS)
      socket.setEncoding('utf8')
      // `close` tells the end of the line, whatever ended it
      let nobody = false
      socket.on('error', (error: NodeJS.ErrnoException) => {
        nobody = error.code === 'ENOENT' || error.code === 'ECONNREFUSED'
      })
      socket.on('close', () => {
        clearTimeout(timer)
        reject(new RecorderError('unreachable', nobody))
        line.end()
      })
      createInterface({ input: socket }).on('line', (text) => {
        const message = parse(text)
        if (message?.type === 'attached') {
          clearTimeout(timer)
          resolve({ line, attached: message })
        } else if (message) {
          line.take(message)
        }
      })
      line.write({ type: 'attach', session: reach.session })
    })
  }

  /** From here on somebody hears what comes, beginning with what came already. */
  listen(listener: LineListener): void {
    this.listener = listener
    for (const message of this.early.splice(0)) listener.message(message)
    if (this.closed) listener.closed()
  }

  /** Resolves when the recorder took it. What came of it is in the next status. */
  ask(command: Command): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(new RecorderError('unreachable'))
      const id = this.next++
      this.answers.set(id, (refused) => {
        if (refused === null) resolve()
        else if (refused === 'gone') reject(new RecorderError('unreachable'))
        else reject(new RefusedError(refused))
      })
      this.write({ ...command, id })
    })
  }

  /** Goes, and leaves the recording as it is. */
  close(): void {
    this.listener = null
    this.socket.destroy()
  }

  private write(message: object): void {
    this.socket.write(`${JSON.stringify(message)}\n`)
  }

  private take(message: RecorderMessage): void {
    if (message.type === 'done' || message.type === 'refused') {
      const id = message.id ?? 0
      this.answers.get(id)?.(message.type === 'done' ? null : message.why)
      this.answers.delete(id)
    } else if (this.listener) {
      this.listener.message(message)
    } else {
      this.early.push(message)
    }
  }

  private end(): void {
    this.closed = true
    for (const answer of this.answers.values()) answer('gone')
    this.answers.clear()
    this.listener?.closed()
  }
}

function parse(text: string): RecorderMessage | null {
  try {
    return JSON.parse(text) as RecorderMessage
  } catch {
    return null
  }
}
