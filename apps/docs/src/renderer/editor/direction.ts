import type { Editor } from '@tiptap/core'
import type { Node as PmNode, ResolvedPos } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import type { Lang } from '@genoffice/i18n'
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { AddMarkStep, Mapping } from '@tiptap/pm/transform'
import { TRACK_IGNORE } from './revisions'
import { pickedRtlFace } from './rtl-font'

/** paragraph-like blocks that carry the bidi attribute */
const DIR_BLOCKS = new Set(['docParagraph', 'docHeading', 'docListItem'])

/** strong RTL (UAX#9 R/AL) scripts: Hebrew, Arabic, Syriac, Thaana, NKo, Samaritan, Mandaic */
const RTL_CHAR =
  /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}]/u
const LETTER = /\p{L}/u
const isRtlLetter = (ch: string) => LETTER.test(ch) && RTL_CHAR.test(ch)
const DIGIT = /\p{Nd}/u
const COMBINING = /\p{M}/u
const BRACKET_PAIRS: Record<string, string> = { '(': ')', '[': ']', '{': '}' }

/**
 * Direction of the first strong directional character (dir="auto" semantics),
 * or null if none. Only letters decide: digits, combining marks, format
 * controls and punctuation (including script-Arabic marks like the Arabic
 * comma, which are bidi-neutral despite their script) are all weak.
 */
export function firstStrongDir(text: string): 'ltr' | 'rtl' | null {
  for (const ch of text) {
    if (!LETTER.test(ch)) continue
    return RTL_CHAR.test(ch) ? 'rtl' : 'ltr'
  }
  return null
}

/** effective direction: explicit w:bidi or the render-only inferred flag */
export function effectiveBidi(attrs: Record<string, unknown>): boolean {
  return attrs.bidi === true || attrs.bidiInferred === true
}

/** UI languages whose users get the paragraph direction buttons by default */
export function isRtlUiLang(lang: Lang): boolean {
  return lang === 'ar' || lang === 'he'
}

/** whether any paragraph-like block touched by the selection is RTL */
export function selectionHasBidi(editor: Editor): boolean {
  const { from, to } = editor.state.selection
  let found = false
  editor.state.doc.nodesBetween(from, to, (node) => {
    if (DIR_BLOCKS.has(node.type.name) && effectiveBidi(node.attrs)) found = true
    return !found
  })
  return found
}

/** bidi attr of the paragraph-like node at the cursor (false in textbox sub-editors, which have no bidi) */
export function activeBidi(editor: Editor): boolean {
  for (const name of ['docHeading', 'docListItem', 'docParagraph']) {
    if (editor.isActive(name)) return effectiveBidi(editor.getAttributes(name))
  }
  return false
}

/**
 * The align attr the "align left/right" ribbon buttons, menu items and ⌘L/⌘R
 * should write. align stores the visual value and null means "start", so in an
 * RTL paragraph null already renders right: aligning to the paragraph's start
 * side clears the attr, aligning to the end side sets it explicitly.
 */
export function alignAttrFor(
  align: 'left' | 'center' | 'right' | 'justify',
  bidi: boolean,
): string | null {
  if (align === 'left') return bidi ? 'left' : null
  if (align === 'right') return bidi ? null : 'right'
  return align
}

/**
 * Attrs for flipping a paragraph's direction. Explicit left/right alignment
 * swaps: align stores the visual value, so the swap preserves the logical
 * (start/end) alignment, matching Word's behavior when toggling direction.
 */
function dirFlipAttrs(attrs: Record<string, unknown>, bidi: boolean): Record<string, unknown> {
  let align = attrs.align as string | null
  if (align === 'left') align = 'right'
  else if (align === 'right') align = 'left'
  // an explicit direction choice supersedes the render-only inference
  return { ...attrs, bidi, align, bidiInferred: false }
}

/**
 * Apply alignment to every paragraph-like block in the selection, resolving
 * the stored attr per paragraph against its own direction (a mixed LTR/RTL
 * selection must not inherit the cursor paragraph's resolution). Selected
 * images keep receiving the visual value via imageAlign, as before.
 */
export function setSelectionAlign(
  editor: Editor,
  align: 'left' | 'center' | 'right' | 'justify',
): boolean {
  return editor
    .chain()
    .focus()
    .command(({ state, tr, dispatch }) => {
      let changed = false
      // every range: a table cell selection (a row picked from the margin, a
      // column, a block of cells) is one range per cell, and Word aligns them all
      const visit = (from: number, to: number) =>
        state.doc.nodesBetween(from, to, (node, pos) => {
          if (DIR_BLOCKS.has(node.type.name)) {
            const value = alignAttrFor(align, effectiveBidi(node.attrs))
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, align: value })
            changed = true
          } else if (node.type.name === 'docProtected') {
            // alignment also applies to selected images (w:jc on the image paragraph)
            tr.setNodeMarkup(pos, undefined, {
              ...node.attrs,
              imageAlign: alignAttrFor(align, false),
            })
            changed = true
          }
        })
      for (const range of state.selection.ranges) visit(range.$from.pos, range.$to.pos)
      if (changed && dispatch) dispatch(tr)
      return changed
    })
    .run()
}

type Side = 'ltr' | 'rtl'

/**
 * The side each character of an RTL paragraph is laid out on: UAX#9 with an RTL
 * base, reduced to what typed text needs. Letters decide for themselves, digits
 * after a Latin letter stay with it (W7), a bracket pair takes one side (N0), and
 * other neutrals join two Latin neighbours or else fall to the paragraph (N1/N2).
 */
export function rtlParagraphSides(chars: readonly string[]): Side[] {
  const sides: (Side | null)[] = []
  let strong: Side = 'rtl'
  chars.forEach((ch, i) => {
    let side: Side | null = null
    if (LETTER.test(ch)) strong = side = isRtlLetter(ch) ? 'rtl' : 'ltr'
    else if (COMBINING.test(ch) && i > 0) side = sides[i - 1]!
    else if (DIGIT.test(ch)) side = strong
    sides.push(side)
  })

  const open: { close: string; at: number }[] = []
  const pairs: [number, number][] = []
  chars.forEach((ch, i) => {
    const close = BRACKET_PAIRS[ch]
    if (close) {
      open.push({ close, at: i })
      return
    }
    let k = open.length - 1
    while (k >= 0 && open[k]!.close !== ch) k -= 1
    if (k >= 0) pairs.push([open.splice(k)[0]!.at, i])
  })
  for (const [from, to] of pairs.sort((a, b) => a[0] - b[0])) {
    const inside = sides.slice(from + 1, to).filter((side) => side !== null)
    if (inside.length === 0) continue
    let at = from - 1
    while (at >= 0 && sides[at] === null) at -= 1
    const before = at >= 0 ? sides[at]! : 'rtl'
    sides[from] = sides[to] = inside.includes('rtl') ? 'rtl' : before
  }

  // right to left, so each neutral knows its next side; then join it with the previous one
  const next: Side[] = new Array(sides.length)
  let side: Side = 'rtl'
  for (let i = sides.length - 1; i >= 0; i -= 1) next[i] = side = sides[i] ?? side
  let prev: Side = 'rtl'
  return sides.map((own, i) => {
    if (own !== null) return (prev = own)
    return prev === 'ltr' && next[i] === 'ltr' ? 'ltr' : 'rtl'
  })
}

/** In a left-to-right paragraph neutrals stay with the letter before them. */
function precedingLetterSides(chars: readonly string[]): Side[] {
  let side: Side = 'ltr'
  return chars.map((ch) => {
    if (LETTER.test(ch)) side = isRtlLetter(ch) ? 'rtl' : 'ltr'
    return side
  })
}

/** The font text was typed in, for the w:cs slot it is drawn from as an rtl run. */
function typedFace(attrs: Record<string, unknown> | undefined): string | null {
  if (!attrs) return null
  const themed = attrs.themeRFonts
    ? (JSON.parse(String(attrs.themeRFonts)) as { fontAscii?: string }).fontAscii
    : undefined
  return pickedRtlFace({ ...attrs, rtl: true } as Parameters<typeof pickedRtlFace>[0], themed)
}

/**
 * Marks text of an RTL paragraph as Word does when it is typed with an RTL
 * keyboard: w:rtl on the characters laid out right-to-left, none on the Latin
 * ones. Without it Word (and paraContentSpec here) lays the whole text out as one
 * left-to-right item, which puts a closing period on the wrong end.
 *
 * Only `from`..`to` and the neutrals around it change. An RTL paragraph that holds
 * neither an rtl run nor RTL letters in that span is left alone: it is Latin text
 * or a file's own untagged run, and tagging a space would reorder it.
 *
 * In a left-to-right paragraph nothing is marked, but Latin text typed there loses
 * the flag it took over from the RTL text before it (Enter carries it along).
 */
function tagRtlRuns(tr: Transaction, para: PmNode, paraPos: number, from: number, to: number) {
  const styleType = tr.doc.type.schema.marks.docTextStyle
  if (!styleType) return
  const rtlPara = effectiveBidi(para.attrs)
  let hasRtlRun = false
  para.descendants((node) => {
    if (node.marks.some((m) => m.attrs.rtl === true || m.attrs.cs === true)) hasRtlRun = true
    return !hasRtlRun
  })
  // nearly every keystroke ends here
  if (!rtlPara && !hasRtlRun) return

  const chars: { ch: string; pos: number; node: PmNode | null }[] = []
  para.descendants((node, offset) => {
    let pos = paraPos + 1 + offset
    // a picture or a tab is one neutral place in the line
    if (!node.isText) {
      if (node.isLeaf) chars.push({ ch: '\ufffc', pos, node: null })
      return
    }
    for (const ch of node.text!) {
      chars.push({ ch, pos, node })
      pos += ch.length
    }
  })
  const inSpan = (pos: number) => pos >= from && pos < to
  const typedRtl = rtlPara && chars.some(({ ch, pos }) => inSpan(pos) && isRtlLetter(ch))
  if (!hasRtlRun && !typedRtl) return

  let first = chars.findIndex(({ pos }) => inSpan(pos))
  if (first < 0) return
  let last = first
  while (last < chars.length - 1 && inSpan(chars[last + 1]!.pos)) last += 1
  while (first > 0 && !LETTER.test(chars[first - 1]!.ch)) first -= 1
  while (last < chars.length - 1 && !LETTER.test(chars[last + 1]!.ch)) last += 1

  const text = chars.map(({ ch }) => ch)
  const sides = rtlPara ? rtlParagraphSides(text) : precedingLetterSides(text)
  for (let i = first; i <= last; i += 1) {
    const { pos, node } = chars[i]!
    const side = sides[i]
    // one step for the stretch of this text node that goes the same way
    while (i < last && chars[i + 1]!.node === node && sides[i + 1] === side) i += 1
    if (!node) continue
    const mark = node.marks.find((m) => m.type === styleType)
    const rtl = side === 'rtl'
    // `cs` alone is an rtl run by its style: nothing to add, and no own flag to drop
    if (rtl ? !rtlPara || mark?.attrs.rtl || mark?.attrs.cs : !mark?.attrs.rtl) continue
    tr.addMark(
      pos,
      chars[i]!.pos + chars[i]!.ch.length,
      // with rtl the save compares sizes and bold with their complex-script twins
      styleType.create({
        ...mark?.attrs,
        rtl: rtl || null,
        cs: rtl || null,
        csFont: rtl ? (mark?.attrs.csFont ?? typedFace(mark?.attrs)) : null,
      }),
    )
  }
}

/** Set the writing direction of every paragraph-like block in the selection. */
export function setParagraphDirection(editor: Editor, dir: 'ltr' | 'rtl'): boolean {
  const bidi = dir === 'rtl'
  return editor
    .chain()
    .focus()
    .command(({ state, tr, dispatch }) => {
      const { from, to } = state.selection
      let changed = false
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (!DIR_BLOCKS.has(node.type.name)) return
        if (node.attrs.bidi === undefined || effectiveBidi(node.attrs) === bidi) return
        tr.setNodeMarkup(pos, undefined, dirFlipAttrs(node.attrs, bidi))
        if (bidi) tagRtlRuns(tr, tr.doc.nodeAt(pos)!, pos, pos, pos + node.nodeSize)
        changed = true
      })
      if (changed && dispatch) dispatch(tr)
      return changed
    })
    .run()
}

/**
 * Turns the paragraph around `$pos` to the side of its first letter; null when it
 * has none or stands that way already.
 */
function turnToFirstLetter(tr: Transaction, $pos: ResolvedPos): Transaction | null {
  for (let d = $pos.depth; d > 0; d -= 1) {
    const para = $pos.node(d)
    if (!DIR_BLOCKS.has(para.type.name)) continue
    const dir = firstStrongDir(para.textContent)
    if (!dir || para.attrs.bidi === undefined) return null
    const bidi = dir === 'rtl'
    if (effectiveBidi(para.attrs) === bidi) return null
    // same attrs as the manual toggle, so auto-detect and ribbon
    // round-trip to the user's original alignment
    return tr.setNodeMarkup($pos.before(d), undefined, dirFlipAttrs(para.attrs, bidi))
  }
  return null
}

/**
 * Auto-detect paragraph direction while typing (Word's "detect language"):
 * when a text insertion gives a paragraph its first strong directional
 * character, the paragraph's bidi flag follows that character. Paragraphs
 * that already contained strong text are never touched, so existing content
 * and explicit direction choices survive edits. A first letter that comes from an
 * IME (phone keyboards compose every word, Korean is always composed) turns the
 * paragraph once the composition is over.
 */
export const AutoDirectionExtension = Extension.create({
  name: 'autoDirection',

  addProseMirrorPlugins() {
    const editor = this.editor
    // start of the paragraph whose first letter an IME is composing: rewriting its DOM
    // now would break the IME, so it waits for the transaction scriptFonts dispatches
    // after compositionend
    let composed: number | null = null
    return [
      new Plugin({
        key: new PluginKey('autoDirection'),
        appendTransaction(transactions, oldState, newState) {
          for (const tr of transactions) {
            if (composed === null) break
            const mapped = tr.mapping.mapResult(composed, -1)
            composed = mapped.deleted ? null : mapped.pos
          }
          const waiting =
            editor.view?.composing || transactions.some((tr) => tr.getMeta('composition'))
          if (composed !== null && !waiting) {
            const $at = newState.doc.resolve(composed)
            composed = null
            return turnToFirstLetter(newState.tr, $at)
          }
          if (!transactions.some((tr) => tr.docChanged)) return null

          // only plain text insertions (typing, text paste) qualify; block-level
          // replacements (document load, Enter splits, AI edits) are skipped
          let textInserted = false
          for (const tr of transactions) {
            for (const step of tr.steps) {
              const slice = (step as { slice?: { content?: import('@tiptap/pm/model').Fragment } })
                .slice
              if (!slice?.content || slice.content.childCount === 0) continue
              let onlyText = true
              slice.content.forEach((child) => {
                if (!child.isText) onlyText = false
              })
              if (onlyText) textInserted = true
              else return null
            }
          }
          if (!textInserted) return null

          const $head = newState.selection.$head
          if (!turnToFirstLetter(newState.tr, $head)) return null

          // the flip only happens on the paragraph's first strong character:
          // if the pre-change paragraph already had one, leave it alone
          const mapping = new Mapping()
          for (const tr of transactions) mapping.appendMapping(tr.mapping)
          const oldPos = Math.min(
            mapping.invert().map(newState.selection.head),
            oldState.doc.content.size,
          )
          const $old = oldState.doc.resolve(oldPos)
          for (let d = $old.depth; d > 0; d -= 1) {
            if (!DIR_BLOCKS.has($old.node(d).type.name)) continue
            if (firstStrongDir($old.node(d).textContent)) return null
            break
          }

          if (waiting) {
            composed = $head.start()
            return null
          }
          return turnToFirstLetter(newState.tr, $head)
        },
      }),
    ]
  },
})

/**
 * Rtl text whose font this transaction changed. Such text is drawn in its w:cs face,
 * so the new font has to go there as well or the pick shows nothing.
 */
function repickedRtlSpans(tr: Transaction): { from: number; to: number; face: string | null }[] {
  const spans: { from: number; to: number; face: string | null }[] = []
  tr.steps.forEach((step, i) => {
    if (!(step instanceof AddMarkStep) || step.mark.type.name !== 'docTextStyle') return
    const { fontAscii, rtl, cs } = step.mark.attrs
    if (!rtl && !cs) return
    const rest = tr.mapping.slice(i + 1)
    tr.docs[i]!.nodesBetween(step.from, step.to, (node, pos) => {
      if (!node.isText) return
      const old = node.marks.find((m) => m.type === step.mark.type)
      if ((old?.attrs.fontAscii ?? null) === (fontAscii ?? null)) return
      const from = rest.map(Math.max(pos, step.from), 1)
      const to = rest.map(Math.min(pos + node.nodeSize, step.to), -1)
      if (to > from) spans.push({ from, to, face: fontAscii ?? null })
    })
  })
  return spans
}

/** Changed spans of a transaction that only inserts text (typing, text paste). */
function insertedTextSpans(tr: Transaction): { from: number; to: number }[] {
  const spans: { from: number; to: number }[] = []
  tr.steps.forEach((step, i) => {
    const slice = (step as { slice?: { content?: import('@tiptap/pm/model').Fragment } }).slice
    if (!slice?.content?.childCount) return
    let onlyText = true
    slice.content.forEach((child) => {
      if (!child.isText) onlyText = false
    })
    if (!onlyText) return
    const rest = tr.mapping.slice(i + 1)
    step.getMap().forEach((_oldFrom, _oldTo, from, to) => {
      if (to > from) spans.push({ from: rest.map(from, -1), to: rest.map(to, 1) })
    })
  })
  return spans
}

/**
 * Keeps w:rtl on typed text in step with its paragraph (see tagRtlRuns). Has to
 * run after AutoDirectionExtension, which may have just turned the paragraph.
 */
export const TypedRtlRunExtension = Extension.create({
  name: 'typedRtlRun',

  addProseMirrorPlugins() {
    const editor = this.editor
    // text an IME is still composing: a mark change would rewrite its DOM, so it
    // waits for the transaction scriptFonts dispatches after compositionend
    let pending: { from: number; to: number }[] = []
    return [
      new Plugin({
        key: new PluginKey('typedRtlRun'),
        appendTransaction(transactions, _oldState, newState) {
          const repicked: ReturnType<typeof repickedRtlSpans> = []
          for (const tr of transactions) {
            for (const span of repicked) {
              span.from = tr.mapping.map(span.from, 1)
              span.to = tr.mapping.map(span.to, -1)
            }
            if (!tr.getMeta('history$')) repicked.push(...repickedRtlSpans(tr))
            pending = pending
              .map(({ from, to }) => ({
                from: tr.mapping.map(from, -1),
                to: tr.mapping.map(to, 1),
              }))
              .filter(({ from, to }) => to > from)
            // undo puts back what was there, untagged text of the file included
            if (tr.docChanged && !tr.getMeta('history$')) pending.push(...insertedTextSpans(tr))
          }
          const waiting =
            editor.view?.composing || transactions.some((tr) => tr.getMeta('composition'))
          if (waiting || (pending.length === 0 && repicked.length === 0)) return null

          const spans = pending
          pending = []
          const tr = newState.tr
          for (const { from, to, face } of repicked) {
            newState.doc.nodesBetween(from, to, (node, pos) => {
              const mark = node.marks.find((m) => m.type.name === 'docTextStyle')
              if (!node.isText || !mark || mark.attrs.csFont === face) return
              tr.addMark(
                Math.max(pos, from),
                Math.min(pos + node.nodeSize, to),
                mark.type.create({ ...mark.attrs, csFont: face }),
              )
            })
          }
          for (const { from, to } of spans) {
            newState.doc.nodesBetween(from, to, (node, pos) => {
              if (!DIR_BLOCKS.has(node.type.name)) return true
              tagRtlRuns(tr, node, pos, from, to)
              return false
            })
          }
          // part of the typing, not a format change to record
          return tr.docChanged ? tr.setMeta(TRACK_IGNORE, true) : null
        },
      }),
    ]
  },
})
