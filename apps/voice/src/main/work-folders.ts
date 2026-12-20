/**
 * The work folders: `<home>/sessions/<name>/`, where sound and text lie before
 * they are in a note file. This is the app's side of them; `session.json`,
 * `recorder.lock` and recorded sound belong to the recorder.
 *
 * ```text
 * note.json        what the folder is: see `FolderNote`
 * notes.json       marks and memos made while it was recorded
 * heard.json       what the speech engine heard, one record a line
 * redo.json        the same for "transcribe again", until it is complete
 * draft.json       what a person changed and has not saved
 * audio/NNNN.*     the sound
 * sound16k.tmp     an opened sound file, decoded for the engine
 * ```
 *
 * Every time in `notes.json` counts from the start of the folder's own sound, as
 * in `session.json`.
 *
 * **This is the only file of the app that deletes sound.** Each way to do it is
 * a function of its own (`discard`, `soundIsSaved`, `soundIsRemoved`), and there
 * are no others.
 */
import { randomUUID } from 'node:crypto'
import { appendFile, lstat, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { atomicWriteFile, writeJsonAtomic } from '@genoffice/electron-utils/atomic-write'
import {
  heardLine,
  newNoteId,
  parseHeard,
  type Heard,
  type HeardRecord,
  type NoteItem,
  type Notes,
} from '@genoffice/voice-note'
import type { NoteText } from '../shared/ipc'

/** The size and time of a note file, to tell that somebody else changed it. */
export interface FileStamp {
  size: number
  mtimeMs: number
}

/** The note a recording was added to: a file, or the folder of one that has no file yet. */
export type Base =
  | {
      path: string
      fileStamp: FileStamp
      /** What was in the file (`contentsOf`): a file that only got another time is the same one. */
      contents?: string
      appendFromMs: number
    }
  | { sessionId: string; appendFromMs: number }

export interface FolderNote {
  /** of the note, not of the folder */
  id: string
  /**
   * `append` is sound recorded onto the end of another note. `transcribe` holds
   * text of a note that is saved; its sound is in the note file.
   */
  kind: 'recording' | 'import' | 'append' | 'transcribe'
  language: string
  createdAt: string
  savedPath: string | null
  /** only for `append` */
  base?: Base
  /** The sound of an opened file. What was recorded is listed in `session.json`. */
  audio?: readonly { file: string; durationMs: number; originalName?: string }[]
  /** The person stopped the writing down; it does not go on by itself. */
  stopped?: boolean
  /** The folder is being deleted. What a crash left of it is deleted at the next start. */
  gone?: boolean
}

/** What a person changed and has not saved. */
export type Draft = NoteText

export interface KeptDraft extends Draft {
  /** What was in the note file when the changes began (`contentsOf`). Null: there was no file. */
  madeOn: string | null
  /**
   * Only what was changed in the recording of this folder, with times that count
   * from its beginning. Otherwise it is the whole note up to this recording.
   */
  own?: boolean
}

export type HeardFile = 'heard.json' | 'redo.json'

const NAME = /^[A-Za-z0-9-]{1,64}$/
const REMOVE = { force: true, recursive: true, maxRetries: 10, retryDelay: 100 }
/** An opened sound file, decoded for the engine. */
export const SOUND_FOR_ENGINE = 'sound16k.tmp'
const KINDS = ['recording', 'import', 'append', 'transcribe']

const isMissing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT'

/** `null` when there is none. A file that cannot be read is an error, not a missing one. */
async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (isMissing(error)) return null
    throw error
  }
}

function parse<T>(text: string | null): T | null {
  if (text === null) return null
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null ? (value as T) : null
  } catch {
    return null
  }
}

export class WorkFolders {
  private readonly sessions: string

  /** @param home the app's folder for voice notes; the recorder's `--home` */
  constructor(readonly home: string) {
    this.sessions = join(home, 'sessions')
  }

  /** A name is a name: it leads nowhere else. */
  dir(name: string): string {
    if (!NAME.test(name)) throw new Error('not the name of a work folder')
    return join(this.sessions, name)
  }

  file(name: string, ...inside: string[]): string {
    return join(this.dir(name), ...inside)
  }

  async create(note: FolderNote, name: string = randomUUID()): Promise<string> {
    await mkdir(this.dir(name), { recursive: true })
    this.writeNote(name, note)
    return name
  }

  async names(): Promise<string[]> {
    const names = await readdir(this.sessions).catch((error) => {
      if (isMissing(error)) return []
      throw error
    })
    return names.filter((name) => NAME.test(name))
  }

  async list(): Promise<{ name: string; note: FolderNote }[]> {
    const found: { name: string; note: FolderNote }[] = []
    for (const name of await this.names()) {
      const note = await this.readNote(name)
      if (note) found.push({ name, note })
    }
    return found
  }

  /**
   * What the folder is, or null for one that is none of ours or is being
   * deleted. A folder that lost its `note.json` but holds sound is a recording:
   * it has to be found again.
   */
  async readNote(name: string): Promise<FolderNote | null> {
    const dir = this.dir(name)
    const place = await lstat(dir).catch(() => null)
    if (!place?.isDirectory()) return null
    const note = parse<FolderNote>(await readText(join(dir, 'note.json')))
    if (note?.gone) return null
    if (note && typeof note.id === 'string' && KINDS.includes(note.kind)) return note
    if ((await this.soundBytes(name)) === 0) return null
    const made: FolderNote = {
      id: newNoteId(),
      kind: 'recording',
      language: 'auto',
      createdAt: place.birthtime.toISOString(),
      savedPath: null,
    }
    this.writeNote(name, made)
    return made
  }

  writeNote(name: string, note: FolderNote): void {
    writeJsonAtomic(this.file(name, 'note.json'), note)
  }

  async readItems(name: string): Promise<NoteItem[]> {
    const notes = parse<Partial<Notes>>(await readText(this.file(name, 'notes.json')))
    return Array.isArray(notes?.items) ? [...notes.items] : []
  }

  writeItems(name: string, items: readonly NoteItem[]): void {
    writeJsonAtomic(this.file(name, 'notes.json'), { version: 1, items })
  }

  async readHeard(name: string, file: HeardFile): Promise<Heard | null> {
    const text = await readText(this.file(name, file))
    return text === null ? null : parseHeard(text).heard
  }

  async addHeard(name: string, file: HeardFile, record: HeardRecord): Promise<void> {
    await appendFile(this.file(name, file), heardLine(record))
  }

  removeHeard(name: string, file: HeardFile): Promise<void> {
    return rm(this.file(name, file), REMOVE)
  }

  async readDraft(name: string): Promise<KeptDraft | null> {
    const draft = parse<KeptDraft>(await readText(this.file(name, 'draft.json')))
    return draft?.transcript && draft.notes ? draft : null
  }

  writeDraft(name: string, draft: KeptDraft): Promise<void> {
    return atomicWriteFile(this.file(name, 'draft.json'), Buffer.from(JSON.stringify(draft)))
  }

  removeDraft(name: string): Promise<void> {
    return rm(this.file(name, 'draft.json'), REMOVE)
  }

  /** How much room the sound takes. */
  async soundBytes(name: string): Promise<number> {
    const dir = this.file(name, 'audio')
    const names = await readdir(dir).catch((error) => {
      if (isMissing(error)) return []
      throw error
    })
    const sizes = await Promise.all(names.map((file) => stat(join(dir, file)).then((s) => s.size)))
    return sizes.reduce((sum, size) => sum + size, 0)
  }

  /** The length of a recording that ended as it should; any other has to be measured first. */
  async finishedLength(name: string): Promise<number | null> {
    const session = parse<{ state?: string; durationMs?: number }>(
      await readText(this.file(name, 'session.json')),
    )
    return session?.state === 'finished' ? (session.durationMs ?? null) : null
  }

  /**
   * Deletes a folder with its sound because the person said so: [Discard] after a
   * recording, or [Delete] in the list of unsaved recordings.
   */
  discard(name: string): Promise<void> {
    return this.removeAll(name)
  }

  /**
   * The sound is in the note file, which was read back and compared
   * (`holdsSound` in note-file.ts). Text that is still being made may stay in
   * the folder; then it now belongs to that file, and to the note with this id.
   */
  async soundIsSaved(name: string, path: string, keepText: boolean, id?: string): Promise<void> {
    const note = await this.readNote(name)
    if (!note) return
    const { base: _base, audio: _audio, ...rest } = note
    this.writeNote(name, { ...rest, ...(id && { id }), kind: 'transcribe', savedPath: path })
    if (!keepText) return this.removeAll(name)
    await this.removeSound(name)
  }

  /** "Delete the sound and keep the text", of a note whose file has none any more. */
  soundIsRemoved(name: string): Promise<void> {
    return this.removeAll(name)
  }

  /** Deletes a folder that holds no sound, only text its note file has by now. */
  async removeText(name: string): Promise<void> {
    if ((await this.soundBytes(name)) === 0) await this.removeAll(name)
  }

  /** Goes on with the deletions a crash, or another program that held a file, cut short. */
  async finishDeletions(): Promise<void> {
    for (const name of await this.names().catch(() => [])) {
      const note = parse<FolderNote>(await readText(this.file(name, 'note.json')).catch(() => null))
      if (note?.gone) await this.removeAll(name).catch(() => {})
      // It became one only after its sound was found in the note file.
      else if (note?.kind === 'transcribe') await this.removeSound(name).catch(() => {})
    }
  }

  private async removeSound(name: string): Promise<void> {
    for (const file of ['audio', SOUND_FOR_ENGINE, 'session.json', 'recorder.lock', 'notes.json']) {
      await rm(this.file(name, file), REMOVE)
    }
  }

  /** `note.json` says what is happening and goes last, so half a folder never comes back as a recording. */
  private async removeAll(name: string): Promise<void> {
    const dir = this.dir(name)
    const what = await lstat(dir).catch(() => null)
    if (!what?.isDirectory()) return
    const note = parse<FolderNote>(await readText(join(dir, 'note.json')))
    this.writeNote(name, { ...(note as FolderNote), gone: true })
    try {
      for (const file of await readdir(dir)) {
        if (file !== 'note.json') await rm(join(dir, file), REMOVE)
      }
      await rm(dir, REMOVE)
    } catch {
      // Another program holds a file. The folder is gone for the app, and
      // `finishDeletions` goes on at the next start.
    }
  }
}
