/**
 * Character formats given with no text selected, by the rules PowerPoint for Windows was measured to
 * keep. Inside a word they are for the word, and the caret stays where it was. At the edge of one,
 * or where there is none, they are for what is typed next, until the caret goes elsewhere; on a
 * blank line they stay with the line.
 */
import { MARK, paragraphAt, placeOf, pointOf, selectPoints } from './editor-points'

const HANGUL = /\p{sc=Hangul}/u
/** Scripts that put no space between words, as a word breaker finds them */
const UNSPACED = /\p{sc=Thai}|\p{sc=Lao}|\p{sc=Khmer}|\p{sc=Myanmar}/u
// Hangul with the Chinese characters among it; or letters and digits of the scripts that have spaces.
// A hyphen or an apostrophe holds a word together, and a point, a comma, a slash or a colon a number
const LETTERS =
  '(?:(?![\\p{sc=Hangul}\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}ー])[\\p{L}\\p{M}\\p{N}])+'
const WORD = new RegExp(
  `[\\p{sc=Hangul}\\p{sc=Han}]+|${LETTERS}(?:(?:['\\u2019-]|(?<=\\d)[.,/:](?=\\d))${LETTERS})*`,
  'gu',
)

/** The word of `text` a caret `at` characters in stands inside of; null at the edge of one and between them. */
export function wordAt(text: string, at: number): { start: number; end: number } | null {
  for (const { 0: word, index } of text.matchAll(WORD)) {
    const end = index + word.length
    if (at >= end) continue
    if (at <= index) return null
    if (UNSPACED.test(word)) {
      const part = new Intl.Segmenter('th', { granularity: 'word' }).segment(text).containing(at)
      return part && part.index < at
        ? { start: part.index, end: part.index + part.segment.length }
        : null
    }
    // Chinese characters alone are a word in Korean; Chinese and Japanese give each one its own
    return HANGUL.test(text) || !/^\p{sc=Han}/u.test(word) ? { start: index, end } : null
  }
  return null
}

/** Where a format waits, at the caret: MARK alone until something is typed after it */
let mark: Text | null = null
let giving = false

export const formatWaits = (): boolean => !!mark?.isConnected && mark.data === MARK
const atMark = (sel: Selection): boolean => formatWaits() && sel.anchorNode === mark

/** Runs a change of character format on the selection or, with nothing selected, as said above. */
export function giveFormat(root: HTMLElement, change: () => void): void {
  const sel = window.getSelection()
  const at = sel?.isCollapsed && sel.anchorNode && pointOf(root, sel.anchorNode, sel.anchorOffset)
  if (!sel || !at) return change()
  const block = paragraphAt(root, at.para)
  const word = wordAt((block.textContent ?? '').replaceAll(MARK, ''), at.at)
  if (word) {
    leaveMark()
    selectPoints(root, { ...at, at: word.start }, { ...at, at: word.end })
    change()
    selectPoints(root, at, at)
    return
  }
  const text = atMark(sel) ? mark! : putMark(root, block, sel)
  sel.setBaseAndExtent(text, 0, text, 1)
  giving = true
  try {
    change()
  } finally {
    giving = false
  }
  mark = markIn(block)
  if (mark) sel.collapse(mark, 1)
}

function markIn(block: HTMLElement): Text | null {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode())
    if ((n as Text).data === MARK) return n as Text
  return null
}

function putMark(root: HTMLElement, block: HTMLElement, sel: Selection): Text {
  leaveMark()
  const text = document.createTextNode(MARK)
  const br = block.textContent ? null : block.querySelector('br')
  if (br) br.replaceWith(text)
  else {
    const caret = sel.getRangeAt(0)
    if (caret.startContainer === root)
      caret.setStart(...placeOf(root, pointOf(root, root, caret.startOffset)!))
    caret.collapse(true)
    caret.insertNode(text)
  }
  return text
}

/** Text typed where a format waited takes the place of the mark. */
export function settleMark(): void {
  if (!giving && mark && !formatWaits()) dropMark(mark)
}

/** The caret goes elsewhere, or the text is read: a format nothing was typed in goes. */
export function leaveMark(): void {
  if (!giving && mark) dropMark(mark)
}

/** The selection of the document is another: see leaveMark. */
export function caretMoved(root: HTMLElement): void {
  const sel = window.getSelection()
  // a field of the ribbon that takes the focus leaves the caret where it was, and an input method
  // is not to lose the text it is at
  if (!formatWaits() || !sel?.anchorNode || !root.contains(sel.anchorNode)) return
  if (!sel.isCollapsed || !atMark(sel)) leaveMark()
}

function dropMark(text: Text): void {
  mark = null
  const sel = window.getSelection()
  const held = sel?.anchorNode === text
  const at = text.data.indexOf(MARK)
  if (at >= 0) text.deleteData(at, 1)
  if (text.data || !text.isConnected) return
  let el = text.parentElement!
  const root = el.closest<HTMLElement>('[contenteditable="true"]')
  const block = [...(root?.children ?? [])].find((p) => p.contains(el)) ?? root
  if (block && !block.textContent && !block.querySelector('br, img, [contenteditable="false"]')) {
    const br = document.createElement('br')
    text.replaceWith(br)
    if (held) sel!.collapse(el, [...el.childNodes].indexOf(br))
    return
  }
  text.remove()
  while (el !== block && !el.hasChildNodes() && el.parentElement) {
    const up = el.parentElement
    el.remove()
    el = up
  }
}
