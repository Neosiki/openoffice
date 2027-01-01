/** Hyperlinks of cells that are cut, pushed or deleted by a wide move. */
import { describe, expect, it } from 'vitest'

import {
  createEditJournal,
  hyperlinkEditAt,
  recordHyperlinkEdit,
  toSaveHyperlinkEdits,
  toSaveStructuralOps,
} from '../src/renderer/edit-journal'
import type { CellMove } from '../src/renderer/moved-cells'
import { linksIn, moveLinks, putLinks, shiftLinks, sortLinks } from '../src/renderer/moved-links'
import type { HyperlinkArea } from '../src/renderer/univer-state'
import { fileHyperlinkAt } from '../src/renderer/univer-sync'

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

describe('sorted links', () => {
  /** Rows 0 and 1 change places, row 2 stays. */
  const swap = (state: ReturnType<typeof book>): void =>
    sortLinks(state, 's1', span(0, 2, 0, 2), [1, 0, 2])
  const linkAt = (state: ReturnType<typeof book>, row: number, column: number) => {
    const edited = hyperlinkEditAt(state.editJournal, 's1', row, column)
    return edited === undefined ? fileHyperlinkAt(state, 's1', row, column) : edited
  }
  const ops = (state: ReturnType<typeof book>) => toSaveStructuralOps(state.editJournal)

  it('are saved with the cells of the file, not as edits', () => {
    const state = book()
    swap(state)
    expect(linkAt(state, 0, 0)).toBe('https://a.example/')
    expect(linkAt(state, 1, 0)).toBeUndefined()
    expect(linkAt(state, 1, 2)).toBe('https://c.example/')
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
    expect(ops(state)).toHaveLength(1)
    swap(state)
    expect(linkAt(state, 1, 0)).toBe('https://a.example/')
    expect(ops(state)).toEqual([])
  })

  it('go with each cell of a link that covers a range, and come back as that one link', () => {
    const state = book()
    const target = 'https://range.example/'
    state.hyperlinkTargets.get('s1')!.set('1:0', target).set('0:0', 'https://a.example/')
    state.hyperlinkAreas.set('s1', new Map([['1:0', { ...span(1, 2, 0), target }]]))
    for (let time = 0; time < 2; time += 1) {
      swap(state)
      expect([0, 1, 2].map((row) => linkAt(state, row, 0))).toEqual([
        target,
        'https://a.example/',
        target,
      ])
      swap(state)
      expect([0, 1, 2].map((row) => linkAt(state, row, 0))).toEqual([
        'https://a.example/',
        target,
        target,
      ])
      expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
    }
  })

  it('that the session added or cleared go along as edits', () => {
    const state = book()
    recordHyperlinkEdit(state.editJournal, 's1', 0, 1, 'https://added.example/')
    recordHyperlinkEdit(state.editJournal, 's1', 1, 0, null)
    swap(state)
    expect([0, 1].map((row) => linkAt(state, row, 1))).toEqual([
      undefined,
      'https://added.example/',
    ])
    expect(linkAt(state, 0, 0)).toBeNull()
    expect(toSaveHyperlinkEdits(state.editJournal)).toHaveLength(2)
  })

  it('leave the cells of a sheet to their entries where the file has no links', () => {
    const state = book()
    state.hyperlinkTargets.delete('s1')
    recordHyperlinkEdit(state.editJournal, 's1', 0, 1, 'https://added.example/')
    swap(state)
    expect(linkAt(state, 1, 1)).toBe('https://added.example/')
    expect(ops(state)).toEqual([])
  })
})

describe('links of a sheet whose lines change', () => {
  const links = (state: ReturnType<typeof book>) => [
    Object.fromEntries(state.hyperlinkTargets.get('s1')!),
    [...(state.hyperlinkAreas.get('s1')?.values() ?? [])].map(({ target: _target, ...at }) => at),
  ]
  const target = 'https://range.example/'
  function withRange() {
    const state = book()
    state.hyperlinkTargets.get('s1')!.set('4:1', target)
    state.hyperlinkAreas.set('s1', new Map([['4:1', { ...span(4, 6, 1, 2), target }]]))
    return state
  }

  it('are where their cells are, and nothing of it is an edit', () => {
    const state = withRange()
    shiftLinks(state, 's1', { kind: 'insert-rows', index: 1, count: 2 })
    shiftLinks(state, 's1', { kind: 'insert-cols', index: 0, count: 1 })
    expect(links(state)).toEqual([
      { '3:1': 'https://a.example/', '0:3': 'https://c.example/', '6:2': target },
      [span(6, 8, 2, 3)],
    ])
    shiftLinks(state, 's1', { kind: 'move-rows', index: 3, count: 1, before: 0 })
    expect(links(state)[0]).toMatchObject({ '0:1': 'https://a.example/', '1:3': expect.anything() })
    expect(toSaveHyperlinkEdits(state.editJournal)).toEqual([])
  })

  it('come back when the deletion of their lines is undone', () => {
    const state = withRange()
    const before = links(state)
    const removal = { kind: 'remove-rows', index: 1, count: 4 } as const
    shiftLinks(state, 's1', removal)
    expect(links(state)).toEqual([{ '0:2': 'https://c.example/' }, [span(1, 2, 1, 2)]])
    shiftLinks(state, 's1', { kind: 'insert-rows', index: 1, count: 4 }, removal)
    expect(links(state)).toEqual(before)
  })
})
