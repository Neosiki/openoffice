import { expect, it } from 'vitest'
import { draftOf } from '../src/index'
import { Computer, PATH } from './computer'

it('never deletes recorded sound that could not be read, and so is not in the file', async () => {
  const computer = new Computer()
  computer.soundBytes = 900 + 20_000
  const doc = await computer.open()
  expect(doc.leftOut).toBe(true)
  await doc.save(draftOf(doc.saved), PATH)
  // It is still a recording that is not saved.
  expect(computer.folders.get('first')?.note).toMatchObject({ kind: 'recording', savedPath: null })
  await doc.close()
  expect(computer.folders.has('first')).toBe(true)
})

it('does not mind a file that was begun and got no sound', async () => {
  const computer = new Computer()
  computer.soundBytes = 900 + 300
  const doc = await computer.open()
  expect(doc.leftOut).toBe(false)
  await doc.save(draftOf(doc.saved), PATH)
  expect(computer.folders.get('first')?.note.kind).not.toBe('recording')
})
