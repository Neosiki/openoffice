/**
 * Has one note written down: starts, pauses, goes on, and says how far it is.
 * What is heard is put away by the note; the line of the whole app is `Speech`'s.
 */
import {
  DIARIZE_MODEL,
  SpeechError,
  TRANSCRIBE_MODEL,
  type NoteToHear,
  type Speech,
} from '@genoffice/speech'
import type { HeardRecord } from '@genoffice/voice-note'
import type { HearingState } from '../shared/ipc'
import type { HeardFile } from './work-folders'

export type SpeechForNotes = Pick<Speech, 'available' | 'hearNote'> & {
  models: Pick<Speech['models'], 'missing'>
}

export interface HearingHost {
  /** What to hear next and where it is put, or null when nothing is left. */
  next(): Promise<{ file: HeardFile; note: NoteToHear } | null>
  take(file: HeardFile, record: HeardRecord): Promise<void>
  /** A run came to its end; not called for one that was paused or failed. */
  complete(file: HeardFile): void
  show(state: HearingState): void
}

interface Run {
  stop: AbortController
  ended: Promise<void>
}

export class Hearing {
  state: HearingState = { kind: 'idle' }
  private run: Run | null = null

  constructor(
    private readonly speech: SpeechForNotes,
    private readonly host: HearingHost,
  ) {}

  start(): void {
    if (this.run) return
    const stop = new AbortController()
    const run: Run = { stop, ended: Promise.resolve() }
    this.run = run
    run.ended = this.hear(stop.signal).then((file) => {
      this.run = null
      if (file && !stop.signal.aborted) this.host.complete(file)
    })
  }

  /** Resolves when nothing is heard any more, with a way to go on if something was. */
  async pause(): Promise<() => void> {
    const run = this.run
    if (!run) return () => {}
    run.stop.abort(new DOMException('paused', 'AbortError'))
    await run.ended
    return () => this.start()
  }

  show(state: HearingState): void {
    this.state = state
    this.host.show(state)
  }

  private async hear(signal: AbortSignal): Promise<HeardFile | null> {
    try {
      if (!this.speech.available()) {
        this.show({ kind: 'no-engine' })
        return null
      }
      if ((await this.speech.models.missing([DIARIZE_MODEL, TRANSCRIBE_MODEL])).length > 0) {
        this.show({ kind: 'no-models' })
        return null
      }
      signal.throwIfAborted()
      const next = await this.host.next()
      signal.throwIfAborted()
      if (next) {
        const { file, note } = next
        const again = file === 'redo.json'
        await this.speech.hearNote(note, {
          signal,
          onPlace: (ahead) => this.show({ kind: 'waiting', ahead, again }),
          onProgress: ({ step, atMs }) => this.show({ kind: 'hearing', step, atMs, again }),
          onRecord: (record) => this.host.take(file, record),
        })
      }
      this.show({ kind: 'idle' })
      return next?.file ?? null
    } catch (error) {
      this.show(signal.aborted ? { kind: 'idle' } : whatFailed(error))
      return null
    }
  }
}

function whatFailed(error: unknown): HearingState {
  // Somebody who deletes the models ends everything that uses them.
  if (error instanceof DOMException && error.name === 'AbortError') return { kind: 'no-models' }
  const code = error instanceof SpeechError ? error.code : 'storage'
  return code === 'no-model' ? { kind: 'no-models' } : { kind: 'failed', code }
}
