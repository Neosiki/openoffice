/**
 * Recording into a document. The app has one recorder, that of the voice notes, and this is one more
 * of its recordings: it goes on when the app is left, and one that a crash cut off is found among
 * the unsaved voice notes. When it ends, its sound becomes an edit of the document. The recorder's
 * own copy is deleted only once the document was saved with it, or closed for good without it.
 */
import type { RecordingInput } from '../../../../../../../pdf/src/shared/ipc'
import type { RecorderRequest, RecorderStatus } from '@genoffice/mobile-bridge/voice'
import type { RecorderEnd } from '../../../voice/host/recorder'
import type { VoiceService } from '../../../voice/host/service'
import { RecordingClock } from './recordingClock'
import { takeSound } from './takeSound'

export type PdfRecorderView =
  | { readonly state: 'off' | 'starting' }
  | {
      /** `held`: it goes on by itself, or asks something (a call, a lost microphone) */
      readonly state: 'recording' | 'paused' | 'held'
      readonly id: string
      readonly durationMs: number
    }
  /** Over: its sound is on the way into the document */
  | { readonly state: 'ending'; readonly id: string }

/** Why a recording did not begin: the recorder's own word, or `busy` when a voice note has it. */
export class RecorderBusy extends Error {
  constructor() {
    super('a voice note is being recorded')
    this.name = 'RecorderBusy'
  }
}

export interface EndedRecording {
  /** Null: nothing was recorded, or its sound could not be read; then it stays a voice note. */
  readonly recording: RecordingInput | null
  readonly failed: boolean
  /** When it ended without being asked to */
  readonly why: RecorderEnd | null
}

export type PdfRecorderVoice = Pick<VoiceService, 'folders' | 'bridge' | 'newRecording'> &
  Partial<Pick<VoiceService, 'changed'>> & {
    readonly desk: Pick<
      VoiceService['desk'],
      | 'view'
      | 'look'
      | 'begin'
      | 'send'
      | 'resume'
      | 'finishBroken'
      | 'subscribe'
      | 'onEnded'
      | 'watch'
    >
  }

const MIME = 'audio/ogg'

export class PdfRecorder {
  view: PdfRecorderView = { state: 'off' }
  private readonly clock = new RecordingClock()
  private readonly listeners = new Set<() => void>()
  private readonly leave: readonly (() => void)[]
  /** The recorder is asked for its time often while this one runs. */
  private unwatch: (() => void) | null = null
  /** The recording that runs, or is on its way into the document */
  private current: { id: string; startedMs: number } | null = null
  /** The start on its way: the recorder may be waiting for the person to allow the microphone. */
  private start: { recalled: boolean; readonly over: Promise<void> } | null = null
  /** Ended recordings the recorder still has a copy of */
  private readonly copies = new Set<string>()

  constructor(
    private readonly voice: PdfRecorderVoice,
    /** The recording has ended: it goes into the document, or the person is told. */
    private readonly ended: (end: EndedRecording) => void,
    /** What a recording is called until somebody names it, and the name of its file without an end */
    private readonly nameOf: (startedMs: number) => string,
    private readonly now: () => number = () => performance.now(),
  ) {
    const { desk } = voice
    this.leave = [
      desk.subscribe(() => this.look()),
      desk.onEnded((session, why) => void this.finish(session, why)),
    ]
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  readonly getView = (): PdfRecorderView => this.view

  private show(view: PdfRecorderView): void {
    this.view = view
    for (const listener of [...this.listeners]) listener()
  }

  /** Rejects with `RecorderBusy`, or with the recorder's refusal. */
  async begin(microphone: string | null = null): Promise<void> {
    if (this.current || this.view.state !== 'off') return
    const { desk } = this.voice
    this.show({ state: 'starting' })
    const before = this.start?.over
    let end = () => {}
    const own = { recalled: false, over: new Promise<void>((done) => (end = done)) }
    this.start = own
    try {
      // one that was recalled has to be out of the recorder first
      await before
      if (own.recalled) return
      await desk.look()
      if (own.recalled) return
      // It would answer with the recording that runs, whoever began it.
      if (desk.view.live) throw new RecorderBusy()
      const startedMs = Date.now()
      const id = await desk.begin(this.voice.newRecording('auto'), microphone)
      if (own.recalled) return await this.drop(id)
      this.current = { id, startedMs }
      this.unwatch = desk.watch()
      this.look()
    } catch (error) {
      if (own.recalled) return
      this.show({ state: 'off' })
      throw error
    } finally {
      if (this.start === own) this.start = null
      end()
    }
  }

  /** Takes back a start that is on its way: it is off at once, and nothing of it is kept or told. */
  recall(): void {
    if (this.view.state !== 'starting') return
    if (this.start) this.start.recalled = true
    else if (this.current) {
      // begun, and the recorder has said nothing of it yet
      const { id } = this.current
      this.current = null
      this.unwatch?.()
      this.unwatch = null
      this.start = { recalled: true, over: this.drop(id).catch(() => {}) }
    }
    this.show({ state: 'off' })
  }

  /** Ends a recording that nobody waits for any more, and deletes it. */
  private async drop(id: string): Promise<void> {
    const { desk } = this.voice
    let stop = () => {}
    const over = new Promise<void>((done) => {
      stop = desk.onEnded((session) => session === id && done())
    })
    try {
      await desk.send({ type: 'finish' })
      await over
      await this.discard(id)
    } finally {
      stop()
    }
  }

  /** Pause, go on, answer after a break. After `finish` the end comes by itself, through `ended`. */
  async send(request: RecorderRequest): Promise<void> {
    if (!this.current) return
    const { desk } = this.voice
    if (!this.isGone()) await desk.send(request)
    else if (request.type === 'finish') await desk.finishBroken(this.current.id)
    else if (request.type === 'resume') await desk.resume(this.current.id)
  }

  /** The recorder died. It is begun again by itself, or by the person. */
  private isGone(): boolean {
    const { live, recorder } = this.voice.desk.view
    return !live && !!this.current && recorder?.interrupted === this.current.id
  }

  /** What the recorder says of this recording; null while it says nothing. */
  status(): RecorderStatus | null {
    const { live } = this.voice.desk.view
    return live && live.session === this.current?.id ? live.status : null
  }

  /** The recording and its time now, for a stroke that begins; null while nothing is recorded. */
  stamp(): { id: string; ms: number } | null {
    const ms = this.current && this.clock.read(this.now())
    return ms === null || !this.current ? null : { id: this.current.id, ms }
  }

  private look(): void {
    const { live } = this.voice.desk.view
    if (this.current && this.isGone()) {
      this.clock.tell(0, false, this.now())
      const durationMs = 'durationMs' in this.view ? this.view.durationMs : 0
      this.show({ state: 'held', id: this.current.id, durationMs })
      return
    }
    if (!this.current || live?.session !== this.current.id || !live.status) return
    const { state, durationMs } = live.status
    this.clock.tell(durationMs, state === 'recording', this.now())
    const { id } = this.current
    if (state === 'finished') this.show({ state: 'ending', id })
    else {
      const shown = state === 'recording' || state === 'paused' ? state : 'held'
      this.show({ state: shown, id, durationMs })
    }
  }

  private async finish(session: string, why: RecorderEnd | null): Promise<void> {
    if (session !== this.current?.id) return
    const { id, startedMs } = this.current
    this.clock.tell(0, false, this.now())
    this.show({ state: 'ending', id })
    let recording: RecordingInput | null = null
    let failed = false
    try {
      const sound = await takeSound(this.voice.bridge, id)
      if (sound) {
        const name = this.nameOf(startedMs)
        const { bytes, durationMs } = sound
        recording = {
          id,
          name,
          createdMs: startedMs,
          durationMs,
          // Characters no file system takes would be lost when the file is saved from a viewer.
          fileName: `${name.replace(/[\\/:*?"<>|\p{Cc}]+/gu, '-').trim()}.opus`,
          mime: MIME,
          bytes,
        }
        this.copies.add(id)
      } else await this.discard(id)
    } catch {
      failed = true
    }
    this.unwatch?.()
    this.unwatch = null
    this.current = null
    this.ended({ recording, failed, why })
    this.show({ state: 'off' })
  }

  /** Ended recordings the recorder still has a copy of. */
  held(): readonly string[] {
    return [...this.copies]
  }

  /** These may be in no file: the recorder's copies stay, among the unsaved voice notes. */
  letGo(ids: readonly string[]): void {
    for (const id of ids) this.copies.delete(id)
  }

  /** The document was saved, with these recordings in it: the recorder's copies are not needed. */
  async saved(ids: readonly string[]): Promise<void> {
    for (const id of ids) if (this.copies.delete(id)) await this.discard(id)
  }

  /**
   * The document is closed. What was recorded and is not in it was taken out by the person, or goes
   * with the changes they chose not to keep. A recording that still runs goes on, as a voice note.
   */
  async close(): Promise<void> {
    this.recall()
    for (const stop of this.leave) stop()
    this.unwatch?.()
    this.unwatch = null
    this.listeners.clear()
    const left = [...this.copies]
    this.copies.clear()
    for (const id of left) await this.discard(id)
  }

  /** One that cannot be deleted now stays among the unsaved voice notes. */
  private async discard(id: string): Promise<void> {
    await this.voice.folders.discard(id).catch(() => {})
    this.voice.changed?.()
  }
}
