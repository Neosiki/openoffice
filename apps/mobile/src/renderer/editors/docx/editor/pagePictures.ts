import { Extension } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { readSections, readSectionSettings } from '@genoffice/docx-engine'
import { sectionPageBox } from '../../../../../../docs/src/renderer/pagination'
import type { DocxParsed } from '../contract'

/** On a picture that is all there is on its page (flow.css). */
export const PAGE_PICTURE_CLASS = 'm-docx-page-picture'
/** a picture over this share of both sides of the paper is a picture of the page */
const COVERS = 0.9

const breaksPage = (node: PmNode): boolean => {
  let found = false
  node.forEach((child) => {
    if (child.type.name === 'hardBreak' && child.attrs.pageBreak) found = true
  })
  return found
}
/** Holds nothing to see: an empty paragraph, or one with a page break only. */
const isEmpty = (node: PmNode): boolean => {
  if (!node.isTextblock) return false
  let empty = true
  node.forEach((child) => {
    if (child.type.name !== 'hardBreak') empty = false
  })
  return empty
}

/** A picture behind the text: the only kind that is looked at further. */
const liesBehind = ({ attrs }: PmNode): boolean =>
  attrs.blockType === 'image' && attrs.imageWrap === 'behind' && !attrs.textboxes

/** Reads the whole document's XML: once for an editor, and only when a picture asks for it. */
function readPapers(parsed: DocxParsed) {
  const sections = readSections(parsed)
  const last = sectionPageBox(readSectionSettings(parsed))
  /** By the block that ends the section: whether a new page follows. */
  const ends = new Map(
    sections.map(({ lastBlockIndex }, at) => {
      const next = sections[at + 1]?.startType
      return [lastBlockIndex, next !== 'continuous' && next !== 'nextColumn'] as const
    }),
  )
  return {
    ends,
    paperOf(index: number | null) {
      const section = index === null ? undefined : sections.find((s) => index <= s.lastBlockIndex)
      return section ? sectionPageBox(section.settings) : last
    },
  }
}

/**
 * Finds pictures of whole pages: a scan, or a page that changing a PDF into Word could not carry
 * over as text. They lie behind the text at the corner of the paper, where a text without pages
 * has no place for them. A background has text on its page and is left as it is.
 *
 * Asked at every letter that is typed, so a document without such pictures costs one look at its
 * blocks.
 */
export function pagePictureFinder(parsed: DocxParsed): (doc: PmNode) => number[] {
  let papers: ReturnType<typeof readPapers> | undefined
  const covers = (node: PmNode): boolean => {
    papers ??= readPapers(parsed)
    const paper = papers.paperOf(node.attrs.docxIndex as number | null)
    return (
      Number(node.attrs.imageWidthPx) >= COVERS * paper.width &&
      Number(node.attrs.imageHeightPx) >= COVERS * paper.height
    )
  }
  const endsPage = (node: PmNode) =>
    breaksPage(node) || papers?.ends.get(node.attrs.docxIndex as number) === true
  /** The empty paragraph that a section ends with comes as a protected one. */
  const isSectionEnd = (node: PmNode) =>
    node.attrs.blockType === 'passthrough' && papers?.ends.has(node.attrs.docxIndex as number)
  /** Nothing else from the picture to where its page ends (`step` 1) or begins (-1). */
  const alone = (doc: PmNode, at: number, step: 1 | -1): boolean => {
    for (let i = at; ; i += step) {
      const node = doc.child(i)
      if (i !== at && !isEmpty(node) && !isSectionEnd(node)) return false
      const next = doc.maybeChild(i + step)
      if (!next) return true
      const [before, after] = step === 1 ? [node, next] : [next, node]
      if (after.attrs.pageBreakBefore || endsPage(before)) return true
    }
  }
  return (doc) => {
    const found: number[] = []
    doc.forEach((node, offset, at) => {
      if (liesBehind(node) && covers(node) && alone(doc, at, 1) && alone(doc, at, -1))
        found.push(offset)
    })
    return found
  }
}

/** Only how they look: the document and the saved file stay as they are. */
export function pagePictureView(parsed: DocxParsed) {
  const find = pagePictureFinder(parsed)
  const mark = (doc: PmNode) => {
    const pictures = find(doc)
    if (pictures.length === 0) return DecorationSet.empty
    return DecorationSet.create(
      doc,
      pictures.map((from) =>
        Decoration.node(from, from + doc.nodeAt(from)!.nodeSize, { class: PAGE_PICTURE_CLASS }),
      ),
    )
  }
  return Extension.create({
    name: 'mobileDocxPagePictures',
    addProseMirrorPlugins() {
      return [
        new Plugin<DecorationSet>({
          state: {
            init: (_, { doc }) => mark(doc),
            apply: (tr, old) => (tr.docChanged ? mark(tr.doc) : old),
          },
          props: {
            decorations(state) {
              return this.getState(state)
            },
          },
        }),
      ]
    },
  })
}
