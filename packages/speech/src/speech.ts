/**
 * Hearing on this computer: who speaks when, what is said, and whether two of
 * the voices are one person. No sound and no word leaves it; the only thing
 * that goes out is the request for the models' files.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  heardStart,
  type HeardAlike,
  type HeardRecord,
  type HeardText,
  type Stretch,
} from '@genoffice/voice-note'
import { ALIKE_LIMIT_MS, alikeGroupsOf, alikePlan, PAUSE_MS } from './alike'
import { Dictations, type DictateOptions, type Dictating } from './dictate'
import { canHearBeside } from './effort'
import { SpeechError } from './error'
import { Listener } from './listener'
import type { Comparison, Said, Saying, Sound, Work } from './messages'
import { DIARIZE_MODEL, speechLanguage, transcribeModel, type SpeechModel } from './models'
import { Hosts, type Answer, type StartHost } from './process'
import { SpeechQueue } from './queue'
import { ModelStore, type Fetch } from './store'

export interface SpeechSetup {
  /** The kit for this platform (vendor/speech-kit), which tells voices apart; it may not be there. */
  kit: string
  /** The program that writes down speech (`ieum-voice-tool`), and what stands before its arguments. Empty: there is none. */
  ear: readonly string[]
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
  /** One that `speechLanguage` knows. Not asked while the sound `grows`. */
  language: string
  /** Where the words begin, or go on: `heard.nextMs`, or `transcript.nextMs` of the note. */
  fromMs: number
  /** What an earlier run already gave: nothing, the `start` record, or the voices as well. */
  known: 'nothing' | 'start' | 'voices'
  /**
   * Whether to find out which voices are one person: before the words, or only
   * that and nothing else. Left out, it is not looked for.
   */
  alike?: 'first' | 'only'
  /** The voices an earlier run found. Needed when they are `known`, and for `alike`. */
  stretches?: readonly Stretch[]
  /** The name of a recording. What was heard of it with `grows` is found again by it. */
  recording?: string
  /**
   * It is still being recorded, and more is to come behind `durationMs`. Who speaks is told only
   * when all of it is there; until then a process of its own remembers what it heard, if the sound
   * is there from its beginning. A run after the end goes on from it (`known: 'start'`) and gives
   * what it would have given alone. The words need the voices and take little time: they come then.
   *
   * Nobody waits for this. It does not begin while anything else is heard, and ends for
   * whatever comes: with an `AbortError`, both times.
   */
  grows?: true
}

export interface HearOptions {
  signal: AbortSignal
  /** How many are ahead in the line. 0: it has begun. */
  onPlace?: (ahead: number) => void
}

export interface HearNoteOptions extends HearOptions {
  /** Takes each record as it comes, in order; the next one waits until it has been put away. */
  onRecord: (record: HeardRecord) => void | Promise<void>
  onProgress?: (progress: { step: 'voices' | 'words' | 'alike'; atMs: number }) => void
}

export class Speech {
  readonly models: ModelStore
  private readonly hosts: Hosts
  private readonly queue = new SpeechQueue()
  private listener: Listener | null = null
  private readonly dictations: Dictations
  private isRecording = false

  constructor(private readonly setup: SpeechSetup) {
    this.models = new ModelStore(setup.models, setup.olderModels, setup.fetch)
    this.hosts = new Hosts(setup.start, join(setup.host, 'run.mjs'))
    this.dictations = new Dictations(this.hosts)
  }

  /** Whether this computer can write down a note. Looks for files and loads nothing. */
  available(): boolean {
    return this.canWrite() && existsSync(join(this.setup.kit, '.stamp'))
  }

  /** Whether it can write down speech, without telling who speaks. */
  canWrite(): boolean {
    return this.setup.ear.length > 0
  }

  /** Tells whether a recording is going on: hearing then makes way for it. */
  setRecording(recording: boolean): void {
    this.isRecording = recording
    this.hosts.setRecording(recording)
    if (recording) this.dictations.finish()
  }

  /** Ends everything, also what waits. Resolves when no process is left. */
  async stopAll(): Promise<void> {
    await Promise.all([this.queue.stopAll(), this.listener?.close(), this.dictations.close()])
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
   *
   * Which voices are one person comes as the record `alike`, when it is asked
   * for. The note is complete without it: when that is stopped, fails or takes
   * too long there is no such record, and the job still ends well.
   */
  async hearNote(note: NoteToHear, options: HearNoteOptions): Promise<void> {
    const { signal, onPlace, onRecord, onProgress } = options
    const { grows = false } = note
    this.needs(this.available())
    const task = {
      ...this.taskFor(note),
      gaps: [...note.gaps],
      fromMs: note.fromMs,
      grows,
    }
    await this.queue.add(
      async (turn) => {
        const only = note.alike === 'only'
        const writes = !only && !grows
        const writer = writes ? transcribeModel(task.language) : null
        const models = await this.modelFiles([DIARIZE_MODEL, ...(writer ? [writer] : [])])
        const write = inOrder(onRecord)
        let { stretches } = note
        const step = (name: 'voices' | 'words', model: SpeechModel) => {
          onProgress?.({ step: name, atMs: name === 'voices' ? 0 : note.fromMs })
          const work = {
            ...{ ...task, step: name, model: models.get(model)! },
            ...(name === 'words' && stretches && { stretches }),
          }
          const onAnswer = (answer: Answer) => {
            if (answer.kind === 'compared' || isDictated(answer)) return
            if (answer.kind !== 'progress') write.add(answer)
            if (answer.kind === 'voices') {
              stretches = answer.stretches
              return
            }
            onProgress?.({ step: name, atMs: answer.kind === 'piece' ? answer.endMs : answer.atMs })
          }
          return write.during(turn, (inStep) => {
            if (name === 'words') return this.hosts.run(work, inStep, onAnswer)
            if (grows) return this.listen(note, work, inStep)
            return this.findVoices(note, work, inStep, onAnswer)
          })
        }
        const alike = async () => {
          await write.written()
          if (!stretches || turn.aborted) return
          onProgress?.({ step: 'alike', atMs: 0 })
          const record = await this.findAlike(task, models.get(DIARIZE_MODEL)!, stretches, turn)
          try {
            if (record) await onRecord(record)
          } catch {
            // It could not be put away. Whatever else the disk does not take is told of as ever.
          }
        }
        if (only) return alike()
        try {
          if (note.known === 'nothing') {
            write.add(heardStart(note.fromMs, modelNames(transcribeModel(task.language))))
          }
          if (note.known !== 'voices') await step('voices', DIARIZE_MODEL)
          if (note.alike === 'first') await alike()
          if (writer && note.fromMs < note.durationMs) {
            // Without them the note would end up empty and done.
            if (!stretches) throw new TypeError('the voices that are known were not given')
            await step('words', writer)
          }
        } finally {
          await write.written()
        }
      },
      { signal, makesWay: grows, ...(onPlace && { onPlace }) },
    )
  }

  /** Hears who speaks in a recording that goes on. Nothing is told of it yet. */
  private async listen(
    { recording, sounds }: NoteToHear,
    work: Work,
    signal: AbortSignal,
  ): Promise<void> {
    // Voices are told apart in all of a note. Of one that is gone on with only the new sound is here.
    if (recording === undefined || sounds[0]?.startMs !== 0) return
    let { listener } = this
    if (!listener?.isOpen || listener.recording !== recording) {
      await listener?.close()
      signal.throwIfAborted()
      listener = this.listener = new Listener(recording, this.hosts)
    }
    await listener.more(work, signal)
    signal.throwIfAborted()
  }

  /** From where `listen` has got to in this recording, or from the beginning. */
  private async findVoices(
    { recording, known, durationMs }: NoteToHear,
    work: Work,
    signal: AbortSignal,
    onAnswer: (answer: Answer) => void,
  ): Promise<void> {
    const { listener } = this
    if (listener?.isOpen && listener.recording === recording) {
      try {
        // When nothing of it is known any more, that was another state of this sound.
        if (known === 'start' && listener.heardMs <= durationMs) {
          return await listener.rest(work, signal, onAnswer)
        }
      } catch (error) {
        if (signal.aborted) throw error
      } finally {
        await listener.close()
      }
    }
    await this.hosts.run(work, signal, onAnswer)
  }

  /** Never fails. Null: it did not come to an answer. */
  private async findAlike(
    task: Omit<Work, 'step' | 'model'>,
    model: string,
    stretches: readonly Stretch[],
    turn: AbortSignal,
  ): Promise<HeardAlike | null> {
    const plan = alikePlan(stretches)
    if (!plan) return { kind: 'alike', groups: [] }
    const compared: Comparison[] = []
    const limit = AbortSignal.timeout(ALIKE_LIMIT_MS)
    const alike = { ...plan, pauseMs: PAUSE_MS }
    try {
      await this.hosts.run(
        { ...task, step: 'alike', model, alike },
        AbortSignal.any([turn, limit]),
        (answer) => {
          if (answer.kind === 'compared') compared.push(answer)
        },
      )
    } catch {
      // Out of time, what was found by then counts. Anything else says nothing about the rest.
      if (turn.aborted || !limit.aborted || compared.length === 0) return null
    }
    return { kind: 'alike', groups: alikeGroupsOf(plan, compared, stretches) }
  }

  /** Writes down a sound without asking who speaks. `onPiece` gets every finished piece. */
  async hearWords(
    sound: SoundToHear & { language: string },
    { signal, onPlace, onPiece }: HearOptions & { onPiece: (piece: HeardText) => void },
  ): Promise<void> {
    this.needs(this.canWrite())
    const task = { ...this.taskFor(sound), gaps: [], fromMs: 0, step: 'words' as const }
    const writer = transcribeModel(task.language)
    await this.queue.add(
      async (turn) => {
        const models = await this.modelFiles([writer])
        await this.hosts.run({ ...task, model: models.get(writer)! }, turn, (answer) => {
          if (answer.kind === 'piece') onPiece(answer)
        })
      },
      { signal, ...(onPlace && { onPlace }) },
    )
  }

  /**
   * Takes down what is being said. It does not stand in the line, where an hour of
   * recording may be ahead: it runs beside that when there is room, and is refused
   * (`busy`) when there is not, or while something is recorded.
   *
   * No sound of it is written to a file.
   */
  dictate(language: string, options: DictateOptions): Dictating {
    this.needs(this.canWrite())
    if (this.isRecording || (this.queue.isBusy && !canHearBeside())) {
      throw new SpeechError('busy', 'there is no room to take dictation now')
    }
    return this.dictations.start(async () => {
      const task = this.taskFor({ sounds: [], durationMs: 0, language })
      const writer = transcribeModel(task.language)
      const models = await this.modelFiles([writer])
      return { ...task, step: 'dictate', model: models.get(writer)!, gaps: [], fromMs: 0 }
    }, options)
  }

  private taskFor({ sounds, durationMs, tool = '', ...sound }: SoundToHear & { language: string }) {
    const { kit, ear } = this.setup
    const language = speechLanguage(sound.language) ?? sound.language
    return { kit, ear: [...ear], tool, sounds: [...sounds], durationMs, language }
  }

  private needs(isThere: boolean): void {
    if (!isThere) throw new SpeechError('not-available', 'there is no speech engine here')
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

const isDictated = (answer: Answer): answer is Saying | Said =>
  answer.kind === 'saying' || answer.kind === 'said'

const nameOf = ({ file, sha256 }: SpeechModel) => ({ file, sha256 })
const modelNames = (writer: SpeechModel) => ({
  transcribe: nameOf(writer),
  diarize: nameOf(DIARIZE_MODEL),
})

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
