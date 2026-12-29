// Changing the table of contents on its rows, and finding the entry that is read.
import { describe, expect, it } from 'vitest'
import {
  destTop,
  pendingContents,
  readContents,
  rowAt,
  type ContentsRow,
} from '../src/renderer/editors/pdf/view/marks/contents'
import {
  contentsTree,
  deeperEntry,
  editableContents,
  higherEntry,
  insertBelow,
  insertByPage,
  moveEntry,
  pointEntry,
  removeEntry,
  renameEntry,
  type ContentsEntry,
} from '../src/renderer/editors/pdf/view/marks/contentsEdit'
import { gapAt } from '../src/renderer/editors/pdf/view/marks/useEntryDrag'

/** `a0 b1`: an entry `a` at the top level with `b` under it, each on the page of its place. */
const list = (text: string): ContentsEntry[] =>
  text.split(' ').map((word, i) => ({
    title: word.slice(0, -1),
    depth: Number(word.at(-1)),
    pageIndex: i,
    top: null,
  }))
const text = (entries: readonly ContentsEntry[] | null) =>
  entries?.map((e) => `${e.title}${e.depth}`).join(' ') ?? null
const book = list('a0 b1 c1 d2 e0 f1')

describe('changing the contents', () => {
  it('keeps what is under an entry with it', () => {
    expect(text(removeEntry(book, 0))).toBe('e0 f1')
    expect(text(removeEntry(book, 3))).toBe('a0 b1 c1 e0 f1')
    expect(text(deeperEntry(book, 4))).toBe('a0 b1 c1 d2 e1 f2')
    expect(text(higherEntry(book, 2))).toBe('a0 b1 c0 d1 e0 f1')
    expect(text(insertBelow(book, 0, { title: 'x', pageIndex: 9 }))).toBe('a0 b1 c1 d2 x0 e0 f1')
  })

  it('refuses steps that lead nowhere', () => {
    expect(deeperEntry(book, 0)).toBeNull()
    // already as deep as the one before allows
    expect(deeperEntry(book, 1)).toBeNull()
    expect(higherEntry(book, 0)).toBeNull()
    expect(renameEntry(book, 0, '  ')).toBeNull()
    expect(renameEntry(book, 0, 'a')).toBeNull()
  })

  it('moves an entry beside the one it lands before', () => {
    expect(text(moveEntry(book, 1, 4))).toBe('a0 c1 d2 b0 e0 f1')
    expect(text(moveEntry(book, 4, 2))).toBe('a0 b1 e1 f2 c1 d2')
    expect(text(moveEntry(book, 0, 6))).toBe('e0 f1 a1 b2 c2 d3')
    expect(text(moveEntry(book, 4, 0))).toBe('e0 f1 a0 b1 c1 d2')
    // over itself or right behind it: nothing
    expect(moveEntry(book, 0, 2)).toBeNull()
    expect(moveEntry(book, 2, 4)).toBeNull()
  })

  it('leaves no entry two steps deeper than the one before it', () => {
    expect(text(moveEntry(list('a0 b1 c2 d3 e0'), 1, 0))).toBe('b0 c1 d2 a0 e0')
    expect(text(moveEntry(list('a0 b0 c1'), 1, 0))).toBe('b0 c1 a0')
    expect(text(moveEntry(list('a0 b1 c0 d1'), 0, 4))).toBe('c0 d1 a1 b2')
  })

  it('puts a page where it comes', () => {
    const at = (page: number) => page
    const x = { title: 'x', pageIndex: 3 }
    expect(text(insertByPage(book, x, at))).toBe('a0 b1 c1 d2 x2 e0 f1')
    expect(text(insertByPage([], x, at))).toBe('x0')
    // the pages were put in another order
    expect(text(insertByPage(book, { title: 'x', pageIndex: 5 }, (p) => 5 - p))).toBe(
      'x0 a0 b1 c1 d2 e0 f1',
    )
  })

  it('goes to the edit op and back unchanged', () => {
    const tree = contentsTree(pointEntry(book, 3, 7))
    expect(tree).toHaveLength(2)
    expect(tree[0]!.children![1]!.children).toEqual([{ title: 'd', pageIndex: 7, children: [] }])
    expect(text(editableContents(pendingContents(tree)))).toBe(text(book))
  })

  it('is not offered when an entry could not be written as it was', () => {
    const rows = pendingContents(contentsTree(book))
    const with_ = (patch: Partial<ContentsRow>) =>
      editableContents(rows.map((row, i) => (i === 1 ? { ...row, ...patch } : row)))
    expect(with_({})).not.toBeNull()
    expect(with_({ external: true })).toBeNull()
  })

  it('is offered with an entry that leads nowhere, which can be led to a page', () => {
    const lost = book.map((e, i) => (i === 1 ? { ...e, pageIndex: null } : e))
    const tree = contentsTree(lost)
    expect(tree[0]!.children![0]).toEqual({
      title: 'b',
      pageIndex: 0,
      nowhere: true,
      children: [],
    })
    const back = editableContents(pendingContents(tree))!
    expect(back.map((e) => e.pageIndex)).toEqual([0, null, 2, 3, 4, 5])
    expect(text(moveEntry(back, 1, 6))).toBe('a0 c1 d2 e0 f1 b1')
    expect(contentsTree(pointEntry(back, 1, 4))[0]!.children![0]).toEqual({
      title: 'b',
      pageIndex: 4,
      children: [],
    })
    // it is on no page, so a new entry does not come before it
    const x = { title: 'x', pageIndex: 0 }
    expect(text(insertByPage(back, x, (page) => page))).toBe('a0 b1 x1 c1 d2 e0 f1')
  })
})

describe('the contents of a file', () => {
  const read = (nodes: object[]) =>
    readContents(
      {
        numPages: 3,
        getOutline: async () => nodes,
        getDestination: async () => null,
        getPageIndex: async () => {
          throw new Error('the page is gone')
        },
      } as unknown as Parameters<typeof readContents>[0],
      [],
    )
  // what PDF.js gives for an entry with nothing but a title
  const node = {
    title: 't',
    dest: null,
    url: null,
    unsafeUrl: undefined,
    action: null,
    attachment: undefined,
    setOCGState: undefined,
    items: [],
  }

  it('can be changed where entries lead nowhere, not where one does something else', async () => {
    const rows = await read([
      { ...node, dest: [1, { name: 'XYZ' }, 0, 90, null] },
      node,
      { ...node, dest: [{ num: 9, gen: 0 }, { name: 'Fit' }] },
      { ...node, dest: 'gone' },
    ])
    expect(rows.map((r) => r.pageIndex)).toEqual([1, null, null, null])
    expect(editableContents(rows)).toHaveLength(4)
    for (const deed of [
      { url: 'https://example.com/' },
      { unsafeUrl: 'file:///c:/x' },
      { action: 'NextPage' },
      { attachment: { filename: 'x' } },
      { setOCGState: { state: [] } },
    ])
      expect(editableContents(await read([node, { ...node, ...deed }]))).toBeNull()
  })
})

describe('the entry that is read', () => {
  const rows = pendingContents([
    { title: 'one', pageIndex: 0, children: [{ title: 'one.one', pageIndex: 0, top: 300 }] },
    { title: 'two', pageIndex: 2, children: [{ title: 'two.one', pageIndex: 2 }] },
  ])
  const at = (position: number, fraction: number) =>
    rowAt(rows, { position, fraction }, ({ pageIndex, top }) => ({
      position: pageIndex!,
      fraction: top === null ? 0 : 0.6,
    }))

  it('is the last one that began', () => {
    expect(at(0, 0.3)).toBe(0)
    expect(at(0, 0.6)).toBe(1)
    expect(at(1, 0.1)).toBe(1)
    // of two that begin together the narrower one
    expect(at(2, 0)).toBe(3)
    expect(rowAt([], { position: 0, fraction: 0 }, () => null)).toBe(-1)
  })

  it('is found in any order, and one that leads nowhere is never it', () => {
    const turned = [rows[2]!, rows[0]!, { ...rows[1]!, pageIndex: null }]
    const read = rowAt(turned, { position: 1, fraction: 0 }, ({ pageIndex }) =>
      pageIndex === null ? null : { position: pageIndex, fraction: 0 },
    )
    expect(read).toBe(1)
  })

  it('knows the height an explicit destination gives', () => {
    expect(destTop([0, { name: 'XYZ' }, 0, 700, null])).toBe(700)
    expect(destTop([0, { name: 'FitH' }, 500])).toBe(500)
    expect(destTop([0, { name: 'Fit' }])).toBeNull()
    expect(destTop([0, { name: 'XYZ' }, null, null, null])).toBeNull()
  })
})

describe('the gap under a dragged entry', () => {
  it('is the nearest one', () => {
    const tops = [0, 50, 100, 180]
    expect([-20, 24, 26, 139, 141, 400].map((y) => gapAt(tops, y))).toEqual([0, 0, 1, 2, 3, 3])
  })
})
