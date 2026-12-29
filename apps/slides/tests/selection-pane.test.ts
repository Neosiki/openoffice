import { describe, expect, it } from 'vitest'
import type { SlideObjectRow } from '../src/shared/ipc'
import {
  committedName,
  dropStackIndex,
  hideAllTargets,
  lockAllTargets,
  paneLines,
  selectionAfterRowClick,
} from '../src/renderer/selection-pane'

const row = (sourceId: string, hidden = false): SlideObjectRow => ({
  sourceId,
  name: `Object ${sourceId}`,
  hidden,
  kind: 'shape',
  locked: false,
})

describe('selection pane', () => {
  it('Hide All hides what still shows; once nothing shows it becomes Show All', () => {
    expect(hideAllTargets([row('a'), row('b', true), row('c')])).toEqual({
      hidden: true,
      sourceIds: ['a', 'c'],
    })
    expect(hideAllTargets([row('a', true), row('b', true)])).toEqual({
      hidden: false,
      sourceIds: ['a', 'b'],
    })
  })

  it('a click picks the row; Shift or the command key adds it or takes it out', () => {
    expect(selectionAfterRowClick(row('b'), ['a'], false)).toEqual(['b'])
    expect(selectionAfterRowClick(row('b'), ['a'], true)).toEqual(['a', 'b'])
    expect(selectionAfterRowClick(row('a'), ['a', 'b'], true)).toEqual(['b'])
  })

  it('a hidden row has nothing on the slide to select', () => {
    expect(selectionAfterRowClick(row('b', true), ['a'], false)).toEqual(['a'])
  })

  it('a rename commits a trimmed, changed, non-empty name only', () => {
    expect(committedName(row('a'), '  Logo ')).toBe('Logo')
    expect(committedName(row('a'), 'Object a')).toBeNull()
    expect(committedName(row('a'), '   ')).toBeNull()
  })

  it('Lock All locks what is free; once nothing is it becomes Unlock All', () => {
    const locked = (id: string) => ({ ...row(id), locked: true })
    expect(lockAllTargets([locked('a'), row('b')])).toEqual({ locked: true, sourceIds: ['b'] })
    expect(lockAllTargets([locked('a')])).toEqual({ locked: false, sourceIds: ['a'] })
  })

  it('shows what is in a group until the group is collapsed', () => {
    const child = { ...row('m'), nvId: '7' }
    const group = { ...row('g'), key: 'G', kind: 'group', children: [child] }
    const ids = (collapsed: string[]) =>
      paneLines([group, row('a')], new Set(collapsed)).map((l) => [l.sourceId, l.depth])
    expect(ids([])).toEqual([
      ['g', 0],
      ['m', 1],
      ['a', 0],
    ])
    expect(ids(['G'])).toEqual([
      ['g', 0],
      ['a', 0],
    ])
  })

  it('a dropped row lands in the stacking order, counted from the back', () => {
    const rows = [row('top'), row('mid'), row('back')]
    expect(dropStackIndex(rows, 'back', 'top')).toBe(2)
    expect(dropStackIndex(rows, 'top', null)).toBe(0)
    expect(dropStackIndex(rows, 'mid', 'back')).toBeNull()
  })
})
