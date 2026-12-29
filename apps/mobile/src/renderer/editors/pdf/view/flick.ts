// Telling a flick through the document from reading on: the pages a flick rushes past are gone
// before they are drawn, and drawing them all holds up the ones it stops at. Pure: the viewer feeds
// it where the view is at each scroll event.

/** In screens a second: faster than this the pages rush past; they are drawn again below `SLOW`. */
const FAST = 3
const SLOW = 2
/** Turning a page is fast too, but a screen long: its neighbour is drawn at once, as ever. */
const FREE_SCREENS = 1.5
/** One step can be a jump (a link, a key), to a place that is looked at. */
const FAST_STEPS = 2
/** After a busy moment the first event can bring an old place, and look like a slow step. */
const SLOW_STEPS = 2
/** The speed is measured over this long, not from one event to the next. */
const SPAN_MS = 100
/** Two events of one frame are not a speed. */
const LEAST_MS = 8

interface Step {
  readonly at: number
  readonly time: number
}

export interface Flick {
  /** The pages rush past. */
  readonly rushing: boolean
  /** The last places of the view, oldest first. */
  readonly steps: readonly Step[]
  /** Where it last was slow. */
  readonly from: number
  /** Steps in a row: fast ones above 0, slow ones below. */
  readonly run: number
}

export const restAt = (at: number, time: number): Flick => ({
  rushing: false,
  steps: [{ at, time }],
  from: at,
  run: 0,
})

/** The view is at `at` now; `screen` is its length along the way it scrolls. */
export function flickTo(before: Flick, at: number, time: number, screen: number): Flick {
  const lately = before.steps.filter((step) => time - step.time <= SPAN_MS)
  // after a pause, or a busy stretch without events: since the last one
  const steps = lately.length > 0 ? lately : before.steps.slice(-1)
  const first = steps[0]!
  const took = Math.max(time - first.time, LEAST_MS)
  const speed = (Math.abs(at - first.at) / Math.max(screen, 1) / took) * 1000
  let { run, from } = before
  if (speed < SLOW) run = Math.min(run, 0) - 1
  // the same place told twice is no step
  else if (speed > FAST && at !== before.steps.at(-1)!.at) run = Math.max(run, 0) + 1
  const slow = run <= -SLOW_STEPS
  if (slow || (!before.rushing && run < 0)) from = at
  return {
    rushing: before.rushing
      ? !slow
      : run >= FAST_STEPS && Math.abs(at - from) > FREE_SCREENS * Math.max(screen, 1),
    steps: [...steps, { at, time }],
    from,
    run,
  }
}
