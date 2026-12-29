/**
 * Plays a video or a sound the way its Playback options say (MediaPlayback): inside its trim, with
 * its volume and its fades, over again in a loop, back at the start once over. The element is the
 * browser's; this is what starts, stops and turns it down.
 */
import type { MediaPlayback } from '../shared/ipc'

/** As PowerPoint plays an object nothing is said of */
export const DEFAULT_PLAYBACK: MediaPlayback = {
  volume: 0.8,
  muted: false,
  loop: false,
  rewind: false,
  hideWhenStopped: false,
  fullScreen: false,
  slides: 1,
  trimStartMs: 0,
  trimEndMs: 0,
  fadeInMs: 0,
  fadeOutMs: 0,
}

/** `ready`: at its start with nothing seen of it yet; `over`: at its end, its last frame up */
export type MediaPhase = 'ready' | 'playing' | 'paused' | 'over'

/** The part of the media that plays, in seconds. A trim that leaves nothing is not one. */
export function clipOf(
  playback: Pick<MediaPlayback, 'trimStartMs' | 'trimEndMs'>,
  duration: number,
): { start: number; end: number } {
  const start = playback.trimStartMs / 1000
  if (!Number.isFinite(duration) || duration <= 0) return { start, end: Infinity }
  const end = duration - playback.trimEndMs / 1000
  return end - start > 0.02 ? { start, end } : { start: 0, end: duration }
}

/** How much of the volume is let through at `at`: up over the fade in, down over the fade out. */
export function fadeAt(
  playback: Pick<MediaPlayback, 'fadeInMs' | 'fadeOutMs'>,
  clip: { start: number; end: number },
  at: number,
): number {
  const up = playback.fadeInMs > 0 ? ((at - clip.start) * 1000) / playback.fadeInMs : 1
  const down = playback.fadeOutMs > 0 ? ((clip.end - at) * 1000) / playback.fadeOutMs : 1
  return Math.min(1, Math.max(0, Math.min(up, down)))
}

export interface MediaRun {
  readonly media: HTMLMediaElement
  readonly phase: MediaPhase
  /** told of every change of the phase */
  onPhase: ((phase: MediaPhase) => void) | null
  /** seconds, the clip's bounds; the end is Infinity until the length is known */
  clip: () => { start: number; end: number }
  /** from the beginning, whatever it was doing */
  play: () => void
  /** a click on it: pauses, goes on, or starts it anew when it was over */
  toggle: () => void
  stop: () => void
  /** 0..1, over which the fades run */
  volume: number
  muted: boolean
  dispose: () => void
}

/** Seconds short of the end that count as there: a frame drawn past it would show what was cut. */
const NEAR_END = 0.015

export function runMedia(
  media: HTMLMediaElement,
  playback: MediaPlayback,
  opts: {
    /** silent whatever the options say: the presenter's own preview */
    silent?: boolean
  } = {},
): MediaRun {
  let phase: MediaPhase = 'ready'
  let volume = playback.volume
  let muted = playback.muted
  let frame = 0
  const clip = () => clipOf(playback, media.duration)
  const set = (next: MediaPhase) => {
    if (next === phase) return
    phase = next
    run.onPhase?.(next)
  }
  const level = () => {
    media.muted = !!opts.silent || muted
    const target = volume * fadeAt(playback, clip(), media.currentTime)
    if (Math.abs(media.volume - target) > 0.002) media.volume = target
  }
  const toStart = () => {
    media.currentTime = clip().start
    level()
  }
  const go = () => {
    level()
    void media.play()?.catch(() => {})
  }
  const over = () => {
    if (phase !== 'playing') return
    if (playback.loop) {
      toStart()
      go()
      return
    }
    // the phase first: the pause this makes is not one the viewer made
    set('over')
    media.pause()
    if (!playback.rewind) return
    toStart()
    set('ready')
  }
  const watch = () => {
    if (phase !== 'playing') return
    if (media.currentTime >= clip().end - NEAR_END) over()
    else level()
  }
  const tick = () => {
    frame = 0
    watch()
    if (phase === 'playing') frame = requestAnimationFrame(tick)
  }
  const onPlay = () => {
    set('playing')
    if (!frame) frame = requestAnimationFrame(tick)
  }
  const onPause = () => {
    if (phase === 'playing' && !media.ended) set('paused')
  }
  const listeners: Array<[string, () => void]> = [
    ['play', onPlay],
    ['pause', onPause],
    ['ended', over],
    // the frames stop in a window that is not drawn; this goes on, four times a second
    ['timeupdate', watch],
  ]
  for (const [event, on] of listeners) media.addEventListener(event, on)
  level()
  // a player given a trim before its length is known starts there once it is
  if (playback.trimStartMs > 0) media.currentTime = playback.trimStartMs / 1000

  const run: MediaRun = {
    media,
    onPhase: null,
    get phase() {
      return phase
    },
    clip,
    play: () => {
      toStart()
      go()
    },
    toggle: () => {
      if (!media.paused) media.pause()
      else {
        if (phase === 'over') toStart()
        go()
      }
    },
    stop: () => {
      media.pause()
      toStart()
      set('ready')
    },
    get volume() {
      return volume
    },
    set volume(next: number) {
      volume = Math.min(1, Math.max(0, next))
      level()
    },
    get muted() {
      return muted
    },
    set muted(next: boolean) {
      muted = next
      level()
    },
    dispose: () => {
      if (frame) cancelAnimationFrame(frame)
      for (const [event, on] of listeners) media.removeEventListener(event, on)
    },
  }
  return run
}
