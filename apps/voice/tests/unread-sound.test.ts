/**
 * Sound the recorder cannot read: after a power cut a file may be nothing but zeros. `recover` leaves it
 * out of its answer without a word, and so it is in no note.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { draftOf } from '@genoffice/voice-note'
import { readNoteFile } from '../src/main/note-file'
import { Place } from './desk-helpers'

let place: Place
beforeEach(() => void (place = new Place()))
afterEach(() => place.remove())

const damage = (session: string, file: string, bytes = 20_000) =>
  writeFileSync(place.folders.file(session, 'audio', file), new Uint8Array(bytes))
const isThere = (session: string, file: string) =>
  existsSync(place.folders.file(session, 'audio', file))

describe('sound that cannot be read', () => {
  it('stays when the rest of the recording is saved, and is still listed', async () => {
    const session = await place.recorded()
    damage(session, '0002.opus')
    const doc = await place.open({ session })
    expect(doc.leftOut).toBe(true)
    const path = place.file('회의.voicenote')
    await doc.save(draftOf(doc.saved), path)
    expect((await readNoteFile(path)).opened.sounds.size).toBe(1)
    expect(isThere(session, '0002.opus')).toBe(true)
    expect(await place.unsaved.list()).toMatchObject([{ session }])
    // Also after everything that tidies up.
    await doc.close()
    await place.folders.finishDeletions()
    await (await place.open({ path })).close()
    expect(readFileSync(place.folders.file(session, 'audio', '0001.opus'), 'utf8')).toBe(
      'first sound',
    )
    expect(isThere(session, '0002.opus')).toBe(true)
    // Only a person ends it.
    expect(await place.unsaved.delete(session)).toBe('deleted')
    expect(isThere(session, '0002.opus')).toBe(false)
  })

  it('stays when there is no other', async () => {
    const session = await place.recorded()
    const file = place.folders.file(session, 'session.json')
    const { audio: _, ...rest } = JSON.parse(readFileSync(file, 'utf8')) as { audio: unknown }
    writeFileSync(file, JSON.stringify({ ...rest, durationMs: 0, audio: [] }))
    damage(session, '0001.opus')
    const doc = await place.open({ session })
    await doc.save(draftOf(doc.saved), place.file('회의.voicenote'))
    await doc.close()
    expect(isThere(session, '0001.opus')).toBe(true)
  })

  it('stays when it was added to a note, also when that is opened again', async () => {
    const path = place.file('회의.voicenote')
    const first = await place.open({ session: await place.recorded() })
    await first.save(draftOf(first.saved), path)
    const onto = await first.recordMore((known) => Promise.resolve(known))
    const session = await place.recorded({ seconds: 2, sound: 'second sound', onto })
    damage(session, '0002.opus')
    await first.reload()
    expect(first.leftOut).toBe(true)
    await first.save(draftOf(first.saved), path)
    await first.close()
    const again = await place.open({ path })
    // What could be read is in the file once, and not added a second time.
    expect(again.saved.manifest.durationMs).toBe(5_000)
    expect(isThere(session, '0002.opus')).toBe(true)
  })

  it('is not what a file is that was begun and got no sound', async () => {
    const session = await place.recorded()
    damage(session, '0002.opus', 300)
    const doc = await place.open({ session })
    expect(doc.leftOut).toBe(false)
    await doc.save(draftOf(doc.saved), place.file('회의.voicenote'))
    expect(existsSync(place.folders.dir(session))).toBe(false)
  })
})
