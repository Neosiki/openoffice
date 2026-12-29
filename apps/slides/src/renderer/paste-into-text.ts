/**
 * What another program copied, put into the text being edited. As in PowerPoint (measured) the first
 * paragraph goes on from the text before the caret, and after whole paragraphs the text behind it
 * starts one of its own. What comes in looks as the text around it does: only bold, italics and the
 * like, links, lists and their levels are its own. PowerPoint gives it the look the deck starts text
 * with, which leaves black text in a dark box.
 */
import type { EditParagraph, EditRun } from '../shared/ipc'
import { encodeLinkTarget } from '../shared/run-link'
import { endOf, placeOf, pointOf } from './editor-points'
import { editorScale, LEVEL_STEP_PX, listKind, MAX_LEVEL } from './indent-level'

function setLevel(root: HTMLElement, block: HTMLElement, level: number): void {
  const had = parseInt(block.dataset.level ?? '0', 10) || 0
  const next = Math.min(MAX_LEVEL, level)
  if (next === had) return
  if (next) block.dataset.level = String(next)
  else delete block.dataset.level
  const side = root.style.writingMode ? 'marginInlineStart' : 'marginLeft'
  const margin =
    (parseFloat(block.style[side]) || 0) + (next - had) * LEVEL_STEP_PX * editorScale(root)
  block.style[side] = margin > 0 ? `${margin}px` : ''
}

/** The elements a mark is read back from (extractParagraphs) */
const MARKS: ReadonlyArray<[on: (run: EditRun) => unknown, tag: string]> = [
  [(run) => run.bold, 'b'],
  [(run) => run.italic, 'i'],
  [(run) => run.underline, 'u'],
  [(run) => run.strike, 's'],
  [(run) => (run.baseline ?? 0) > 0, 'sup'],
  [(run) => (run.baseline ?? 0) < 0, 'sub'],
]

function runNode(run: EditRun, linked: boolean): Node {
  let node: Node = document.createTextNode(run.text)
  const within = (el: HTMLElement) => {
    el.append(node)
    node = el
  }
  // a line break has no look of its own
  if (run.text === '\n') return node
  for (const [on, tag] of MARKS) if (on(run)) within(document.createElement(tag))
  if (run.link && linked) {
    const a = document.createElement('a')
    a.setAttribute('href', encodeLinkTarget(run.link))
    within(a)
  }
  return node
}

const nodesOf = (runs: EditRun[], linked = true): Node[] =>
  runs.filter((run) => run.text).map((run) => runNode(run, linked))

/** Makes a paragraph the list item, or the plain paragraph, that `paragraph` is. */
function mark(
  root: HTMLElement,
  block: HTMLElement,
  paragraph: EditParagraph,
  around: { list: string; level: number },
  bulleted: (block: HTMLElement) => void,
): void {
  // in a list everything is an item of it; elsewhere each paragraph is what it was
  const kind = around.list === 'none' ? (paragraph.bullet ?? 'none') : listKind(block)
  if (kind !== listKind(block)) {
    delete block.dataset.bullet
    bulleted(block)
    delete block.dataset.hung
    if (kind !== 'none') {
      block.dataset.bullet = kind
      bulleted(block)
    }
  }
  setLevel(root, block, around.level + (paragraph.bullet ? (paragraph.level ?? 0) : 0))
  // a number counts from those before it
  if (kind === 'number') bulleted(block)
}

/**
 * Puts `paragraphs` at the caret, over what is selected. `whole`: the last of them came with its
 * end. `bulleted` shows the bullet of a paragraph whose marks were changed.
 */
export function pasteIntoText(
  root: HTMLElement,
  { paragraphs, whole }: { paragraphs: EditParagraph[]; whole: boolean },
  bulleted: (block: HTMLElement) => void,
): void {
  const sel = window.getSelection()
  if (!sel || !paragraphs.length) return
  if (!sel.isCollapsed) document.execCommand('delete')
  // an empty body has no paragraph yet
  if (!root.children.length || root.firstChild?.nodeName === 'BR') {
    const block = document.createElement('div')
    block.append(...root.childNodes)
    if (!block.childNodes.length) block.append(document.createElement('br'))
    root.append(block)
    sel.collapse(...endOf(root))
  }
  const at = sel.anchorNode && pointOf(root, sel.anchorNode, sel.anchorOffset)
  const into = at && root.children[at.para]
  if (!at || !(into instanceof HTMLElement)) return
  const around = {
    list: listKind(into),
    level: parseInt(into.dataset.level ?? '0', 10) || 0,
  }
  // beside a field or an equation the caret stands in the paragraph itself
  const inside = sel.anchorNode !== root && into.contains(sel.anchorNode)
  const caret = document.createRange()
  caret.setStart(...(inside ? ([sel.anchorNode!, sel.anchorOffset] as const) : placeOf(root, at)))

  // what is behind the caret is a paragraph of its own then, with the marks it had
  let tail: HTMLElement | null = null
  const behind = at.at < (into.textContent ?? '').length
  if (behind && (whole || paragraphs.length > 1)) {
    const rest = document.createRange()
    rest.setStart(caret.startContainer, caret.startOffset)
    rest.setEnd(into, into.childNodes.length)
    tail = into.cloneNode(false) as HTMLElement
    tail.append(rest.extractContents())
  }

  // what a paragraph after the first has around its text: the run the caret is in
  const { startContainer } = caret
  const holders: HTMLElement[] = []
  for (
    let el = startContainer instanceof HTMLElement ? startContainer : startContainer.parentElement;
    el && el !== into && el !== root;
    el = el.parentElement
  )
    if (el.tagName !== 'A') holders.push(el)
  const linked = !startContainer.parentElement?.closest('a')
  const shell = into.cloneNode(false) as HTMLElement

  const first = nodesOf(paragraphs[0]!.runs, linked)
  // a blank line is held open by a break
  const open = caret.startContainer.childNodes[caret.startOffset]
  if (first.length && open?.nodeName === 'BR' && !into.textContent) open.remove()
  for (const node of first.reverse()) caret.insertNode(node)
  if (!at.at) mark(root, into, paragraphs[0]!, around, bulleted)
  let last = into
  let end = at.at + paragraphs[0]!.runs.reduce((n, run) => n + run.text.length, 0)
  for (const paragraph of paragraphs.slice(1)) {
    const block = shell.cloneNode(false) as HTMLElement
    let inner: Node[] = nodesOf(paragraph.runs)
    end = paragraph.runs.reduce((n, run) => n + run.text.length, 0)
    if (!inner.length) inner = [document.createElement('br')]
    for (const holder of holders) {
      const copy = holder.cloneNode(false) as HTMLElement
      copy.append(...inner)
      inner = [copy]
    }
    block.append(...inner)
    last.after(block)
    mark(root, block, paragraph, around, bulleted)
    last = block
  }
  let para = [...root.children].indexOf(last)
  if (tail) {
    if (whole) {
      last.after(tail)
      para++
      end = 0
      if (listKind(tail) === 'number') bulleted(tail)
    } else last.append(...tail.childNodes)
  }
  sel.collapse(...placeOf(root, { para, at: end }))
}
