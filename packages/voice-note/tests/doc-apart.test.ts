/**
 * A recording that was added to a saved note is opened alone while the file of the note is away,
 * and is written down there. Then the file comes back, and both are one note again.
 */
import { expect, it } from 'vitest'

import { draftOf, NoteDoc, replaceTurnText, type VoiceNote } from '../src/index'
import { Computer, forever, PATH, rest, tell } from './computer'
import { piece, start, voices } from './heard-helpers'

const NOTE_MS = 10_000
const HALF_MS = 5_000

/** Every word says what sound it is in, and where: `note5000.`, `more0.` */
const wordAt = (atMs: number, isAlone: boolean): string =>
  isAlone ? `more${atMs}.` : atMs < NOTE_MS ? `note${atMs}.` : `more${atMs - NOTE_MS}.`

const said = (note: VoiceNote): string[] => note.transcript.turns.map(({ text }) => text)
/** What stands in the text at each time in the sound the note had before. */
const saidInNote = ({ transcript }: VoiceNote): [number, string][] =>
  transcript.turns
    .flatMap(({ words }) => words)
    .filter(({ startMs }) => startMs < NOTE_MS)
    .map(({ startMs, text }) => [startMs, text])

/** The note is written down to its half; `more` was added to it and is written down alone. */
async function writtenApart({ addedMs, isStopped }: { addedMs: number; isStopped: boolean }) {
  const computer = new Computer()
  computer.cannotCompare = true
  computer.lengths.more = addedMs
  let runs = 0
  let untilMs = HALF_MS
  let isAlone = false
  computer.words = async (order, told) => {
    const { fromMs, durationMs } = order
    if (order.known === 'nothing') {
      await tell(told, [start(`run${++runs}`, fromMs), voices(`1@0-${durationMs}`)])
    }
    for (let at = fromMs; at < Math.min(durationMs, untilMs); at += 5000) {
      const endMs = Math.min(durationMs, at + 5000)
      await tell(told, [piece(at, endMs, `${wordAt(at, isAlone)}@${at}-${endMs - 100}`)])
    }
    if (untilMs < durationMs) await forever(told)
  }

  const doc = await computer.open()
  doc.goOn()
  await rest()
  if (isStopped) await doc.stopHearing()
  await doc.save(draftOf(doc.saved), PATH)
  doc.dirty = false
  await rest()
  expect(said(await computer.inFile())).toEqual(['note0.'])
  await doc.recordMore((onto) => {
    const createdAt = '2026-12-21T06:00:00.000Z'
    computer.folders.set('more', { note: { ...onto, kind: 'append', createdAt, savedPath: null } })
    return Promise.resolve('more')
  })
  await doc.close({ keepDrafts: true })

  const file = computer.files.get(PATH)!
  computer.files.delete(PATH)
  untilMs = Infinity
  isAlone = true
  const alone = await new NoteDoc(computer.host()).load({ session: 'more' })
  alone.goOn()
  await rest()
  expect(alone.now.transcript.state).toBe('done')
  /** The file is there again, and the note is opened. */
  const back = async (): Promise<NoteDoc> => {
    await alone.close({ keepDrafts: true })
    computer.files.set(PATH, file)
    isAlone = false
    const note = await computer.open()
    note.goOn()
    await rest()
    return note
  }
  return { computer, alone, back }
}

/** A person corrects the first turn. */
const corrected = (doc: NoteDoc): Promise<void> => {
  const { id } = doc.now.transcript.turns[0]!
  return doc.keepDraft(draftOf(replaceTurnText(doc.now, id, 'mine.')), false)
}

it.each([
  ['that was stopped', 4_000, true],
  ['that was not stopped', 4_000, false],
])(
  'writes down the other half of a note %s, before a recording of %s ms corrected alone',
  async (_, addedMs, isStopped) => {
    const { computer, alone, back } = await writtenApart({ addedMs, isStopped })
    await corrected(alone)
    const doc = await back()
    if (isStopped) {
      expect(doc.hearing.state).toEqual({ kind: 'stopped' })
      await doc.goOnHearing()
      await rest()
    }
    expect(doc.now.transcript.state).toBe('done')
    expect(saidInNote(doc.now)).toEqual([
      [0, 'note0.'],
      [HALF_MS, 'note5000.'],
    ])
    expect(said(doc.now)).toContain('mine.')
    await doc.save(draftOf(doc.now), PATH)
    const inFile = await computer.inFile()
    expect([said(inFile), inFile.transcript.state]).toEqual([said(doc.now), 'done'])
  },
)
