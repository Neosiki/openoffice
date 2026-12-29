import { describe, expect, it } from 'vitest'
import type { AnimationItem, MediaPlayback } from '../src/shared/ipc'
import { buildSteps } from '../src/renderer/animation-play'
import { DEFAULT_PLAYBACK } from '../src/renderer/media-run'
import { piecesOf, soundClips, type SlideSounds } from '../src/renderer/video-export/sound'
import {
  buildTimeline,
  mediaAt,
  segmentAt,
  stepAt,
  totalDurationMs,
  withMediaLengths,
  type ClipInfo,
  type SlideInput,
} from '../src/renderer/video-export/timeline'
import { effect } from './show-fixture'

const FILM = 3000
const clip = (over: Partial<ClipInfo> = {}): ClipInfo => ({
  lengthMs: FILM,
  loop: false,
  rewind: false,
  slides: 1,
  ...over,
})
const play = (over: Partial<AnimationItem> = {}) =>
  effect({ sourceId: 'film', effect: 'mediaPlay', durationMs: 0, spanMs: FILM, ...over })
const box = (over: Partial<AnimationItem> = {}) => effect({ sourceId: 'box', ...over })
const slide = (
  items: AnimationItem[],
  slideMs = 2000,
  film: ClipInfo = clip(),
  over: Partial<SlideInput> = {},
): SlideInput => ({
  index: 0,
  play: null,
  slideMs,
  steps: buildSteps(withMediaLengths(items, new Map([['film', film]]))),
  media: new Map([['film', film]]),
  ...over,
})
const secondsOf = (inputs: SlideInput[]) => buildTimeline(inputs).map((s) => s.durationMs / 1000)

describe('how long a slide stays in the video', () => {
  // each measured in a video PowerPoint made of the same slides
  it.each([
    ['nothing on it', [], 2],
    ['a film by itself', [play({ trigger: 'afterPrev' })], 3],
    ['a film on a click', [play()], 3],
    [
      'an effect after a film',
      [play({ trigger: 'afterPrev' }), box({ trigger: 'afterPrev' })],
      3.5,
    ],
    ['a click after a film on a click', [play(), box()], 3.5],
    ['two clicks beside a film', [play({ trigger: 'withPrev' }), box(), box()], 4],
  ] as const)('with %s', (_what, items, seconds) => {
    expect(secondsOf([slide([...items])])).toEqual([seconds])
  })

  it('goes by its own time when that is longer, the clicks spread over it', () => {
    const [seg] = buildTimeline([slide([play(), box()], 6000)])
    expect(seg!.durationMs).toBe(6000)
    expect(seg!.stepStartsMs.map((ms) => Math.round(ms))).toEqual([833, 4667])
  })

  // the same slides with another length written into the effect came out no different
  it.each([1, 500, 9000])('waits for the film itself when the file says %i ms', (spanMs) => {
    const film = play({ trigger: 'afterPrev', spanMs })
    const then = box({ trigger: 'afterPrev' })
    expect(secondsOf([slide([film, then])])).toEqual([3.5])
    expect(secondsOf([slide([film, then], 1000, clip({ lengthMs: 1500 }))])).toEqual([2])
    expect(secondsOf([slide([film, then], 1000, clip({ loop: true }))])).toEqual([3.5])
  })

  it.each([1, 2000])(
    'does not wait for a sound that goes on past it, whatever its length (%i ms)',
    (spanMs) => {
      const music = play({ trigger: 'afterPrev', spanMs })
      expect(secondsOf([slide([music], 1000, clip({ slides: 999, loop: true }))])).toEqual([1])
    },
  )

  it('goes by the file for a film no player can open', () => {
    const film = play({ trigger: 'afterPrev' })
    expect(secondsOf([slide([film], 1000, clip({ lengthMs: 0 }))])).toEqual([3])
  })

  it('begins once the transition into it is over', () => {
    const push = { kind: 'push', variant: null, durationMs: 700 } as const
    const segs = buildTimeline([
      slide([]),
      slide([play({ trigger: 'afterPrev' })], 2000, clip(), { play: push }),
    ])
    expect(segs[1]).toMatchObject({ startMs: 2000, transitionMs: 700, durationMs: 3700 })
    expect(segs[1]!.stepStartsMs).toEqual([700])
    expect(totalDurationMs(segs)).toBe(5700)
    expect([0, 1999, 2000, 9999].map((ms) => segmentAt(segs, ms))).toEqual([0, 0, 1, 1])
    expect(stepAt(segs[1]!, 100)).toEqual({ played: 0, activeMs: null })
    expect(stepAt(segs[1]!, 900)).toEqual({ played: 0, activeMs: 200 })
  })
})

describe('what a film shows', () => {
  it('its frames while it plays, its last one after, and its poster before', () => {
    const [seg] = buildTimeline([slide([box(), play()], 6000)])
    const start = seg!.stepStartsMs[1]!
    const at = (ms: number) => mediaAt(seg!, 'film', start + ms)
    expect(at(-1).phase).toBe('ready')
    expect(at(1000)).toEqual({ phase: 'playing', clipMs: 1000 })
    expect(at(3500)).toEqual({ phase: 'over', clipMs: FILM })
  })

  it('goes round in a loop, and back to its poster where it rewinds', () => {
    const auto = [play({ trigger: 'afterPrev' })]
    const [loop] = buildTimeline([slide(auto, 9000, clip({ loop: true }))])
    expect(mediaAt(loop!, 'film', 7000)).toEqual({ phase: 'playing', clipMs: 1000 })
    const [back] = buildTimeline([slide(auto, 9000, clip({ rewind: true }))])
    expect(mediaAt(back!, 'film', 7000).phase).toBe('ready')
  })

  it('stands still while paused, goes on from there, and stops for good', () => {
    const [seg] = buildTimeline([
      slide(
        [
          play({ trigger: 'afterPrev', spanMs: 1 }),
          play({ effect: 'mediaPause', trigger: 'withPrev', delayMs: 1000, spanMs: 1 }),
          play({ effect: 'mediaPause', trigger: 'withPrev', delayMs: 2000, spanMs: 1 }),
          play({ effect: 'mediaStop', trigger: 'withPrev', delayMs: 2500, spanMs: 1 }),
        ],
        5000,
      ),
    ])
    const at = (ms: number) => mediaAt(seg!, 'film', ms)
    expect(at(1500)).toEqual({ phase: 'paused', clipMs: 1000 })
    expect(at(2200)).toEqual({ phase: 'playing', clipMs: 1200 })
    expect(at(3000).phase).toBe('ready')
  })
})

describe('what the video sounds like', () => {
  const sounds = (over: Partial<SlideSounds> = {}): SlideSounds => ({
    effects: new Map(),
    media: new Map(),
    ...over,
  })
  const heard = (playback: Partial<MediaPlayback> = {}) =>
    sounds({
      media: new Map([['film', { url: 'film', playback: { ...DEFAULT_PLAYBACK, ...playback } }]]),
    })
  const auto = [play({ trigger: 'afterPrev', spanMs: 1 })]

  it('ends with its slide, or after as many as it says', () => {
    const segs = (film: ClipInfo) =>
      buildTimeline([slide(auto, 1000, film), slide([], 1000), slide([], 1000)])
    const until = (film: ClipInfo) =>
      soundClips(segs(film), [heard(), sounds(), sounds()]).map((c) => [c.fromMs, c.toMs])
    // its slide stays for it once through, and is over then
    expect(until(clip({ loop: true }))).toEqual([[0, FILM]])
    expect(until(clip({ slides: 2 }))).toEqual([[0, 2000]])
    expect(until(clip({ slides: 999 }))).toEqual([[0, 3000]])
  })

  it('has the sound of a transition go on until the next, and a stop end the music too', () => {
    const segs = buildTimeline([
      slide(auto, 1000, clip({ slides: 999, loop: true })),
      slide([], 1000),
      slide([], 1000),
    ])
    const wav = { sound: { kind: 'file', name: 'a', loop: true }, url: 'wav' } as const
    const clips = soundClips(segs, [
      heard(),
      sounds({ transition: wav }),
      sounds({ transition: { sound: { kind: 'stop' }, url: null } }),
    ])
    expect(clips.map((c) => [c.url, c.fromMs, c.toMs])).toEqual([
      ['film', 0, 2000],
      ['wav', 1000, 2000],
    ])
  })

  it('leaves out what an effect sounds with once the slide is gone', () => {
    const segs = buildTimeline([slide([box({ sound: 'rId9', trigger: 'afterPrev' })], 1000)])
    const clips = soundClips(segs, [sounds({ effects: new Map([['rId9', 'ding']]) })])
    expect(clips).toMatchObject([{ url: 'ding', fromMs: 0, toMs: 1000, volume: 1 }])
  })

  it('is scheduled a stretch at a time, a loop as many times as it goes round', () => {
    const segs = buildTimeline([slide(auto, 9000, clip({ loop: true }))])
    const [film] = soundClips(segs, [heard({ trimStartMs: 500 })])
    // a file of 3.5 s, of which the first half second is cut
    expect(piecesOf(film!, 3500, 2000, 7000)).toEqual([
      { atMs: 2000, fileMs: 2500, lengthMs: 1000, clipMs: 2000 },
      { atMs: 3000, fileMs: 500, lengthMs: 3000, clipMs: 0 },
      { atMs: 6000, fileMs: 500, lengthMs: 1000, clipMs: 0 },
    ])
    expect(piecesOf({ ...film!, loop: false }, 3500, 2000, 7000)).toHaveLength(1)
    // too short to go round, and past the end of the file
    expect(piecesOf({ ...film!, lengthMs: 10 }, 3500, 0, 1000)).toEqual([])
    expect(piecesOf({ ...film!, startMs: 9000 }, 3500, 0, 1000)).toEqual([])
  })
})
