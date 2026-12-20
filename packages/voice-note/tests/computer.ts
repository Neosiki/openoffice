/** For tests of an open note: a computer in memory. */
import {
  heardLine,
  NoteDoc,
  openNote,
  parseHeard,
  writeNote,
  type FolderNote,
  type HeardFile,
  type HeardRecord,
  type HearingOrder,
  type HearingTold,
  type KeptDraft,
  type NoteHost,
  type VoiceNote,
  type WriteOrder,
} from '../src/index'
import { piece, start, voices } from './heard-helpers'
import { sink, soundBytes, source } from './helpers'

export const PATH = '회의.voicenote'
export const TEXT = [
  voices('1@0-5000 2@5000-10000'),
  piece(0, 10_000, '하나.@0-4900 둘.@5000-9900'),
] as const

/** Work folders and note files in memory, and an engine that says what a test wants. */
export class Computer {
  readonly folders = new Map<string, Partial<Record<HeardFile, string>> & Kept>()
  readonly files = new Map<string, { bytes: Uint8Array; mtimeMs: number }>()
  readonly orders: HearingOrder[] = []
  writes = 0
  /** How many orders had been given whenever decoded sound was let go. */
  readonly letGo: number[] = []
  words: (order: HearingOrder, told: HearingTold) => Promise<void> = (order, told) =>
    tell(told, [start(order.file === 'redo.json' ? 'again' : 'run'), ...TEXT])
  compare: (told: HearingTold) => Promise<void> = (told) =>
    tell(told, [{ kind: 'alike', groups: [[1, 2]] }])
  cannotCompare?: true
  /** The engine's failures are not gone on from without being asked. */
  isFinal = false
  /** Files in every `audio` folder beside the one that is read. */
  more: { file: string; bytes: Uint8Array }[] = []
  /** How many comparisons are going on. */
  comparing = 0
  write = async ({ path, note, base, sounds }: WriteOrder): Promise<void> => {
    const out = sink()
    await writeNote({ note, base, sounds, sink: out })
    this.files.set(path, { bytes: out.bytes(), mtimeMs: ++this.writes })
  }

  constructor() {
    const createdAt = '2026-12-21T05:00:00.000Z'
    const note = {
      id: 'one',
      kind: 'recording',
      language: 'ko',
      createdAt,
      savedPath: null,
    } as const
    this.folders.set('first', { note })
  }

  get compared(): number {
    return this.orders.filter(({ alike }) => alike === 'only').length
  }

  host(): NoteHost {
    const { folders, files } = this
    const of = (name: string) => folders.get(name)!
    const audio = [{ file: 'audio/0001.opus', startMs: 0, durationMs: 10_000 }]
    const later = <T>(value: T) => Promise.resolve(value)
    const stampOf = (path: string) => {
      const file = files.get(path)
      return later(file ? { size: file.bytes.length, mtimeMs: file.mtimeMs } : null)
    }
    return {
      folders: {
        create: (note: FolderNote) => {
          const name = `made-${folders.size}`
          folders.set(name, { note })
          return later(name)
        },
        list: () => later([...folders].map(([name, { note }]) => ({ name, note }))),
        names: () => later([...folders.keys()]),
        readNote: (name: string) => later(folders.get(name)?.note ?? null),
        writeNote: (name: string, note: FolderNote) => void (of(name).note = note),
        readItems: () => later([]),
        readHeard: (name: string, file: HeardFile) => later(parseHeard(of(name)[file] ?? '').heard),
        addHeard: (name: string, file: HeardFile, record: HeardRecord) =>
          later(void (of(name)[file] = (of(name)[file] ?? '') + heardLine(record))),
        removeHeard: (name: string, file: HeardFile) => later(void delete of(name)[file]),
        readDraft: (name: string) => later(of(name).draft ?? null),
        writeDraft: (name: string, draft: KeptDraft) => later(void (of(name).draft = draft)),
        removeDraft: (name: string) => later(void delete of(name).draft),
        soundBytes: () => later(900 + this.more.reduce((sum, { bytes }) => sum + bytes.length, 0)),
        soundFiles: () =>
          later(
            [{ file: 'audio/0001.opus', bytes: soundBytes(900) }, ...this.more].map(
              ({ file, bytes }) => ({ file, size: bytes.length }),
            ),
          ),
        removeText: (name: string) => later(void folders.delete(name)),
        soundIsSaved: (name: string, path: string, keepText: boolean) => {
          if (!keepText) return later(void folders.delete(name))
          const note: FolderNote = { ...of(name).note, kind: 'transcribe', savedPath: path }
          return later(void (of(name).note = note))
        },
      },
      files: {
        exists: (path: string) => files.has(path),
        isSame: (a: string, b: string) => a === b,
        stampOf,
        read: async (path: string) => ({
          opened: await openNote(source(files.get(path)!.bytes)),
          stamp: (await stampOf(path))!,
        }),
        write: (order: WriteOrder) => this.write(order),
        contentsOf: ({ archive }: { archive: { entries: readonly { header: object }[] } }) =>
          JSON.stringify(archive.entries.map(({ header }) => header)),
        sound: (_folder: string, path: string) => {
          const bytes = this.more.find(({ file }) => file === path)?.bytes ?? soundBytes(900)
          return later({ ...source(bytes), path })
        },
        holdsSound: () => later(true),
      },
      tool: {
        recover: () => later({ startedAt: '2026-12-21T05:00:00.000Z', audio, gaps: [] }),
      },
      hearer: {
        cannot: () => later(null),
        hear: (order: HearingOrder, told: HearingTold) => {
          this.orders.push(order)
          if (order.alike !== 'only') return this.words(order, told)
          told.onPlace(0)
          told.onProgress({ step: 'alike', atMs: 0 })
          this.comparing++
          return this.compare(told).finally(() => this.comparing--)
        },
        whatFailed: () => ({ kind: 'failed', code: 'x' }),
        isFinal: () => this.isFinal,
        ...(this.cannotCompare && { cannotCompare: true }),
      },
      isLive: () => false,
      soundIsHeard: () => later(void this.letGo.push(this.orders.length)),
    } as unknown as NoteHost
  }

  open(): Promise<NoteDoc> {
    const key = this.files.has(PATH) ? { path: PATH } : { session: 'first' }
    return new NoteDoc(this.host()).load(key)
  }
  async inFile(): Promise<VoiceNote> {
    return (await openNote(source(this.files.get(PATH)!.bytes))).note
  }
  heard(): string[] {
    return [...this.folders.values()].flatMap((folder) => folder['heard.json'] ?? [])
  }
}
interface Kept {
  note: FolderNote
  draft?: KeptDraft
}

export async function tell(
  { onRecord }: HearingTold,
  records: readonly HeardRecord[],
): Promise<void> {
  for (const record of records) await onRecord(record)
}
/** Goes on until it is stopped, and then has no answer. */
export const forever = ({ signal }: HearingTold) =>
  new Promise<void>((done) => signal.addEventListener('abort', () => done()))
/** Time for everything that is going on by itself, to see that nothing more comes. */
export const rest = () => new Promise((done) => setTimeout(done, 30))
