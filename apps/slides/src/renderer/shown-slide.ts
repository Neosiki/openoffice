/** A slide as the show draws it: without what is not on screen until it plays (a narration, a hidden sound). */
import { useMemo } from 'react'
import type { RenderNode, RenderSlide } from '@genoffice/pptx-render'
import type { ShowTiming } from '../shared/ipc'
import type { PageTurn } from './show-turn'

export interface ShownSlide<S extends RenderSlide | undefined> {
  /** what the canvas draws */
  drawn: S
  /** what the media layer plays: a narration not among it where the show plays none */
  played: S
  hiddenIds: ReadonlySet<string>
}

const bare = new WeakMap<RenderNode, RenderNode>()
/**
 * A picture without what the editor marks it with: the badge on a video's poster, the frame round
 * one withheld from the AI. In the show it is the picture alone.
 */
function unmarked(node: RenderNode): RenderNode {
  const marked = node.type === 'picture' && (node.media === 'video' || !!node.redact)
  if (node.type !== 'group' && !marked) return node
  let out = bare.get(node)
  if (!out) {
    if (node.type === 'picture') {
      out = { ...node, media: node.media === 'video' ? undefined : node.media, redact: undefined }
    } else if (node.type !== 'group') out = node
    else {
      const children = node.children.map(unmarked)
      out = children.some((c, i) => c !== node.children[i]) ? { ...node, children } : node
    }
    bare.set(node, out)
  }
  return out
}

function drawnOf<S extends RenderSlide | undefined>(slide: S, ids: ReadonlySet<string>): S {
  if (!slide) return slide
  const nodes = slide.nodes.filter((n) => !ids.has(n.sourceId)).map(unmarked)
  const same = nodes.length === slide.nodes.length && nodes.every((n, i) => n === slide.nodes[i])
  return same ? slide : ({ ...slide, nodes } as S)
}

const without = <S extends RenderSlide | undefined>(slide: S, ids: ReadonlySet<string>): S =>
  slide && ids.size
    ? ({ ...slide, nodes: slide.nodes.filter((n) => !ids.has(n.sourceId)) } as S)
    : slide

export function shownSlide<S extends RenderSlide | undefined>(
  slide: S,
  timing: ShowTiming | undefined,
  showNarration: boolean,
): ShownSlide<S> {
  const hiddenIds = new Set([...(timing?.hiddenMediaIds ?? []), ...(timing?.narrationIds ?? [])])
  return {
    drawn: drawnOf(slide, hiddenIds),
    played: showNarration ? slide : without(slide, new Set(timing?.narrationIds)),
    hiddenIds,
  }
}

export const useShownSlide = <S extends RenderSlide | undefined>(
  slide: S,
  timing: ShowTiming | undefined,
  showNarration: boolean,
): ShownSlide<S> =>
  useMemo(() => shownSlide(slide, timing, showNarration), [slide, timing, showNarration])

/** The two pages a Morph goes between, as the show draws them; null for any other turn. */
export function useMorphPages(
  turn: Pick<PageTurn, 'from' | 'to' | 'play'>,
  slides: readonly RenderSlide[] | null,
  timings: readonly ShowTiming[] | null,
): { from: RenderSlide; to: RenderSlide } | null {
  const { from, to } = turn
  const morph = turn.play?.kind === 'morph'
  return useMemo(() => {
    const [a, b] = [from == null ? undefined : slides?.[from], slides?.[to]]
    if (!morph || !a || !b) return null
    return {
      from: shownSlide(a, timings?.[from!], true).drawn,
      to: shownSlide(b, timings?.[to], true).drawn,
    }
  }, [morph, from, to, slides, timings])
}
