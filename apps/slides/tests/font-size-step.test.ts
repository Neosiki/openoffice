/**
 * Sizes given to text while it is edited, and what the size box shows of it. The expected values are
 * PowerPoint for Windows's, measured (decision 0284): each stretch steps from its own size, blank
 * lines among them; the box names the size text is drawn at; in a box that shrinks its text a part
 * of it is written larger to show at the size asked for, and all of it at that very size.
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  extractParagraphs,
  resizeSelectionFont,
  selectionFont,
  selectionRunFormat,
  setSelectionFontSizePt,
} from '../src/renderer/TextEditOverlay'

const px = (pt: number) => (pt * 96) / 72

/** An editor with these paragraphs, all selected. `runs`: [text, pt drawn at, pt in the file] */
function editor(
  paragraphs: Array<Array<[text: string, drawn: number, stated?: number, baseline?: number]>>,
  { fit, scale = 1 }: { fit?: number; scale?: number } = {},
): HTMLElement {
  const root = document.createElement('div')
  root.tabIndex = 0
  root.setAttribute('contenteditable', 'true')
  Object.defineProperty(root, 'isContentEditable', { value: true })
  root.dataset.scale = String(scale)
  root.dataset.norm = String(scale * (fit ?? 1))
  if (fit) root.dataset.fit = String(fit)
  paragraphs.forEach((runs, i) => {
    const p = root.appendChild(document.createElement('div'))
    p.dataset.srcPara = String(i)
    runs.forEach(([text, drawn, stated, baseline], k) => {
      const span = p.appendChild(document.createElement('span'))
      Object.assign(span.dataset, { runContainer: 'true', srcRun: String(k), runPara: String(i) })
      span.style.fontSize = `${px(drawn) * scale}px`
      span.dataset.shownSize = span.style.fontSize
      if (stated) span.dataset.sizePt = String(stated)
      if (baseline) span.dataset.baseline = String(baseline)
      span.append(text || document.createElement('br'))
    })
  })
  document.body.appendChild(root)
  root.focus()
  window.getSelection()!.selectAllChildren(root)
  return root
}

const sizes = (root: HTMLElement) =>
  extractParagraphs(root, Number(root.dataset.norm)).map((p) =>
    p.runs.map((r) => [r.text, r.fontSize]),
  )
/** What each stretch is drawn at (pt) */
const drawn = (root: HTMLElement) =>
  [...root.querySelectorAll('span')]
    .filter((s) => !s.querySelector('span'))
    .map((s) => {
      const at = [s, s.parentElement!].find((el) => el.style.fontSize)!
      return Math.round((parseFloat(at.style.fontSize) * 75) / Number(root.dataset.scale)) / 100
    })

/** Selects `length` characters of the first text of paragraph `para` */
function pick(root: HTMLElement, para: number, at: number, length: number): void {
  const walker = document.createTreeWalker(root.children[para]!, NodeFilter.SHOW_TEXT)
  const text = walker.nextNode()!
  window.getSelection()!.setBaseAndExtent(text, at, text, at + length)
}

afterEach(() => {
  document.body.innerHTML = ''
  window.getSelection()?.removeAllRanges()
})

describe('grow and shrink', () => {
  it('steps along the ladder, by 8 beyond it and by a point below it', () => {
    for (const [from, up, down] of [
      [45, 48, 44],
      [100, 108, 96],
      [8, 9, 7],
      [10, 10.5, 9],
    ] as const) {
      const root = editor([[['Annual timeline', from]]])
      resizeSelectionFont(1)
      expect(sizes(root)).toEqual([[['Annual timeline', up]]])
      const other = editor([[['Annual timeline', from]]])
      resizeSelectionFont(-1)
      expect(sizes(other)).toEqual([[['Annual timeline', down]]])
    }
  })

  it('moves one point at a time in point mode', () => {
    const root = editor([[['text', 45]]])
    resizeSelectionFont(1, 'point')
    expect(sizes(root)).toEqual([[['text', 46]]])
    resizeSelectionFont(-1, 'point')
    resizeSelectionFont(-1, 'point')
    expect(sizes(root)).toEqual([[['text', 44]]])
  })

  it('takes each stretch of a line from its own size, and blank lines too', () => {
    const root = editor([
      [
        ['abc ', 18],
        ['def', 24],
      ],
      [['', 40]],
      [['ghi', 16]],
    ])
    resizeSelectionFont(1)
    expect(sizes(root)).toEqual([
      [
        ['abc ', 20],
        ['def', 28],
      ],
      [['', 44]],
      [['ghi', 18]],
    ])
  })

  it('leaves the text selected, and one span around it however often it is pressed', () => {
    const root = editor([[['Annual timeline', 45]]])
    for (let i = 0; i < 4; i++) resizeSelectionFont(1)
    expect(sizes(root)).toEqual([[['Annual timeline', 66]]])
    expect(window.getSelection()!.toString()).toBe('Annual timeline')
    expect(root.querySelectorAll('span')).toHaveLength(2)
  })

  it('goes by the size raised text has, and draws it at two thirds', () => {
    const root = editor([
      [
        ['x', 18],
        ['2', 12, 18, 30],
      ],
    ])
    resizeSelectionFont(1)
    expect(sizes(root)).toEqual([
      [
        ['x', 20],
        ['2', 20],
      ],
    ])
    expect(drawn(root)).toEqual([20, 13.33])
  })
})

describe('a size set', () => {
  it('is the one asked for, whatever it is', () => {
    for (const pt of [1, 12.34, 28, 500, 4000]) {
      const root = editor([[['text', 18]]], { scale: 0.6234 })
      setSelectionFontSizePt(pt)
      expect(sizes(root)).toEqual([[['text', pt]]])
    }
  })

  it('goes to the part of the text that is selected', () => {
    const root = editor([[['alpha beta', 18]]])
    pick(root, 0, 6, 4)
    setSelectionFontSizePt(32)
    expect(sizes(root)).toEqual([
      [
        ['alpha ', undefined],
        ['beta', 32],
      ],
    ])
    expect(window.getSelection()!.toString()).toBe('beta')
  })
})

describe('in a box that shrinks its text to fit', () => {
  // [ratio, size in the file, size asked for, size written]
  const part = [
    [0.9, 28, 20, 22],
    [0.9, 28, 28, 31],
    [0.9, 28, 24, 27],
    [0.675, 40, 20, 30],
    [0.675, 40, 28, 41],
    [0.675, 40, 24, 36],
    [0.75, 18, 20, 27],
    [0.75, 18, 16, 21],
    [0.75, 18, 12, 16],
  ] as const

  it.each(part)('at %f, %i pt text set to %i is written as %i', (fit, stated, pt, written) => {
    const root = editor([[['word word', Math.round(stated * fit), stated]]], { fit })
    pick(root, 0, 0, 4)
    setSelectionFontSizePt(pt)
    expect(sizes(root)[0]![0]).toEqual(['word', written])
    // and it is seen, and named, at the size asked for
    expect(drawn(root)[0]).toBe(pt)
    expect(selectionFont()).toMatchObject({ sizePt: pt, sizeMixed: false })
  })

  it('all of it is written at the size asked for, and a part after that too', () => {
    const root = editor([[['word word', 11, 18]]], { fit: 0.625 })
    expect(selectionFont()!.sizePt).toBe(11)
    setSelectionFontSizePt(20)
    expect(sizes(root)).toEqual([[['word word', 20]]])
    expect(drawn(root)).toEqual([20])
    pick(root, 0, 0, 4)
    setSelectionFontSizePt(24)
    expect(sizes(root)[0]).toEqual([
      ['word', 24],
      [' word', 20],
    ])
  })

  it('steps from the size shown', () => {
    for (const [fit, stated, up, down] of [
      [0.925, 28, 28, 24],
      [0.975, 44, 44, 40],
      [0.925, 32, 32, 28],
      [0.925, 20, 20, 18],
    ] as const) {
      const text = () => editor([[['word', Math.round(stated * fit), stated]]], { fit })
      const grown = text()
      resizeSelectionFont(1)
      expect(sizes(grown)).toEqual([[['word', up]]])
      const shrunk = text()
      resizeSelectionFont(-1)
      expect(sizes(shrunk)).toEqual([[['word', down]]])
    }
  })
})

describe('the size box', () => {
  const at = (runs: Parameters<typeof editor>[0][number]) => {
    editor([runs])
    const { sizePt, sizeMixed } = selectionFont()!
    return `${sizePt}${sizeMixed ? '+' : ''}`
  }

  it('shows the smallest size there is, and that there is another', () => {
    expect(
      at([
        ['abc', 18],
        ['def', 24],
      ]),
    ).toBe('18+')
    // spaces count
    expect(
      at([
        ['abc', 18],
        ['   ', 40],
        ['def', 18],
      ]),
    ).toBe('18+')
    expect(
      at([
        ['abc', 18],
        ['2', 12, 18, 30],
      ]),
    ).toBe('18')
    expect(at([['', 32]])).toBe('32')
  })

  it('shows a tenth of a point', () => {
    expect([10.7, 12.34, 12.35, 10.5, 10.25, 17.99].map((pt) => at([['abc', pt]]))).toEqual([
      '10.7',
      '12.3',
      '12.4',
      '10.5',
      '10.3',
      '18',
    ])
  })

  it('at a caret goes by the text before it', () => {
    const root = editor([
      [
        ['abc', 18],
        ['def', 24],
      ],
    ])
    const sel = window.getSelection()!
    const [first, second] = root.children[0]!.children
    for (const [node, offset, size] of [
      [first!.firstChild!, 0, 18],
      [first!.firstChild!, 3, 18],
      [second!.firstChild!, 3, 24],
      // beside the runs rather than in one
      [root.children[0]!, 1, 18],
      [root.children[0]!, 2, 24],
      [root.children[0]!, 0, 18],
    ] as const) {
      sel.collapse(node, offset)
      expect(selectionFont()).toMatchObject({ sizePt: size, sizeMixed: false })
    }
  })

  it('is what the format painter takes along', () => {
    document.queryCommandState = () => false
    editor([[['word', 11, 18]]], { fit: 0.625 })
    expect(selectionRunFormat()).toMatchObject({ fontSizePt: 11 })
  })
})
