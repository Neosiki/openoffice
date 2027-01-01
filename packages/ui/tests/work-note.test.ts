import { WORK_NOTE_TOOL } from '@genoffice/project-store/work-api'
import { describe, expect, it } from 'vitest'
import { workNoteOf } from '../src/work-note'

const read = (note: unknown) =>
  workNoteOf([{ name: WORK_NOTE_TOOL, summary: 'line', output: JSON.stringify(note) }])

describe('a line of the app', () => {
  it.each([
    { note: 'started', count: 2 },
    { note: 'started', count: 2, changed: 1 },
    { note: 'all-made', count: 2, changed: 0 },
    { note: 'changed', id: 'a', path: 'a.docx', made: 0, left: 0 },
    { note: 'waits', id: 'a', name: 'a.docx', for: 'unsaved' },
    { note: 'stopped', count: 1, stop: { why: 'cannot', cannot: 'tracked' } },
  ])('is read: %j', (note) => {
    expect(read(note)).toEqual(note)
  })

  it.each([
    { note: 'started', count: 2, changed: 'all' },
    { note: 'all-made', count: 2, changed: -1 },
    { note: 'changed', id: 'a', path: 'a.docx', made: 1 },
    { note: 'waits', id: 'a', name: 'a.docx', for: 'later' },
    { note: 'stopped', count: 1, stop: { why: 'cannot' } },
    { note: 'stopped', count: 1, stop: { why: 'cannot', cannot: 'toString' } },
  ])('that this app cannot word is not: %j', (note) => {
    expect(read(note)).toBeNull()
  })
})
