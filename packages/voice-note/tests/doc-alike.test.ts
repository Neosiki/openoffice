/** An open note and the question which voices are one person. The rest of `src/doc` is tested in apps/voice. */
import { describe, expect, it, vi } from 'vitest'

import {
  alikeGroups,
  dismissAlike,
  draftOf,
  heardLine,
  NoteDoc,
  openNote,
  parseHeard,
  renameSpeaker,
  withRedo,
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
  UnsavedRecordings,
} from '../src/index'
import { piece, start, voices } from './heard-helpers'
import { sink, soundBytes, source } from './helpers'

const PATH = '회의.voicenote'
const TEXT = [
  voices('1@0-5000 2@5000-10000'),
  piece(0, 10_000, '하나.@0-4900 둘.@5000-9900'),
] as const
const SUGGESTED = [['run-s1', 'run-s2']]

/** Work folders and note files in memory, and an engine that says what a test wants. */
class Computer {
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
        sound: (_folder: string, path: string) => later({ ...source(soundBytes(900)), path }),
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

async function tell({ onRecord }: HearingTold, records: readonly HeardRecord[]): Promise<void> {
  for (const record of records) await onRecord(record)
}
/** Goes on until it is stopped, and then has no answer. */
const forever = ({ signal }: HearingTold) =>
  new Promise<void>((done) => signal.addEventListener('abort', () => done()))
const nothing = () => Promise.resolve()
/** Time for everything that is going on by itself, to see that nothing more comes. */
const rest = () => new Promise((done) => setTimeout(done, 30))

/** A note whose text is in its file, while it is still looked whose voices are one. */
async function comparing(computer = new Computer()) {
  const doc = await computer.open()
  await doc.save(draftOf(doc.saved), PATH)
  const { compare } = computer
  computer.compare = forever
  doc.goOn()
  await vi.waitFor(() => expect(doc.hearing.state).toEqual({ kind: 'idle', comparing: true }))
  computer.compare = compare
  return { computer, doc }
}

describe('the question which voices are one person', () => {
  it('keeps nobody waiting: the text is in the file and done before', async () => {
    const { computer, doc } = await comparing()
    expect((await computer.inFile()).transcript).toMatchObject({ state: 'done', nextMs: 10_000 })
    expect(doc.dirty).toBe(false)
    expect(computer.orders.map(({ alike }) => alike)).toEqual([undefined, 'only'])
    expect(computer.orders[1]).toMatchObject({ known: 'voices', fromMs: 10_000 })
    expect(computer.orders[1]!.stretches).toHaveLength(2)
    await doc.close()
  })

  it('is only told of as something that can be overlooked', async () => {
    const computer = new Computer()
    const doc = await computer.open()
    const states: object[] = []
    doc.on('hearing', (state) => states.push(state))
    doc.goOn()
    await vi.waitFor(() => expect(alikeGroups(doc.saved)).toEqual(SUGGESTED))
    await rest()
    expect(states).toEqual([{ kind: 'idle' }, { kind: 'idle', comparing: true }, { kind: 'idle' }])
    expect(doc.dirty).toBe(false)
  })

  it('is asked again after a save, and the answer goes into the file by itself', async () => {
    const { computer, doc } = await comparing()
    await doc.save(draftOf(renameSpeaker(doc.saved, 'run-s1', '김하나')), PATH)
    await vi.waitFor(() => expect(computer.folders.size).toBe(0))
    expect(computer.compared).toBe(2)
    const note = await computer.inFile()
    expect(alikeGroups(note)).toEqual(SUGGESTED)
    expect(note.transcript.speakers[0]!.name).toBe('김하나')
    expect([doc.dirty, doc.edited]).toEqual([false, null])
  })

  it('survives any number of saves', async () => {
    const { computer, doc } = await comparing()
    computer.compare = forever
    for (let i = 2; i < 5; i++) {
      await doc.save(draftOf(renameSpeaker(doc.saved, 'run-s1', `이름 ${i}`)), PATH)
      await vi.waitFor(() => expect(computer.compared).toBe(i))
    }
    await doc.close()
    expect(computer.folders.size).toBe(1)
  })

  it('leaves no text beside the note, only the voices, from the moment the file has it', async () => {
    const { computer, doc } = await comparing()
    const kept = () => JSON.stringify([...computer.folders.values()])
    expect(computer.heard()).toEqual([])
    expect(kept()).not.toContain('하나')
    expect(kept()).toContain('"stretches"')
    await doc.close()
    expect(kept()).not.toContain('하나')
    // Also what the second opening hears is the question alone.
    const again = await computer.open()
    expect(again.saved).toEqual(doc.saved)
    again.goOn()
    await vi.waitFor(() => expect(computer.folders.size).toBe(0))
    expect(computer.orders.at(-1)).toMatchObject({ alike: 'only', fromMs: 10_000 })
    expect(alikeGroups(await computer.inFile())).toEqual(SUGGESTED)
  })

  it('goes with the note when its file is gone, but not changes that were kept', async () => {
    const { computer, doc } = await comparing()
    await doc.close()
    const unsaved = new UnsavedRecordings({ ...computer.host(), isSearching: () => false })
    expect(await unsaved.list()).toEqual([])
    expect(computer.folders.size).toBe(1)
    computer.files.delete(PATH)
    const [folder] = computer.folders.values()
    folder!.draft = { ...draftOf(doc.saved), madeOn: null }
    await unsaved.list()
    expect(computer.folders.size).toBe(1)
    delete folder!.draft
    expect(await unsaved.list()).toEqual([])
    expect(computer.folders.size).toBe(0)
  })

  it('is given up for good after three openings', async () => {
    const { computer, doc } = await comparing()
    await doc.close()
    for (const count of [2, 3]) {
      computer.compare = count === 2 ? forever : nothing
      const again = await computer.open()
      again.goOn()
      await vi.waitFor(() => expect(computer.compared).toBe(count))
      await rest()
      // The third time it ended without an answer, and everything goes at once.
      expect(computer.folders.size).toBe(count === 2 ? 1 : 0)
      await again.close()
    }
    const last = await computer.open()
    last.goOn()
    await rest()
    expect(computer.compared).toBe(3)
  })

  it('is given up as well when the third opening is cut short, by closing or by a crash', async () => {
    for (const crash of [false, true]) {
      const { computer, doc } = await comparing()
      computer.compare = forever
      await doc.close()
      for (const count of [2, 3]) {
        const again = await computer.open()
        again.goOn()
        await vi.waitFor(() => expect(computer.compared).toBe(count))
        await again.close({ keepDrafts: crash })
      }
      const last = await computer.open()
      last.goOn()
      await rest()
      await last.close()
      expect([computer.compared, computer.folders.size]).toEqual([3, 0])
    }
  })

  it('is asked when the note is opened again, and then what it needed is gone', async () => {
    const { computer, doc } = await comparing()
    await doc.close()
    await rest()
    expect([computer.compared, computer.folders.size]).toEqual([1, 1])
    const again = await computer.open()
    await rest()
    expect(computer.compared).toBe(1)
    again.goOn()
    await vi.waitFor(() => expect(computer.folders.size).toBe(0))
    expect(alikeGroups(await computer.inFile())).toEqual(SUGGESTED)
    const third = await computer.open()
    third.goOn()
    await rest()
    expect(computer.compared).toBe(2)
  })

  it('is not asked twice in one opening when no answer comes', async () => {
    const computer = new Computer()
    computer.compare = nothing
    const { doc } = await comparing(computer)
    await doc.save(draftOf(doc.saved), PATH)
    await vi.waitFor(() => expect(computer.compared).toBe(2))
    await rest()
    await doc.save(draftOf(renameSpeaker(doc.saved, 'run-s1', '김하나')), PATH)
    doc.goOn()
    await rest()
    expect(computer.compared).toBe(2)
    await doc.close()

    computer.compare = () => Promise.reject(new Error('the engine died'))
    const again = await computer.open()
    again.goOn()
    await vi.waitFor(() => expect(computer.compared).toBe(3))
    await rest()
    expect([computer.compared, again.hearing.state]).toEqual([3, { kind: 'idle' }])
  })

  it('leaves the file as it is when no two are one person', async () => {
    const { computer, doc } = await comparing()
    computer.compare = (told) => tell(told, [{ kind: 'alike', groups: [] }])
    await doc.close()
    const { writes } = computer
    const again = await computer.open()
    again.goOn()
    await vi.waitFor(() => expect(computer.folders.size).toBe(0))
    expect(computer.writes).toBe(writes)
  })

  it('does not touch what the person changes meanwhile', async () => {
    const { computer, doc } = await comparing()
    const changed = renameSpeaker(doc.saved, 'run-s2', '이두리')
    await doc.keepDraft(draftOf(changed), false)
    await doc.close({ keepDrafts: true })
    const again = await computer.open()
    again.goOn()
    await vi.waitFor(() => expect(alikeGroups(again.edited!)).toEqual(SUGGESTED))
    expect(again.edited!.transcript.speakers[1]!.name).toBe('이두리')
    expect((await computer.inFile()).transcript).not.toHaveProperty('alike')
    // [Do not save]: what was found is no change of the person's.
    await again.dropDraft()
    const note = await computer.inFile()
    expect(note.transcript.speakers[1]!.name).toBeNull()
    expect(alikeGroups(note)).toEqual(SUGGESTED)
    expect(computer.folders.size).toBe(0)
  })

  it('that was answered stays answered, saved or not', async () => {
    const computer = new Computer()
    const doc = await computer.open()
    doc.goOn()
    await vi.waitFor(() => expect(alikeGroups(doc.saved)).toEqual(SUGGESTED))
    await doc.keepDraft(draftOf(dismissAlike(doc.saved, SUGGESTED[0]!)), false)
    expect(alikeGroups(doc.now)).toEqual([])
    expect(alikeGroups(doc.saved)).toEqual(SUGGESTED)
    await doc.save(draftOf(doc.now), PATH)
    const again = await computer.open()
    again.goOn()
    await rest()
    expect(alikeGroups(again.now)).toEqual([])
    expect([computer.compared, computer.folders.size]).toEqual([1, 0])
  })
})

describe('it is never asked', () => {
  const after = async (computer: Computer) => {
    const doc = await computer.open()
    await doc.save(draftOf(doc.saved), PATH)
    doc.goOn()
    await vi.waitFor(() => expect(doc.saved.transcript.state).toBe('done'))
    await rest()
    expect([computer.compared, computer.folders.size]).toEqual([0, 0])
  }

  it('of one voice alone', async () => {
    const computer = new Computer()
    const said = [start('run'), voices('1@0-9000'), TEXT[1]]
    computer.words = (_order, told) => tell(told, said)
    await after(computer)
  })

  it('of an engine that does not know the question', async () => {
    const computer = new Computer()
    computer.cannotCompare = true
    await after(computer)
  })

  it('once the sound was erased, for which it is stopped first', async () => {
    const { computer, doc } = await comparing()
    computer.compare = forever
    const { write } = computer
    computer.write = (order) => {
      expect(computer.comparing).toBe(0)
      return write(order)
    }
    await doc.deleteSound()
    expect((await computer.inFile()).manifest.soundRemoved).toBe(true)
    doc.goOn()
    await rest()
    expect([computer.compared, computer.folders.size]).toEqual([1, 0])
  })
})

describe('"transcribe again"', () => {
  it('asks before the words, and goes on after an interruption with what is known', async () => {
    const { computer, doc } = await comparing()
    const first = [start('again'), TEXT[0], { kind: 'alike', groups: [[1, 2]] }] as HeardRecord[]
    computer.words = (_order, told) => tell(told, first.slice(0, 2))
    await doc.hearAgain('ko')
    await vi.waitFor(() => expect(computer.orders).toHaveLength(3))
    expect(computer.orders[2]).toMatchObject({ known: 'nothing', alike: 'first' })
    await rest()
    computer.words = (_order, told) => tell(told, first.slice(2))
    doc.goOn()
    await rest()
    expect(computer.orders[3]).toMatchObject({ known: 'voices', alike: 'first' })
    expect(computer.orders[3]!.stretches).toHaveLength(2)
    computer.words = (_order, told) => tell(told, TEXT.slice(1))
    doc.goOn()
    await rest()
    expect(computer.orders[4]).not.toHaveProperty('alike')

    // The old text was never compared to the end, and now nobody asks about it any more.
    const taken = withRedo(doc.saved, doc.redo!)
    expect(alikeGroups(taken)).toEqual(SUGGESTED)
    await doc.keepDraft(draftOf(taken), true)
    await doc.save(draftOf(taken), PATH, true)
    await rest()
    expect([computer.compared, computer.folders.size]).toEqual([1, 0])
    expect(alikeGroups(await computer.inFile())).toEqual(SUGGESTED)
  })

  it('that is stopped leaves the old text, about which it is still asked', async () => {
    const { computer, doc } = await comparing()
    computer.words = (_order, told) => forever(told)
    await doc.hearAgain('ko')
    await vi.waitFor(() => expect(computer.orders).toHaveLength(3))
    await doc.stopHearing()
    await vi.waitFor(() => expect(alikeGroups(doc.saved)).toEqual(SUGGESTED))
    await vi.waitFor(() => expect(computer.folders.size).toBe(0))
  })
})

describe('sound that was decoded to be heard', () => {
  it('is kept until the voices were compared as well', async () => {
    const { computer, doc } = await comparing()
    await rest()
    expect(computer.letGo).toEqual([])
    // Stopped in the middle, as by a save, there is still something to hear.
    await doc.save(draftOf(doc.saved), PATH)
    await vi.waitFor(() => expect(alikeGroups(doc.saved)).toEqual(SUGGESTED))
    await vi.waitFor(() =>
      expect(new Set(computer.letGo)).toEqual(new Set([computer.compared + 1])),
    )
  })

  it('is let go at once where nothing is compared', async () => {
    const computer = new Computer()
    computer.cannotCompare = true
    const doc = await computer.open()
    doc.goOn()
    await vi.waitFor(() => expect(computer.letGo).toEqual([1]))
  })

  it('is let go when no answer comes', async () => {
    const computer = new Computer()
    computer.compare = () => Promise.reject(new Error('no answer'))
    const doc = await computer.open()
    doc.goOn()
    await vi.waitFor(() => expect(computer.letGo.length).toBeGreaterThan(0))
    expect(new Set(computer.letGo)).toEqual(new Set([2]))
  })

  it('is kept when the person stops it or it is paused, and for "transcribe again"', async () => {
    const computer = new Computer()
    computer.words = async (order, told) => {
      await tell(told, [start('run'), TEXT[0], piece(0, 4_000, '하나.@0-3900')])
      return forever(told)
    }
    const doc = await computer.open()
    doc.goOn()
    await vi.waitFor(() => expect(doc.saved.transcript.nextMs).toBe(4_000))
    await doc.stopHearing()
    await rest()
    expect(computer.letGo).toEqual([])
    await doc.hearAgain('en')
    await rest()
    expect(computer.letGo).toEqual([])
    await doc.close()
  })
})
