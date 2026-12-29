/**
 * What the objects of a slide do in the show: links, Action Settings (a click or the pointer
 * passing over), the sounds they play and where they lead. Shared by the full-screen show and
 * Presenter View.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { RenderNode, RenderSlide, ShapeRenderNode } from '@genoffice/pptx-render'
import type {
  ActionFileLabels,
  ActionInfo,
  ActionTargetOp,
  LinkTargetOp,
  ObjectActions,
} from '../shared/ipc'
import { t } from './i18n/locale'
import {
  computePlayOrder,
  enterCustomShow,
  framePos,
  frameVisited,
  leaveCustomShow,
  type CustomShow,
  type ShowSeq,
  type ShowSeqState,
} from './slideshow-utils'

export type SlideActionMap = Map<string, ObjectActions>

interface SlideObjects {
  /** the link of a whole object, by its id */
  links: Map<string, LinkTargetOp>
  /** the link of a run of text: "sourceId:para:run" */
  runLinks: Map<string, LinkTargetOp>
  actions: SlideActionMap
}

const runs = (action: ActionInfo | undefined): action is ActionInfo =>
  !!action && (!!action.link || !!action.sound || !!action.highlight)

interface HitBox {
  x: number
  y: number
  w: number
  h: number
}

interface HitNode {
  sourceId: string
  box: HitBox
  type: string
  children?: HitNode[]
}

export interface ActionHit {
  sourceId: string
  action: ActionInfo
  /** the object's box in slide px, for the highlight */
  box: HitBox
}

type Shown = ReadonlyMap<string, { hidden: boolean }>

const outside = (b: HitBox, x: number, y: number): boolean =>
  x < b.x || y < b.y || x > b.x + b.w || y > b.y + b.h

/**
 * The topmost shown object at a point (slide px) with an action for the event.
 * Objects without one do not block those under them, as with links in the show.
 */
export function actionAt(
  nodes: readonly HitNode[],
  x: number,
  y: number,
  actions: SlideActionMap,
  event: 'click' | 'hover',
  states?: Shown,
): ActionHit | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i]!
    const { box } = n
    if (outside(box, x, y) || states?.get(n.sourceId)?.hidden) continue
    if (n.type === 'group' && n.children) {
      const inner = actionAt(n.children, x - box.x, y - box.y, actions, event, states)
      if (inner) {
        return { ...inner, box: { ...inner.box, x: inner.box.x + box.x, y: inner.box.y + box.y } }
      }
    }
    const action = actions.get(n.sourceId)?.[event]
    if (action)
      return { sourceId: n.sourceId, action, box: { x: box.x, y: box.y, w: box.w, h: box.h } }
  }
  return null
}

/**
 * Topmost linked element at a point (slide-model px). Scans nodes back-to-front (z-order),
 * descends into groups (children boxes are group-local); unlinked overlapping nodes don't block
 * links underneath (lenient, matches the show's forgiving click behavior).
 */
export function linkAt(
  nodes: readonly RenderNode[],
  x: number,
  y: number,
  { links, runLinks }: Pick<SlideObjects, 'links' | 'runLinks'>,
  states?: Shown,
): LinkTargetOp | null {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i]!
    const { box } = n
    if (outside(box, x, y) || states?.get(n.sourceId)?.hidden) continue
    if (n.type === 'group') {
      const inner = linkAt(n.children, x - box.x, y - box.y, { links, runLinks }, states)
      if (inner) return inner
    }
    // Run-level link on the glyph under the pointer beats the whole-element link (more specific)
    const text = (n as ShapeRenderNode).text
    if (text && runLinks.size) {
      let para = -1
      for (const ln of text.lines) {
        if (ln.paraStart !== false) para++
        const ly = box.y + text.insets.t + ln.top
        if (y < ly || y > ly + ln.height) continue
        for (const r of ln.runs) {
          if (r.srcRunIdx == null) continue
          const rx = box.x + text.insets.l + r.x
          if (x < rx || x > rx + r.widthPx) continue
          const target = runLinks.get(`${n.sourceId}:${para}:${r.srcRunIdx}`)
          if (target) return target
        }
      }
    }
    const target = links.get(n.sourceId)
    if (target) return target
  }
  return null
}

export interface ShowObjects {
  /** What a click at a point of the slide (0..1) sets off: its action first, else its link */
  clickAt: (
    index: number,
    slide: RenderSlide,
    at: { x: number; y: number },
    states?: Shown,
  ) => { hit: ActionHit | null; link: ActionTargetOp | null } | null
  hoverAt: (
    index: number,
    slide: RenderSlide,
    at: { x: number; y: number },
    states?: Shown,
  ) => ActionHit | null
}

/** Every slide's links and actions (original indexes), fetched once when the show starts. */
export function useShowObjects(slides: readonly RenderSlide[]): ShowObjects {
  const ref = useRef<SlideObjects[]>([])
  useEffect(() => {
    let cancelled = false
    const api = window.slidesApi
    void Promise.all(
      slides.map(async (_, i): Promise<SlideObjects> => {
        const [links, runLinks, list] = await Promise.all([
          api.getSlideLinks(i),
          api.getRunLinks(i),
          api.getSlideActions(i),
        ])
        const actions: SlideActionMap = new Map()
        for (const { sourceId, click, hover } of list) {
          const kept = { ...(runs(click) ? { click } : {}), ...(runs(hover) ? { hover } : {}) }
          if (kept.click || kept.hover) actions.set(sourceId, kept)
        }
        return {
          links: new Map(links.map(({ sourceId, target }) => [sourceId, target])),
          runLinks: new Map(
            runLinks.map((l) => [`${l.sourceId}:${l.paraIndex}:${l.runIndex}`, l.target]),
          ),
          actions,
        }
      }),
    ).then(
      (all) => {
        if (!cancelled) ref.current = all
      },
      () => {},
    )
    return () => {
      cancelled = true
    }
  }, [slides])
  return useMemo(
    () => ({
      clickAt: (index, slide, at, states) => {
        const objects = ref.current[index]
        if (!objects) return null
        const [x, y] = [at.x * slide.widthPx, at.y * slide.heightPx]
        // a link in the text is under the pointer more exactly than the object is
        const run = linkAt(slide.nodes, x, y, { ...objects, links: new Map() }, states)
        if (run) return { hit: null, link: run }
        const hit = actionAt(slide.nodes, x, y, objects.actions, 'click', states)
        if (hit) return { hit, link: hit.action.link }
        const link = linkAt(slide.nodes, x, y, objects, states)
        return link ? { hit: null, link } : null
      },
      hoverAt: (index, slide, at, states) => {
        const objects = ref.current[index]
        if (!objects?.actions.size) return null
        return actionAt(
          slide.nodes,
          at.x * slide.widthPx,
          at.y * slide.heightPx,
          objects.actions,
          'hover',
          states,
        )
      },
    }),
    [],
  )
}

let playing: HTMLAudioElement | null = null
// bumped when the show stops its sounds: a sound still being fetched then stays silent
let soundEpoch = 0

/** Plays the action's sound, cutting off the one before it as PowerPoint does. */
export function playActionSound(slideIndex: number, action: ActionInfo): void {
  const { sound } = action
  if (!sound) return
  const epoch = soundEpoch
  void window.slidesApi.getActionSoundUrl(slideIndex, sound.rId).then((url) => {
    if (!url || epoch !== soundEpoch) return
    playing?.pause()
    playing = new Audio(url)
    void playing.play().catch(() => {})
  })
}

export function stopActionSound(): void {
  soundEpoch++
  playing?.pause()
  playing = null
}

export type FileLinkOp = Extract<ActionTargetOp, { kind: 'file' | 'presentation' }>

export const isFileLink = (target: ActionTargetOp): target is FileLinkOp =>
  target.kind === 'file' || target.kind === 'presentation'

/** The words of the questions asked before a linked file opens */
const fileLinkLabels = (): ActionFileLabels => ({
  ask: t('ribbonActionOpenAsk'),
  warn: t('ribbonActionOpenWarn'),
  open: t('ribbonActionOpenBtn'),
  cancel: t('ribbonCancel'),
  missing: t('ribbonActionFileMissing'),
  blocked: t('ribbonActionFileBlocked'),
})

let asking = false

/**
 * Hyperlink to: Other File… / Other PowerPoint Presentation…: the main process asks,
 * then the file opens in the system's app for it. One question at a time: the pointer
 * resting on a mouse-over link must not stack them.
 */
export function openFileLink(link: FileLinkOp): void {
  if (asking) return
  asking = true
  void window.slidesApi.openActionFile(link.target, fileLinkLabels()).finally(() => {
    asking = false
  })
}

/** The file's name as the dialog shows it, from a file: URL or a relative path. */
export function fileLinkName(target: string): string {
  const last =
    target
      .replace(/[?#].*$/, '')
      .split(/[\\/]/)
      .filter(Boolean)
      .pop() ?? target
  try {
    return decodeURIComponent(last)
  } catch {
    return last
  }
}

export type LinkMove =
  | { type: 'goto'; pos: number }
  | { type: 'lastViewed' }
  | { type: 'end' }
  | { type: 'url'; url: string }

/**
 * Where a link leads in a show playing `order` (original indexes) at `pos`;
 * null when it leads nowhere (a hidden slide, past either end). Page moves only, like
 * PowerPoint: no animation stepping.
 */
export function linkMove(
  target: LinkTargetOp,
  order: readonly number[],
  pos: number,
): LinkMove | null {
  const at = (p: number): LinkMove | null =>
    p >= 0 && p < order.length ? { type: 'goto', pos: p } : null
  if (target.kind === 'url') return { type: 'url', url: target.url }
  if (target.kind === 'slide') return at(order.indexOf(target.slideIndex))
  switch (target.action) {
    case 'nextslide':
      return at(pos + 1)
    case 'previousslide':
      return at(pos - 1)
    case 'firstslide':
      return at(0)
    case 'lastslide':
      return at(order.length - 1)
    case 'lastslideviewed':
      return { type: 'lastViewed' }
    case 'endshow':
      return { type: 'end' }
  }
}

export type CustomShowLink = Extract<ActionTargetOp, { kind: 'customshow' }>

/**
 * The slides the show is playing, and the sequences left behind by links to
 * custom shows: a link enters the custom show at its first slide; its end (when
 * the link said Show and return) or Last Slide Viewed comes back to the link's slide.
 */
export function useShowSequence(
  slides: ReadonlyArray<{ hidden?: boolean }>,
  startAt: number,
  customOrder: readonly number[] | undefined,
  revealed: ReadonlySet<number>,
  customShows: readonly CustomShow[] | undefined,
) {
  const [state, setState] = useState<ShowSeqState>(() => ({
    seq: { startAt, ...(customOrder ? { customOrder } : {}) },
    frames: [],
  }))
  const orderOf = useCallback(
    (s: ShowSeq) => computePlayOrder(slides, s.startAt, s.customOrder, revealed),
    [slides, revealed],
  )
  const order = useMemo(() => orderOf(state.seq), [orderOf, state.seq])
  const top = state.frames[state.frames.length - 1]

  const enter = useCallback(
    (link: Omit<CustomShowLink, 'kind'>, pos: number, visited: readonly number[]) => {
      const show = customShows?.find((s) => s.id === String(link.id))
      const slide = order[pos]
      const next =
        slide == null
          ? null
          : enterCustomShow(state, slides, show?.slideIndices, {
              pos,
              slide,
              visited: visited.map((p) => order[p]).filter((i): i is number => i != null),
              back: !!link.return,
            })
      if (!next) return null
      setState(next)
      const nextOrder = orderOf(next.seq)
      return { order: nextOrder, pos: Math.max(0, nextOrder.indexOf(next.seq.startAt)) }
    },
    [customShows, slides, order, state, orderOf],
  )

  const leave = useCallback(() => {
    const left = leaveCustomShow(state)
    if (!left) return null
    setState(left.state)
    const backOrder = orderOf(left.state.seq)
    return {
      order: backOrder,
      pos: framePos(backOrder, left.frame),
      visited: frameVisited(backOrder, left.frame),
    }
  }, [state, orderOf])

  return {
    order,
    customOrder: state.seq.customOrder,
    /** a custom show an action or the menu led to is playing */
    linked: state.frames.length > 0,
    /** the slide the end of this custom show comes back to; null when the show ends there */
    returnSlide: top?.back ? top.slide : null,
    enter,
    leave,
  }
}
