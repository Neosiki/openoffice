/** "Transcribe again" with the note of the main process and the note of the page, joined as the bridge joins them. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { alikeGroups, draftOf, replaceTurnText } from '@genoffice/voice-note'
import type { NoteDoc } from '../src/main/note-doc'
import { readNoteFile } from '../src/main/note-file'
import { OpenNote } from '../src/renderer/note/open-note'
import type { EditedNote, VoiceApi } from '../src/shared/ipc'
import { Place, textOf, until } from './desk-helpers'
import { noteScreenOf } from './fake-page'

let place: Place
beforeEach(() => {
  place = new Place()
})
afterEach(() => place.remove())

function shownBy(doc: NoteDoc): OpenNote {
  const keep = ({ tookRedo = false, ...draft }: EditedNote) => doc.keepDraft(draft, tookRedo)
  const api: Partial<VoiceApi> = {
    setDirty: (dirty) => {
      if (dirty) doc.dirty = true
      else if (doc.dirty) void doc.dropDraft()
    },
    writeDraft: keep,
    stopHearing: () => doc.stopHearing(),
    save: async ({ note: { tookRedo = false, ...draft } }) => {
      const { soundMissing } = await doc.save(draft, doc.path!, tookRedo)
      doc.dirty = false
      return { ok: true, filePath: doc.path!, soundMissing }
    },
  }
  const open = new OpenNote(
    api as VoiceApi,
    noteScreenOf({
      filePath: doc.path,
      note: doc.now,
      restored: doc.edited !== null,
      heard: doc.heardNow,
      redo: doc.redo,
      unsavedSound: null,
      justRecorded: false,
    }),
  )
  doc.on('hearing', (state) => open.hears(state))
  doc.on('record', (file, record) => open.heardRecord(record, file === 'redo.json'))
  return open
}
const correct = (open: OpenNote, text: string): void =>
  open.edit(replaceTurnText(open.note, open.note.transcript.turns[0]!.id, text))
const inFile = async (path: string) => textOf((await readNoteFile(path)).opened.note)

/** A saved note of four seconds that is being written down again, two of them done. */
async function halfway(): Promise<{ doc: NoteDoc; open: OpenNote; path: string }> {
  const path = place.file('a.voicenote')
  const doc = await place.open({ session: await place.recorded({ seconds: 4 }) })
  await doc.save(draftOf(doc.saved), path)
  place.speech.allow(4)
  doc.goOn()
  await until('the text', () => doc.saved.transcript.state === 'done')
  await until('some rest', () => place.speech.running === 0)
  const open = shownBy(doc)
  place.speech.word = 'again'
  await doc.hearAgain('en')
  place.speech.allow(2)
  await until('half of it', () => doc.redo?.nextMs === 2_000)
  return { doc, open, path }
}

it('a save in the middle of it does not lose the new text, which never comes back later', async () => {
  const { doc, open, path } = await halfway()
  correct(open, 'corrected meanwhile')
  expect((await open.save('save')).ok).toBe(true)
  place.speech.allow(2)
  await until('the new text', () => textOf(open.note) === 'again0 again1 again2 again3')

  correct(open, 'corrected for an hour')
  await open.save('save')
  await doc.close()
  const next = shownBy(await place.open({ path }))
  expect(textOf(next.note)).toBe('corrected for an hour')
  expect(next.getView().dirty).toBe(false)
  expect(await inFile(path)).toBe('corrected for an hour')
})

it('only [Stop] throws away what it has so far', async () => {
  const { doc, open } = await halfway()
  await open.stopHearing()
  expect(textOf(open.note)).toBe('w0 w1 w2 w3')
  place.speech.word = 'third'
  await doc.hearAgain('en')
  place.speech.allow(4)
  await until('the new text', () => textOf(open.note) === 'third0 third1 third2 third3')
})

it('asks which voices are one person on the page as soon as the new text is taken', async () => {
  const path = place.file('b.voicenote')
  const doc = await place.open({ session: await place.recorded({ seconds: 4 }) })
  await doc.save(draftOf(doc.saved), path)
  place.speech.voices = 2
  place.speech.allow(4)
  doc.goOn()
  await until('the text', () => doc.saved.transcript.state === 'done')
  await until('the voices compared', () => doc.heard?.alike !== null)
  const open = shownBy(doc)
  expect(alikeGroups(open.note)).toEqual([])

  place.speech.word = 'again'
  place.speech.alike = [[1, 2]]
  await doc.hearAgain('en')
  place.speech.allow(4)
  await until('the new text', () => textOf(open.note) === 'again0 again1 again2 again3')
  await open.writeDraft()
  await until('the question', () => alikeGroups(open.note).length > 0)
  expect(alikeGroups(open.note)[0]).toHaveLength(2)
})

describe('new text that is undone', () => {
  /** The whole of it is on the page. */
  async function whole(saved: boolean) {
    const session = await place.recorded({ seconds: 4 })
    const key = saved ? { path: place.file('c.voicenote') } : { session }
    const doc = await place.open({ session })
    if (saved) await doc.save(draftOf(doc.saved), place.file('c.voicenote'))
    place.speech.allow(4)
    doc.goOn()
    await until('the text', () => doc.saved.transcript.state === 'done')
    await until('some rest', () => place.speech.running === 0)
    const open = shownBy(doc)
    place.speech.word = 'again'
    await doc.hearAgain('en')
    place.speech.allow(4)
    await until('the new text', () => textOf(open.note) === 'again0 again1 again2 again3')
    await until('some rest', () => place.speech.running === 0)
    return { doc, open, key }
  }

  it.each([
    ['at once, in a note with a file', true, false],
    ['at once, in a recording that is not saved', false, false],
    ['after it was kept, in a note with a file', true, true],
    ['after it was kept, in a recording that is not saved', false, true],
  ])('does not come back: %s', async (_, saved, kept) => {
    const { doc, open, key } = await whole(saved)
    if (kept) await open.writeDraft()
    open.undoStep()
    expect([textOf(open.note), open.getView().dirty]).toEqual(['w0 w1 w2 w3', false])
    await doc.close()

    const next = await place.open(key)
    const page = shownBy(next)
    expect([textOf(page.note), page.getView().dirty]).toEqual(['w0 w1 w2 w3', false])
    // AutoSave writes whatever the page has.
    if (!saved) return
    await page.save('save', true)
    expect(await inFile(place.file('c.voicenote'))).toBe('w0 w1 w2 w3')
  })

  it('does not come back when the note has other changes, which are kept', async () => {
    const { doc, open, key } = await whole(false)
    open.undoStep()
    correct(open, 'corrected')
    await open.writeDraft()
    await doc.close({ keepDrafts: true })
    const next = await place.open(key)
    expect([textOf(next.now), textOf(next.saved), next.redo]).toEqual([
      'corrected',
      'w0 w1 w2 w3',
      null,
    ])
  })

  it('leaves a text that was stopped halfway, which goes on where it was', async () => {
    const doc = await place.open({ session: await place.recorded({ seconds: 4 }) })
    place.speech.allow(2)
    doc.goOn()
    await until('half of it', () => doc.saved.transcript.nextMs === 2_000)
    await doc.stopHearing()
    const open = shownBy(doc)
    place.speech.word = 'again'
    await doc.hearAgain('en')
    place.speech.allow(4)
    await until('the new text', () => textOf(open.note) === 'again0 again1 again2 again3')
    await open.writeDraft()
    open.undoStep()
    await until('the stop', () => open.getView().hearing.kind === 'stopped')
    expect(textOf(open.note)).toBe('w0 w1')
    place.speech.word = 'w'
    await doc.goOnHearing()
    place.speech.allow(2)
    await until('the rest', () => open.note.transcript.state === 'done')
    expect(textOf(open.note)).toBe('w0 w1 w2 w3')
    expect(textOf(doc.saved)).toBe('w0 w1 w2 w3')
  })
})
