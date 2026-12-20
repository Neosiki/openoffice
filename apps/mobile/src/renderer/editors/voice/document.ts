/**
 * One voice note in the editor's place: the start screen, the recording, or the note
 * with one history for everything a person does to it.
 */
import {
  absorbHeard,
  addRecord,
  DocError,
  draftOf,
  NoteHistory,
  withRedo,
  writeNoteToSend,
  type Heard,
  type NoteKey,
  type VoiceNote,
} from '@genoffice/voice-note'
import { voiceFileTrouble, VoiceRefusal, type HearingState } from '@genoffice/mobile-bridge/voice'
import type { MobileDocSession } from '@genoffice/mobile-bridge/transport'
import type { EditorHost } from '../editorKind'
import { isFull, VOICE_NOTE_EXT, withoutExtension } from './host/files'
import type { HearingFailure } from './host/hearer'
import type { OpenDoc, VoiceService } from './host/service'
import type { NoteHearing } from '@genoffice/voice-note'
import type { MobileStringKey } from '../../i18n/strings'

export interface NoteView {
  readonly note: VoiceNote
  readonly title: string
  /** there is a file of the person's */
  readonly saved: boolean
  readonly dirty: boolean
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly hearing: NoteHearing<HearingFailure>
  readonly heard: Heard | null
  readonly unsavedSound: 'recording' | 'append' | null
  readonly justRecorded: boolean
  readonly readOnly: boolean
  readonly damaged: boolean
  readonly leftOut: boolean
}

export type VoiceScreen =
  | { readonly screen: 'opening' }
  | { readonly screen: 'start'; readonly nothingRecorded: boolean }
  | { readonly screen: 'recording' }
  | { readonly screen: 'note'; readonly view: NoteView }
  | { readonly screen: 'failed'; readonly why: MobileStringKey }

const DRAFT_EVERY_MS = 2_000

const two = (n: number): string => String(n).padStart(2, '0')

/** `Recording 2026-12-20 14.30`, in the time of this phone. */
export function recordingWhen(createdAt: string): string {
  const at = new Date(createdAt)
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`
  return `${day} ${two(at.getHours())}.${two(at.getMinutes())}`
}

/** Why a recording did not begin, as the person is told. */
export function whyNotRecording(error: unknown): MobileStringKey {
  switch (error instanceof VoiceRefusal ? error.word : '') {
    case 'not-allowed':
      return 'voiceFailNotAllowed'
    case 'disk':
      return 'voiceFailDisk'
    case 'not-available':
      return 'voiceFailNoRecorder'
    default:
      return isFull(error) ? 'voiceFailDisk' : 'voiceFailStart'
  }
}

export class VoiceDocument {
  screen: VoiceScreen = { screen: 'opening' }
  private readonly listeners = new Set<() => void>()
  private readonly stops: (() => void)[] = []
  private open: OpenDoc | null = null
  private history: NoteHistory | null = null
  private heard: Heard | null = null
  private redo: Heard | null = null
  private tookRedo = false
  private steps = 0
  /** The file holds another state than the history was told: the person went on during a save. */
  private apart = false
  private justRecorded: string | null = null
  /** it shows this recording while it runs */
  private session: string | null = null
  private draftTimer: ReturnType<typeof setTimeout> | null = null
  private mayDrop = false
  /** It was opened from the unsaved recordings: the app knows it by no file, but there is one. */
  private ownFile = false
  private gone = false
  private saving: Promise<boolean> | null = null

  constructor(
    readonly service: VoiceService,
    readonly host: EditorHost,
    private docSession: MobileDocSession,
  ) {
    this.stops.push(
      service.desk.onEnded((session) => {
        if (session === this.session) void this.recordingEnded(session)
      }),
    )
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  readonly getScreen = (): VoiceScreen => this.screen

  get language(): string {
    return this.open?.doc.saved.manifest.language ?? 'auto'
  }

  private show(screen: VoiceScreen): void {
    if (this.gone) return
    this.screen = screen
    for (const listener of [...this.listeners]) listener()
  }

  // ---- opening -------------------------------------------------------------------

  /**
   * `find` gives the key of the note, or null for a new one. One recording at a time: while one
   * runs, a new note shows that.
   */
  async begin(find: () => Promise<NoteKey | null>): Promise<void> {
    const { desk } = this.service
    try {
      const key = await find()
      await desk.look()
      const live = desk.view.live?.session ?? null
      if (live !== null && (key === null || (await this.service.isRecorded(key)))) {
        return this.showRecording(live)
      }
      if (key === null) return this.show({ screen: 'start', nothingRecorded: false })
      await this.take(key)
      this.showNote()
      this.open?.doc.goOn()
    } catch (error) {
      this.show({ screen: 'failed', why: whyNotOpen(error) })
    }
  }

  private showRecording(session: string): void {
    this.session = session
    // What was changed is kept beside the recording, so leaving this screen asks nothing.
    this.host.markDirty(false)
    this.show({ screen: 'recording' })
  }

  private async take(key: NoteKey): Promise<void> {
    const open = await this.service.open(key)
    if (this.gone) return this.service.leave(open, true)
    this.open = open
    const { doc } = open
    this.ownFile = 'session' in key
    this.read()
    doc.on('hearing', (hearing) => {
      // A person stopped "transcribe again": what it had is thrown away.
      const before = this.view?.hearing
      if (hearing.kind === 'idle' && before?.kind === 'hearing' && before.again) this.redo = null
      this.showNote()
    })
    doc.on('record', (file, record) => {
      if (file === 'redo.json') {
        this.redo = addRecord(this.redo, record)
        return this.takeRedo()
      }
      this.heard = addRecord(this.heard, record)
      if (this.heard && this.history) absorbHeard(this.history, this.heard)
      this.showNote()
    })
    doc.on('reloaded', () => {
      this.read()
      this.showNote()
    })
  }

  /** The note as `doc` has it now. The history begins anew: old steps would bring back other sound. */
  private read(): void {
    const { doc } = this.open!
    this.history = new NoteHistory(doc.now, doc.edited === null)
    this.heard = doc.heard
    this.redo = doc.redo
    this.tookRedo = this.apart = false
    this.takeRedo()
    this.tellDirty()
  }

  private get view(): NoteView | null {
    return this.screen.screen === 'note' ? this.screen.view : null
  }

  private get dirty(): boolean {
    return this.apart || (this.history?.dirty ?? false)
  }

  /** The app asks before it closes a document that is dirty. Without a file nothing is lost by it. */
  private tellDirty(): void {
    this.host.markDirty(this.dirty && this.open?.doc.path != null)
  }

  private showNote(): void {
    const { open, history } = this
    if (!open || !history) return
    const { doc } = open
    const { note, canUndo, canRedo } = history
    const title = doc.path
      ? withoutExtension(this.service.files.nameOf(doc.path))
      : this.host.translate('voiceRecordingName', { when: recordingWhen(note.manifest.createdAt) })
    this.show({
      screen: 'note',
      view: {
        note,
        title,
        saved: doc.path !== null,
        dirty: this.dirty,
        canUndo,
        canRedo,
        hearing: doc.hearing.state,
        heard: this.heard,
        unsavedSound: doc.unsavedSound,
        justRecorded: this.justRecorded !== null,
        readOnly: doc.readOnly,
        damaged: Object.values(doc.issues ?? {}).some((issue) => issue !== null),
        leftOut: doc.leftOut,
      },
    })
  }

  // ---- recording -------------------------------------------------------------------

  /** Null when it began, or why it did not. */
  async record(microphone: string | null, language: string): Promise<MobileStringKey | null> {
    const note = this.service.newRecording(language)
    return this.beginRecording(() => this.service.desk.begin(note, microphone))
  }

  /** [Continue recording]: what was recorded is added to the end of this note. */
  async recordMore(microphone: string | null): Promise<MobileStringKey | null> {
    const doc = this.open?.doc
    if (!doc) return 'voiceFailStart'
    await this.writeDraft()
    return this.beginRecording(() =>
      doc.recordMore((onto) => {
        const { createdAt } = this.service.newRecording(onto.language)
        const note = { ...onto, kind: 'append' as const, createdAt, savedPath: null }
        return this.service.desk.begin(note, microphone)
      }),
    )
  }

  private async beginRecording(begin: () => Promise<string>): Promise<MobileStringKey | null> {
    try {
      this.showRecording(await begin())
      return null
    } catch (error) {
      return whyNotRecording(error)
    }
  }

  private async recordingEnded(session: string): Promise<void> {
    this.session = null
    this.show({ screen: 'opening' })
    try {
      if (this.open) await this.open.doc.reload()
      else await this.take({ session })
      const doc = this.open?.doc
      if (!doc) return
      if (await this.service.isEmpty(session)) {
        if (await doc.discardRecording(session)) return this.showNote()
        this.open = this.history = null
        return this.show({ screen: 'start', nothingRecorded: true })
      }
      this.justRecorded = session
      doc.waitForDecision(true)
      this.read()
      this.showNote()
    } catch (error) {
      // It stays in its folder and in the list of unsaved recordings.
      this.show({ screen: 'failed', why: whyNotOpen(error) })
    }
  }

  /** [Later], or the question was closed. */
  async keepForLater(): Promise<void> {
    this.justRecorded = null
    this.showNote()
    this.service.changed()
    await this.open?.doc.decided()
  }

  /** [Discard], after the person was asked twice. Only the recording that just ended goes. */
  async discard(): Promise<boolean> {
    const { justRecorded, open } = this
    if (justRecorded === null || !open) return false
    try {
      const isLeft = await open.doc.discardRecording(justRecorded)
      this.justRecorded = null
      if (isLeft) this.showNote()
      else {
        this.open = this.history = null
        this.show({ screen: 'start', nothingRecorded: false })
      }
      this.service.changed()
      return true
    } catch {
      return false
    }
  }

  // ---- what the person changes -----------------------------------------------------

  /** Edits that follow one another with the same `group` are undone together. */
  edit(next: VoiceNote, group?: string): void {
    if (!this.open?.doc.readOnly && this.history?.edit(next, group)) this.stepped()
  }
  undo(): void {
    if (this.history?.undo()) this.stepped()
  }
  redoStep(): void {
    if (this.history?.redo()) this.stepped()
  }

  private stepped(): void {
    this.steps++
    this.tellDirty()
    if (this.dirty) this.draftTimer ??= setTimeout(() => void this.writeDraft(), DRAFT_EVERY_MS)
    else {
      this.dropTimer()
      void this.open?.doc.dropDraft().catch(() => {})
    }
    this.showNote()
  }

  private dropTimer(): void {
    if (this.draftTimer) clearTimeout(this.draftTimer)
    this.draftTimer = null
  }

  /** Keeps what has not been kept yet, for after a crash. */
  async writeDraft(): Promise<void> {
    const { open, history } = this
    if (!this.draftTimer || !open || !history) return
    this.dropTimer()
    try {
      await open.doc.keepDraft(draftOf(history.note), this.tookRedo)
    } catch {
      // The disk does not take it now; it is tried again as long as it is needed.
      if (this.dirty && !this.gone) {
        this.draftTimer ??= setTimeout(() => void this.writeDraft(), DRAFT_EVERY_MS)
      }
    }
  }

  /** The whole sound was heard again: that replaces the text, as one edit. */
  private takeRedo(): void {
    const { history, redo } = this
    if (!redo || !history || this.open?.doc.readOnly) return
    const next = withRedo(history.note, redo)
    if (next === history.note) return
    this.redo = null
    this.tookRedo = true
    history.edit(next)
    this.stepped()
  }

  // ---- writing down ------------------------------------------------------------------

  /** `fetch`: the person's leave to fetch what is missing first. */
  async goOnHearing(fetch: { wifiOnly: boolean } | null = null): Promise<void> {
    const { open } = this
    if (!open) return
    open.hearer.fetch = fetch
    await open.doc.goOnHearing()
  }
  async stopHearing(): Promise<void> {
    await this.open?.doc.stopHearing()
  }
  get engine(): HearingState {
    return this.service.board.state
  }

  // ---- the file ------------------------------------------------------------------------

  /** Asks for a place when there is none, and never writes over somebody else's version. */
  save(asNew: boolean): Promise<boolean> {
    this.saving ??= this.saveNow(asNew).finally(() => (this.saving = null))
    return this.saving
  }

  private async saveNow(asNew: boolean): Promise<boolean> {
    const { open, history, steps, host } = this
    if (!open || !history || open.doc.readOnly) return false
    const { doc } = open
    const { files, bridge } = this.service
    this.dropTimer()
    try {
      const conflict = await doc.conflict()
      const mayWrite = this.ownFile || this.docSession.writable
      const own = !asNew && !conflict && mayWrite ? doc.path : null
      if (conflict === 'changed-elsewhere') host.showToast(host.translate('voiceChangedElsewhere'))
      const name = this.view?.title ?? ''
      const picked = own === null ? await bridge.pickPlace(`${name}${VOICE_NOTE_EXT}`) : null
      const path = own ?? picked?.key
      if (!path) {
        if (this.dirty) this.draftTimer ??= setTimeout(() => void this.writeDraft(), DRAFT_EVERY_MS)
        return false
      }
      const { soundMissing } = await doc.save(draftOf(history.note), path, this.tookRedo)
      if (picked) {
        this.docSession = await bridge.savedAs(this.docSession.sessionId, path)
        this.ownFile = false
        host.updateSession({ session: this.docSession, dirty: false, isUntitled: false })
        await files.refreshNames().catch(() => {})
      }
      if (soundMissing) host.showToast(host.translate('voiceSoundMissing'))
    } catch (error) {
      const full = isFull(error)
      host.showToast({
        message: host.translate(full ? 'voiceSaveNoSpace' : 'voiceSaveFailed'),
        tone: 'error',
      })
      if (this.dirty) this.draftTimer ??= setTimeout(() => void this.writeDraft(), DRAFT_EVERY_MS)
      return false
    }
    doc.dirty = false
    this.tookRedo = false
    this.apart = this.steps !== steps
    if (!this.apart) history.markSaved()
    else this.draftTimer ??= setTimeout(() => void this.writeDraft(), DRAFT_EVERY_MS)
    if (this.justRecorded !== null) {
      this.justRecorded = null
      void doc.decided()
    }
    this.tellDirty()
    this.showNote()
    this.service.changed()
    return true
  }

  /** Hands a copy to another app, with its sound and everything else. */
  async share(): Promise<void> {
    const { open, history, host } = this
    if (!open || !history) return
    const name = `${this.view?.title ?? ''}${VOICE_NOTE_EXT}`
    const choice = { sound: true, items: true }
    try {
      await open.doc.copyToSend(draftOf(history.note), ({ note, base, sounds }) =>
        this.service.files.share(name, (sink) =>
          writeNoteToSend({ note, choice, base, sounds, sink }),
        ),
      )
    } catch (error) {
      host.showToast({
        message: host.translate(isFull(error) ? 'voiceSaveNoSpace' : 'voiceShareFailed'),
        tone: 'error',
      })
    }
  }

  /** The person said that the changes may go. */
  dropChanges(): void {
    this.mayDrop = true
  }

  dispose(): void {
    const { open, history } = this
    const unkept = this.draftTimer !== null && !this.mayDrop
    this.dropTimer()
    this.gone = true
    this.stops.forEach((stop) => stop())
    if (!open) return
    // It is kept first: closing takes its turn after that.
    if (unkept && history) void open.doc.keepDraft(draftOf(history.note), this.tookRedo)
    this.service.leave(open, !this.mayDrop && this.dirty)
  }
}

function whyNotOpen(error: unknown): MobileStringKey {
  const code = (error as { code?: unknown } | null)?.code
  if (code === 'not-a-note') return 'voiceFailNotANote'
  if (code === 'too-large') return 'voiceFailTooLarge'
  const isGone = error instanceof DocError && error.code === 'file-gone'
  if (isGone || voiceFileTrouble(error) === 'gone') return 'voiceFailGone'
  return 'voiceFailUnreadable'
}
