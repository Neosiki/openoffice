/**
 * The note files on this phone (`src-tauri/src/voice/notes.rs`). A `path` is the key
 * of a document. What is read is a copy of it, and what is saved is put together
 * beside it, without any sound coming here.
 */
import {
  DocError,
  openNote,
  sameStamp,
  writeNote,
  type ByteSink,
  type FileStamp,
  type NoteFiles,
  type NoteOnDisk,
  type OpenedNote,
  type OutsideSound,
  type WriteOrder,
} from '@genoffice/voice-note'
import {
  VOICE_PIECE_BYTES,
  voiceFileTrouble,
  type NoteCopy,
  type VoiceBridge,
} from '@genoffice/mobile-bridge/voice'

/** A whole file of the app's, like a sound in a work folder. */
class AppFile implements OutsideSound {
  constructor(
    private readonly bridge: VoiceBridge,
    readonly path: string,
    readonly size: number,
  ) {}

  read(start: number, end: number): Promise<Uint8Array> {
    return this.bridge.bytes(this.path, start, end - start)
  }
  checksum(): Promise<number> {
    return this.bridge.checksum(this.path, 0, this.size)
  }
}

interface Copy extends NoteOnDisk {
  file: string
}

export const VOICE_NOTE_EXT = '.voicenote'
export const withoutExtension = (name: string): string => name.replace(/\.voicenote$/i, '')

/** Tells two contents apart; the checksums of the parts are as exact as it can get. */
function contentsOf({ archive }: OpenedNote): string {
  const parts = archive.entries.map(({ name, header }) => [name, header.size, header.crc])
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (const letter of JSON.stringify(parts)) {
    const code = letter.codePointAt(0)!
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0')
  return `${parts.length}-${hex(a)}${hex(b)}`
}

export class PhoneFiles implements NoteFiles {
  /** What was read last of each document. */
  private readonly copies = new Map<string, Copy>()
  private names: Record<string, string> = {}

  constructor(private readonly bridge: VoiceBridge) {}

  /** Reads the names of the known documents, which are asked for without waiting. */
  async refreshNames(): Promise<void> {
    this.names = await this.bridge.noteNames()
  }

  /** Takes the document of a session that is being opened. */
  async open(sessionId: string): Promise<string> {
    const copy = await this.bridge.openNote(sessionId)
    await this.take(copy)
    return copy.key
  }

  private async take({ key, name, file, size }: NoteCopy): Promise<Copy> {
    const opened = await openNote(new AppFile(this.bridge, file, size))
    const before = this.copies.get(key)?.stamp.mtimeMs ?? 0
    // There is no time to go by on a phone. Another one only says that it is another state.
    const stamp = { size, mtimeMs: Math.max(Date.now(), before + 1) }
    const copy = { opened, stamp, file }
    this.copies.set(key, copy)
    this.names[key] = name
    return copy
  }

  exists(path: string): Promise<boolean> {
    return this.bridge.noteExists(path)
  }
  isSame(a: string, b: string): boolean {
    return a === b
  }
  nameOf(path: string): string {
    return this.names[path] ?? ''
  }

  /** The stamp of the copy as long as the document is the same, byte for byte. */
  async stampOf(path: string): Promise<FileStamp | null> {
    const copy = this.copies.get(path)
    if (!copy) {
      return (await this.exists(path))
        ? (await this.take(await this.bridge.copyNote(path))).stamp
        : null
    }
    const now = await this.bridge.compareNote(path, copy.file).catch((error: unknown) => {
      // A document without a place of its own, like one that another app sent.
      if (voiceFileTrouble(error) === 'gone') return 'gone' as const
      throw error
    })
    if (now === 'gone') return null
    if (now === 'same') return copy.stamp
    return (await this.take(await this.bridge.copyNote(path))).stamp
  }

  /** The last copy: `stampOf` takes a new one when the document is another. */
  async read(path: string): Promise<NoteOnDisk> {
    return this.copies.get(path) ?? this.take(await this.bridge.copyNote(path))
  }

  contentsOf = contentsOf

  /** The copy that a document is read from, or the place itself for a file of the app's. */
  readonly fileOf = (path: string): string => this.copies.get(path)?.file ?? path

  async sound(folder: string, file: string): Promise<OutsideSound> {
    const path = `voice/sessions/${folder}/${file}`
    return new AppFile(this.bridge, path, await this.bridge.size(path))
  }

  /** Puts a note file together on the native side, where its sound lies. */
  private async build(write: (sink: ByteSink) => Promise<void>): Promise<string> {
    const { bridge } = this
    const build = await bridge.build()
    await write({
      write: async (chunk) => void (await bridge.addToBuild(build, chunk)),
      copy: async (source, start, end) =>
        source instanceof AppFile
          ? bridge.addPartToBuild(build, source.path, start, end - start)
          : null,
    })
    return build
  }

  /** Makes a file and hands it to another app. */
  async share(name: string, write: (sink: ByteSink) => Promise<void>): Promise<void> {
    await this.bridge.shareBuild(await this.build(write), name)
  }

  /** The same for a file that is made here. */
  shareBytes(name: string, bytes: Uint8Array): Promise<void> {
    return this.share(name, async (sink) => {
      for (let at = 0; at < bytes.length; at += VOICE_PIECE_BYTES) {
        await sink.write(bytes.subarray(at, at + VOICE_PIECE_BYTES))
      }
    })
  }

  async write({ path, note, base, sounds, expected }: WriteOrder): Promise<void> {
    const { bridge } = this
    const build = await this.build((sink) => writeNote({ note, base, sounds, sink }))
    // A place that was picked just now is not a document yet, and nobody else's version is in it.
    if (expected !== null && !sameStamp(await this.stampOf(path), expected)) {
      throw new DocError('changed-elsewhere')
    }
    // Read back there and compared byte for byte; on a failure the old file is put back.
    await this.take(await bridge.writeNote(path, build))
  }

  async holdsSound(
    opened: OpenedNote,
    sounds: ReadonlyMap<string, OutsideSound>,
  ): Promise<boolean> {
    const source = opened.archive.source
    if (!(source instanceof AppFile)) return false
    for (const [file, sound] of sounds) {
      const range = opened.sounds.get(file)
      if (!range || range.end - range.start !== sound.size) return false
      const there = await this.bridge.checksum(source.path, range.start, sound.size)
      if (there !== (await (sound as AppFile).checksum())) return false
    }
    return true
  }

  async findSounds(opened: OpenedNote, sounds: readonly OutsideSound[]): Promise<string[] | null> {
    const listed = opened.note.manifest.audio.map(({ file }) => file)
    const names: string[] = []
    for (const sound of sounds) {
      const alike = opened.archive.entries.filter(({ header }) => header.size === sound.size)
      const crc = alike.length > 0 ? await (sound as AppFile).checksum() : 0
      const entry = alike.find(({ header, name }) => header.crc === crc && !names.includes(name))
      if (!entry || !listed.includes(entry.name)) return null
      names.push(entry.name)
    }
    return names
  }

  /** The copies that may still be read from. */
  get files(): string[] {
    return [...this.copies.values()].map(({ file }) => file)
  }

  forget(path: string): void {
    this.copies.delete(path)
  }
}

/** The disk is full. */
export const isFull = (error: unknown): boolean => voiceFileTrouble(error) === 'diskFull'
