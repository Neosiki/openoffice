/**
 * The Transitions and Animations tabs, the Animation Pane and what they show on the slide:
 * their state, and the actions of animation-actions.ts on it. App spreads `ctx` into its
 * ActionCtx and hands the rest to the ribbon, the pane and the canvas.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { RenderSlide } from '@genoffice/pptx-render'
import type { AnimationItem, SetTransitionOptionsOp, TransitionInfo } from '../shared/ipc'
import type { ActionCtx, AnimPainterState, CtxMenuState } from './action-context'
import * as actions from './animation-actions'
import { AnimPreviewOverlay } from './components/AnimatedSlide'
import type { AnimationPaneProps } from './components/AnimationPane'
import { TransitionPreviewOverlay, type TransitionPreview } from './components/MotionPreview'
import type { AnimationsRibbon } from './components/RibbonAnimationsTab'
import type { TransitionSoundChoice, TransitionsRibbon } from './components/RibbonTransitionsTab'
import { kindKey } from './components/SelectionPane'
import { useEscOverlay } from './esc-overlay'
import { t } from './i18n/locale'
import { canvasMotionPathOf, type PathDrawKind, type PathPointMenuRow } from './motion-path-edit'

const AUTO_PREVIEW_KEY = 'ai-slides-anim-auto-preview'

const NO_TRANSITION: TransitionInfo = {
  kind: 'none',
  variant: null,
  durationMs: null,
  advanceOnClick: true,
  advanceMs: null,
}

interface HoverAnim {
  nonce: number
  items: AnimationItem[]
  applied?: boolean
}

interface MotionInput {
  /** App's latest context, for what an action needs beyond this */
  ctxRef: { current: ActionCtx }
  hasDoc: boolean
  path: string | null | undefined
  current: number
  slides: RenderSlide[]
  slide: RenderSlide | null | undefined
  images: Map<string, HTMLImageElement>
  selectedIds: string[]
  setSelectedIds: ActionCtx['setSelectedIds']
  /** Text on the slide is being edited: nothing is drawn over it */
  editing: boolean
  /** Changes on what alters the slide without a new RenderSlide (undo of notes, comments, timings) */
  refreshNonce: number
  animPainter: AnimPainterState | null
  paneOpen: boolean
  onTogglePane: () => void
  setCtxMenu: (menu: CtxMenuState) => void
}

export interface Motion {
  ctx: Pick<
    ActionCtx,
    'animations' | 'setAnimations' | 'selAnims' | 'setSelAnims' | 'setHoverAnim' | 'autoPreview'
  >
  transitions: TransitionsRibbon
  animations: AnimationsRibbon
  pane: Omit<AnimationPaneProps, 'slideIndex' | 'onCollapse'>
  /** The motion path in hand, and one being drawn, on the canvas */
  canvas: {
    motionPath: { sourceId: string; path: string; editing: boolean } | null
    onMotionPath: (path: string) => void
    onMotionPathMenu: (rows: PathPointMenuRow[], x: number, y: number) => void
    pathDraw: PathDraw | null
    onPathDraw: (paths: Record<string, string> | null) => void
  }
  /** The preview playing over the slide */
  overlay: ReactNode
  onRibbonTab: (tab: string) => void
}

/** The path being drawn on the slide: for the selected objects or, with `rows`, the effects picked in the pane. */
export interface PathDraw {
  sourceIds: string[]
  rows: number[] | null
  kind: PathDrawKind
}

export function useMotion(input: MotionInput): Motion {
  const { ctxRef, hasDoc, path, current, slides, slide, images, selectedIds, editing } = input
  const { refreshNonce, paneOpen, animPainter, setSelectedIds, setCtxMenu } = input
  const [ribbonTab, setRibbonTab] = useState('')

  // ── Transitions tab ──────────────────────────────────────────────────────
  const [info, setInfo] = useState<TransitionInfo>(NO_TRANSITION)
  const refreshTransition = useCallback(async (): Promise<TransitionInfo | null> => {
    const at = ctxRef.current.current
    const now = await window.slidesApi.getTransitionInfo(at)
    if (!now || at !== ctxRef.current.current) return null
    setInfo(now)
    return now
  }, [ctxRef])
  useEffect(() => {
    if (hasDoc) void refreshTransition()
  }, [hasDoc, current, path, slide, refreshNonce, refreshTransition])

  const [transPreview, setTransPreview] = useState<TransitionPreview | null>(null)
  const previewRun = useRef(0)
  const previewTransition = useCallback(async () => {
    const run = ++previewRun.current
    const { slides: all, current: at } = ctxRef.current
    const to = all[at]
    // what the file has now: a kind or a choice just applied is already there
    const now = await window.slidesApi.getTransitionInfo(at)
    if (!to || !now || now.kind === 'none') return
    const from = all[at - 1] ?? null
    const keys = (i: number) =>
      from && now.kind === 'morph' ? window.slidesApi.getShapeKeys(i) : []
    const [fromKeys, toKeys] = await Promise.all([keys(at - 1), keys(at)])
    if (run !== previewRun.current || at !== ctxRef.current.current) return
    setTransPreview({ nonce: run, transition: now, from, to, fromKeys, toKeys })
  }, [ctxRef])
  /** Whether the tab's change was made; what it shows is read back from the file */
  const changed = useCallback(
    async (done: Promise<boolean>): Promise<boolean> => {
      if (!(await done)) return false
      ctxRef.current.setDirty(true)
      await refreshTransition()
      return true
    },
    [ctxRef, refreshTransition],
  )
  const transitions = useMemo(
    (): TransitionsRibbon => ({
      info,
      onPick: (kind) => {
        void actions.applyTransition(ctxRef.current, kind).then(async (ok) => {
          await refreshTransition()
          if (ok) void previewTransition()
        })
      },
      onOptions: (patch: Omit<SetTransitionOptionsOp, 'slideIndex'>) => {
        const slideIndex = ctxRef.current.current
        void changed(window.slidesApi.setTransitionOptions({ slideIndex, ...patch })).then((ok) => {
          if (ok && (patch.variant != null || patch.durationMs != null)) void previewTransition()
        })
      },
      onSound: (choice: TransitionSoundChoice) => {
        const slideIndex = ctxRef.current.current
        void (async () => {
          if (typeof choice === 'object')
            return changed(window.slidesApi.setTransitionSound({ slideIndex, ...choice }))
          const sound =
            choice === 'other'
              ? await window.slidesApi.pickSoundFile(t('ribbonTransSoundOther').replace(/…$/, ''))
              : choice
          return (
            sound != null && changed(window.slidesApi.setTransitionSound({ slideIndex, sound }))
          )
        })()
      },
      onApplyAll: () => {
        void window.slidesApi.applyTransitionToAll(ctxRef.current.current).then((ok) => {
          if (!ok) return
          ctxRef.current.setDirty(true)
          ctxRef.current.setStatus(t('appStatusTransitionAll'))
        })
      },
      onPreview: () => void previewTransition(),
    }),
    [ctxRef, info, changed, previewTransition, refreshTransition],
  )

  // ── Animations tab and pane ──────────────────────────────────────────────
  const [animations, setAnimations] = useState<AnimationItem[]>([])
  /** Rows picked in the pane; with none the effects of the objects picked on the slide are in hand */
  const [selAnims, setSelAnims] = useState<number[]>([])
  const [animPreview, setAnimPreview] = useState(0)
  /** The hovered effect, or the one just applied (AutoPreview), played on its objects */
  const [hoverAnim, setHoverAnim] = useState<HoverAnim | null>(null)
  const [autoPreview, setAutoPreview] = useState(
    () => localStorage.getItem(AUTO_PREVIEW_KEY) !== '0',
  )
  useEffect(() => {
    if (!hasDoc) {
      setAnimations([])
      return
    }
    let cancelled = false
    void window.slidesApi.getAnimations(current).then((items) => {
      if (!cancelled) setAnimations(items)
    })
    return () => {
      cancelled = true
    }
  }, [hasDoc, current, path, slide, refreshNonce])
  useEffect(() => {
    setSelAnims([])
    setAnimPreview(0)
    setHoverAnim(null)
    setTransPreview(null)
    previewRun.current++
  }, [current, path])
  // picking on the slide lets go of the pane's rows: what is picked there is in hand from then on
  const selection = selectedIds.join('\n')
  const paneLetGo = useRef(false)
  useEffect(() => {
    if (!paneLetGo.current) setSelAnims([])
    paneLetGo.current = false
  }, [selection])

  const at = useMemo(
    () => ({ slides, current, selectedIds, animations, selAnims }),
    [slides, current, selectedIds, animations, selAnims],
  )
  const rows = useMemo(() => actions.activeAnimRows(at), [at])
  const inHand = useMemo(() => rows.map((i) => animations[i]!), [rows, animations])
  const targets = useMemo(() => actions.animTargetIds(at), [at])
  const text = useMemo(() => actions.animSelectionText(at, targets), [at, targets])
  const nodes = slides[current]?.nodes
  const media = useMemo(() => {
    const only = targets.length === 1 ? nodes?.find((n) => n.sourceId === targets[0]) : undefined
    return only?.type === 'picture' && !!only.media
  }, [targets, nodes])

  // ── A motion path on the canvas ──────────────────────────────────────────
  /** Effect Options > Edit Points is on for the path effect of this row */
  const [pathEdit, setPathEdit] = useState<number | null>(null)
  const [pathDraw, setPathDraw] = useState<PathDraw | null>(null)
  const pathRow = rows.find((i) => animations[i]!.effect === 'motionPath') ?? -1
  const motionPath = useMemo(
    () =>
      canvasMotionPathOf(
        animations[pathRow],
        pathRow,
        (ribbonTab === 'animations' || paneOpen) && !editing && !pathDraw,
        pathEdit,
      ),
    [animations, pathRow, ribbonTab, paneOpen, editing, pathDraw, pathEdit],
  )
  const pathEditing = !!motionPath?.editing
  useEffect(() => {
    if (!pathEditing) setPathEdit(null)
  }, [pathEditing])
  useEscOverlay(pathEditing, () => setPathEdit(null))
  // a drawing belongs to the objects or the effects it was started for, on the slide it is on
  const drawnFor = `${targets.join('\n')}|${actions.selectedAnimRows(at).join()}`
  const drawStarted = useRef(drawnFor)
  useEffect(() => {
    if (editing || drawnFor !== drawStarted.current) setPathDraw(null)
  }, [editing, drawnFor])
  useEffect(() => setPathDraw(null), [current, path])
  useEscOverlay(!!pathDraw, () => setPathDraw(null))

  const listObjects = useCallback(async () => {
    const { slides: all, current: page } = ctxRef.current
    const keys = await window.slidesApi.getShapeKeys(page)
    const shown = new Map((all[page]?.nodes ?? []).map((n) => [n.sourceId, n]))
    // a hidden object has nothing to click in the show
    return keys.flatMap((k) => {
      const node = shown.get(k.sourceId)
      return node && !k.hidden && !node.decoration
        ? [{ sourceId: k.sourceId, name: k.name || t(kindKey(node)) }]
        : []
    })
  }, [ctxRef])

  const animationsTab: AnimationsRibbon = {
    canPick: targets.length > 0,
    text,
    media,
    items: inHand,
    current: actions.galleryEffectOf(animations, rows),
    mixed: actions.mixedAnimTiming(animations, rows),
    onApply: (effect) => actions.applyAnimation(ctxRef.current, effect),
    onAdd: (effect, motion) => actions.addAnimation(ctxRef.current, effect, motion),
    onApplyPath: (motion) => actions.applyMotionPath(ctxRef.current, motion),
    onHover: (effect, motion) => void actions.hoverPreviewAnimation(ctxRef.current, effect, motion),
    onHoverEnd: () => actions.endHoverPreview(ctxRef.current),
    onTiming: (patch) => actions.patchAnimTiming(ctxRef.current, patch),
    sequence: actions.shownAnimSequence(animations, rows),
    canSequence: actions.canSequence(at, animations, rows),
    onSequence: (mode) => actions.setAnimSequence(ctxRef.current, mode),
    onMotionPath: (motion) => actions.setAnimMotionPath(ctxRef.current, motion),
    onReversePath: () => actions.reverseAnimMotionPath(ctxRef.current),
    onPathLocked: (locked) => actions.setAnimPathLocked(ctxRef.current, locked),
    pathEditing,
    onEditPath: () => setPathEdit((row) => (row === pathRow || pathRow < 0 ? null : pathRow)),
    drawing: pathDraw?.kind ?? null,
    onDrawPath: (kind) => {
      const draw = actions.pathDrawTargets(ctxRef.current)
      drawStarted.current = drawnFor
      if (draw) setPathDraw({ ...draw, kind })
    },
    listObjects,
    onTrigger: (id) => actions.setAnimTrigger(ctxRef.current, id),
    canMove: {
      earlier: actions.canMoveAnimations(at, rows, -1),
      later: actions.canMoveAnimations(at, rows, 1),
    },
    onMove: (dir) => actions.moveAnimations(ctxRef.current, rows, dir),
    paneOpen,
    onTogglePane: input.onTogglePane,
    painter: animPainter?.mode ?? null,
    onPainterClick: () => actions.armAnimPainter(ctxRef.current, 'once'),
    onPainterDoubleClick: () => actions.armAnimPainter(ctxRef.current, 'continuous'),
    count: animations.length,
    onPreview: () => setAnimPreview((n) => n + 1),
    autoPreview,
    onToggleAutoPreview: () =>
      setAutoPreview((on) => {
        localStorage.setItem(AUTO_PREVIEW_KEY, on ? '0' : '1')
        return !on
      }),
  }

  return {
    ctx: { animations, setAnimations, selAnims, setSelAnims, setHoverAnim, autoPreview },
    transitions,
    animations: animationsTab,
    pane: {
      items: animations,
      selected: rows,
      picked: actions.selectedAnimRows(at),
      onSelect: (next) => {
        // the rows are the selection from now on, not the shapes on the slide
        if (next.length && selectedIds.length) {
          paneLetGo.current = true
          setSelectedIds([])
        }
        setSelAnims(next)
      },
      onMove: (line, dir, lineOf) => actions.moveAnimations(ctxRef.current, line, dir, lineOf),
      onDelete: (line, lineOf) => actions.deleteAnimations(ctxRef.current, line, lineOf),
      onPreview: () => setAnimPreview((n) => n + 1),
    },
    canvas: {
      motionPath,
      onMotionPath: (motion) => actions.setAnimMotionPath(ctxRef.current, motion, false),
      onMotionPathMenu: (menu, x, y) =>
        setCtxMenu({ kind: 'pathPoint', x, y, rows: menu, exit: () => setPathEdit(null) }),
      pathDraw,
      onPathDraw: (paths) => {
        setPathDraw(null)
        if (paths) actions.applyDrawnMotionPath(ctxRef.current, paths)
      },
    },
    overlay: !slide ? null : transPreview ? (
      <TransitionPreviewOverlay
        key={transPreview.nonce}
        preview={transPreview}
        images={images}
        onDone={() => setTransPreview(null)}
      />
    ) : animPreview > 0 ? (
      <AnimPreviewOverlay
        key={animPreview}
        slide={slide}
        images={images}
        items={animations}
        onDone={() => setAnimPreview(0)}
      />
    ) : hoverAnim ? (
      <AnimPreviewOverlay
        key={`hover-${hoverAnim.nonce}`}
        slide={slide}
        images={images}
        items={hoverAnim.items}
        passive={hoverAnim.applied}
        onDone={() => setHoverAnim(null)}
      />
    ) : null,
    onRibbonTab: setRibbonTab,
  }
}
