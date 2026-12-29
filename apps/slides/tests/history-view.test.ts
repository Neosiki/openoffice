// Undo and redo go to what they changed, as measured on PowerPoint for Windows: the slide the edit
// was made on, with what was picked there then.
import { describe, expect, it } from 'vitest'
import type { RenderSlide } from '@genoffice/pptx-render'
import { idAfter, viewAfter, viewOf } from '../src/renderer/history-view'
import { makeTable } from './helpers/table'

const box = (id: string, over: object = {}) => ({
  id: `now_${id}`,
  sourceId: `now_${id}`,
  durableId: `e_${id}`,
  type: 'shape',
  ...over,
})
const slide = (partPath: string, ...nodes: object[]) =>
  ({ partPath, nodes }) as never as RenderSlide
const none = { enteredGroupId: null, editing: null, editingCell: null, tableSelection: null }

describe('an object of a slide that was read anew', () => {
  const before = slide('s1', box('a'), box('b'), box('c', { durableId: undefined }))

  it('is known by the id it keeps, wherever it is now', () => {
    const after = slide('s1', box('b', { sourceId: 'new_b' }), box('a', { sourceId: 'new_a' }))
    expect(idAfter(before, after, 'now_a')).toBe('new_a')
  })

  it('is known by its place when it has none', () => {
    const named = (id: string, over = {}) => box(id, { sourceId: `new_${id}`, ...over })
    const after = slide('s1', named('a'), named('b'), named('c', { durableId: undefined }))
    expect(idAfter(before, after, 'now_c')).toBe('new_c')
  })

  it('has its id still after any other edit, and when it is gone', () => {
    expect(idAfter(before, before, 'now_b')).toBe('now_b')
    expect(idAfter(before, slide('s1', box('b')), 'now_a')).toBe('now_a')
    expect(idAfter(before, slide('s1'), 'child')).toBe('child')
  })
})

describe('what an edit is made on', () => {
  const s = slide('s1', box('a'), box('b'), box('g', { type: 'group' }))

  it('is the objects picked, by the ids they keep', () => {
    expect(viewOf({ ...none, slide: s, selectedIds: ['now_b', 'now_a'] })).toEqual({
      slide: 's1',
      ids: ['e_a', 'e_b'],
    })
    expect(viewOf({ ...none, slide: s, selectedIds: [] })).toEqual({ slide: 's1', ids: [] })
    expect(viewOf({ ...none, slide: undefined as never, selectedIds: [] })).toBeNull()
  })

  it('is the text typed in, the group entered, or cells of a table', () => {
    const typed = { ...none, slide: s, selectedIds: [], editing: { sourceId: 'now_a' } }
    expect(viewOf(typed)?.ids).toEqual(['e_a'])
    const within = { ...none, slide: s, selectedIds: ['child'], enteredGroupId: 'now_g' }
    expect(viewOf(within)?.ids).toEqual(['e_g'])
    const table = slide('s1', makeTable(2, 2))
    const cell = { sourceId: 'tbl', row: 1, col: 0, session: 4 }
    expect(viewOf({ ...none, slide: table, selectedIds: ['tbl'], editingCell: cell })).toEqual({
      slide: 's1',
      ids: ['tbl'],
      cells: [{ row: 1, col: 0 }],
    })
  })
})

describe('where undo and redo go', () => {
  const one = slide('s1', box('a'), box('b'))
  const two = slide('s2', box('c'))
  const was = (slides: RenderSlide[], current: number) => ({
    slides,
    current,
    slide: slides[current]!,
  })

  it('picks again what the edit was made on, also on another slide', () => {
    const slides = [slide('s1', box('a', { sourceId: 'new_a' }), box('b')), two]
    const view = { slide: 's1', ids: ['e_a'] }
    expect(viewAfter(slides, was([one, two], 0), view)).toEqual({
      current: 0,
      ids: ['new_a'],
      cells: null,
    })
    expect(viewAfter(slides, was([one, two], 1), view)).toMatchObject({
      current: 0,
      ids: ['new_a'],
    })
  })

  it('picks what is there again', () => {
    const view = { slide: 's1', ids: [] }
    const back = viewAfter([one, two], was([slide('s1', box('b')), two], 0), view)
    expect(back).toMatchObject({ current: 0, ids: ['now_a'] })
    // of a whole slide that is back, only what was picked on it
    const shown = viewAfter([one, two], was([two], 0), { slide: 's1', ids: ['e_b'] })
    expect(shown).toMatchObject({ current: 0, ids: ['now_b'] })
  })

  it('stays where it is when the slide of the edit is gone, or nothing is known of it', () => {
    const view = { slide: 's2', ids: ['e_c'] }
    expect(viewAfter([one], was([one, two], 1), view)).toMatchObject({ current: 0, ids: [] })
    expect(viewAfter([one, two], was([one, two], 1), null)).toEqual({
      current: 1,
      ids: [],
      cells: null,
    })
  })

  it('picks the cells there still are', () => {
    const table = slide('s1', makeTable(2, 2))
    const at = (row: number, col: number) => ({ row, col })
    const go = (...cells: Array<{ row: number; col: number }>) =>
      viewAfter([table], was([table], 0), { slide: 's1', ids: ['tbl'], cells }).cells
    expect(go(at(1, 0), at(1, 1), at(2, 0))).toEqual({
      sourceId: 'tbl',
      anchor: at(1, 0),
      focus: at(1, 1),
      cells: [at(1, 0), at(1, 1)],
    })
    expect(go(at(5, 5))).toBeNull()
  })
})
