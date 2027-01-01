/**
 * Rendering layer for animation playback — shared by the show view and the edit-area "Preview".
 *
 * - useAnimPlayer: holds the playback cursor (steps played + current step's rAF progress) and
 *   outputs each node's NodeAnimState; advance() moves one step (the one playing jumps to
 *   its end).
 * - AnimatedSlideStage: static whole-page rendering same as SlideThumb, but each node is wrapped
 *   in a Konva Group driven by NodeAnimState (opacity/scale/rotation/offset/wipe clip,
 *   transformed around the node center).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Stage, Group } from 'react-konva'
import type Konva from 'konva'
import type { Context } from 'konva/lib/Context'
import type {
  GroupRenderNode,
  RenderNode,
  RenderSlide,
  ShapeRenderNode,
  TextLine,
} from '@genoffice/pptx-render'
import type { AnimationItem } from '../../shared/ipc'
import {
  advanceSteps,
  retreatSteps,
  buildSteps,
  buildTriggerSteps,
  computeMediaCommands,
  hasLiveRepeat,
  computeNodeStates,
  fireTrigger,
  stepDone,
  stepEnded,
  triggerCursorsOf,
  triggerStepsEnded,
  triggerSoundsAt,
  triggerSyncOf,
  parsePartStateKey,
  animGroupProps,
  buildUnitOf,
  pieceAnimState,
  resolveAnimState,
  unbuiltAnimState,
  withTriggerStates,
  type AnimStep,
  type MediaCommand,
  type NodeAnimState,
  type StatePart,
  type TriggerCursor,
  type TriggerSync,
} from '../animation-play'
import { useI18n } from '../i18n/locale'
import { drawAnimMask, lettersOnly, restyleText, tintNode, withoutText } from '../anim-draw'
import {
  MAX_ANIM_PIECES,
  animPieces,
  animTextOf,
  buildSlots,
  canCutText,
  lineParagraphs,
  pieceNode,
  reflowText,
  restylePieces,
} from '../anim-text'
import { measureRun } from './MorphStage'
import { SlideBackground } from '../SlideBackground'
import { hasMemberWhere, memberOnSlide } from '../group-members'
import { StaticNode } from '../NodeBody'
import { SlideLayer } from '../shown-scale'
import { STAGE_BACKDROP, STAGE_CONTENT } from '../transition-options'

export interface LoadOptions {
  /** The view passes clicks on objects to fire(); elsewhere triggered effects stay unplayed and shown */
  clickable?: boolean
  /** Effects that begin by themselves wait for begin() */
  held?: boolean
  /** A number of the caller's for this visit to the page, handed back as AnimPlayer.visit */
  visit?: number
}

export interface AnimPlayer {
  /** animStateKey (sourceId or sourceId+paragraph index) → current visual state (targets without animation aren't in the Map) */
  states: Map<string, NodeAnimState>
  /** Media commands (play/pause/stop) reached so far on this page, in fire order; the media layer applies the tail it has not seen */
  mediaCmds: MediaCommand[]
  /** How many of mediaCmds the last load/seek treated as already fired (landing on a played state must not replay them) */
  mediaBase: number
  /** The sounds (relationship ids) the effects of trigger sequences have started on this page, in order */
  triggerSounds: string[]
  /** Whether the current step is playing */
  playing: boolean
  /** Whether there are steps left to play */
  pending: boolean
  /** Number of steps played (broadcast by the presenter to the audience window) */
  played: number
  /** How long each step still waiting on this page plays (ms) */
  stepsMs: readonly number[]
  /** Generation number of load/seek/retreat: what plays the media re-bases on it */
  epoch: number
  /** The visit the loaded page belongs to (LoadOptions.visit) */
  visit: number
  /**
   * A press on: the step playing jumps to its end and the next one starts. Returns false when
   * it had nothing to do here and the show moves on.
   */
  advance: () => boolean
  /** A press back: the step playing or the last one played is undone. Returns false when there is none */
  retreat: () => boolean
  /** The transition into the page is over: effects that begin by themselves do (LoadOptions.held) */
  begin: () => void
  /** Ids of the objects whose click plays effects on this page */
  triggerIds: ReadonlySet<string>
  /** A click on a trigger object plays its sequence's next step. Returns false when the object triggers nothing */
  fire: (triggerId: string) => boolean
  /** Where each fired trigger sequence stands (broadcast by the presenter to the audience window) */
  triggerSync: TriggerSync
  /** Mirror the presenter's trigger sequences (audience window) */
  seekTriggers: (items: AnimationItem[], sync: TriggerSync) => void
  /** Load a page's animations; 'fresh' = initial state (auto steps auto-play), 'all' = everything-played state. */
  load: (items: AnimationItem[], mode: 'fresh' | 'all', options?: LoadOptions) => void
  /**
   * Jump to an absolute cursor (audience window mirroring the presenter); playing=true plays the
   * current step pointed by played from its start. media: 'keep' = same page, commands reached
   * since the last seek still fire; 'fresh' = new page entered forward, everything fires as reached;
   * 'all' = landed on a played state, nothing fires.
   */
  seek: (
    items: AnimationItem[],
    played: number,
    playing: boolean,
    media?: 'keep' | 'fresh' | 'all',
  ) => void
}

export function useAnimPlayer(): AnimPlayer {
  const [state, setState] = useState<{
    steps: AnimStep[]
    played: number
    startedAt: number | null
    epoch: number
    mediaBase: number
    /** when each step done began; none for one landed on already played */
    starts: Array<number | undefined>
    visit: number
    /** the first step begins by itself, once the page has been come into */
    held?: boolean
  }>({ steps: [], played: 0, startedAt: null, epoch: 0, mediaBase: 0, starts: [], visit: 0 })
  const [elapsed, setElapsed] = useState(0)
  const stateRef = useRef(state)
  stateRef.current = state
  const [triggers, setTriggers] = useState<{
    steps: Map<string, AnimStep[]>
    cursors: Record<string, TriggerCursor>
  }>({ steps: new Map(), cursors: {} })
  const [triggerNow, setTriggerNow] = useState(0)
  const triggersRef = useRef(triggers)
  triggersRef.current = triggers

  useEffect(() => {
    const running = Object.entries(triggers.cursors).filter(([, c]) => c.startedAt != null)
    if (running.length === 0) return
    let raf = 0
    const tick = () => {
      const now = performance.now()
      const done = running.filter(
        ([id, c]) => now - c.startedAt! >= (triggers.steps.get(id)?.[c.played]?.totalMs ?? 0),
      )
      if (done.length) {
        setTriggers((s) => ({ ...s, cursors: triggerStepsEnded(s.cursors, done) }))
      } else {
        setTriggerNow(now)
        raf = requestAnimationFrame(tick)
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [triggers])

  const [triggerSounds, setTriggerSounds] = useState<string[]>([])
  const firedSounds = useRef(new Set<string>())
  const soundedCursors = useRef(triggers.cursors)
  useEffect(() => {
    const before = soundedCursors.current
    soundedCursors.current = triggers.cursors
    const fresh = triggerSoundsAt(triggers.steps, triggers.cursors, triggerNow, before).filter(
      (s) => !firedSounds.current.has(s.key),
    )
    if (!fresh.length) return
    for (const s of fresh) firedSounds.current.add(s.key)
    setTriggerSounds((list) => [...list, ...fresh.map((s) => s.sound)])
  }, [triggers, triggerNow])

  const fire = useCallback((triggerId: string): boolean => {
    const s = triggersRef.current
    const steps = s.steps.get(triggerId)
    if (!steps?.length) return false
    const now = performance.now()
    setTriggerNow(now)
    setTriggers({
      ...s,
      cursors: { ...s.cursors, [triggerId]: fireTrigger(steps, s.cursors[triggerId], now) },
    })
    return true
  }, [])

  // rAF drives the current step's progress; when finished, stops at step end automatically (awaiting the next trigger)
  useEffect(() => {
    if (state.startedAt == null) return
    let raf = 0
    const tick = () => {
      const t = performance.now() - state.startedAt!
      const total = state.steps[state.played]?.totalMs ?? 0
      if (t >= total) {
        setState((s) => stepEnded(s, state))
      } else {
        setElapsed(t)
        raf = requestAnimationFrame(tick)
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [state])

  const seekTriggers = useCallback((items: AnimationItem[], sync: TriggerSync) => {
    const now = performance.now()
    setTriggerNow(now)
    setTriggers((s) => {
      const cursors = triggerCursorsOf(sync, now)
      // a step still running where the presenter's is goes on: it is not started (and sounded) again
      for (const [id, c] of Object.entries(cursors)) {
        const had = s.cursors[id]
        if (c.startedAt != null && had?.startedAt != null && had.played === c.played) {
          cursors[id] = had
        }
      }
      return { steps: buildTriggerSteps(items), cursors }
    })
  }, [])

  const load = useCallback(
    (
      items: AnimationItem[],
      mode: 'fresh' | 'all',
      { clickable, held, visit = 0 }: LoadOptions = {},
    ) => {
      const steps = buildSteps(items)
      const auto = !!steps[0]?.auto
      setElapsed(0)
      setTriggers({ steps: clickable ? buildTriggerSteps(items) : new Map(), cursors: {} })
      firedSounds.current.clear()
      setTriggerSounds([])
      setState((s) =>
        mode === 'all'
          ? {
              steps,
              played: steps.length,
              startedAt: null,
              epoch: s.epoch + 1,
              mediaBase: computeMediaCommands(steps, steps.length, null).length,
              starts: [],
              visit,
            }
          : {
              steps,
              played: 0,
              startedAt: auto && !held ? performance.now() : null,
              epoch: s.epoch + 1,
              mediaBase: 0,
              starts: [],
              visit,
              held: auto && held,
            },
      )
    },
    [],
  )

  const begin = useCallback(() => {
    setState((s) => (s.held ? { ...s, held: false, startedAt: performance.now() } : s))
  }, [])

  const seek = useCallback(
    (
      items: AnimationItem[],
      played: number,
      playing: boolean,
      media: 'keep' | 'fresh' | 'all' = 'all',
    ) => {
      const steps = buildSteps(items)
      setElapsed(0)
      setState((s) => {
        const p = Math.max(0, Math.min(played, steps.length))
        // the same page a step further on: what was playing has been going since it began
        const starts = media === 'keep' ? stepDone(s).starts.slice(0, p) : []
        const fired = computeMediaCommands(steps, p, null).length
        return {
          starts,
          steps,
          played: p,
          startedAt: playing && p < steps.length ? performance.now() : null,
          epoch: s.epoch + 1,
          visit: s.visit,
          // a step taken back plays its media again when it is played again
          mediaBase:
            media === 'keep' ? Math.min(s.mediaBase, fired) : media === 'fresh' ? 0 : fired,
        }
      })
    },
    [],
  )

  const advance = useCallback((): boolean => {
    const s = stateRef.current
    const to = advanceSteps(s, s.steps, performance.now())
    if (!to) return false
    setElapsed(0)
    // a second press in the same frame goes on from here
    stateRef.current = to
    setState(to)
    return true
  }, [])

  const retreat = useCallback((): boolean => {
    const s = stateRef.current
    const back = retreatSteps(s)
    if (!back) return false
    // what the step had played is played again when the step is
    const fired = computeMediaCommands(back.steps, back.played, null).length
    const to = {
      ...back,
      held: false,
      epoch: s.epoch + 1,
      mediaBase: Math.min(s.mediaBase, fired),
    }
    setElapsed(0)
    stateRef.current = to
    setState(to)
    return true
  }, [])

  // an effect that repeats past its step keeps the page moving with no step running
  const [now, setNow] = useState(0)
  const live = useMemo(
    () => hasLiveRepeat(state.steps, state.played, state.startedAt != null, state.starts),
    [state],
  )
  useEffect(() => {
    if (!live) return
    let raf = 0
    const tick = () => {
      setNow(performance.now())
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [live])

  const states = useMemo(() => {
    return withTriggerStates(
      computeNodeStates(
        state.steps,
        state.played,
        state.startedAt != null ? elapsed : null,
        live ? { now: Math.max(now, performance.now()), starts: state.starts } : undefined,
      ),
      triggers.steps,
      triggers.cursors,
      triggerNow,
    )
  }, [state, elapsed, triggers, triggerNow, live, now])
  const stepsMs = useMemo(
    () => state.steps.slice(state.played + (state.startedAt != null ? 1 : 0)).map((s) => s.totalMs),
    [state],
  )
  const triggerIds = useMemo(() => new Set(triggers.steps.keys()), [triggers.steps])
  const triggerSync = useMemo(() => triggerSyncOf(triggers.cursors), [triggers.cursors])

  const mediaCmds = useMemo(
    () => computeMediaCommands(state.steps, state.played, state.startedAt != null ? elapsed : null),
    [state, elapsed],
  )

  return {
    states,
    mediaCmds,
    mediaBase: state.mediaBase,
    triggerSounds,
    playing: state.startedAt != null,
    pending: state.played < state.steps.length,
    played: state.played,
    stepsMs,
    epoch: state.epoch,
    visit: state.visit,
    advance,
    retreat,
    begin,
    triggerIds,
    fire,
    triggerSync,
    seekTriggers,
    load,
    seek,
  }
}

/** Whole-page rendering (with animation state); with an empty states Map it's equivalent to SlideThumb. */
export function AnimatedSlideStage({
  slide,
  images,
  width,
  states,
  stageRef,
}: {
  slide: RenderSlide
  images: Map<string, HTMLImageElement>
  width: number
  states: Map<string, NodeAnimState>
  /** Offscreen capture (video export) grabs the stage through this */
  stageRef?: (stage: Konva.Stage | null) => void
}) {
  const scale = width / slide.widthPx
  const h = slide.heightPx * scale
  // The states of the parts of a shape grouped by sourceId (key format: see animStateKey)
  const partStates = new Map<string, PartState[]>()
  for (const [key, st] of states) {
    const pk = parsePartStateKey(key)
    if (!pk) continue
    const arr = partStates.get(pk.sourceId) ?? []
    arr.push({ part: pk.part, st })
    partStates.set(pk.sourceId, arr)
  }
  // the master's and layout's shapes below the slide's own; one drawn among them stays in its place
  const firstOwn = slide.nodes.findIndex((n) => !n.decoration)
  const contentFrom = firstOwn < 0 ? slide.nodes.length : firstOwn
  const animated = (n: RenderNode): boolean => states.has(n.sourceId) || partStates.has(n.sourceId)
  const animNode = (n: RenderNode): React.ReactElement =>
    // a group with an effect on a member is drawn member by member, each as it stands on the slide;
    // so is a diagram with an effect on one of its shapes
    states.size > 0 && !n.decoration && n.type === 'group' && hasMemberWhere(n, animated) ? (
      <AnimGroup
        key={n.id}
        node={n}
        canvasW={slide.widthPx}
        canvasH={slide.heightPx}
        st={states.get(n.sourceId)}
        member={animNode}
      />
    ) : (
      <AnimNode
        key={n.id}
        node={n}
        images={images}
        canvasW={slide.widthPx}
        canvasH={slide.heightPx}
        st={n.decoration ? undefined : states.get(n.sourceId)}
        partSts={n.decoration ? undefined : partStates.get(n.sourceId)}
      />
    )
  return (
    <Stage
      width={width}
      height={h}
      listening={false}
      style={{ pointerEvents: 'none' }}
      ref={stageRef}
    >
      <SlideLayer scale={scale}>
        {/* what a Dynamic Content transition holds still: the background and the master's and layout's own shapes */}
        <Group name={STAGE_BACKDROP} listening={false}>
          <SlideBackground slide={slide} images={images} />
          {slide.nodes.slice(0, contentFrom).map(animNode)}
        </Group>
        <Group name={STAGE_CONTENT} listening={false}>
          {slide.nodes.slice(contentFrom).map(animNode)}
        </Group>
      </SlideLayer>
    </Stage>
  )
}

/** An effect on a paragraph changes the text: the shape's own fill and line are not its target. */
function textOnly(st: NodeAnimState): NodeAnimState {
  if (!st.colors?.fill && !st.colors?.stroke) return st
  return { ...st, colors: st.colors.text ? { text: st.colors.text } : undefined }
}

/** A node with the colours and the font style its effects give it. */
function styledFor(plain: RenderNode, st: NodeAnimState, para?: number): RenderNode {
  const tinted = st.colors ? tintNode(plain, st.colors) : plain
  return st.text ? restyleText(tinted, st.text, para) : tinted
}

type PartState = { part: StatePart; st: NodeAnimState }
type ParaState = { para: number; st: NodeAnimState }

/**
 * The node with its text set again in the font styles its effects give it, lines broken
 * anew; null when no style is in force or the text has no layout made for one of them.
 */
function reflowed(plain: RenderNode, st: NodeAnimState | undefined, paras: ParaState[]) {
  const text = animTextOf(plain)
  if (!text || (!st?.text && !paras.some((p) => p.st.text))) return null
  const flowed = reflowText(text, (para) => {
    const own = paras.find((p) => p.para === para)?.st
    const from = own?.text ? own : st?.text ? st : undefined
    return from && { style: from.text!, variants: from.textVariants }
  })
  return flowed && ({ ...plain, text: flowed } as RenderNode)
}

/** How much wider a run is in a font style than in its own, at the same size */
function widened(run: Parameters<typeof measureRun>[0], style: NonNullable<NodeAnimState['text']>) {
  const own = measureRun(run, run.text)
  const styled = measureRun(
    {
      ...run,
      bold: style.bold ?? run.bold,
      italic: style.italic ?? run.italic,
      fontFamily: style.font ?? run.fontFamily,
    },
    run.text,
  )
  return own > 0 && styled > 0 ? styled / own : 1
}

/** A state applied to what it wraps: its transform about the middle of `box`, and its reveal cut to the box. */
function AnimLayer({
  st,
  box: b,
  margin: m,
  children,
}: {
  st: NodeAnimState
  box: { x: number; y: number; w: number; h: number }
  margin: number
  children: React.ReactNode
}) {
  const masks = st.masks
  const clipFunc = masks?.length
    ? (ctx: Context): [CanvasFillRule] => [drawAnimMask(ctx, masks, b, m)]
    : undefined
  return (
    <Group {...animGroupProps(st, b.x + b.w / 2, b.y + b.h / 2)} clipFunc={clipFunc}>
      {masks?.length && (st.innerDx || st.innerDy) ? (
        <Group x={st.innerDx ?? 0} y={st.innerDy ?? 0} listening={false}>
          {children}
        </Group>
      ) : (
        children
      )}
    </Group>
  )
}

/**
 * The letters or words of a text, each at its own moment of the effects built on them.
 * Null when the text cannot be cut (the caller then plays it whole).
 */
function builtText({
  node,
  raw,
  para,
  images,
  canvasW,
  canvasH,
}: {
  node: RenderNode
  /** the state before its effects are worked out: each piece has its own box and time */
  raw: NodeAnimState
  para?: number
  images: Map<string, HTMLImageElement>
  canvasW: number
  canvasH: number
}): React.ReactElement | null {
  const unit = buildUnitOf(raw)
  if (!unit || !canCutText(node)) return null
  const cut = animPieces(node, unit, para, measureRun)
  if (!cut.length || cut.length > MAX_ANIM_PIECES) return null
  const paraOf = lineParagraphs(animTextOf(node)!.lines)
  const slots = buildSlots(
    cut.map((piece) => paraOf[piece.line]!),
    unit,
  )
  const last = slots[slots.length - 1]!
  const states = cut.map((piece, i) => {
    const st = resolveAnimState(
      pieceAnimState(raw, i, cut.length, { slot: slots[i]!, last }),
      piece.box,
      canvasW,
      canvasH,
    )
    return para == null ? st : textOnly(st)
  })
  const styles = states.map((st) => st.text)
  let from = node
  let pieces = cut
  if (styles.some(Boolean)) {
    // once every piece is in the same style the text is set as that style breaks it
    const same = styles.every((s) => JSON.stringify(s) === JSON.stringify(styles[0]))
    const flowed = same
      ? reflowed(
          node,
          para == null ? states[0] : undefined,
          para == null ? [] : [{ para, st: states[0]! }],
        )
      : null
    const recut = flowed ? animPieces(flowed, unit, para, measureRun) : []
    if (flowed && recut.length === cut.length) {
      from = flowed
      pieces = recut
    } else pieces = restylePieces(node, cut, styles, widened)
  }
  // pieces are drawn in the shape's unturned frame, and the lot turned with the shape
  const turn = node.box.rotationDeg
  const flat = turn ? ({ ...from, box: { ...from.box, rotationDeg: 0 } } as RenderNode) : from
  const drawn = pieces.map((piece, i) => {
    const st = states[i]!
    if (st.hidden) return null
    const one = pieceNode(flat, piece.line, piece.runs)
    return (
      <AnimLayer key={i} st={st} box={piece.box} margin={piece.box.h * 0.25}>
        <StaticNode node={st.colors ? tintNode(one, st.colors) : one} images={images} />
      </AnimLayer>
    )
  })
  return (
    <Group
      listening={false}
      x={node.box.centerX}
      y={node.box.centerY}
      offsetX={node.box.centerX}
      offsetY={node.box.centerY}
      rotation={turn}
    >
      {drawn}
    </Group>
  )
}

/**
 * Animation preview overlay on the edit canvas (ribbon "Preview" / animation pane ▶):
 * covers .stage-rel and plays all steps at 1:1 size (350ms between steps),
 * exiting when finished or on click.
 */
export function AnimPreviewOverlay({
  slide,
  images,
  items,
  onDone,
  passive,
}: {
  slide: RenderSlide
  images: Map<string, HTMLImageElement>
  items: AnimationItem[]
  onDone: () => void
  /** AutoPreview of an effect just applied: it plays without taking clicks from the slide under it */
  passive?: boolean
}) {
  const { t } = useI18n()
  const player = useAnimPlayer()
  const loadRef = useRef(player.load)
  loadRef.current = player.load
  useEffect(() => {
    loadRef.current(items, 'fresh')
    // Loaded only once on mount (App remounts with key=nonce to replay)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Auto-advance: 350ms pause between steps; after everything plays, exit after 600ms
  useEffect(() => {
    if (player.playing) return
    const t = window.setTimeout(
      () => {
        if (!player.advance()) onDone()
      },
      player.pending ? 350 : 600,
    )
    return () => window.clearTimeout(t)
  }, [player.playing, player.pending, player.advance, onDone]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      className={`anim-preview-overlay${passive ? ' anim-preview-passive' : ''}`}
      onClick={onDone}
      data-tip={passive ? undefined : t('paneAnimClickToEnd')}
    >
      <AnimatedSlideStage
        slide={slide}
        images={images}
        width={slide.widthPx}
        states={player.states}
      />
    </div>
  )
}

/** Where one paragraph of a shape is on the slide (px) */
interface ParaSpan {
  /** The band of its lines */
  y0: number
  y1: number
  /** What an effect on it is worked out against, as PowerPoint has it: as wide as its letters, from their tops to where its last line ends */
  box: { x: number; y: number; w: number; h: number }
}

/** How far a capital reaches over its baseline, in ems */
const CAP_EM = 0.72

/**
 * Where each text paragraph is (slide coordinates): lines grouped by paraStart,
 * missing means a new paragraph (same paragraph-split rule as the editor). Vertical/rotated/flipped
 * text is approximated as untransformed horizontal — a trade-off on par with the whole-box wipe clip.
 */
function paragraphSpans(node: RenderNode): ParaSpan[] {
  const text = (node as ShapeRenderNode).text
  if (!text) return []
  const paraOf = lineParagraphs(text.lines)
  const left = node.box.x + text.insets.l
  const base = node.box.y + text.insets.t
  const paras: TextLine[][] = []
  text.lines.forEach((ln, i) => (paras[paraOf[i]!] ??= []).push(ln))
  return paras.map((lines) => {
    const y0 = base + lines[0]!.top
    const y1 = Math.max(...lines.map((ln) => base + ln.top + ln.height))
    const runs = lines.flatMap((ln) => ln.runs)
    if (!runs.length) return { y0, y1, box: { x: node.box.x, y: y0, w: node.box.w, h: y1 - y0 } }
    const x0 = Math.min(...runs.map((r) => r.x))
    const x1 = Math.max(...runs.map((r) => r.x + r.widthPx))
    const tops = lines[0]!.runs.map((r) => base + r.baselineY - r.fontSizePx * CAP_EM)
    const y = Math.min(y1 - 1, Math.max(y0, tops.length ? Math.min(...tops) : y0))
    return { y0, y1, box: { x: left + x0, y, w: Math.max(1, x1 - x0), h: y1 - y } }
  })
}

// a member's node on the slide is the same object from frame to frame, so what draws it is not redone
const onSlide = new WeakMap<RenderNode, { within: GroupRenderNode; node: RenderNode }>()

function memberNode(member: RenderNode, within: GroupRenderNode): RenderNode {
  const hit = onSlide.get(member)
  if (hit?.within === within) return hit.node
  const node = memberOnSlide(member, [within])
  onSlide.set(member, { within, node })
  return node
}

/**
 * A group one of whose members has an effect of its own: the group's effect is applied to
 * all of it, and inside it each member is drawn in slide space, so that its own effect
 * moves, grows and turns it along the slide's axes whatever turn or flip the group has.
 */
function AnimGroup({
  node,
  canvasW,
  canvasH,
  st: rawSt,
  member,
}: {
  node: GroupRenderNode
  canvasW: number
  canvasH: number
  st?: NodeAnimState
  member: (node: RenderNode) => React.ReactElement
}) {
  const b = node.box
  const st = rawSt && resolveAnimState(rawSt, b, canvasW, canvasH)
  if (st?.hidden) return null
  const shown = st ? (styledFor(node, st) as GroupRenderNode) : node
  const members = shown.children.map((c) => member(memberNode(c, shown)))
  if (!st) return <Group listening={false}>{members}</Group>
  return (
    <AnimLayer st={st} box={b} margin={Math.max(20, b.h * 0.1)}>
      {members}
    </AnimLayer>
  )
}

function AnimNode({
  node: plain,
  images,
  canvasW,
  canvasH,
  st: rawSt,
  partSts,
}: {
  node: RenderNode
  images: Map<string, HTMLImageElement>
  /** Slide size (px): behaviour-driven effects are worked out against it */
  canvasW: number
  canvasH: number
  st?: NodeAnimState
  /** The states of the parts of this node that have effects of their own: paragraphs, the background */
  partSts?: PartState[]
}) {
  const b = plain.box
  const st = rawSt && resolveAnimState(rawSt, b, canvasW, canvasH)
  const ownSpans = partSts?.length ? paragraphSpans(plain) : []
  // Paragraph indexes may go out of range after text edits: an effect on a paragraph there is no line of is left out
  const paraSts = (partSts ?? [])
    .flatMap(({ part, st: raw }) => {
      const span = part === 'background' ? undefined : ownSpans[part]
      return span
        ? [{ para: part as number, raw, st: resolveAnimState(raw, span.box, canvasW, canvasH) }]
        : []
    })
    .sort((x, y) => x.para - y.para)
  // a font style in force sets the text again: its lines break anew and what follows moves
  const flowed = reflowed(
    plain,
    st,
    paraSts.filter((p) => !p.st.hidden),
  )
  const node = flowed
    ? st?.colors
      ? tintNode(flowed, st.colors)
      : flowed
    : st
      ? styledFor(plain, st)
      : plain
  const m = Math.max(20, b.h * 0.1) // Margin on all sides to accommodate strokes/shadows
  const rawBody = partSts?.find((p) => p.part === 'background')?.st

  if (!paraSts.length && !rawBody) {
    if (!st) return <StaticNode node={node} images={images} />
    if (st.hidden) return null
    // built by letter or by word: the shape's body plays the effect once, its text piece by piece
    const letters = builtText({ node: plain, raw: rawSt!, images, canvasW, canvasH })
    if (letters) {
      const body = resolveAnimState(unbuiltAnimState(rawSt!), b, canvasW, canvasH)
      return (
        <Group listening={false}>
          {!body.hidden && (
            <AnimLayer st={body} box={b} margin={m}>
              <StaticNode node={withoutText(styledFor(plain, body))} images={images} />
            </AnimLayer>
          )}
          {letters}
        </Group>
      )
    }
    return (
      <AnimLayer st={st} box={b} margin={m}>
        <StaticNode node={node} images={images} />
      </AnimLayer>
    )
  }

  // Layers of a shape whose parts have effects of their own: its body, the text that has none,
  // and every paragraph that has. An effect on a paragraph moves its letters, not the fill under them.
  if (st?.hidden) return null
  const spans = paragraphSpans(node)
  const body = rawBody && resolveAnimState(rawBody, b, canvasW, canvasH)
  const still = lettersOnly(node)
  const layers = (
    <>
      {body ? (
        !body.hidden && (
          <AnimLayer st={body} box={b} margin={m}>
            <StaticNode node={withoutText(styledFor(node, body))} images={images} />
          </AnimLayer>
        )
      ) : (
        <StaticNode node={withoutText(node)} images={images} />
      )}
      {spans.length > paraSts.length && (
        <Group
          listening={false}
          clipFunc={(ctx: Context) => {
            let y = b.y - m
            for (const { para } of paraSts) {
              const s = spans[para]!
              if (s.y0 > y) ctx.rect(b.x - m, y, b.w + 2 * m, s.y0 - y)
              y = Math.max(y, s.y1)
            }
            const end = b.y + b.h + m
            if (end > y) ctx.rect(b.x - m, y, b.w + 2 * m, end - y)
          }}
        >
          <StaticNode node={still} images={images} />
        </Group>
      )}
      {paraSts.map((p) => {
        if (p.st.hidden) return null // an entrance that has not played
        const letters = builtText({
          node: plain,
          raw: p.raw,
          para: p.para,
          images,
          canvasW,
          canvasH,
        })
        if (letters) return <React.Fragment key={p.para}>{letters}</React.Fragment>
        const span = spans[p.para]!
        const only = textOnly(p.st)
        const styled = flowed
          ? only.colors
            ? tintNode(node, only.colors)
            : node
          : styledFor(plain, only, p.para)
        // a font-size effect needs the room its letters grow into, about their own middle
        const grow = flowed ? 0 : Math.max(0, ((p.st.text?.size ?? 1) - 1) / 2)
        const tall = span.y1 - span.y0
        const room = {
          x: b.x - m - b.w * grow,
          y: span.y0 - tall * grow,
          w: b.w * (1 + grow * 2) + 2 * m,
          h: tall * (1 + grow * 2),
        }
        return (
          <AnimLayer key={p.para} st={p.st} box={span.box} margin={span.box.h * 0.25}>
            <Group clipFunc={(ctx: Context) => ctx.rect(room.x, room.y, room.w, room.h)}>
              <StaticNode node={lettersOnly(styled)} images={images} />
            </Group>
          </AnimLayer>
        )
      })}
    </>
  )
  return st ? (
    <AnimLayer st={st} box={b} margin={m}>
      {layers}
    </AnimLayer>
  ) : (
    <Group listening={false}>{layers}</Group>
  )
}
