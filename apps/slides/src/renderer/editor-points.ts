/**
 * Places in the text being edited, counted in characters from the start of their paragraph: they
 * stay the same places whatever elements a format or an undo leaves around the text.
 */

/** Stands where a format waits for what is typed next (caret-format.ts); no character of the text */
export const MARK = '\ufeff'

export interface TextPoint {
  /** which paragraph of the editor; -1 = text that is in none */
  para: number
  at: number
}

/** The paragraph `para` of the editor, or the editor itself */
export const paragraphAt = (root: HTMLElement, para: number): HTMLElement =>
  (root.children[para] as HTMLElement | undefined) ?? root

const lengthOf = (text: string | null): number => (text ?? '').replaceAll(MARK, '').length

export function pointOf(root: HTMLElement, node: Node, offset: number): TextPoint | null {
  if (!root.contains(node)) return null
  // the caret can stand beside a paragraph rather than in it
  if (node === root && root.children.length) {
    const para = Math.min(Math.max(0, offset - 1), root.children.length - 1)
    return { para, at: offset ? lengthOf(paragraphAt(root, para).textContent) : 0 }
  }
  const para = [...root.children].findIndex((el) => el.contains(node))
  const head = document.createRange()
  head.selectNodeContents(paragraphAt(root, para))
  head.setEnd(node, offset)
  return { para, at: lengthOf(head.toString()) }
}

/**
 * Where a point is in the elements as they are now. Where two pieces of text meet it is the end of
 * the first, or `opening` a selection the start of the second.
 */
export function placeOf(
  root: HTMLElement,
  { para, at }: TextPoint,
  opening = false,
): [node: Node, offset: number] {
  const block = paragraphAt(root, para)
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  let end: [Node, number] | null = null
  let left = at
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const { length } = n as Text
    if (!length) continue
    if (opening ? left < length : left <= length) return [n, left]
    left -= length
    end = [n, length]
  }
  if (end) return end
  // a blank line is held open by a break
  const br = block.querySelector('br')
  return br?.parentNode ? [br.parentNode, [...br.parentNode.childNodes].indexOf(br)] : [block, 0]
}

/**
 * The end of the text, inside of its last paragraph. The browser takes a caret after that paragraph
 * for one character further on, and lets go of the first letter an input method composes there.
 */
export function endOf(root: HTMLElement): [node: Node, offset: number] {
  let at: Node = root
  for (;;) {
    const last: ChildNode | null = at.lastChild
    if (!last) return [at, at instanceof Text ? at.length : 0]
    // a break holds a blank line open; a field or an equation is one thing
    if (last.nodeName === 'BR') return [at, at.childNodes.length - 1]
    if ((last as HTMLElement).contentEditable === 'false') return [at, at.childNodes.length]
    at = last
  }
}

/** Selects from one place to another, or puts the caret where both are. */
export function selectPoints(root: HTMLElement, from: TextPoint, to: TextPoint): void {
  const caret = from.para === to.para && from.at === to.at
  const backward = from.para > to.para || (from.para === to.para && from.at > to.at)
  const [node, offset] = placeOf(root, from, !caret && !backward)
  const [toNode, toOffset] = caret ? [node, offset] : placeOf(root, to, backward)
  window.getSelection()?.setBaseAndExtent(node, offset, toNode, toOffset)
}
