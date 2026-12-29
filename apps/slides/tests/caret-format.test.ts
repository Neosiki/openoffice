/**
 * Character formats given with no text selected. Where each goes was read off PowerPoint for Windows:
 * the caret was put where `|` is, Bold pressed, and the letters that turned bold looked up.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { giveFormat, leaveMark, settleMark, wordAt } from '../src/renderer/caret-format'
import { applySelectionRunMarks, extractParagraphs } from '../src/renderer/TextEditOverlay'

const wordIn = (shown: string): string | null => {
  const text = shown.replace('|', '')
  const word = wordAt(text, shown.indexOf('|'))
  return word && text.slice(word.start, word.end)
}

describe('the word a caret is inside of', () => {
  it.each([
    ['al|pha beta', 'alpha'],
    ['가|나다 라마', '가나다'],
    ['매|출Sales 표', '매출'],
    ['매출Sa|les 표', 'Sales'],
    ["I do|n't go", "don't"],
    ['don’|t go', 'don’t'],
    ['a well|-known b', 'well-known'],
    ['about 3|.14 it', '3.14'],
    ['1|,234원', '1,234'],
    ['010-|1234 x', '010-1234'],
    ['1|/2 x', '1/2'],
    ['1|:30 x', '1:30'],
    ['v2|.0 x', 'v2.0'],
    ['20|26년 매출', '2026'],
    ['A|4용지', 'A4'],
    ['x|²y', 'x²y'],
    ['on|e,two', 'one'],
    ['www.na|ver.com', 'naver'],
    ['ki|m@a.kr', 'kim'],
    ['fo|o_bar', 'foo'],
    ['caf|é x', 'café'],
    ['МОС|КВА город', 'МОСКВА'],
    ['ㄱ|ㄴㄷ 가', 'ㄱㄴㄷ'],
    ['漢|字와 한글', '漢字와'],
    ['สวัสดีคร|ับผม', 'ครับ'],
  ])('%s', (shown, word) => expect(wordIn(shown)).toBe(word))

  it.each([
    '|alpha beta',
    'alpha| beta',
    'alpha |beta',
    'alpha beta|',
    'one | two',
    '매출|Sales 표',
    '2026|년 매출',
    '제|3장 끝',
    '10|% 늘',
    'www|.naver.com',
    'a|.b.c x',
    '3|.x y',
    'and|/or x',
    '매출|-이익 가',
    '가나|·다라',
    'foo|_bar',
    '今天|天气很好',
    'カタ|カナ語',
    'ひら|がな',
    'สวัสดี|ครับผม',
  ])('none: %s', (shown) => expect(wordIn(shown)).toBeNull())
})

describe('a format given at the caret', () => {
  let root: HTMLElement
  const spaced = () => giveFormat(root, () => applySelectionRunMarks({ letterSpacingPt: 3 }))
  /** what the text says, and in brackets what of it was spaced out */
  const read = () =>
    extractParagraphs(root, 1).map((p) =>
      p.runs.map((r) => (r.letterSpacing ? `[${r.text}]` : r.text)).join(''),
    )
  const caret = (node: Node, offset: number) => {
    window.getSelection()!.collapse(node, offset)
    return node as Text
  }
  /** as the browser types: into the text the caret is in */
  const type = (typed: string) => {
    const { anchorNode, anchorOffset } = window.getSelection()!
    if (!(anchorNode instanceof Text)) throw new Error('the caret is in no text')
    anchorNode.insertData(anchorOffset, typed)
    caret(anchorNode, anchorOffset + typed.length)
    settleMark()
  }
  const textIn = (el: Element): Text =>
    document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode() as Text

  beforeEach(() => {
    root = document.createElement('div')
    root.setAttribute('contenteditable', 'true')
    Object.defineProperty(root, 'isContentEditable', { value: true })
    root.tabIndex = 0
    root.innerHTML =
      '<div data-src-para="0"><span data-run-container="true" data-src-run="0">alpha beta</span></div>' +
      '<div data-src-para="1"><span data-run-container="true" data-src-run="0"><br></span></div>'
    document.body.appendChild(root)
    root.focus()
  })
  afterEach(() => {
    leaveMark()
    root.remove()
  })

  it('is for the word it is in, and leaves the caret there', () => {
    caret(textIn(root), 2)
    spaced()
    expect(read()).toEqual(['[alpha] beta', ''])
    type('x')
    expect(read()).toEqual(['[alxpha] beta', ''])
  })

  it('is for what is typed next at the edge of a word', () => {
    caret(textIn(root), 5)
    spaced()
    type('x')
    type('y')
    expect(read()).toEqual(['alpha[xy] beta', ''])
    expect(root.textContent).toBe('alphaxy beta')
  })

  it('goes with the caret when nothing is typed', () => {
    const before = root.innerHTML
    caret(textIn(root), 5)
    spaced()
    leaveMark()
    expect(root.innerHTML).toBe(before)
  })

  it('adds to the one that waits already', () => {
    caret(textIn(root), 10)
    spaced()
    giveFormat(root, () => applySelectionRunMarks({ cap: 'all' }))
    type('x')
    expect(extractParagraphs(root, 1)[0]!.runs.at(-1)).toMatchObject({
      text: 'x',
      cap: 'all',
      letterSpacing: 3,
    })
  })

  it('stays with a blank line', () => {
    const line = root.children[1]!.firstElementChild!
    caret(line, 0)
    spaced()
    expect(line.querySelector('br')).toBeNull()
    leaveMark()
    expect(line.querySelector('[data-spc="3"] > br')).not.toBeNull()
    expect(extractParagraphs(root, 1)[1]!.runs[0]).toMatchObject({ text: '', letterSpacing: 3 })
  })

  it('goes into the paragraph when the caret stands beside it', () => {
    caret(root, 1)
    spaced()
    type('x')
    expect(read()).toEqual(['alpha beta[x]', ''])
  })
})
