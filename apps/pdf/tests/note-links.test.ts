/**
 * Markup + memo pairs shared by the PC and mobile editors (decision 0229 6, spec S14):
 * a note beside a markup's last line belongs to that markup, and the eraser leaves a
 * markup carrying a memo (such a pair, or a saved markup that roots a comment thread).
 */
import { describe, expect, it } from 'vitest'
import type { LocalMarkup } from '../src/renderer/annotations'
import type { SavedMarkupAnnot } from '../src/renderer/edit-state'
import type { NoteThreadItem, SavedNoteAnnot } from '../src/renderer/note-threads'
import { findNoteLinks, markupKey, markupsWithMemo, NOTE_HEIGHT } from '../src/renderer/note-links'

/** One line of text from x 60 to 220, y 95..110 */
const LINE = [60, 110, 220, 110, 60, 95, 220, 95]

const root = (o: Partial<NoteThreadItem> & Pick<NoteThreadItem, 'key' | 'at'>): NoteThreadItem => ({
  saved: null,
  pendingId: null,
  author: '',
  contents: 'memo',
  timeMs: null,
  color: null,
  replies: [],
  ...o,
})

/** A pending note right of LINE, vertically centred on it */
const beside = root({ key: 'Pn1', pendingId: 'n1', at: [224, (95 + 110) / 2 + NOTE_HEIGHT / 2] })
/** A pending note far below LINE */
const away = root({ key: 'Pn2', pendingId: 'n2', at: [224, 400] })

const pending = (id: string, pageIndex = 0): LocalMarkup => ({
  id,
  pageIndex,
  type: 'highlight',
  color: [1, 0.95, 0.6],
  quads: [LINE],
})

const saved = (objNum: number): SavedMarkupAnnot => ({
  pageIndex: 0,
  objNum,
  type: 'highlight',
  quads: [LINE],
  rect: [60, 95, 220, 110],
})

describe('note links', () => {
  it('pairs a markup with the note beside its last line', () => {
    const links = findNoteLinks([{ pending: pending('hl') }], [beside, away])
    expect(links).toHaveLength(1)
    expect(links[0]!.note.key).toBe('Pn1')
    expect(markupKey(links[0]!.markup)).toBe('p:hl')
  })

  it('finds the markups with a memo: a pair, and a saved markup rooting a thread', () => {
    const commented: SavedNoteAnnot = {
      pageIndex: 0,
      objNum: 41,
      type: 'highlight',
      rect: [60, 95, 220, 110],
      color: null,
      author: '',
      contents: 'a comment',
      timeMs: null,
      inReplyTo: null,
    }
    const thread = root({ key: 'S41', saved: commented, at: [60, 110] })
    const memo = markupsWithMemo(
      [pending('hl'), pending('other-page', 1)],
      0,
      [saved(41)],
      [beside, thread],
    )
    expect([...memo].sort()).toEqual(['p:hl', 's:41'])
  })

  it('finds no memo without notes', () => {
    expect([...markupsWithMemo([pending('hl')], 0, [saved(40)], [])]).toEqual([])
  })
})
