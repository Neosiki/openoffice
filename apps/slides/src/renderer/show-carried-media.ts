/**
 * Sounds that go on over the slides after their own ("Play Across Slides"). The slide's own media
 * end with it; these are held by the show and end when their slides have gone by, when a slide
 * stops the sounds before it, or with the show.
 */
import { useEffect, useRef } from 'react'
import type { MediaData, ShowTiming } from '../shared/ipc'
import { runMedia, type MediaRun } from './media-run'

export class CarriedMedia {
  private readonly runs = new Map<string, { run: MediaRun; left: number }>()

  constructor(private readonly silent = false) {}

  /** The player of a sound, kept from slide to slide: made the first time it is asked for. */
  runOf(key: string, media: MediaData): MediaRun {
    const held = this.runs.get(key)
    if (held) return held.run
    const run = runMedia(new Audio(media.dataUrl), media.playback, { silent: this.silent })
    this.runs.set(key, { run, left: media.playback.slides })
    return run
  }

  /** From its beginning, for as many slides as it says. */
  start(key: string, slides: number): void {
    const held = this.runs.get(key)
    if (!held) return
    held.left = slides
    held.run.play()
  }

  /** The show came to another slide. */
  turn(): void {
    for (const [key, held] of this.runs) if (--held.left <= 0) this.drop(key)
  }

  stopAll(): void {
    for (const key of [...this.runs.keys()]) this.drop(key)
  }

  private drop(key: string): void {
    const held = this.runs.get(key)
    if (!held) return
    held.run.media.pause()
    held.run.dispose()
    this.runs.delete(key)
  }
}

/** The carried sounds of one show, given its page turns. */
export function useCarriedMedia({
  slideIndex,
  turn,
  timings,
  ended,
  silent = false,
}: {
  slideIndex: number | undefined
  /** changes with every page turn */
  turn: number
  timings: ShowTiming[] | null
  ended: boolean
  silent?: boolean
}): CarriedMedia {
  const ref = useRef<CarriedMedia | null>(null)
  const carried = (ref.current ??= new CarriedMedia(silent))
  const at = useRef(turn)
  useEffect(() => {
    if (at.current === turn) return
    at.current = turn
    if (slideIndex != null && timings?.[slideIndex]?.sound?.kind === 'stop') carried.stopAll()
    else carried.turn()
  }, [carried, turn, slideIndex, timings])
  useEffect(() => {
    if (ended) carried.stopAll()
  }, [carried, ended])
  useEffect(() => () => carried.stopAll(), [carried])
  return carried
}
