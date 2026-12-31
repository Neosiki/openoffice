/** Hyperlinks of cells that are cut, pushed or deleted by a wide move. */
import { describe, expect, it } from 'vitest'

import {
  createEditJournal,
  hyperlinkEditAt,
  toSaveHyperlinkEdits,
} from '../src/renderer/edit-journal'
import type { CellMove } from '../src/renderer/moved-cells'
import { linksIn, moveLinks, putLinks, sortLinks } from '../src/renderer/moved-links'
import type { HyperlinkArea } from '../src/renderer/univer-state'

const span = (startRow: number, endRow: number, startColumn: number, endColumn = startColumn) => ({
  ...{ startRow, endRow, startColumn, endColumn },
})

/** The file has links in A2, C1 and (on the other sheet) A1. */
function book() {
  return {
    editJournal: createEditJournal(),
    hyperlinkTargets: new Map([
      [
        's1',
        new Map([
          ['1:0', 'https://a.example/'],
          ['0:2', 'https://c.example/'],
        ]),
      ],
      ['s2', new Map([['0:0', 'https://other.example/']])],
    ]),
    hyperlinkAreas: new Map<string, Map<string, HyperlinkArea>>(),
  }
}

const cut: CellMove = {
  kind: 'cut',
  range: span(0, 2, 0),
  down: 0,
  right: 2,
  fromSheet: 'One',
  toSheet: 'One',
}

describe('moved links', () => {
  it('list the links of some ranges with what the session made of them', () => {
    const state = book()
    state.editJournal.hyperlinks.set(
      's1',
      new Map([
        ['1:0', null],
        ['2:0', 'https://new.example/'],
      ]),
    )
    expect(linksIn(state, 's1', [span(0, 9, 0)])).toEqual([
      { row: 2, column: 0, target: 'https://new.example/' },
    ])
  })

  it('go with cut cells and leave none where they arrive', () => {
    const state = book()
    moveLinks(state, cut, 's1', 's1')
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual(
      expect.arrayContaining([
        { sheetId: 's1', row: 1, column: 0, target: null },
        { sheetId: 's1', row: 1, column: 2, target: 'https://a.example/' },
        { sheetId: 's1', row: 0, column: 2, target: null },
      ]),
    )
    expect(toSaveHyperlinkEdits(state.editJournal)).toHaveLength(3)
  })

  it('go to another sheet', () => {
    const state = book()
    moveLinks(state, { ...cut, right: 0, toSheet: 'Two' }, 's1', 's2')
    expect(linksIn(state, 's1', [span(0, 2, 0)])).toEqual([])
    expect(linksIn(state, 's2', [span(0, 2, 0)])).toEqual([
      { row: 1, column: 0, target: 'https://a.example/' },
    ])
  })

  it('go with every cut cell of a link that covers a range, and stay on the others', () => {
    const state = book()
    const target = 'https://a.example/'
    // The file links A2:A5; A1:A3 are cut.
    state.hyperlinkAreas.set('s1', new Map([['1:0', { ...span(1, 4, 0), target }]]))
    const had = linksIn(state, 's1', [span(0, 2, 0, 2)])
    moveLinks(state, cut, 's1', 's1')
    expect(linksIn(state, 's1', [span(0, 9, 0, 9)])).toEqual(
      expect.arrayContaining([
        { row: 1, column: 2, target },
        { row: 2, column: 2, target },
        { row: 3, column: 0, target },
        { row: 4, column: 0, target },
      ]),
    )
    expect(linksIn(state, 's1', [span(0, 9, 0, 9)])).toHaveLength(4)
    putLinks(state, 's1', [span(0, 2, 0, 2)], had)
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
  })

  it('are no edit when put back as the file has them', () => {
    const state = book()
    const had = linksIn(state, 's1', [span(0, 2, 0, 2)])
    moveLinks(state, cut, 's1', 's1')
    putLinks(state, 's1', [span(0, 2, 0, 2)], had)
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
  })
})

/** The row each source row of the area came to, from an order of target row → source row. */
function nowOf(order: Record<number, number>): Map<number, number> {
  return new Map(Object.entries(order).map(([row, source]) => [source, Number(row)]))
}

describe('sorted links', () => {
  it('go with the cells of their row, and are saved as edits of the rows they leave and reach', () => {
    const state = book()
    // rows 0 and 1 swap; row 2 stays
    sortLinks(state, 's1', span(0, 2, 0, 2), nowOf({ 0: 1, 1: 0, 2: 2 }))
    expect(hyperlinkEditAt(state.editJournal, 's1', 0, 0)).toBe('https://a.example/')
    expect(hyperlinkEditAt(state.editJournal, 's1', 1, 0)).toBeNull()
    expect(hyperlinkEditAt(state.editJournal, 's1', 1, 2)).toBe('https://c.example/')
    expect(hyperlinkEditAt(state.editJournal, 's1', 0, 2)).toBeNull()
    expect(toSaveHyperlinkEdits(state.editJournal)).toHaveLength(4)
  })

  it('go back to where the file has them when the sort is undone, leaving no edit', () => {
    const state = book()
    const swap = nowOf({ 0: 1, 1: 0, 2: 2 })
    sortLinks(state, 's1', span(0, 2, 0, 2), swap)
    sortLinks(state, 's1', span(0, 2, 0, 2), swap)
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
    expect(hyperlinkEditAt(state.editJournal, 's1', 0, 2)).toBeUndefined()
    expect(hyperlinkEditAt(state.editJournal, 's1', 1, 0)).toBeUndefined()
  })

  it('leave a link that covers a range where the save leaves it', () => {
    const state = book()
    const target = 'https://range.example/'
    state.hyperlinkAreas.set('s1', new Map([['1:0', { ...span(1, 2, 0), target }]]))
    sortLinks(state, 's1', span(0, 2, 0, 2), nowOf({ 0: 1, 1: 0, 2: 2 }))
    expect(hyperlinkEditAt(state.editJournal, 's1', 1, 0)).toBeUndefined()
    expect(hyperlinkEditAt(state.editJournal, 's1', 2, 0)).toBeUndefined()
    expect(hyperlinkEditAt(state.editJournal, 's1', 1, 2)).toBe('https://c.example/')
    expect(hyperlinkEditAt(state.editJournal, 's1', 0, 2)).toBeNull()
  })

  it('carry a link the session added or cleared with its cell', () => {
    const state = book()
    state.editJournal.hyperlinks.set(
      's1',
      new Map([
        ['0:1', 'https://added.example/'],
        ['1:0', null],
      ]),
    )
    sortLinks(state, 's1', span(0, 2, 0, 2), nowOf({ 0: 1, 1: 0, 2: 2 }))
    expect(hyperlinkEditAt(state.editJournal, 's1', 1, 1)).toBe('https://added.example/')
    expect(hyperlinkEditAt(state.editJournal, 's1', 0, 1)).toBeUndefined()
    // The cell whose link the session cleared left row 1 for row 0, where the file has none.
    expect(hyperlinkEditAt(state.editJournal, 's1', 0, 0)).toBeUndefined()
    // The cell that came to row 1 left its own link cleared there, where the file has one.
    expect(hyperlinkEditAt(state.editJournal, 's1', 1, 0)).toBeNull()
  })

  it('write nothing when the order leaves every link where the file has it', () => {
    const state = book()
    sortLinks(state, 's1', span(0, 2, 0, 2), nowOf({ 0: 0, 1: 1, 2: 2 }))
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
  })
})
