/** Applies to the deck what an edit does to the boxes around the text it touched. */
import {
  editGroupChildTransform,
  findGroupChild,
  setElementTextBodyProps,
  setGroupChildTextBodyProps,
  updateConnectorsForMoved,
  type EmuRect,
  type GroupElement,
  type Slide,
  type SlideElement,
  type TextElement,
} from '@genoffice/pptx-engine'
import {
  elementCNvPrId,
  elementDurableId,
  matchesElementRef,
} from '@genoffice/pptx-engine/identity'
import { resolveGroupChildId } from '@genoffice/pptx-ops'
import {
  emuToPx,
  makeViewport,
  refitText,
  type GroupRenderNode,
  type RenderNode,
  type RenderSlide,
} from '@genoffice/pptx-render'
import { getFontMetrics, rebuildSlide, type Session } from './session-state'

interface TextBox {
  el: TextElement
  groupId?: string
}

/** The text box an edit names; every one in it when the name is a group's. */
function textBoxesOf(slide: Slide, ref: string, groupId?: string): TextBox[] {
  const within = (el: SlideElement, group?: string): TextBox[] =>
    el.type === 'text' || el.type === 'shape'
      ? [{ el: el as TextElement, ...(group ? { groupId: group } : {}) }]
      : el.type === 'group'
        ? ((el as GroupElement).children ?? []).flatMap((c) => within(c, group ?? el.id))
        : []
  const el = groupId
    ? findGroupChild(slide, groupId, resolveGroupChildId(slide, groupId, ref))?.child
    : slide.elements.find((e) => matchesElementRef(e, ref))
  return el ? within(el, groupId) : []
}

/** The same elements by names that outlive a reparse of the slide, which hands out new ids. */
export function lastingRefs(slide: Slide | undefined, refs: readonly string[]): string[] {
  return refs.map((ref) => {
    const el = slide?.elements.find((e) => matchesElementRef(e, ref))
    return (el && (elementDurableId(el) ?? elementCNvPrId(el))) ?? ref
  })
}

function nodeOf(nodes: readonly RenderNode[], sourceId: string): RenderNode | undefined {
  for (const node of nodes) {
    if (node.sourceId === sourceId) return node
    const inner = node.type === 'group' && nodeOf((node as GroupRenderNode).children, sourceId)
    if (inner) return inner
  }
  return undefined
}

/**
 * Where a new, empty text box ends up: it closes on its one line, as high as the text the deck
 * starts one with, unless the deck has text boxes that keep the size they are drawn to.
 */
export function fitNewBox(session: Session, el: SlideElement): EmuRect {
  const { offset } = el.transform
  const vp = makeViewport(session.opened.deck.size, session.fitWidthPx)
  const box = { w: emuToPx(offset.cx, vp.scale), h: emuToPx(offset.cy, vp.scale) }
  const refit = refitText(el as TextElement, { box, metrics: getFontMetrics(), vp })
  return refit?.offset ?? offset
}

/**
 * After an edit of text, or of the room it has: a box that shrinks its text is stored with the
 * ratio PowerPoint would give it, one that follows its text takes its new size (see refitText).
 * `rendered` is the slide as it is drawn now; returns it as it is drawn afterwards.
 */
export function refitBoxes(
  session: Session,
  slideIndex: number,
  refs: Iterable<string>,
  rendered: RenderSlide | null,
  opts: { groupId?: string; only?: 'shrink' } = {},
): RenderSlide | null {
  const slide = session.opened.deck.slides[slideIndex]
  if (!slide || !rendered) return rendered
  const metrics = getFontMetrics()
  const vp = makeViewport(session.opened.deck.size, session.fitWidthPx)
  let changed = false
  for (const { el, groupId } of [...new Set(refs)].flatMap((ref) =>
    textBoxesOf(slide, ref, opts.groupId),
  )) {
    if (opts.only && el.text?.autofit !== opts.only) continue
    const node = nodeOf(rendered.nodes, el.id)
    const refit = node && refitText(el, { box: node.box, metrics, vp })
    if (refit?.shrink) {
      const patch = { autofit: 'shrink' as const, shrink: refit.shrink }
      if (groupId) setGroupChildTextBodyProps(slide, groupId, el.id, patch)
      else setElementTextBodyProps(slide, el.id, patch)
      changed = true
    }
    if (refit?.offset) {
      if (groupId)
        editGroupChildTransform(slide, groupId, el.id, refit.offset, el.transform.rot / 60000)
      else {
        el.transform = { ...el.transform, offset: refit.offset }
        el.dirtyTransform = true
        updateConnectorsForMoved(slide, [el.id])
      }
      changed = true
    }
  }
  return changed ? rebuildSlide(session, slideIndex) : rendered
}
