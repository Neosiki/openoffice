/**
 * Undo and redo of the text being edited. The browser's own knows what was typed and what its own
 * commands did; the fonts, bullets, levels and line breaks the editor sets by itself were not in it,
 * and one step back over them took the typing instead. So the text is kept as it was before each
 * change, whatever made it, in the steps of PowerPoint for Windows (measured): what is typed without
 * moving the caret is one, with its line breaks; so is what is deleted; every other change is its own.
 */
import { formatWaits, leaveMark } from './caret-format'
import { pointOf, selectPoints, type TextPoint } from './editor-points'

type Kind = 'typed' | 'deleted' | undefined

const kindOf = (inputType: string): Kind =>
  /^insert(?:Text|CompositionText|FromComposition|Paragraph|LineBreak)$/.test(inputType)
    ? 'typed'
    : inputType.startsWith('deleteContent') || inputType.startsWith('deleteWord')
      ? 'deleted'
      : undefined

/** Typing that goes on after a pause this long is another step */
const PAUSE_MS = 3000
/** The browser tells of what was typed first, and moves the caret past it right after */
const CARET_MS = 100

/** What holds a piece of the text where the layout has it, until it is edited (see releaseFragment) */
const HELD =
  /(?<=[" ])(?:display|width|inline-size|white-space|left|top|letter-spacing): [^;"]*;? ?| data-pinned-far=""/g
const withoutLayout = (html: string): string => html.replace(HELD, '').replaceAll(' style=""', '')

interface State {
  html: string
  /** the selection the text was left with */
  from: TextPoint | null
  to: TextPoint | null
  /** what made it, and when */
  kind: Kind
  time: number
  /** whether `from` and `to` are where that left the caret */
  placed: boolean
}

export class EditHistory {
  private readonly states: State[]
  private now = 0
  private moved = false
  private composing = false
  /** the browser is making a change by itself */
  private coming = false
  private readonly observer = new MutationObserver((records) => {
    if (!this.coming) this.take('', records)
  })

  constructor(readonly root: HTMLElement) {
    this.states = [this.read(undefined)]
    this.observer.observe(root, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    })
  }

  close(): void {
    this.observer.disconnect()
  }

  private selection(): Pick<State, 'from' | 'to'> {
    const sel = window.getSelection()
    const at = (node: Node | null | undefined, offset: number) =>
      node ? pointOf(this.root, node, offset) : null
    return {
      from: at(sel?.anchorNode, sel?.anchorOffset ?? 0),
      to: at(sel?.focusNode, sel?.focusOffset ?? 0),
    }
  }

  private read(kind: Kind): State {
    return {
      html: this.root.innerHTML,
      ...this.selection(),
      kind,
      time: Date.now(),
      placed: !kind,
    }
  }

  /** Whether the browser makes the change that follows: its input event tells when that is done. */
  expect(coming: boolean): void {
    this.coming = coming
  }

  /** An input method changes its text until it is done with it. */
  compose(on: boolean): void {
    this.composing = on
    if (!on) this.take('insertText')
  }

  /** Keeps the text as it is now, if it changed. Without `inputType` what changed it was no typing. */
  take(inputType = '', records = this.observer.takeRecords()): void {
    // a format that waits for text is no change of it
    if (this.composing || formatWaits()) return
    const kind = kindOf(inputType)
    const last = this.states[this.now]!
    const next = this.read(kind)
    if (next.html === last.html) return
    if (
      records.every((r) => r.type === 'attributes') &&
      withoutLayout(next.html) === withoutLayout(last.html)
    ) {
      last.html = next.html
      return
    }
    const goesOn = kind && kind === last.kind && !this.moved && next.time - last.time < PAUSE_MS
    if (!goesOn) this.now++
    this.states.length = this.now
    this.states.push(next)
    this.moved = false
  }

  /** The caret moved: this is where a step back to this text puts it. */
  move(): void {
    if (this.composing) return
    const { from, to } = this.selection()
    if (!from || !to) return
    const last = this.states[this.now]!
    const own = !last.placed && Date.now() - last.time < CARET_MS
    if (!own && JSON.stringify([from, to]) !== JSON.stringify([last.from, last.to]))
      this.moved = true
    Object.assign(last, { from, to, placed: true })
  }

  /** Whether the text is as it was opened */
  get untouched(): boolean {
    return this.now === 0
  }

  /** False when there is no step that way */
  step(by: -1 | 1): boolean {
    if (this.composing) return true
    leaveMark()
    this.take()
    const to = this.states[this.now + by]
    if (!to) return false
    this.now += by
    this.root.innerHTML = to.html
    if (to.from && to.to) selectPoints(this.root, to.from, to.to)
    to.kind = undefined
    this.observer.takeRecords()
    return true
  }
}
