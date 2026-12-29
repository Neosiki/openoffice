/**
 * Text copied out of one box and pasted into another. The browser copies the editor's own elements,
 * with the numbers their runs trace back by; in the other box those are the numbers of other runs,
 * and text took the size of whatever run had its number there.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { HeuristicMetrics, layoutText, makeViewport } from '@genoffice/pptx-render'
import type { Paragraph, TextBody } from '@genoffice/pptx-engine'
import { applyEditParagraphs } from '@genoffice/pptx-ops'
import {
  adoptPasted,
  extractParagraphs,
  selectionMarkup,
  nameTraces,
  populateEditorDom,
} from '../src/renderer/TextEditOverlay'

const vp = makeViewport({ cx: 12192000, cy: 6858000 }, 1280)

/** The editor of a box with this text, as it is opened */
function open(id: string, paragraphs: Paragraph[], more: Partial<TextBody> = {}): HTMLElement {
  const div = document.createElement('div')
  div.setAttribute('contenteditable', 'true')
  const fit = more.fontScale ?? 1
  div.dataset.scale = '1'
  div.dataset.norm = String(fit)
  if (fit < 1) div.dataset.fit = String(fit)
  document.body.appendChild(div)
  const { lines } = layoutText({
    body: { paragraphs, insets: { l: 0, t: 0, r: 0, b: 0 }, ...more },
    boxWidthPx: 800,
    boxHeightPx: 400,
    metrics: new HeuristicMetrics(),
    vp,
  })
  populateEditorDom(div, lines)
  nameTraces(div, id)
  return div
}

const runsAfter = (paragraphs: Paragraph[], div: HTMLElement) =>
  applyEditParagraphs(paragraphs, extractParagraphs(div, Number(div.dataset.norm))).map((p) =>
    p.runs.map((r) => [r.text, r.fontSize, r.baseline]),
  )

const source = (): Paragraph[] => [
  {
    runs: [
      { text: 'abc ', fontSize: 18 },
      { text: 'def', fontSize: 24 },
      { text: '2', fontSize: 24, baseline: 30 },
    ],
  },
]
const target = (): Paragraph[] => [
  {
    runs: [
      { text: 'here: ', fontSize: 10.7 },
      { text: 'x', fontSize: 40 },
    ],
  },
]

afterEach(() => document.body.replaceChildren())

describe('text copied from one box to another', () => {
  it('keeps the size it has there', () => {
    const from = open('a', source())
    const to = open('b', target())
    to.firstElementChild!.insertAdjacentHTML('beforeend', from.firstElementChild!.innerHTML)
    adoptPasted(to)
    expect(runsAfter(target(), to)).toEqual([
      [
        ['here: ', 10.7, undefined],
        ['x', 40, undefined],
        ['abc ', 18, undefined],
        ['def', 24, undefined],
        ['2', 24, 30],
      ],
    ])
    expect(to.querySelector('[data-src-run="2"]')).toBeNull()
  })

  it('keeps it in and out of a box that shrinks its text, and shows it shrunk there', () => {
    const shrunk = { autofit: 'shrink', fontScale: 0.625 } as const
    const from = open('a', [{ runs: [{ text: 'word', fontSize: 18 }] }], shrunk)
    const to = open('b', target())
    to.firstElementChild!.insertAdjacentHTML('beforeend', from.firstElementChild!.innerHTML)
    adoptPasted(to)
    expect(runsAfter(target(), to)[0]!.at(-1)).toEqual(['word', 18, undefined])
    expect((to.firstElementChild!.lastElementChild as HTMLElement).style.fontSize).toBe('24px')

    const other = open('c', [{ runs: [{ text: 'small ', fontSize: 16 }] }], shrunk)
    other.firstElementChild!.insertAdjacentHTML('beforeend', to.firstElementChild!.innerHTML)
    adoptPasted(other)
    const pasted = other.firstElementChild!.children[1] as HTMLElement
    // 10.7 at 62.5% is drawn at 7
    expect([pasted.textContent, parseFloat(pasted.style.fontSize)]).toEqual([
      'here: ',
      expect.closeTo((7 * 96) / 72, 3),
    ])
  })

  it('in the box it comes from still is the run it was', () => {
    const div = open('a', source())
    const before = extractParagraphs(div, 1)[0]!.runs
    div.firstElementChild!.insertAdjacentHTML('beforeend', div.firstElementChild!.innerHTML)
    adoptPasted(div)
    expect(extractParagraphs(div, 1)[0]!.runs).toEqual([...before, ...before])
  })

  it('brings paragraphs that are none of those here', () => {
    const list: Paragraph[] = [1, 2].map((n) => ({ runs: [{ text: `item ${n}`, fontSize: 20 }] }))
    const from = open('a', list)
    const to = open('b', target())
    to.insertAdjacentHTML('beforeend', from.innerHTML)
    adoptPasted(to)
    const edited = extractParagraphs(to, 1)
    expect(edited.map((p) => p.srcPara)).toEqual([0, undefined, undefined])
    expect(runsAfter(target(), to).slice(1)).toEqual([
      [['item 1', 20, undefined]],
      [['item 2', 20, undefined]],
    ])
    expect((to.children[1] as HTMLElement).style.marginTop).toBe('')
  })

  it('keeps it when a field is copied along', () => {
    const div = open('a', [
      {
        runs: [
          { text: 'Page ', fontSize: 32 },
          { text: '3', fontSize: 24, field: 'slidenum' },
        ],
      },
    ])
    window.getSelection()!.selectAllChildren(div)
    const copied = selectionMarkup(div)!
    const to = open('b', target())
    to.firstElementChild!.insertAdjacentHTML('beforeend', copied.html)
    adoptPasted(to)
    expect(runsAfter(target(), to)[0]!.slice(2)).toEqual([
      ['Page ', 32, undefined],
      ['3', 24, undefined],
    ])
  })
})

/** The text node `text` is in, and what is copied with `from`..`to` of it selected */
function copyOf(div: HTMLElement, text: string, from = 0, to = text.length) {
  const walker = document.createTreeWalker(div, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node && node.textContent !== text) node = walker.nextNode()
  window.getSelection()!.setBaseAndExtent(node!, from, node!, to)
  return selectionMarkup(div)!
}

describe('what a selection is copied as', () => {
  it('is in points, and holds nothing of the lines it was laid out in', () => {
    const div = open('a', source())
    div.dataset.scale = '1.25'
    window.getSelection()!.selectAllChildren(div)
    const { html, text } = selectionMarkup(div)!
    expect(text).toBe('abc def2')
    expect(html.match(/font-size: [^;"]*/g)).toEqual([
      'font-size: 18pt',
      'font-size: 24pt',
      'font-size: 24pt',
    ])
    expect(html).not.toMatch(/line-height|margin-top|position:|width:/)
    // it is left as it was
    expect(div.innerHTML).toContain('line-height')
  })

  it('from inside a run is the run, with the size the file has it at', () => {
    const shrunk = { autofit: 'shrink', fontScale: 0.625 } as const
    const paragraphs = [{ runs: [{ text: 'wording', fontSize: 18, bold: true }] }]
    const div = open('a', paragraphs, shrunk)
    const { html, text } = copyOf(div, 'wording', 0, 4)
    expect(text).toBe('word')
    const to = open('b', target())
    to.firstElementChild!.insertAdjacentHTML('beforeend', html)
    adoptPasted(to)
    expect(extractParagraphs(to, 1)[0]!.runs.at(-1)).toMatchObject({
      text: 'word',
      fontSize: 18,
      bold: true,
    })
    // and in its own box the run it is a part of
    div.firstElementChild!.insertAdjacentHTML('beforeend', html)
    adoptPasted(div)
    expect(runsAfter(paragraphs, div)).toEqual([[['wordingword', 18, undefined]]])
  })

  it('of text typed where there was no run has the look of the box', () => {
    const div = open('a', source())
    Object.assign(div.style, { color: 'rgb(255, 0, 0)', fontSize: '24px', fontFamily: 'Georgia' })
    div.innerHTML = '<div>typed</div>'
    const { html } = copyOf(div, 'typed')
    expect(html).toMatch(/^<span style="[^"]*font-size: 18pt/)
    expect(html).toContain('color: rgb(255, 0, 0)')
    expect(html).toContain('Georgia')
    // what tells it from the text of another program when it is pasted
    expect(html).toContain('data-typed')
  })
})

describe('text pasted from another program', () => {
  it('has the size it states in points', () => {
    const to = open('b', target())
    to.dataset.scale = to.dataset.norm = '1.25'
    to.firstElementChild!.insertAdjacentHTML(
      'beforeend',
      '<span style="font-size: 11pt">from elsewhere</span>',
    )
    adoptPasted(to)
    const run = extractParagraphs(to, 1.25)[0]!.runs.at(-1)!
    expect([run.text, run.fontSize]).toEqual(['from elsewhere', 11])
  })
})
