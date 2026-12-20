/**
 * Hearing on this computer: who speaks when, then what is said. No sound and
 * no word leaves it; the only thing that goes out is the request for the
 * models' files.
 */
import { existsSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { heardStart, type HeardRecord, type HeardText } from '@genoffice/voice-note'
import { SpeechError } from './error'
import type { Sound, Task } from './messages'
import { DIARIZE_MODEL, speechLanguage, TRANSCRIBE_MODEL, type SpeechModel } from './models'
import { Hosts, type StartHost } from './process'
import { SpeechQueue } from './queue'
import { ModelStore, type Fetch } from './store'

export interface SpeechSetup {
  /** The kit for this platform (vendor/speech-kit); it may not be there. */
  kit: string
  /** The folder of `run.mjs`. */
  host: string
  models: string
  olderModels: readonly string[]
  fetch: Fetch
  start: StartHost
}

/** A sound that is heard as one, its files one after another without a hole. */
export interface SoundToHear {
  sounds: readonly Sound[]
  durationMs: number
  /** `ieum-voice-tool`. Not needed when every sound is bare numbers (`raw`). */
  tool?: string
}

export interface NoteToHear extends SoundToHear {
  /** The times at which the recording was interrupted. Nothing is heard across them. */
  gaps: readonly number[]
  /** 'auto', or a code. One the model does not know is 'auto'. */
  language: string
  /** Where the words begin, or go on: `heard.nextMs`, or `transcript.nextMs` of the note. */
  fromMs: number
  /** What an earlier run already gave: nothing, the `start` record, or the voices as well. */
  known: 'nothing' | 'start' | 'voices'
}

export interface HearOptions {
  signal: AbortSignal
  /** How many are ahead in the line. 0: it has begun. */
  onPlace?: (ahead: number) => void
}

export interface HearNoteOptions extends HearOptions {
  /** Takes each record as it comes, in order; the next one waits until it has been put away. */
  onRecord: (record: HeardRecord) => void | Promise<void>
  onProgress?: (progress: { step: 'voices' | 'words'; atMs: number }) => void
}

export class Speech {
  readonly models: ModelStore
  private readonly hosts: Hosts
  private readonly queue = new SpeechQueue()

  constructor(private readonly setup: SpeechSetup) {
    this.models = new ModelStore(setup.models, setup.olderModels, setup.fetch)
    this.hosts = new Hosts(setup.start, join(setup.host, 'run.mjs'))
  }

  /** Whether this computer can hear at all. Looks for a file and loads nothing. */
  available(): boolean {
    return existsSync(join(this.setup.kit, '.stamp'))
  }

  /** Tells whether a recording is going on: hearing then makes way for it. */
  setRecording(recording: boolean): void {
    this.hosts.setRecording(recording)
  }

  /** Ends everything, also what waits. Resolves when no process is left. */
  stopAll(): Promise<void> {
    return this.queue.stopAll()
  }

  /** Ends what may be using them, then deletes the models. */
  async removeModels(models: readonly SpeechModel[]): Promise<void> {
    await this.stopAll()
    await this.models.remove(models)
  }

  /**
   * Writes down a note as the records `heard.json` is made of. When it fails or
   * is stopped, the records given so far are good, and a later run goes on
   * behind them: the result is the one an uninterrupted run would have given.
   */
  async hearNote(note: NoteToHear, options: HearNoteOptions): Promise<void> {
    const { signal, onPlace, onRecord, onProgress } = options
    this.needsEngine()
    const task = {
      ...this.taskFor(note, speechLanguage(note.language)),
      gaps: [...note.gaps],
      fromMs: note.fromMs,
    }
    await this.queue.add(
      async (turn) => {
        const models = await this.modelFiles([DIARIZE_MODEL, TRANSCRIBE_MODEL])
        const write = inOrder(onRecord)
        const step = (name: Task['step'], model: SpeechModel) => {
          onProgress?.({ step: name, atMs: name === 'voices' ? 0 : note.fromMs })
          return write.during(turn, (inStep) =>
            this.hosts.run({ ...task, step: name, model: models.get(model)! }, inStep, (answer) => {
              if (answer.kind !== 'progress') write.add(answer)
              if (answer.kind === 'voices') return
              onProgress?.({
                step: name,
                atMs: answer.kind === 'piece' ? answer.endMs : answer.atMs,
              })
            }),
          )
        }
        try {
          if (note.known === 'nothing') write.add(heardStart(note.fromMs, MODEL_NAMES))
          if (note.known !== 'voices') await step('voices', DIARIZE_MODEL)
          if (note.fromMs < note.durationMs) await step('words', TRANSCRIBE_MODEL)
        } finally {
          await write.written()
        }
      },
      { signal, ...(onPlace && { onPlace }) },
    )
  }

  /** Writes down a sound without asking who speaks. `onPiece` gets every finished piece. */
  async hearWords(
    sound: SoundToHear,
    { signal, onPlace, onPiece }: HearOptions & { onPiece: (piece: HeardText) => void },
  ): Promise<void> {
    this.needsEngine()
    const task = { ...this.taskFor(sound, null), gaps: [], fromMs: 0, step: 'words' as const }
    await this.queue.add(
      async (turn) => {
        const models = await this.modelFiles([TRANSCRIBE_MODEL])
        await this.hosts.run({ ...task, model: models.get(TRANSCRIBE_MODEL)! }, turn, (answer) => {
          if (answer.kind === 'piece') onPiece(answer)
        })
      },
      { signal, ...(onPlace && { onPlace }) },
    )
  }

  private taskFor({ sounds, durationMs, tool = '' }: SoundToHear, language: string | null) {
    const threads = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)))
    return { kit: this.setup.kit, threads, tool, sounds: [...sounds], durationMs, language }
  }

  private needsEngine(): void {
    if (!this.available()) throw new SpeechError('not-available', 'there is no speech engine here')
  }

  /** Looked up when the turn has come: they may have been deleted while the job waited. */
  private async modelFiles(models: readonly SpeechModel[]): Promise<Map<SpeechModel, string>> {
    const files = new Map<SpeechModel, string>()
    for (const model of models) {
      const file = await this.models.find(model)
      if (file === null) throw new SpeechError('no-model', 'a model has not been fetched')
      files.set(model, file)
    }
    return files
  }
}

const nameOf = ({ file, sha256 }: SpeechModel) => ({ file, sha256 })
const MODEL_NAMES = { transcribe: nameOf(TRANSCRIBE_MODEL), diarize: nameOf(DIARIZE_MODEL) }

/** Hands records on one at a time. When one cannot be put away, the step that makes them ends. */
function inOrder(onRecord: HearNoteOptions['onRecord']) {
  const failed = new AbortController()
  let last: Promise<void> = Promise.resolve()
  return {
    add(record: HeardRecord): void {
      last = last.then(() => {
        if (!failed.signal.aborted) return onRecord(record)
      })
      last = last.catch((error) => failed.abort(error))
    },
    during(signal: AbortSignal, step: (signal: AbortSignal) => Promise<void>): Promise<void> {
      return step(AbortSignal.any([signal, failed.signal]))
    },
    /** Everything given so far has been put away. */
    async written(): Promise<void> {
      await last
      failed.signal.throwIfAborted()
    },
  }
}
