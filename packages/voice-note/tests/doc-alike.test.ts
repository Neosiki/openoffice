/** An open note and the question which voices are one person. The rest of `src/doc` is tested in apps/voice. */
import { describe, expect, it } from 'vitest'

import {
  addRecord,
  alikeGroups,
  dismissAlike,
  draftOf,
  NoteDoc,
  type FolderNote,
  type Heard,
  type HeardFile,
  type HeardRecord,
  type HearingOrder,
  type HearingTold,
  type NoteHost,
} from '../src/index'
import { piece, start, voices } from './heard-helpers'

const ID = 'one'
const SPOKEN: HeardRecord[] = [
  start('run'),
  voices('1@0-5000 2@5000-10000'),
  piece(0, 10_000, '하나.@0-4900 둘.@5000-9900'),
]
const ALIKE: HeardRecord = { kind: 'alike', groups: [[1, 2]] }

/** A recording of ten seconds that is not saved, and an engine that does what `hear` says. */
async function recorded(hear: (order: HearingOrder, told: HearingTold) => Promise<void>) {
  const files = new Map<HeardFile, Heard | null>()
  const createdAt = '2026-12-21T05:00:00.000Z'
  let note: FolderNote = { id: ID, kind: 'recording', language: 'ko', createdAt, savedPath: null }
  const audio = [{ file: 'audio/0001.opus', startMs: 0, durationMs: 10_000 }]
  const host = {
    folders: {
      list: () => Promise.resolve([{ name: ID, note }]),
      readNote: () => Promise.resolve(note),
      writeNote: (_name: string, next: FolderNote) => void (note = next),
      readItems: () => Promise.resolve([]),
      readDraft: () => Promise.resolve(null),
      writeDraft: () => Promise.resolve(),
      readHeard: (_name: string, file: HeardFile) => Promise.resolve(files.get(file) ?? null),
      removeHeard: (_name: string, file: HeardFile) => Promise.resolve(void files.delete(file)),
      addHeard: (_name: string, file: HeardFile, record: HeardRecord) =>
        Promise.resolve(void files.set(file, addRecord(files.get(file) ?? null, record))),
    },
    files: {
      sound: (_folder: string, file: string) => Promise.resolve({ path: file, size: 9 }),
    },
    tool: { recover: () => Promise.resolve({ startedAt: createdAt, audio, gaps: [] }) },
    hearer: {
      cannot: () => Promise.resolve(null),
      hear,
      whatFailed: () => ({ kind: 'failed', code: 'x' }),
    },
    isLive: () => false,
  } as unknown as NoteHost
  return { doc: await new NoteDoc(host).load({ session: ID }), files, host }
}
const tell = async ({ onRecord }: HearingTold, records: readonly HeardRecord[]) => {
  for (const record of records) await onRecord(record)
}
const idle = (doc: NoteDoc) =>
  new Promise<void>((done) => {
    doc.on('hearing', ({ kind }) => kind === 'idle' && done())
  })

describe('an open note', () => {
  it('takes the suggestion in after the text, and the answer stays', async () => {
    const { doc, host } = await recorded((_order, told) => tell(told, [...SPOKEN, ALIKE]))
    const ended = idle(doc)
    doc.goOn()
    await ended
    const asked = [['run-s1', 'run-s2']]
    expect(alikeGroups(doc.saved)).toEqual(asked)
    await doc.keepDraft(draftOf(dismissAlike(doc.saved, asked[0]!)), false)
    expect(alikeGroups(doc.now)).toEqual([])
    // Not saved: the file would still have the question.
    expect(alikeGroups(doc.saved)).toEqual(asked)
    expect(alikeGroups((await new NoteDoc(host).load({ session: ID })).saved)).toEqual(asked)
  })

  it('is complete when the person stops it while only that is left', async () => {
    let last = () => {}
    const { doc } = await recorded(async (_order, told) => {
      await tell(told, SPOKEN)
      last()
      await new Promise<void>((done) => told.signal.addEventListener('abort', () => done()))
    })
    const reached = new Promise<void>((done) => (last = done))
    doc.goOn()
    await reached
    await doc.stopHearing()
    expect(doc.hearing.state).toEqual({ kind: 'idle' })
    expect(doc.saved.transcript.state).toBe('done')
  })

  it('tells the engine which voices are known, and asks first when it writes anew', async () => {
    const orders: HearingOrder[] = []
    let records = SPOKEN.slice(0, 2)
    const { doc, files } = await recorded((order, told) => {
      orders.push(order)
      return tell(told, records)
    })
    const run = async (begin: () => unknown) => {
      const ended = idle(doc)
      await begin()
      await ended
    }
    await run(() => doc.goOn())
    expect(orders[0]).not.toHaveProperty('stretches')
    expect(orders[0]).not.toHaveProperty('alikeFirst')
    records = SPOKEN.slice(2)
    await run(() => doc.goOn())
    expect(orders[1]).toMatchObject({
      known: 'voices',
      stretches: files.get('heard.json')!.stretches,
    })

    records = [start('redo'), SPOKEN[1]!, ALIKE]
    await run(() => doc.hearAgain('ko'))
    expect(orders[2]).toMatchObject({ file: 'redo.json', known: 'nothing', alikeFirst: true })
    records = SPOKEN.slice(2)
    await run(() => doc.goOn())
    // That was answered before the words were interrupted.
    expect(orders[3]).toMatchObject({ known: 'voices', alikeFirst: true })
    expect(orders[3]).not.toHaveProperty('stretches')
  })
})
