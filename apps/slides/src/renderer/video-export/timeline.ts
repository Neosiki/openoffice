/**
 * The show as a video plays it: when each slide enters, when each of its steps starts, what each
 * video and sound of it plays and until when. Pure, so that one moment of the video maps back to
 * one picture. The times are the show's own when it runs by itself (planAutoAdvance).
 */
import {
  animClassOf,
  type AnimStep,
  type MediaCommand,
  type MediaCommandKind,
} from '../animation-play'
import type { AnimationItem } from '../../shared/ipc'
import type { MediaPhase } from '../media-run'
import { planAutoAdvance } from '../show-auto-advance'
import type { TransitionPlay } from '../transition-options'

/** What there is to play of a video or a sound: its clip, trimmed. */
export interface ClipInfo {
  /** 0 when no player can tell: it plays nothing */
  lengthMs: number
  loop: boolean
  rewind: boolean
  /** how many slides it goes on for, its own counted */
  slides: number
}

export interface SlideInput {
  /** Index into the deck; hidden slides are not passed */
  index: number
  play: TransitionPlay | null
  /** How long the slide stays up, from the end of the transition into it */
  slideMs: number
  steps: AnimStep[]
  media: ReadonlyMap<string, ClipInfo>
}

/**
 * The effects with each Play as long as what it plays. The file gives a length too, but PowerPoint
 * does not go by it: it waits for the clip as trimmed, once through when it loops, and never for a
 * sound that goes on past its slide.
 */
export function withMediaLengths(
  items: readonly AnimationItem[],
  media: ReadonlyMap<string, ClipInfo>,
): AnimationItem[] {
  return items.map((item) => {
    const clip = item.effect === 'mediaPlay' ? media.get(item.sourceId) : undefined
    if (!clip || clip.lengthMs <= 0) return item
    return { ...item, spanMs: clip.slides > 1 ? 0 : clip.lengthMs }
  })
}

/** A stretch of a video or a sound playing on; times are from the start of its slide's segment. */
export interface MediaSpan {
  sourceId: string
  fromMs: number
  /** when it was paused, stopped or started again; Infinity plays on to its own end */
  toMs: number
  /** where in the clip it goes on from */
  clipMs: number
  /** what becomes of it at `toMs` */
  then: 'paused' | 'ready'
}

/** A sound an effect starts with, by its relationship id. */
export interface EffectSound {
  atMs: number
  sound: string
}

export interface SlideSegment {
  slide: SlideInput
  /** Absolute start: the transition into the slide begins here */
  startMs: number
  /** The whole segment, its transition included */
  durationMs: number
  transitionMs: number
  /** Start of each step, from the start of the segment */
  stepStartsMs: number[]
  spans: MediaSpan[]
  sounds: EffectSound[]
}

/** When each step starts and the slide is through, from the end of the transition into it. */
export function planSlide(
  steps: readonly AnimStep[],
  slideMs: number,
): { startsMs: number[]; endMs: number } {
  const startsMs: number[] = []
  let shownMs = 0
  if (steps[0]?.auto) {
    startsMs.push(0)
    shownMs = steps[0].totalMs
  }
  for (;;) {
    const plan = planAutoAdvance({
      slideMs,
      shownMs,
      held: false,
      ended: false,
      playing: false,
      stepsMs: steps.slice(startsMs.length).map((s) => s.totalMs),
    })!
    shownMs += plan.delayMs
    if (plan.kind === 'turn') return { startsMs, endMs: shownMs }
    const step = steps[startsMs.length]!
    startsMs.push(shownMs)
    shownMs += step.totalMs
  }
}

type TimedCommand = { atMs: number; command: MediaCommand }

/** Every media command and sound of the steps, by the time it comes. */
function commandsOf(steps: readonly AnimStep[], startsMs: readonly number[]): TimedCommand[] {
  return steps
    .flatMap((step, i) =>
      step.items.flatMap(({ item, startMs }): TimedCommand[] => {
        const atMs = startsMs[i]! + startMs
        const { sourceId } = item
        return [
          ...(item.sound
            ? [{ atMs, command: { sourceId, effect: 'sound' as const, sound: item.sound } }]
            : []),
          ...(animClassOf(item.effect) === 'media'
            ? [{ atMs, command: { sourceId, effect: item.effect as MediaCommandKind } }]
            : []),
        ]
      }),
    )
    .sort((a, b) => a.atMs - b.atMs)
}

/** How far into the clip a span is at `ms`, and whether it is through. */
function clipAt(span: MediaSpan, clip: ClipInfo, ms: number): { clipMs: number; over: boolean } {
  const at = span.clipMs + Math.min(ms, span.toMs) - span.fromMs
  if (clip.lengthMs <= 0) return { clipMs: 0, over: true }
  if (clip.loop) return { clipMs: at % clip.lengthMs, over: false }
  return { clipMs: Math.min(at, clip.lengthMs), over: at >= clip.lengthMs }
}

function spansOf(
  commands: readonly TimedCommand[],
  media: ReadonlyMap<string, ClipInfo>,
): MediaSpan[] {
  const last = new Map<string, MediaSpan>()
  const spans: MediaSpan[] = []
  for (const { atMs, command } of commands) {
    const { sourceId, effect } = command
    const clip = media.get(sourceId)
    if (effect === 'sound' || !clip) continue
    const span = last.get(sourceId)
    const running = !!span && span.toMs === Infinity && !clipAt(span, clip, atMs).over
    let clipMs: number | null = 0
    if (effect === 'mediaPause') {
      // a toggle: goes on where it was paused, starts anew once it was over
      const held = span && span.toMs !== Infinity && span.then === 'paused'
      clipMs = running ? null : held ? clipAt(span, clip, span.toMs).clipMs : 0
    } else if (effect === 'mediaStop') clipMs = null
    if (running) {
      span.toMs = atMs
      span.then = effect === 'mediaPause' ? 'paused' : 'ready'
    } else if (span && effect === 'mediaStop') {
      // over or paused, it goes back to its start
      span.toMs = Math.min(span.toMs, atMs)
      span.then = 'ready'
    }
    if (clipMs === null) continue
    const next: MediaSpan = { sourceId, fromMs: atMs, toMs: Infinity, clipMs, then: 'ready' }
    last.set(sourceId, next)
    spans.push(next)
  }
  return spans
}

export function buildTimeline(slides: readonly SlideInput[]): SlideSegment[] {
  const out: SlideSegment[] = []
  let startMs = 0
  for (const slide of slides) {
    const transitionMs = slide.play?.durationMs ?? 0
    const plan = planSlide(slide.steps, slide.slideMs)
    const stepStartsMs = plan.startsMs.map((ms) => ms + transitionMs)
    const commands = commandsOf(slide.steps, stepStartsMs)
    const spans = spansOf(commands, slide.media)
    // a step lasts as long as what it plays (withMediaLengths): no more to wait for
    const durationMs = transitionMs + plan.endMs
    out.push({
      slide,
      startMs,
      durationMs,
      transitionMs,
      stepStartsMs,
      spans,
      sounds: commands.flatMap(({ atMs, command }) =>
        command.effect === 'sound' ? [{ atMs, sound: command.sound }] : [],
      ),
    })
    startMs += durationMs
  }
  return out
}

export function totalDurationMs(segments: readonly SlideSegment[]): number {
  const last = segments.at(-1)
  return last ? last.startMs + last.durationMs : 0
}

/** Which segment is on screen at the absolute time (the last one past the end). */
export function segmentAt(segments: readonly SlideSegment[], tMs: number): number {
  let lo = 0
  let hi = segments.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (segments[mid]!.startMs <= tMs) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** The steps done `ms` into the segment, and how long the running one has been; null at rest. */
export function stepAt(seg: SlideSegment, ms: number): { played: number; activeMs: number | null } {
  const { steps } = seg.slide
  let played = 0
  for (; played < steps.length; played++) {
    const start = seg.stepStartsMs[played]!
    if (ms < start) break
    if (ms < start + steps[played]!.totalMs) return { played, activeMs: ms - start }
  }
  return { played, activeMs: null }
}

/** What a video shows `ms` into the segment: its phase, and where in its clip it stands. */
export function mediaAt(
  seg: SlideSegment,
  sourceId: string,
  ms: number,
): { phase: MediaPhase; clipMs: number } {
  const ready = { phase: 'ready' as const, clipMs: 0 }
  const span = seg.spans.filter((s) => s.sourceId === sourceId && s.fromMs <= ms).at(-1)
  const clip = seg.slide.media.get(sourceId)
  if (!span || !clip || clip.lengthMs <= 0) return ready
  const { clipMs, over } = clipAt(span, clip, ms)
  if (over) return clip.rewind || span.toMs <= ms ? ready : { phase: 'over', clipMs }
  if (ms < span.toMs) return { phase: 'playing', clipMs }
  return span.then === 'paused' ? { phase: 'paused', clipMs } : ready
}
