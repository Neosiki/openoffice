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
  cutAfter,
  newNoteId,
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
import { DocError } from './doc-error'
import { Hearing, type SpeechForNotes } from './hearing'
import { changesAfter, changesBefore, giveBack, saysTheSame } from './kept-changes'
import {
  contentsOf,
  FileBytes,
  findSounds,
  holdsSound,
  readNoteFile,
  sameParts,
  sameStamp,
  stampOf,
  writeNoteFile,
  type NoteOnDisk,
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

/**
 * What a note is put together to. It is complete before any of it takes effect:
 * a file that cannot be read leaves the open note as it was.
 */
interface Built {
  path: string | null
  opened: OpenedNote | null
  stamp: FileStamp | null
  root: Folder | null
  texts: Folder[]
  added: Folder[]
  leftOut: boolean
  work: Folder | null
  outside: Map<string, FileBytes>
  notMeasured: boolean
  saved: VoiceNote
  edited: VoiceNote | null
  madeOn: string | null
  stopped: boolean
  heard: Heard | null
  redo: Heard | null
  again: boolean
}

type Origin = { path: string; disk?: NoteOnDisk } | { root: Folder }

/** Where a sound of the note lies: in the note file, or in a work folder. */
export interface DocSound {
  segment: AudioSegment
  /** null: it cannot be read */
  place: Required<SoundPlace> | null
}

/** A file to write, and what has to be there until it is replaced. */
interface Target {
  path: string
  base: OpenedNote | null
  expected: FileStamp | null
  mayWriteInto?: boolean
  /** `note` has the complete "transcribe again" in it. */
  tookRedo?: boolean
}

export const samePath = (a: string, b: string): boolean => {
  const [x, y] = [resolve(a), resolve(b)]
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y
}

/** A recording can be added to it. One whose sound was deleted never gets any again. */
const takesSound = ({ readOnly, note }: OpenedNote): boolean =>
  !readOnly && !note.manifest.soundRemoved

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
  /** Where the text lies that was heard, or changed, before anything was added. */
  private texts: Folder[] = []
  /** Recordings that were added and are not in the file yet, oldest first. */
  private added: Folder[] = []
  /** Where text goes: the newest folder, or one made for a saved note. */
  private work: Folder | null = null
  private making: Promise<Folder> | null = null
  /** Sound outside of the file, by its name in the note. */
  private outside = new Map<string, FileBytes>()
  /** A recording that was added cannot be read. It stays in its folder and in the list. */
  leftOut = false
  /** Of a recording that was added to a note it cannot be added to: it is a note of its own. */
  private ownId: string | null = null
  /** The length of a sound in it is not known, so its times are not right. */
  private notMeasured = false
  /** What was in the file when the changes in `edited` began. */
  private madeOn: string | null = null
  /** The app is writing the file. */
  private writing = false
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
    doc.become(await doc.build('path' in key ? { path: key.path } : await doc.whereIs(key.session)))
    return doc
  }

  // ---- putting it together ---------------------------------------------------

  /** A recording that was added to a note opens that note, if it is still the same one. */
  private async whereIs(session: string): Promise<Origin> {
    const note = await this.host.folders.readNote(session)
    if (!note) throw new DocError('file-gone')
    const { base } = note
    if (base && 'sessionId' in base) {
      const root = await this.host.folders.readNote(base.sessionId)
      if (root && root.kind !== 'transcribe') return { root: { name: base.sessionId, note: root } }
    }
    const path = pathOf(note)
    if (path !== null) {
      const there = await readNoteFile(path).catch(() => null)
      const isSame = there?.opened.note.manifest.id === note.id
      if (isSame && (note.kind !== 'append' || takesSound(there.opened))) return { path }
    }
    // What it was added to is gone, or takes no more sound: what was recorded stands alone.
    return { root: { name: session, note } }
  }

  /** @param without the folder of a recording that is about to be deleted */
  private async build(from: Origin, without: string | null = null): Promise<Built> {
    const { folders } = this.host
    const outside = new Map<string, FileBytes>()
    let opened: OpenedNote | null = null
    let stamp: FileStamp | null = null
    let root: Folder | null = null
    let notMeasured = false
    let base: VoiceNote
    let mine: (folder: Folder) => boolean
    const layers: Layer[] = []
    /** names of sounds that are in use */
    const taken: string[] = []

    if ('path' in from) {
      const { path } = from
      ;({ opened, stamp } = from.disk ?? (await readNoteFile(path)))
      ;({ note: base, notMeasured } = await this.withLengths(path, opened))
      taken.push(...opened.archive.entries.map(({ name }) => name))
      const { id } = base.manifest
      mine = ({ note }) => {
        const own = pathOf(note)
        // A file that was moved or renamed outside of the app takes its folders along.
        return note.id === id && own !== null && (samePath(own, path) || !existsSync(own))
      }
    } else {
      const first = from.root
      const { segments, items, gaps } = await this.partOf(first, { taken, outside, before: null })
      const { createdAt, language } = first.note
      const made = createNote({ segments, createdAt, language, items, gaps })
      if (first.note.base) {
        await this.splitChanges(first)
        this.ownId ??= newNoteId()
      }
      base = { ...made, manifest: { ...made.manifest, id: this.ownId ?? first.note.id } }
      root = first
      mine = ({ note }) =>
        note.base !== undefined && 'sessionId' in note.base && note.base.sessionId === first.name
    }

    const all = opened?.readOnly ? [] : (await folders.list()).filter(mine)
    const byAge = (a: Folder, b: Folder): number => a.note.createdAt.localeCompare(b.note.createdAt)
    const waiting = all
      .filter(({ name, note }) => note.kind === 'append' && name !== without)
      .filter(({ name }) => !this.host.isLive(name))
      .sort((a, b) => fromMs(a) - fromMs(b) || byAge(a, b))
    const added: Folder[] = []
    const sounds: Layer[] = []
    const texts: Folder[] = root ? [root] : []
    let leftOut = false
    for (const folder of waiting) {
      if (opened && !takesSound(opened)) {
        await this.splitChanges(folder)
        continue
      }
      try {
        const inFile = 'path' in from && (await this.isInFile(folder, from.path, opened!))
        if (inFile) continue
        const sound = await this.partOf(folder, { taken, outside, before: base })
        sounds.push({ added: sound, ...(await this.textOf(folder)) })
        added.push(folder)
      } catch {
        // The note is whole without it. It stays in the list of unsaved recordings.
        leftOut = true
        await this.splitChanges(folder)
      }
    }
    // After the recordings: some of them may just have become text of this note.
    if (!root && !opened?.readOnly) {
      const found = (await folders.list()).filter(mine)
      texts.push(...found.filter(({ note }) => note.kind === 'transcribe').sort(byAge))
    }
    for (const text of texts) layers.push({ added: null, ...(await this.textOf(text)) })
    layers.push(...sounds)

    const work = added.at(-1) ?? texts.at(-1) ?? null
    const { saved, edited } = compose(base, layers)
    const drafts = layers.flatMap(({ draft }) => (draft && !draft.own ? [draft] : []))
    const stopped = work?.note.stopped ?? saved.transcript.state === 'stopped'
    const heard = layers.at(-1)?.heard ?? null
    // One that lags behind the note, or begins after it, cannot be gone on with.
    const { nextMs } = saved.transcript
    const goesOn = heard && heard.fromMs <= nextMs && heard.nextMs >= nextMs
    const redo = work && (await folders.readHeard(work.name, 'redo.json'))
    return {
      path: 'path' in from ? from.path : null,
      ...{ opened, stamp, root, texts, added, leftOut, work, outside, notMeasured, stopped, redo },
      saved: withStopped(saved, stopped),
      edited: edited && withStopped(edited, stopped),
      madeOn: drafts.at(-1)?.madeOn ?? null,
      heard: goesOn ? heard : null,
      again: redo !== null,
    }
  }

  private become(built: Built): void {
    Object.assign(this, built)
    this.dirty = this.edited !== null
  }

  private async textOf({ name }: Folder): Promise<Pick<Layer, 'heard' | 'draft'>> {
    const { folders } = this.host
    return {
      heard: await folders.readHeard(name, 'heard.json'),
      draft: await folders.readDraft(name),
    }
  }

  /**
   * The note goes on without this recording, beside which the changes to all of it
   * lie: those to the note go back to it, and the recording keeps its own.
   */
  private async splitChanges({ name, note }: Folder): Promise<void> {
    const { folders } = this.host
    const { base, id, language } = note
    const draft = await folders.readDraft(name)
    if (!base || !draft || draft.own) return
    if ('path' in base) {
      const { path } = base
      const alike = (await folders.list()).filter(
        ({ note: other }) => other.id === id && pathOf(other) === path && other.base,
      )
      const from = Math.min(...alike.map(fromMs))
      await giveBack(
        folders,
        { id, language, path },
        { ...changesBefore(draft, from), madeOn: draft.madeOn },
      )
    }
    const own = { ...changesAfter(draft, base.appendFromMs), madeOn: null, own: true }
    await folders.writeDraft(name, own)
  }

  /** The sound of a folder. After other sound it gets names that are not taken. */
  private async partOf(
    { name, note }: Folder,
    {
      taken,
      outside,
      before,
    }: { taken: string[]; outside: Map<string, FileBytes>; before: VoiceNote | null },
  ): Promise<AddedSound> {
    const { folders, tool } = this.host
    const session = note.kind === 'import' ? null : await tool.recover(folders.dir(name))
    const sounds: NonNullable<FolderNote['audio']> = session?.audio ?? note.audio ?? []
    const segments: NewSegment[] = []
    const bytes = await Promise.all(
      sounds.map(({ file }) => FileBytes.of(folders.file(name, ...file.split('/')))),
    )
    for (const [i, { file: inFolder, durationMs, originalName }] of sounds.entries()) {
      const file = before ? nextSoundFile(before, extensionOf(inFolder), taken) : inFolder
      taken.push(file)
      outside.set(file, bytes[i]!)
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
   * it noted that down. Adding it again would double it. What a person changed
   * after that is not in the file, and stays.
   */
  private async isInFile(folder: Folder, path: string, opened: OpenedNote): Promise<boolean> {
    if (opened.note.manifest.durationMs <= fromMs(folder)) return false
    const { folders, tool } = this.host
    const { audio } = await tool.recover(folders.dir(folder.name))
    const sounds = audio.map(({ file }) =>
      FileBytes.of(folders.file(folder.name, ...file.split('/'))),
    )
    const found = await findSounds(opened, await Promise.all(sounds))
    if (!found || found.length === 0) return false
    const draft = await folders.readDraft(folder.name)
    const isNewer = draft !== null && !draft.own && !saysTheSame(draft, opened.note)
    await folders.soundIsSaved(folder.name, path, isNewer)
    return true
  }

  /** A note that lost its manifest lost the lengths of its sound with it. */
  private async withLengths(
    path: string,
    opened: OpenedNote,
  ): Promise<{ note: VoiceNote; notMeasured: boolean }> {
    const { audio } = opened.note.manifest
    const lengths = new Map<string, number>()
    // Also one that could not be measured before the note was saved.
    for (const { file, durationMs } of audio) {
      const range = opened.sounds.get(file)
      if (durationMs > 0 || !range) continue
      const place = { path, at: range.start, length: range.end - range.start }
      // One that cannot be measured does not keep the others from being heard.
      const [length = 0] = await this.host.tool.measure([place]).catch(() => [])
      lengths.set(file, length)
    }
    const known = [...lengths.values()]
    return {
      note: known.some((length) => length > 0)
        ? withSoundLengths(opened.note, lengths)
        : opened.note,
      notMeasured: known.includes(0),
    }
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
          ? {
              path: this.path,
              fileStamp: this.stamp,
              contents: contentsOf(this.opened!),
              appendFromMs: durationMs,
            }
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
  async keepDraft(draft: Draft, tookRedo: boolean): Promise<void> {
    if (this.readOnly) return
    this.dirty = true
    await this.turn(async () => {
      if (!this.edited) this.madeOn = this.opened && contentsOf(this.opened)
      this.edited = this.withNews(withDraft(this.saved, draft))
      const folder = await this.workFolder()
      const own = folder === this.root && folder.note.base !== undefined
      await this.host.folders.writeDraft(folder.name, {
        ...draft,
        madeOn: this.madeOn,
        ...(own && { own }),
      })
      if (tookRedo && this.redoIsComplete) await this.forgetRedo()
    })
  }

  /** Everything is as it was saved again, or the person does not want the changes. */
  dropDraft(): Promise<void> {
    // At once: what the person changes from here on is something new.
    this.dirty = false
    return this.turn(async () => {
      await this.removeDrafts()
      await this.keepText()
    })
  }

  private async removeDrafts(): Promise<void> {
    for (const { name } of this.folders()) await this.host.folders.removeDraft(name)
    this.edited = this.madeOn = null
  }

  /** The changes were kept through a crash, and the file was changed by somebody else since. */
  get draftIsOlder(): boolean {
    return this.madeOn !== null && this.opened !== null && this.madeOn !== contentsOf(this.opened)
  }

  // ---- the file --------------------------------------------------------------

  /**
   * Why the note's own file must not be written over, or null. A recording that
   * was added also knows the file as it was when that recording began.
   */
  conflict(): Promise<'changed-elsewhere' | 'file-gone' | null> {
    // What changes the file right now is the app itself; a save looks again when it begins.
    return this.writing ? Promise.resolve(null) : this.turn(() => this.lookAtFile())
  }

  private async lookAtFile(): Promise<'changed-elsewhere' | 'file-gone' | null> {
    if (!this.path) return null
    const now = await stampOf(this.path)
    if (now === null) return 'file-gone'
    if (!sameStamp(this.stamp, now) && !(await this.isOnlyTouched(now))) return 'changed-elsewhere'
    if (this.draftIsOlder) return 'changed-elsewhere'
    const contents = contentsOf(this.opened!)
    const known = this.added.every(
      ({ note: { base } }) =>
        base && 'path' in base && (base.contents === contents || sameStamp(base.fileStamp, now)),
    )
    return known ? null : 'changed-elsewhere'
  }

  /** Network drives and sync programs may give a file another time without changing it. */
  private async isOnlyTouched(now: FileStamp): Promise<boolean> {
    const there = await readNoteFile(this.path!).catch(() => null)
    if (!there || !this.opened || !sameParts(there.opened, this.opened)) return false
    await this.pointAdded(this.path!, (known) =>
      sameStamp(known.fileStamp, this.stamp) ? { ...known, fileStamp: now } : known,
    )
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
      let expected = await stampOf(path)
      if (this.path !== null && samePath(path, this.path)) {
        const conflict = await this.lookAtFile()
        if (conflict === 'changed-elsewhere') throw new DocError(conflict)
        expected = conflict ? null : this.stamp
      }
      const goOn = await this.hearing.pause()
      try {
        const next = this.withNews(withDraft(this.saved, draft))
        const before = this.sounds().filter(({ place }) => place !== null)
        await this.write(next, {
          path,
          base: await this.baseNow(),
          expected,
          mayWriteInto: true,
          tookRedo: tookRedo && this.redoIsComplete,
        })
        const there = new Set(this.opened?.sounds.keys())
        return { soundMissing: before.some(({ segment }) => !there.has(segment.file)) }
      } finally {
        goOn()
      }
    })
  }

  /**
   * "Delete the sound and keep the text". Cannot be undone. Not while there is a
   * recording that is added to this note: it would have nothing to be added to.
   */
  deleteSound(): Promise<void> {
    return this.turn(async () => {
      if (!this.path || this.dirty || this.unsavedSound || this.readOnly || this.again) {
        throw new DocError('not-possible')
      }
      const all = await this.host.folders.list()
      if (all.some(({ note }) => this.isAdded(note))) throw new DocError('not-possible')
      const conflict = await this.lookAtFile()
      if (conflict) throw new DocError(conflict)
      await this.write(removeSound(this.saved), this.ownFile())
      if (this.opened?.archive.entries.some(({ name }) => name.startsWith('audio/'))) {
        throw new DocError('not-written')
      }
      this.emit('reloaded')
    })
  }

  /**
   * [Discard] after a recording. Only the one that is meant goes, and only while
   * nothing was recorded since; a note it was added to stays. Returns whether
   * there still is a note.
   */
  discardRecording(session: string): Promise<boolean> {
    return this.turn(async () => {
      const newest = this.added.at(-1) ?? this.root
      if (newest?.name !== session) throw new DocError('not-possible')
      const { folders } = this.host
      const goOn = await this.hearing.pause()
      try {
        if (newest === this.root) {
          await folders.discard(session)
          this.root = this.work = null
          this.texts = []
          this.undecided = false
          return false
        }
        await this.rescueChanges(newest)
        // What is in the file is known, also when it cannot be read right now.
        const { path, opened, stamp } = this
        const from = path && opened && stamp ? { path, disk: { opened, stamp } } : null
        const left = await this.build(from ?? { root: this.root! }, session)
        await folders.discard(session)
        this.become(left)
      } catch (error) {
        goOn()
        throw error
      }
      this.undecided = false
      this.emit('reloaded')
      this.goOn()
      return true
    })
  }

  /** What a person changed before the newest recording does not go with it. */
  private async rescueChanges({ name, note }: Folder): Promise<void> {
    const { folders } = this.host
    const draft = await folders.readDraft(name)
    if (!draft || draft.own) return
    const from = fromMs({ name, note })
    const before = { ...changesBefore(draft, from), madeOn: draft.madeOn }
    if (saysTheSame(before, cutAfter(this.saved, from))) return
    const older = this.added.at(-2) ?? this.texts.at(-1)
    if (older) return folders.writeDraft(older.name, before)
    const { id, language } = note
    await giveBack(folders, { id, language, path: this.path! }, before)
  }

  /** A recording that was added to this note has ended: takes it in. */
  reload(): Promise<void> {
    return this.turn(async () => {
      const goOn = await this.hearing.pause()
      try {
        this.become(await this.build(this.path ? { path: this.path } : { root: this.root! }))
      } catch (error) {
        goOn()
        throw error
      }
      this.emit('reloaded')
    })
  }

  /** The file was renamed inside the app. */
  renamed(path: string): Promise<void> {
    return this.turn(async () => {
      const goOn = await this.hearing.pause()
      try {
        const disk = await readNoteFile(path)
        // Somebody else's version is still not ours under another name.
        const isOurs = this.opened !== null && sameParts(disk.opened, this.opened)
        await this.pointAdded(path, (known) =>
          isOurs && sameStamp(known.fileStamp, this.stamp)
            ? { ...known, fileStamp: disk.stamp }
            : known,
        )
        for (const folder of this.folders()) {
          if (folder.note.savedPath === null) continue
          folder.note = { ...folder.note, savedPath: path }
          this.host.folders.writeNote(folder.name, folder.note)
        }
        this.path = path
        if (isOurs) [this.opened, this.stamp] = [disk.opened, disk.stamp]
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
      this.dirty = false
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
    // Its times are guesses. Written down they would pass for right.
    if (this.notMeasured) return
    const next = withStopped(this.saved, this.stopped)
    if (next === this.opened?.note) return
    const goOn = await this.hearing.pause()
    try {
      // Somebody else's version is not written over; the folder still has the text.
      if (!(await this.lookAtFile())) await this.write(next, this.ownFile())
    } catch {
      // A file that cannot be written now is written the next time.
    } finally {
      goOn()
    }
  }

  private ownFile(): Target {
    return { path: this.path!, base: this.opened, expected: this.stamp }
  }

  private async write(note: VoiceNote, target: Target): Promise<void> {
    this.writing = true
    try {
      await this.writeInto(note, target)
    } finally {
      this.writing = false
    }
  }

  private async writeInto(
    note: VoiceNote,
    { path, base, expected, mayWriteInto = false, tookRedo = false }: Target,
  ): Promise<void> {
    const { folders } = this.host
    await writeNoteFile({ path, note, base, sounds: this.outside, expected, mayWriteInto })
    const disk = await readNoteFile(path)
    if (!(await holdsSound(disk.opened, this.outside))) throw new DocError('not-written')

    // From here on the file is the note. First the recordings that are added to it:
    // when the app dies now, they are found in the file, and not added once more.
    const contents = contentsOf(disk.opened)
    await this.pointAdded(path, () => ({ fileStamp: disk.stamp, contents }))
    const all = this.folders()
    const unfinished = disk.opened.note.transcript.state !== 'done'
    if (tookRedo) await this.forgetRedo().catch(() => {})
    const keepText = (unfinished && this.heard !== null) || this.again
    this.path = path
    this.opened = disk.opened
    this.stamp = disk.stamp
    this.saved = disk.opened.note
    this.edited = this.madeOn = null
    this.notMeasured = false
    this.outside = new Map()
    this.root = this.ownId = null
    this.added = []
    const { work } = this
    if (!keepText) this.work = this.heard = null
    this.texts = this.work ? [this.work] : []
    // The note is saved. A folder another program holds is tidied the next time the
    // note is opened; that is no reason to call the save a failure.
    const { id } = disk.opened.note.manifest
    for (const { name } of all) {
      await folders.removeDraft(name).catch(() => {})
      await folders.soundIsSaved(name, path, keepText && name === work?.name, id).catch(() => {})
    }
    if (keepText && work) {
      work.note = (await folders.readNote(work.name).catch(() => null)) ?? work.note
    }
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

  /** A recording is added to this note: it runs, or waits to be saved. */
  private isAdded({ id, base }: FolderNote): boolean {
    if (!base) return false
    if ('sessionId' in base) return base.sessionId === this.root?.name
    return this.path !== null && id === this.saved.manifest.id && samePath(base.path, this.path)
  }

  /** The recordings that are added to this note follow it to its place, and to the state of its file. */
  private async pointAdded(path: string, stateFor: (known: FileState) => FileState): Promise<void> {
    const { folders } = this.host
    const names = await folders.names().catch(() => this.added.map(({ name }) => name))
    for (const name of names) {
      const own = this.added.find((folder) => folder.name === name)
      // One that another program holds is none of ours, as nearly always.
      const note = own?.note ?? (await folders.readNote(name).catch(() => null))
      if (!note?.base || !this.isAdded(note)) continue
      const { appendFromMs } = note.base
      const known = 'path' in note.base ? note.base : { fileStamp: this.stamp ?? NEVER }
      const { fileStamp, contents } = stateFor(known)
      const base = { path, fileStamp, ...(contents && { contents }), appendFromMs }
      const pointed: FolderNote = { ...note, id: this.saved.manifest.id, base }
      try {
        folders.writeNote(name, pointed)
      } catch {
        continue
      }
      if (own) own.note = pointed
    }
  }

  private folders(): Folder[] {
    const all = [this.root, ...this.texts, ...this.added, this.work].filter((one) => one !== null)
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
    const made = { name: await this.host.folders.create(note), note }
    this.texts.push(made)
    return (this.work = made)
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

/** What is known of a note file that a recording is added to. */
type FileState = Pick<Extract<Base, { path: string }>, 'fileStamp' | 'contents'>
const NEVER: FileStamp = { size: -1, mtimeMs: 0 }
