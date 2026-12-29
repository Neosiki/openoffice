// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clipOf, DEFAULT_PLAYBACK, fadeAt, runMedia } from '../src/renderer/media-run'
import { CarriedMedia } from '../src/renderer/show-carried-media'
import { formatClipTime, moveClipEnd, parseClipTime } from '../src/renderer/media-trim'

/** A player whose clock the test turns: what jsdom leaves out of one. */
function player(duration = 10): HTMLMediaElement {
  const el = document.createElement('video')
  let at = 0
  let paused = true
  Object.defineProperties(el, {
    duration: { value: duration },
    paused: { get: () => paused },
    currentTime: { get: () => at, set: (v: number) => void (at = v) },
  })
  el.play = vi.fn(async () => {
    paused = false
    el.dispatchEvent(new Event('play'))
  })
  el.pause = vi.fn(() => {
    if (paused) return
    paused = true
    el.dispatchEvent(new Event('pause'))
  })
  return el
}
const reach = (el: HTMLMediaElement, seconds: number) => {
  el.currentTime = seconds
  el.dispatchEvent(new Event('timeupdate'))
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => {})
})
afterEach(() => vi.unstubAllGlobals())

describe('a clip', () => {
  it('is what the trim leaves, and the whole when it leaves nothing', () => {
    expect(clipOf({ trimStartMs: 1500, trimEndMs: 2000 }, 10)).toEqual({ start: 1.5, end: 8 })
    expect(clipOf({ trimStartMs: 6000, trimEndMs: 6000 }, 10)).toEqual({ start: 0, end: 10 })
    expect(clipOf({ trimStartMs: 500, trimEndMs: 0 }, NaN)).toEqual({ start: 0.5, end: Infinity })
  })

  it('comes up over the fade in and goes down over the fade out', () => {
    const fades = { fadeInMs: 1000, fadeOutMs: 2000 }
    const clip = { start: 1, end: 9 }
    expect([1, 1.5, 4, 8, 9].map((at) => fadeAt(fades, clip, at))).toEqual([0, 0.5, 1, 0.5, 0])
    expect(fadeAt({ fadeInMs: 0, fadeOutMs: 0 }, clip, 1)).toBe(1)
  })
})

describe('playing media by its options', () => {
  it('plays the clip alone, at its volume, and holds the last frame', () => {
    const el = player()
    const run = runMedia(el, {
      ...DEFAULT_PLAYBACK,
      volume: 0.5,
      trimStartMs: 2000,
      trimEndMs: 3000,
    })
    run.play()
    expect([el.currentTime, el.volume, run.phase]).toEqual([2, 0.5, 'playing'])
    reach(el, 6)
    expect(run.phase).toBe('playing')
    reach(el, 7)
    expect([run.phase, el.paused, el.currentTime]).toEqual(['over', true, 7])
    // a click then plays it again from the clip's start
    run.toggle()
    expect([run.phase, el.currentTime]).toEqual(['playing', 2])
  })

  it('rewinds, or goes over again until it is stopped', () => {
    const el = player()
    const phases: string[] = []
    const run = runMedia(el, { ...DEFAULT_PLAYBACK, rewind: true, trimStartMs: 1000 })
    run.onPhase = (phase) => phases.push(phase)
    run.play()
    reach(el, 10)
    expect([el.currentTime, el.paused]).toEqual([1, true])
    expect(phases).toEqual(['playing', 'over', 'ready'])

    const again = player()
    const loop = runMedia(again, { ...DEFAULT_PLAYBACK, loop: true })
    loop.play()
    reach(again, 10)
    expect([again.currentTime, loop.phase]).toEqual([0, 'playing'])
    loop.stop()
    expect([again.paused, loop.phase]).toEqual([true, 'ready'])
  })

  it('pauses and goes on where it was', () => {
    const el = player()
    const run = runMedia(el, DEFAULT_PLAYBACK)
    run.toggle()
    reach(el, 4)
    run.toggle()
    expect(run.phase).toBe('paused')
    run.toggle()
    expect([run.phase, el.currentTime]).toEqual(['playing', 4])
  })

  it('is silent for the presenter, and muted by its own option until the volume is turned', () => {
    const el = player()
    const run = runMedia(el, { ...DEFAULT_PLAYBACK, muted: true })
    expect(el.muted).toBe(true)
    run.muted = false
    run.volume = 0.3
    expect([el.muted, el.volume]).toEqual([false, 0.3])
    const mine = player()
    runMedia(mine, DEFAULT_PLAYBACK, { silent: true }).muted = false
    expect(mine.muted).toBe(true)
  })
})

describe('sounds that play across slides', () => {
  const made: HTMLMediaElement[] = []
  beforeEach(() => {
    made.length = 0
    vi.stubGlobal('Audio', function () {
      const el = player()
      made.push(el)
      return el
    })
  })
  const sound = (slides: number) => ({
    kind: 'audio' as const,
    dataUrl: 'data:,a',
    playback: { ...DEFAULT_PLAYBACK, slides },
  })

  it('go on for as many slides as they say, their own counted', () => {
    const carried = new CarriedMedia()
    carried.runOf('0:a', sound(3))
    carried.start('0:a', 3)
    carried.turn()
    carried.turn()
    expect(made[0]!.paused).toBe(false)
    carried.turn()
    expect(made[0]!.paused).toBe(true)
  })

  it('are one player however often their slide is come back to, and end with the show', () => {
    const carried = new CarriedMedia()
    expect(carried.runOf('0:a', sound(999))).toBe(carried.runOf('0:a', sound(999)))
    carried.start('0:a', 999)
    expect(made).toHaveLength(1)
    carried.stopAll()
    expect(made[0]!.paused).toBe(true)
  })
})

describe('the times of the Trim dialog', () => {
  it('are written and read as PowerPoint has them', () => {
    expect([0, 300, 75300, 3725004].map(formatClipTime)).toEqual([
      '00:00.000',
      '00:00.300',
      '01:15.300',
      '62:05.004',
    ])
    expect(['01:15.300', '75.3', '75,3', '1:02:05', '.5', 'x', ''].map(parseClipTime)).toEqual([
      75300,
      75300,
      75300,
      3725000,
      500,
      null,
      null,
    ])
  })

  it('stay inside the media and short of each other', () => {
    const clip = { start: 1000, end: 5000 }
    expect(moveClipEnd(clip, 'start', -50, 8000).start).toBe(0)
    expect(moveClipEnd(clip, 'start', 9000, 8000).start).toBe(4900)
    expect(moveClipEnd(clip, 'end', 9000, 8000).end).toBe(8000)
    expect(moveClipEnd(clip, 'end', 0, 8000).end).toBe(1100)
  })

  it('does not push a clip that is already shorter than the least length out of the media', () => {
    expect(moveClipEnd({ start: 0, end: 80 }, 'start', 40, 10000)).toEqual({ start: 0, end: 80 })
    expect(moveClipEnd({ start: 9950, end: 10000 }, 'end', 9999, 10000)).toEqual({
      start: 9950,
      end: 10000,
    })
  })
})
