import { Extension, type Editor } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { locateAlignMarks, type AlignMark } from '@genoffice/project-store/align-marks'
import { AI_MARK_CLASS } from './aiHighlight'

const key = new PluginKey<DecorationSet>('alignMarks')

/**
 * The places an alignment changed, in the look of what an AI changed. They are kept apart
 * from the marks of an AI's run: the AI panel counts those, and takes them along when it
 * goes away. Display-only in the same ways.
 */
export const AlignMarks = Extension.create({
  name: 'alignMarks',

  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, marks) {
            const ranges = tr.getMeta(key) as { from: number; to: number }[] | undefined
            if (!ranges) return marks.map(tr.mapping, tr.doc)
            return DecorationSet.create(
              tr.doc,
              ranges.map(({ from, to }) => Decoration.inline(from, to, { class: AI_MARK_CLASS })),
            )
          },
        },
        props: {
          decorations: (state) => key.getState(state),
        },
      }),
    ]
  },
})

/** A stretch of a paragraph's text as its source reads; `from` is null for what is not on the page */
interface Piece {
  text: string
  from: number | null
}

const linkOf = (node: ProseMirrorNode | null | undefined) =>
  node?.marks.find((mark) => mark.type.name === 'link') ?? null

/** What an inline node without text of its own says in the source */
const sourceOf = (node: ProseMirrorNode): string =>
  ['raw', 'label', 'latex', 'alt', 'src'].map((name) => node.attrs[name] ?? '').join(' ')

/**
 * The text of a paragraph with the addresses its Markdown has in it: the marks keep the
 * letters beside a place as the file reads, and a link hides its address on the page.
 */
function piecesOf(block: ProseMirrorNode, start: number): Piece[] {
  const pieces: Piece[] = []
  let linkText = ''
  block.forEach((node, offset, index) => {
    if (node.isText) pieces.push({ text: node.text!, from: start + offset })
    else pieces.push({ text: ` ${sourceOf(node)} `, from: null })
    const link = linkOf(node)
    if (!link) return
    linkText += node.text ?? ''
    if (linkOf(block.maybeChild(index + 1))?.eq(link)) return
    const address = String(link.attrs.href ?? '')
    if (address !== linkText) {
      pieces.push({ text: ` ${address} ${link.attrs.title ?? ''} `, from: null })
    }
    linkText = ''
  })
  return pieces
}

/** Where the character at `offset` of the pieces' text is on the page */
function positionAt(pieces: readonly Piece[], offset: number): number | null {
  let passed = 0
  for (const { text, from } of pieces) {
    if (offset < passed + text.length) return from === null ? null : from + offset - passed
    passed += text.length
  }
  return null
}

/** Marks the places an alignment changed (`useAlignMarks` of @genoffice/ui), and no other. */
export function showAlignMarks(editor: Editor, marks: readonly AlignMark[]): void {
  const blocks: Piece[][] = []
  if (marks.length > 0) {
    editor.state.doc.descendants((node, pos) => {
      if (node.isTextblock) blocks.push(piecesOf(node, pos + 1))
    })
  }
  const texts = blocks.map((pieces) => pieces.map(({ text }) => text).join(''))
  const ranges = locateAlignMarks(texts, marks).flatMap(({ index, start, end }) => {
    const from = positionAt(blocks[index]!, start)
    const last = positionAt(blocks[index]!, end - 1)
    return from === null || last === null ? [] : [{ from, to: last + 1 }]
  })
  editor.view.dispatch(editor.state.tr.setMeta(key, ranges))
}
