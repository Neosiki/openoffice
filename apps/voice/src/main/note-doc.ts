/**
 * One open note: where its sound lies, what is in its file, what the engine has
 * heard since, and what a person changed. It writes the file and decides when a
 * work folder may go.
 *
 * Two rules stand behind everything here. Text the engine hears is kept without
 * asking: piece by piece in the work folder, and in the file when it is done,
 * stopped or closed, as long as nothing a person changed waits to be saved. And
 * sound goes into a file only because a person saved it: a recording that was
 * added to a note stays outside of the note's file until then.
 */
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import type { NoteToHear, Sound } from '@genoffice/speech'
import {
  addRecord,
  bytesSource,
  createNote,
  nextSoundFile,
  removeSound,
  withHeard,
  withSoundLengths,
  type AudioSegment,
  type Gap,
  type Heard,
  type HeardRecord,
  type NewSegment,
  type OpenedNote,
  type VoiceNote,
} from '@genoffice/voice-note'
import type { HearingState } from '../shared/ipc'
import { compose, withDraft, withStopped, type AddedSound, type Layer } from './compose'
import { Hearing, type SpeechForNotes } from './hearing'
import {
  FileBytes,
  findSounds,
  holdsSound,
  readNoteFile,
  sameParts,
  sameStamp,
  stampOf,
  writeNoteFile,
} from './note-file'
import type { SoundPlace, VoiceTool } from './voice-tool'
import {
  SOUND_FOR_ENGINE,
  type Base,
  type Draft,
  type FileStamp,
  type FolderNote,
  type HeardFile,
  type WorkFolders,
} from './work-folders'

export type NoteKey = { path: string } | { session: string }

export interface DocHost {
  folders: WorkFolders
  tool: VoiceTool
  speech: SpeechForNotes
  /** A recording is being written there; the folder is not ours to read yet. */
  isLive(session: string): boolean
  /**
   * An opened sound file as the engine can read it. What was recorded needs no
   * such step. `scratch` is where a decoded copy may lie; it goes with the folder.
   */
  soundForEngine(
    sound: { segment: AudioSegment; place: Required<SoundPlace> },
    scratch: string,
  ): Promise<SoundPlace & Pick<Sound, 'raw'>>
}

export type DocErrorCode =
  /** the file was changed by somebody else since it was read */
  | 'changed-elsewhere'
  | 'file-gone'
  /** what was written does not hold the sound; nothing was deleted */
  | 'not-written'
  | 'not-possible'

/** Names no file. */
export class DocError extends Error {
  constructor(readonly code: DocErrorCode) {
    super(`voice note: ${code}`)
    this.name = 'DocError'
  }
}

interface DocEvents {
  record: [HeardFile, HeardRecord]
  hearing: [HearingState]
  /** The note was put together anew, with other sound: load it again. */
  reloaded: []
}

interface Folder {
  name: string
  note: FolderNote
}

/** Where a sound of the note lies: in the note file, or in a work folder. */
export interface DocSound {
  segment: AudioSegment
  /** null: it cannot be read */
  place: Required<SoundPlace> | null
}

const samePath = (a: string, b: string): boolean => {
  const [x, y] = [resolve(a), resolve(b)]
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y
}

const extensionOf = (file: string): string => extname(file).slice(1).toLowerCase() || 'opus'

export class NoteDoc extends EventEmitter<DocEvents> {
  path: string | null = null
  /** What belongs in the file: the text as it was last saved, and what was heard since. */
  saved!: VoiceNote
  /** The same with the changes of a person that were kept but not saved. Null: there are none. */
  edited: VoiceNote | null = null
  heard: Heard | null = null
  redo: Heard | null = null
  /** The person has changed something that is not saved. */
  dirty = false
  readonly hearing: Hearing

  private opened: OpenedNote | null = null
  private stamp: FileStamp | null = null
  /** The folder of a note that has no file yet. */
  private root: Folder | null = null
  /** Recordings that were added and are not in the file yet, oldest first. */
  private added: Folder[] = []
  /** Where text goes: the newest folder, or one made for a saved note. */
  private work: Folder | null = null
  private making: Promise<Folder> | null = null
  /** Sound outside of the file, by its name in the note. */
  private outside = new Map<string, FileBytes>()
  /** The person stopped the writing down. */
  private stopped = false
  /** It is being written down again, from the beginning. */
  private again = false
  /** A recording just ended and the person has not said yet what becomes of it. */
  private undecided = false
  private last: Promise<unknown> = Promise.resolve()

  private constructor(private readonly host: DocHost) {
    super()
    this.hearing = new Hearing(host.speech, {
      next: () => this.nextToHear(),
      take: (file, record) => this.take(file, record),
      complete: () => void this.turn(() => this.keepText()).catch(() => {}),
      show: (state) => this.emit('hearing', state),
    })
  }

  static async open(host: DocHost, key: NoteKey): Promise<NoteDoc> {
    const doc = new NoteDoc(host)
    await doc.build('path' in key ? { path: key.path } : await doc.whereIs(key.session))
    return doc
  }

  // ---- putting it together ---------------------------------------------------

  /** A recording that was added to a note opens that note, if it is still the same one. */
  private async whereIs(session: string): Promise<{ path: string } | { root: Folder }> {
    const note = await this.host.folders.readNote(session)
    if (!note) throw new DocError('file-gone')
    const { base } = note
    if (base && 'sessionId' in base) {
      const root = await this.host.folders.readNote(base.sessionId)
      if (root) return { root: { name: base.sessionId, note: root } }
    }
    const path = pathOf(note)
    if (path !== null) {
      const there = await readNoteFile(path).catch(() => null)
      if (there?.opened.note.manifest.id === note.id) return { path }
    }
    // What it was added to is gone: what was recorded stands alone.
    return { root: { name: session, note } }
  }

  private async build(from: { path: string } | { root: Folder }): Promise<void> {
    const { folders } = this.host
    this.outside = new Map()
    this.opened = this.stamp = this.root = this.path = null
    let base: VoiceNote
    let mine: (folder: Folder) => boolean
    const layers: Layer[] = []
    /** names of sounds that are in use */
    const taken: string[] = []

    if ('path' in from) {
      const { path } = from
      const disk = await readNoteFile(path)
      base = await this.withLengths(path, disk.opened)
      this.path = path
      this.opened = disk.opened
      this.stamp = disk.stamp
      taken.push(...disk.opened.archive.entries.map(({ name }) => name))
      const { id } = base.manifest
      mine = ({ note }) => {
        const own = pathOf(note)
        // A file that was moved or renamed outside of the app takes its folders along.
        return note.id === id && own !== null && (samePath(own, path) || !existsSync(own))
      }
    } else {
      const { root } = from
      const { segments, items, gaps } = await this.partOf(root, taken, null)
      const { createdAt, language, id } = root.note
      const made = createNote({ segments, createdAt, language, items, gaps })
      base = { ...made, manifest: { ...made.manifest, id } }
      this.root = root
      mine = ({ note }) =>
        note.base !== undefined && 'sessionId' in note.base && note.base.sessionId === root.name
    }

    const all = this.opened?.readOnly ? [] : (await folders.list()).filter(mine)
    const text = this.root ?? all.find(({ note }) => note.kind === 'transcribe') ?? null
    if (text) layers.push({ added: null, ...(await this.textOf(text)) })
    this.added = []
    const waiting = all
      .filter(({ name, note }) => note.kind === 'append' && !this.host.isLive(name))
      .sort((a, b) => fromMs(a) - fromMs(b) || a.note.createdAt.localeCompare(b.note.createdAt))
    for (const folder of waiting) {
      if (await this.isInFile(folder)) continue
      const added = await this.partOf(folder, taken, base)
      layers.push({ added, ...(await this.textOf(folder)) })
      this.added.push(folder)
    }

    this.work = this.added.at(-1) ?? text
    const { saved, edited } = compose(base, layers)
    this.stopped = this.work?.note.stopped ?? saved.transcript.state === 'stopped'
    this.saved = withStopped(saved, this.stopped)
    this.edited = edited && withStopped(edited, this.stopped)
    const heard = layers.at(-1)?.heard ?? null
    // One that lags behind the note, or begins after it, cannot be gone on with.
    const { nextMs } = saved.transcript
    this.heard = heard && heard.fromMs <= nextMs && heard.nextMs >= nextMs ? heard : null
    this.redo = this.work && (await folders.readHeard(this.work.name, 'redo.json'))
    this.again = this.redo !== null
  }

  private async textOf({ name }: Folder): Promise<Pick<Layer, 'heard' | 'draft'>> {
    const { folders } = this.host
    return {
      heard: await folders.readHeard(name, 'heard.json'),
      draft: await folders.readDraft(name),
    }
  }

  /** The sound of a folder. After other sound it gets names that are not taken. */
  private async partOf(
    { name, note }: Folder,
    taken: string[],
    before: VoiceNote | null,
  ): Promise<AddedSound> {
    const { folders, tool } = this.host
    const session = note.kind === 'import' ? null : await tool.recover(folders.dir(name))
    const sounds: NonNullable<FolderNote['audio']> = session?.audio ?? note.audio ?? []
    const segments: NewSegment[] = []
    for (const { file: inFolder, durationMs, originalName } of sounds) {
      const file = before ? nextSoundFile(before, extensionOf(inFolder), taken) : inFolder
      taken.push(file)
      this.outside.set(file, await FileBytes.of(folders.file(name, ...inFolder.split('/'))))
      const source = session ? 'recorded' : 'imported'
      segments.push({ file, durationMs, source, ...(originalName && { originalName }) })
    }
    const lengthMs = segments.reduce((sum, { durationMs }) => sum + durationMs, 0)
    const items = (await folders.readItems(name)).map((item) => ({
      ...item,
      atMs: Math.min(item.atMs, lengthMs),
    }))
    const gaps: Gap[] = session?.gaps ?? []
    return { segments, startedAt: session?.startedAt ?? note.createdAt, items, gaps }
  }

  /**
   * The app may die after it wrote an added recording into the file and before
   * it noted that down. Adding it again would double it.
   */
  private async isInFile(folder: Folder): Promise<boolean> {
    if (!this.opened || !this.path) return false
    if (this.opened.note.manifest.durationMs <= fromMs(folder)) return false
    const { folders, tool } = this.host
    const { audio } = await tool.recover(folders.dir(folder.name))
    const sounds = audio.map(({ file }) =>
      FileBytes.of(folders.file(folder.name, ...file.split('/'))),
    )
    const found = await findSounds(this.opened, await Promise.all(sounds))
    if (!found || found.length === 0) return false
    await folders.soundIsSaved(folder.name, this.path, false)
    return true
  }

  /** A note that lost its manifest lost the lengths of its sound with it. */
  private async withLengths(path: string, opened: OpenedNote): Promise<VoiceNote> {
    const lengths = new Map<string, number>()
    for (const file of opened.unmeasured) {
      const range = opened.sounds.get(file)
      if (!range) continue
      const place = { path, at: range.start, length: range.end - range.start }
      // One that cannot be measured does not keep the others from being heard.
      const [length = 0] = await this.host.tool.measure([place]).catch(() => [])
      lengths.set(file, length)
    }
    return lengths.size > 0 ? withSoundLengths(opened.note, lengths) : opened.note
  }

  // ---- what it is ------------------------------------------------------------

  /** Made by a newer version of the app. */
  get readOnly(): boolean {
    return this.opened?.readOnly ?? false
  }

  /** The note as the person sees it, up to a moment ago. */
  get now(): VoiceNote {
    return this.edited ?? this.saved
  }

  get issues(): OpenedNote['issues'] | null {
    return this.opened?.issues ?? null
  }

  /** Sound that is in no file yet, and whether it was added to a note that was there before. */
  get unsavedSound(): 'recording' | 'append' | null {
    if (this.added.length > 0) return 'append'
    return this.root ? 'recording' : null
  }

  /** The folders whose sound this note shows. */
  get sessions(): string[] {
    return [this.root, ...this.added].flatMap((folder) => (folder ? [folder.name] : []))
  }

  sounds(): DocSound[] {
    return this.saved.manifest.audio.map((segment) => {
      const outside = this.outside.get(segment.file)
      if (outside) return { segment, place: { path: outside.path, at: 0, length: outside.size } }
      const range = this.opened?.sounds.get(segment.file)
      if (!range || !this.path) return { segment, place: null }
      return {
        segment,
        place: { path: this.path, at: range.start, length: range.end - range.start },
      }
    })
  }

  /**
   * [Continue recording]: `begin` gets what the recording is added to. Rejects for
   * a note that cannot be gone on with. The file is not written meanwhile: the
   * recording knows it by its time, and has to have its folder before that changes.
   */
  recordMore<T>(
    begin: (onto: Pick<FolderNote, 'id' | 'language'> & { base: Base }) => Promise<T>,
  ): Promise<T> {
    return this.turn(() => {
      const { id, language, soundRemoved, audio, durationMs } = this.saved.manifest
      if (this.readOnly || soundRemoved || audio.length === 0) throw new DocError('not-possible')
      const base: Base =
        this.path && this.stamp
          ? { path: this.path, fileStamp: this.stamp, appendFromMs: durationMs }
          : { sessionId: this.root!.name, appendFromMs: durationMs }
      return begin({ id, language, base })
    })
  }

  // ---- hearing ---------------------------------------------------------------

  /** Goes on with writing down whatever is left, unless a person stopped it. */
  goOn(): void {
    if (this.undecided || this.readOnly) return
    if (this.again ? !this.redoIsComplete : this.needsText()) this.hearing.start()
    else if (this.stopped) this.hearing.show({ kind: 'stopped' })
  }

  /** Nothing is written down until the person has said what becomes of a new recording. */
  waitForDecision(wait: boolean): void {
    this.undecided = wait
  }

  /** The recording stays: what was said in it is written down. */
  decided(): Promise<void> {
    return this.goOnHearing()
  }

  private get redoIsComplete(): boolean {
    return this.redo !== null && this.redo.nextMs >= this.saved.manifest.durationMs
  }

  private needsText(): boolean {
    const { manifest, transcript } = this.now
    if (this.stopped || transcript.state === 'done') return false
    return manifest.audio.length > 0 && manifest.durationMs > 0
  }

  private async nextToHear(): Promise<{ file: HeardFile; note: NoteToHear } | null> {
    const { again } = this
    if (again ? this.redoIsComplete : !this.needsText()) return null
    const { folders, tool } = this.host
    const file: HeardFile = again ? 'redo.json' : 'heard.json'
    const heard = again ? this.redo : this.heard
    const work = await this.workFolder()
    // What lies there belongs to an older state of the note, or was torn at its first line.
    if (heard === null) await folders.removeHeard(work.name, file)
    const sounds: Sound[] = []
    for (const { segment, place } of this.sounds()) {
      if (!place) throw new DocError('not-possible')
      const { startMs, durationMs, source } = segment
      const readable =
        source === 'recorded'
          ? place
          : await this.host.soundForEngine(
              { segment, place },
              folders.file(work.name, SOUND_FOR_ENGINE),
            )
      sounds.push({ ...readable, startMs, durationMs })
    }
    const { manifest, transcript, notes } = this.saved
    return {
      file,
      note: {
        sounds,
        durationMs: manifest.durationMs,
        tool: tool.program,
        gaps: notes.gaps.map(({ atMs }) => atMs),
        language: again ? work.note.language : manifest.language,
        fromMs: heard?.nextMs ?? (again ? 0 : transcript.nextMs),
        known: heard === null ? 'nothing' : heard.stretches === null ? 'start' : 'voices',
      },
    }
  }

  /** On the disk first, then on the screen: what is seen is also there after a crash. */
  private async take(file: HeardFile, record: HeardRecord): Promise<void> {
    const { name } = await this.workFolder()
    await this.host.folders.addHeard(name, file, record)
    if (file === 'redo.json') {
      this.redo = addRecord(this.redo, record)
    } else {
      this.heard = addRecord(this.heard, record)
      this.saved = this.withNews(this.saved)
      this.edited = this.edited && this.withNews(this.edited)
    }
    this.emit('record', file, record)
  }

  /** With everything that was heard by now, which a page may not have seen yet. */
  private withNews(note: VoiceNote): VoiceNote {
    return withStopped(this.heard ? withHeard(note, this.heard) : note, this.stopped)
  }

  /** [Stop]: what there is stays, and it goes on only when the person says so. */
  stopHearing(): Promise<void> {
    return this.turn(async () => {
      await this.hearing.pause()
      if (this.again) {
        // The old text is whole; half of a new one is nothing to go on with.
        await this.forgetRedo()
        if (!this.needsText()) return this.hearing.show({ kind: 'idle' })
      }
      this.setStopped(true)
      this.hearing.show({ kind: 'stopped' })
      await this.keepText()
    })
  }

  /** [Go on writing down], and once the models are there. */
  goOnHearing(): Promise<void> {
    return this.turn(() => {
      this.undecided = false
      if (this.stopped) this.setStopped(false)
      this.goOn()
    })
  }

  /** "Transcribe again", the whole sound. The old text stays until the new one is complete. */
  hearAgain(language: string): Promise<void> {
    return this.turn(async () => {
      if (this.readOnly || this.undecided || this.saved.manifest.audio.length === 0) {
        throw new DocError('not-possible')
      }
      await this.hearing.pause()
      await this.forgetRedo()
      const work = await this.workFolder()
      work.note = { ...work.note, language }
      this.host.folders.writeNote(work.name, work.note)
      this.again = true
      this.hearing.start()
    })
  }

  private async forgetRedo(): Promise<void> {
    this.again = false
    this.redo = null
    if (this.work) await this.host.folders.removeHeard(this.work.name, 'redo.json')
  }

  private setStopped(stopped: boolean): void {
    this.stopped = stopped
    this.saved = withStopped(this.saved, stopped)
    if (!this.work) return
    this.work.note = { ...this.work.note, stopped }
    this.host.folders.writeNote(this.work.name, this.work.note)
  }

  // ---- a person's changes ----------------------------------------------------

  /** Keeps what a person changed until it is saved, in case the app dies. */
  keepDraft(draft: Draft, tookRedo: boolean): Promise<void> {
    return this.turn(async () => {
      if (this.readOnly) return
      this.dirty = true
      this.edited = this.withNews(withDraft(this.saved, draft))
      const { name } = await this.workFolder()
      await this.host.folders.writeDraft(name, draft)
      if (tookRedo && this.redoIsComplete) await this.forgetRedo()
    })
  }

  /** Everything is as it was saved again, or the person does not want the changes. */
  dropDraft(): Promise<void> {
    return this.turn(async () => {
      await this.removeDrafts()
      await this.keepText()
    })
  }

  private async removeDrafts(): Promise<void> {
    for (const { name } of this.folders()) await this.host.folders.removeDraft(name)
    this.dirty = false
    this.edited = null
  }

  // ---- the file --------------------------------------------------------------

  /**
   * Why the note's own file must not be written over, or null. A recording that
   * was added also knows the file as it was when that recording began.
   */
  async conflict(): Promise<'changed-elsewhere' | 'file-gone' | null> {
    if (!this.path) return null
    const now = await stampOf(this.path)
    if (now === null) return 'file-gone'
    if (!sameStamp(this.stamp, now) && !(await this.isOnlyTouched(now))) return 'changed-elsewhere'
    const known = [this.stamp, ...this.added.map(({ note }) => stampIn(note.base))]
    return known.every((stamp) => sameStamp(stamp, now)) ? null : 'changed-elsewhere'
  }

  /** Network drives and sync programs may give a file another time without changing it. */
  private async isOnlyTouched(now: FileStamp): Promise<boolean> {
    const before = this.stamp
    const there = await readNoteFile(this.path!).catch(() => null)
    if (!there || !this.opened || !sameParts(there.opened, this.opened)) return false
    for (const { name, note } of this.added) {
      if (note.base && 'path' in note.base && sameStamp(note.base.fileStamp, before)) {
        note.base.fileStamp = now
        this.host.folders.writeNote(name, note)
      }
    }
    this.stamp = now
    return true
  }

  /**
   * [Save] and "save as": everything a person sees goes into the file, also
   * sound that was recorded. `soundMissing`: older sound is lost, because
   * somebody else changed or deleted the file it was in.
   */
  save(draft: Draft, path: string, tookRedo = false): Promise<{ soundMissing: boolean }> {
    return this.turn(async () => {
      if (this.readOnly) throw new DocError('not-possible')
      const own = this.path !== null && samePath(path, this.path)
      if (own && (await this.conflict()) === 'changed-elsewhere') {
        throw new DocError('changed-elsewhere')
      }
      const goOn = await this.hearing.pause()
      try {
        const next = this.withNews(withDraft(this.saved, draft))
        if (tookRedo && this.redoIsComplete) await this.forgetRedo()
        const before = this.sounds().filter(({ place }) => place !== null)
        await this.write(next, path, await this.baseNow(), false)
        const there = new Set(this.opened?.sounds.keys())
        return { soundMissing: before.some(({ segment }) => !there.has(segment.file)) }
      } finally {
        goOn()
      }
    })
  }

  /** "Delete the sound and keep the text". Cannot be undone. */
  deleteSound(): Promise<void> {
    return this.turn(async () => {
      if (!this.path || this.dirty || this.unsavedSound || this.readOnly || this.again) {
        throw new DocError('not-possible')
      }
      const conflict = await this.conflict()
      if (conflict) throw new DocError(conflict)
      await this.write(removeSound(this.saved), this.path, this.opened, true)
      if (this.opened?.archive.entries.some(({ name }) => name.startsWith('audio/'))) {
        throw new DocError('not-written')
      }
      this.emit('reloaded')
    })
  }

  /**
   * [Discard] after a recording. Only what was recorded last goes; a note it was
   * added to stays. Returns whether there still is a note.
   */
  discardRecording(): Promise<boolean> {
    return this.turn(async () => {
      const newest = this.added.at(-1) ?? this.root
      if (!newest) throw new DocError('not-possible')
      await this.hearing.pause()
      await this.host.folders.discard(newest.name)
      this.undecided = false
      if (newest === this.root) {
        this.root = this.work = null
        return false
      }
      await this.buildAgain()
      this.goOn()
      return true
    })
  }

  /** A recording that was added to this note has ended: takes it in. */
  reload(): Promise<void> {
    return this.turn(async () => {
      await this.hearing.pause()
      await this.buildAgain()
    })
  }

  private async buildAgain(): Promise<void> {
    await this.build(this.path ? { path: this.path } : { root: this.root! })
    this.dirty = this.edited !== null
    this.emit('reloaded')
  }

  /** The file was renamed inside the app. */
  renamed(path: string): Promise<void> {
    return this.turn(async () => {
      const goOn = await this.hearing.pause()
      try {
        const disk = await readNoteFile(path)
        await this.pointOthers(path, disk.stamp)
        for (const folder of this.folders()) {
          const { note } = folder
          const base = note.base && 'path' in note.base ? { base: { ...note.base, path } } : {}
          folder.note = { ...note, ...base, ...(note.savedPath !== null && { savedPath: path }) }
          this.host.folders.writeNote(folder.name, folder.note)
        }
        this.path = path
        this.opened = disk.opened
        this.stamp = disk.stamp
      } finally {
        goOn()
      }
    })
  }

  /**
   * The tab is closed. Changes that were not saved go, unless `keepDrafts`; the
   * text that was heard goes into the file.
   */
  close({ keepDrafts = false } = {}): Promise<void> {
    return this.turn(async () => {
      await this.hearing.pause()
      if (keepDrafts) return
      await this.removeDrafts()
      await this.keepText()
      const { work } = this
      if (work?.note.kind === 'transcribe' && !this.heard && !this.again) {
        await this.host.folders.removeText(work.name)
      }
    })
  }

  /** Puts what was heard into the file. With sound that is not saved yet it stays in its folder. */
  private async keepText(): Promise<void> {
    if (!this.path || this.dirty || this.edited || this.readOnly || this.unsavedSound) return
    const next = withStopped(this.saved, this.stopped)
    if (next === this.opened?.note) return
    const goOn = await this.hearing.pause()
    try {
      // Somebody else's version is not written over; the folder still has the text.
      if (!(await this.conflict())) await this.write(next, this.path, this.opened, true)
    } catch {
      // A file that cannot be written now is written the next time.
    } finally {
      goOn()
    }
  }

  private async write(
    note: VoiceNote,
    path: string,
    base: OpenedNote | null,
    inOneStep: boolean,
  ): Promise<void> {
    const { folders } = this.host
    await writeNoteFile({ path, note, base, sounds: this.outside, inOneStep })
    const disk = await readNoteFile(path)
    if (!(await holdsSound(disk.opened, this.outside))) throw new DocError('not-written')

    // From here on the file is the note. First those that wait to be added to it.
    await this.pointOthers(path, disk.stamp)
    const all = this.folders()
    const unfinished = disk.opened.note.transcript.state !== 'done'
    const keepText = (unfinished && this.heard !== null) || this.again
    this.path = path
    this.opened = disk.opened
    this.stamp = disk.stamp
    this.saved = disk.opened.note
    this.edited = null
    this.outside = new Map()
    this.root = null
    this.added = []
    const { work } = this
    if (!keepText) this.work = this.heard = null
    for (const { name } of all) {
      await folders.removeDraft(name)
      await folders.soundIsSaved(name, path, keepText && name === work?.name)
    }
    if (keepText && work) work.note = (await folders.readNote(work.name)) ?? work.note
  }

  /** What older sound is read from now: somebody may have replaced the file since it was read. */
  private async baseNow(): Promise<OpenedNote | null> {
    const { opened, path } = this
    if (!opened || !path || sameStamp(await stampOf(path), this.stamp)) return opened
    const now = (await readNoteFile(path).catch(() => null))?.opened
    if (!now) return { ...opened, archive: { source: bytesSource(new Uint8Array(0)), entries: [] } }
    const before = opened.archive.entries
    const entries = now.archive.entries.filter(({ name, header }) =>
      before.some(
        (old) =>
          old.name === name && old.header.crc === header.crc && old.header.size === header.size,
      ),
    )
    return { ...opened, archive: { source: now.archive.source, entries } }
  }

  /** Recordings that are being added to this note follow it to its new place. */
  private async pointOthers(path: string, fileStamp: FileStamp): Promise<void> {
    const { folders } = this.host
    const own = new Set(this.folders().map(({ name }) => name))
    for (const { name, note } of await folders.list()) {
      const { base } = note
      if (!base || own.has(name)) continue
      const isMine =
        'sessionId' in base
          ? base.sessionId === this.root?.name
          : this.path !== null &&
            note.id === this.saved.manifest.id &&
            samePath(base.path, this.path)
      if (!isMine) continue
      const { appendFromMs } = base
      folders.writeNote(name, { ...note, base: { path, fileStamp, appendFromMs } })
    }
  }

  private folders(): Folder[] {
    const all = [this.root, ...this.added, this.work].filter((one) => one !== null)
    return [...new Map(all.map((folder) => [folder.name, folder])).values()]
  }

  private async workFolder(): Promise<Folder> {
    if (this.work) return this.work
    this.making ??= this.makeFolder().finally(() => (this.making = null))
    return this.making
  }

  private async makeFolder(): Promise<Folder> {
    const { id, language } = this.saved.manifest
    const note: FolderNote = {
      id,
      kind: 'transcribe',
      language,
      createdAt: new Date().toISOString(),
      savedPath: this.path,
    }
    return (this.work = { name: await this.host.folders.create(note), note })
  }

  /** One thing after the other: two of them must never write the file or a folder at once. */
  private turn<T>(work: () => T | Promise<T>): Promise<T> {
    const done = this.last.then(work)
    this.last = done.catch(() => {})
    return done
  }
}

/** The note file a folder belongs to, if it belongs to one. */
const pathOf = ({ base, savedPath }: FolderNote): string | null =>
  base ? ('path' in base ? base.path : null) : savedPath

const fromMs = ({ note }: Folder): number => note.base?.appendFromMs ?? 0

const stampIn = (base: Base | undefined): FileStamp | null =>
  base && 'path' in base ? base.fileStamp : null
