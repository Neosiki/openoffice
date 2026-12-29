// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { EditParagraph } from '../src/shared/ipc'
import { readPastedHtml } from '../src/renderer/paste-html'
import { pasteIntoText } from '../src/renderer/paste-into-text'
import { extractParagraphs } from '../src/renderer/TextEditOverlay'
import pasted from './fixtures/pasted-html.json'

const copied = pasted as Record<'web' | 'word' | 'lines', string>

let root: HTMLElement

/** A run of 20pt red text in each paragraph, as the editor makes it */
const paragraph = (text: string, marks = '') =>
  `<div data-src-para="0" ${marks}><span data-run-container="true" data-src-run="0" style="color: rgb(192, 0, 0);">${
    text || '<br>'
  }</span></div>`

const open = (html: string, para: number, at: number) => {
  root.innerHTML = html
  const block = root.children[para]!
  const text = block.querySelector('span')?.firstChild
  if (text instanceof Text) window.getSelection()!.collapse(text, at)
  else window.getSelection()!.collapse(block.querySelector('span') ?? block, 0)
}
const paste = (html: string) => {
  const { paragraphs, whole } = readPastedHtml(html)!
  pasteIntoText(root, { paragraphs, whole }, () => undefined)
  return extractParagraphs(root, 1)
}
const texts = (paragraphs: EditParagraph[]) =>
  paragraphs.map((p) => p.runs.map((r) => r.text).join(''))
const typeHere = (text: string) => {
  const { anchorNode, anchorOffset } = window.getSelection()!
  const range = document.createRange()
  range.setStart(anchorNode!, anchorOffset)
  range.insertNode(document.createTextNode(text))
  return texts(extractParagraphs(root, 1))
}

beforeEach(() => {
  root = document.body.appendChild(document.createElement('div'))
  root.contentEditable = 'true'
})
afterEach(() => root.remove())

describe('outside text pasted into the text being edited', () => {
  it('goes on from the text before the caret, and leaves what is behind it a paragraph', () => {
    open(paragraph('앞뒤'), 0, 1)
    expect(texts(paste('<p>하나</p><p>둘</p>'))).toEqual(['앞하나', '둘', '뒤'])
    expect(typeHere('|')).toEqual(['앞하나', '둘', '|뒤'])
  })

  it('makes no blank paragraph where nothing is behind the caret', () => {
    open(paragraph('앞뒤'), 0, 2)
    expect(texts(paste('<p>하나</p><p>둘</p>'))).toEqual(['앞뒤하나', '둘'])
    expect(typeHere('|')).toEqual(['앞뒤하나', '둘|'])
  })

  it('stays in the line when it is a piece of one', () => {
    open(paragraph('앞뒤'), 0, 1)
    expect(texts(paste('조각 <b>굵게</b>'))).toEqual(['앞조각 굵게뒤'])
    expect(typeHere('|')).toEqual(['앞조각 굵게|뒤'])
    open(paragraph('앞뒤'), 0, 1)
    const word =
      '<html><body><p class=MsoNormal><!--StartFragment-->낱말<!--EndFragment--></p></body></html>'
    expect(texts(paste(word))).toEqual(['앞낱말뒤'])
  })

  it('looks as the text around it, with the marks of its own', () => {
    open(paragraph('앞뒤'), 0, 2)
    const runs = paste(copied.web).flatMap((p) => p.runs)
    const named = (text: string) => runs.find((r) => r.text === text)
    expect(new Set(runs.map((r) => r.color))).toEqual(new Set(['#C00000']))
    expect(runs.some((r) => r.fontSize || r.fontFamily)).toBe(false)
    expect(named('제목 글')).toMatchObject({ bold: true })
    expect(named('기울임')).toMatchObject({ italic: true, bold: false })
    expect(named('링크')!.link).toEqual({ kind: 'url', url: 'https://example.com/a' })
    expect(named('첫째')).toMatchObject({ bold: false, link: null })
  })

  it('has lists as lists, and no list in what follows them', () => {
    open(paragraph('앞뒤'), 0, 1)
    const out = paste('<ul><li>하나<ul><li>안쪽</li></ul></li></ul><p>글</p><ol><li>첫째</li></ol>')
    expect(out.map((p, i) => [texts(out)[i], p.level, p.bullet])).toEqual([
      ['앞하나', 0, undefined],
      ['안쪽', 1, 'char'],
      ['글', 0, undefined],
      ['첫째', 0, 'number'],
      ['뒤', 0, undefined],
    ])
  })

  it('becomes items of the list it is pasted in, at its level', () => {
    open(paragraph('', 'data-had-bullet="char" data-level="1"'), 0, 0)
    const out = paste('<p>하나</p><ul><li>둘<ul><li>셋</li></ul></li></ul>')
    expect(out.map((p, i) => [texts(out)[i], p.level, p.bullet])).toEqual([
      ['하나', 1, undefined],
      ['둘', 1, undefined],
      ['셋', 2, undefined],
    ])
    expect([...root.children].map((p) => (p as HTMLElement).dataset.hadBullet)).toEqual([
      'char',
      'char',
      'char',
    ])
  })

  it('fills a body with nothing in it, keeping line breaks and blank lines', () => {
    root.innerHTML = ''
    window.getSelection()!.collapse(root, 0)
    expect(texts(paste(copied.lines))).toEqual([
      '첫 줄',
      '둘째 줄\n셋째 줄',
      '가운데 줄',
      '인용',
      '코드  두 칸',
      '',
      '빈 줄 뒤',
    ])
  })
})
