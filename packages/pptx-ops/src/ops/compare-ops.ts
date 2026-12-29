/**
 * Bringing over what another deck has differently (Review > Compare): the op that writes it on a
 * slide, and the ops that a pick in the comparison comes to.
 */
import {
  applySlideTake,
  collectNewSlide,
  collectSlideTake,
  deleteSlide,
  moveSlide,
  pasteSlide,
  setSlideNotes,
  type DeckComparison,
  type OpenedPptx,
  type SlideBundle,
  type SlideComparison,
  type SlidePicks,
  type SlideTake,
} from '@genoffice/pptx-engine'
import { GuidedError, register, resolveSlide, type Op, type OpRecord } from './registry'

const NAME = 'takeSlideChanges'

register({
  name: NAME,
  validate(op, ctx) {
    resolveSlide(ctx, op)
    const take = op.take as Partial<SlideTake> | undefined
    if (![take?.ids, take?.objects, take?.removed].every(Array.isArray)) {
      throw new GuidedError(`op "${NAME}" needs "take": what collectSlideTake read.`)
    }
  },
  apply(op, ctx): OpRecord {
    const { index } = resolveSlide(ctx, op)
    if (!applySlideTake(ctx.opened, index, op.take as SlideTake)) {
      throw new GuidedError(`op "${NAME}": slide ${index} could not take the changes.`)
    }
    return { op, after: { index } }
  },
})

/** Places are those of the moment, after the steps before */
type SlideStep =
  | { paste: SlideBundle; after: number; notes: string }
  | { remove: number }
  | { move: number; to: number }

register({
  name: 'takeSlides',
  validate(op) {
    if (!Array.isArray(op.steps) || !op.steps.length)
      throw new GuidedError('op "takeSlides" needs "steps": slides to paste, remove or move.')
  },
  apply(op, { opened }): OpRecord {
    for (const step of op.steps as SlideStep[]) {
      let done: boolean
      if ('paste' in step) {
        const slide = pasteSlide(opened, step.after, step.paste)
        done =
          !!slide &&
          (!step.notes || setSlideNotes(opened, opened.deck.slides.indexOf(slide), step.notes))
      } else if ('remove' in step) done = deleteSlide(opened, step.remove)
      else done = moveSlide(opened, step.move, step.to)
      if (!done) throw new GuidedError('op "takeSlides": the slides could not be brought over.')
    }
    return { op }
  },
})

/** One slide of a comparison, by its place in the list, and what of it is wanted: all of it without `picks` */
export interface SlidePick {
  at: number
  picks?: SlidePicks
  /** To the place it has there, whatever else is picked */
  move?: boolean
}

const allOf = ({ objects, aspects }: SlideComparison): SlidePicks => ({
  objects: objects.map(({ mine, other }) => ({
    ...(mine === undefined ? {} : { mine }),
    ...(other === undefined ? {} : { other }),
  })),
  aspects: aspects.filter((a) => !a.missing).map((a) => a.aspect),
})

/**
 * The ops that make the picked slides as the other deck has them. A slide that is in another place
 * there moves when all of it is wanted; one that is not there goes.
 */
export function takeOps(
  mine: OpenedPptx,
  other: OpenedPptx,
  { slides }: DeckComparison,
  wanted: readonly SlidePick[],
): Op[] | null {
  const here = new Map(
    slides.flatMap((s) =>
      s.mine === undefined || s.other === undefined
        ? []
        : [[other.deck.slides[s.other]!.path, mine.deck.slides[s.mine]!.path] as const],
    ),
  )
  const slidePath = (path: string): string | undefined => here.get(path)
  const ops: Op[] = []
  for (const { at, picks } of wanted) {
    const s = slides[at]
    if (!s) return null
    if (s.mine === undefined || s.other === undefined) continue
    const picked = picks ?? allOf(s)
    if (!picked.objects?.length && !picked.aspects?.length) continue
    const take = collectSlideTake(
      { opened: mine, index: s.mine },
      { opened: other, index: s.other },
      picked,
      slidePath,
    )
    if (!take) return null
    ops.push({ op: NAME, target: { slide: s.mine }, take })
  }

  // the slides as they come to stand, step by step
  const steps: SlideStep[] = []
  const whole = wanted.filter((w) => !w.picks).map((w) => slides[w.at]!)
  const now = slides.filter((s) => s.mine !== undefined)
  const there = slides.filter((s) => s.other !== undefined).sort((a, b) => a.other! - b.other!)
  /** Where it goes after the nearest of those before it there that is here */
  const placeOf = (s: SlideComparison): number => {
    const before = there.slice(0, there.indexOf(s)).reverse()
    return now.indexOf(before.find((b) => b !== s && now.includes(b)) as SlideComparison) + 1
  }
  for (const s of there.filter((t) => t.mine === undefined && whole.includes(t))) {
    const read = collectNewSlide(other, s.other!, slidePath)
    if (!read) return null
    const to = placeOf(s)
    steps.push({ paste: read.bundle, after: to - 1, notes: read.notes })
    now.splice(to, 0, s)
  }
  for (const s of whole.filter((w) => w.other === undefined)) {
    // a deck keeps one slide
    if (now.length < 2) return null
    steps.push({ remove: now.indexOf(s) })
    now.splice(now.indexOf(s), 1)
  }
  const movers = wanted.filter((w) => w.move).map((w) => slides[w.at]!)
  for (const s of there.filter((t) => t.moved && (whole.includes(t) || movers.includes(t)))) {
    const from = now.indexOf(s)
    now.splice(from, 1)
    const to = placeOf(s)
    now.splice(to, 0, s)
    if (to !== from) steps.push({ move: from, to })
  }
  if (steps.length) ops.push({ op: 'takeSlides', steps })
  return ops
}
