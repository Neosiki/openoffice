/**
 * The sound of a video: everything the show would be heard playing, each where it comes on the
 * timeline, mixed down stretch by stretch so that a long show is never in memory whole.
 */
import type { MediaPlayback, TransitionSound } from '../../shared/ipc'
import { fadeAt } from '../media-run'
import type { SlideSegment } from './timeline'

export const AUDIO_RATE = 48000

/** One sound of the video. Times are absolute, in ms. */
export interface SoundClip {
  /** where its bytes are */
  url: string
  fromMs: number
  toMs: number
  /** the part of the file that plays; Infinity goes on to its end */
  startMs: number
  lengthMs: number
  /** how far into that part it begins */
  clipMs: number
  loop: boolean
  volume: number
  fadeInMs: number
  fadeOutMs: number
}

/** What a slide is heard playing. */
export interface SlideSounds {
  transition?: { sound: TransitionSound; url: string | null }
  /** by relationship id */
  effects: ReadonlyMap<string, string>
  /** by element id: where the file is and what of it plays; one that is muted is left out */
  media: ReadonlyMap<string, { url: string; playback: MediaPlayback }>
}

const plain = { startMs: 0, lengthMs: Infinity, clipMs: 0, loop: false, fadeInMs: 0, fadeOutMs: 0 }

export function soundClips(
  segments: readonly SlideSegment[],
  sounds: readonly SlideSounds[],
): SoundClip[] {
  const out: SoundClip[] = []
  const endMs = segments.length ? segments.at(-1)!.startMs + segments.at(-1)!.durationMs : 0
  const startOf = (i: number) => segments[i]?.startMs ?? endMs
  /** what a slide that stops the sounds before it stops */
  let carried: SoundClip[] = []
  let transition: SoundClip | null = null
  segments.forEach((seg, i) => {
    const { effects, media, transition: entry } = sounds[i]!
    if (entry && entry.sound.kind !== 'none') {
      if (transition) transition.toMs = Math.min(transition.toMs, seg.startMs)
      transition = null
      if (entry.sound.kind === 'stop') {
        for (const clip of carried) clip.toMs = Math.min(clip.toMs, seg.startMs)
        carried = []
      } else if (entry.url) {
        const { loop } = entry.sound
        transition = { ...plain, url: entry.url, fromMs: seg.startMs, toMs: endMs, loop, volume: 1 }
        out.push(transition)
      }
    }
    for (const { atMs, sound } of seg.sounds) {
      const url = effects.get(sound)
      if (url) {
        const fromMs = seg.startMs + atMs
        out.push({ ...plain, url, fromMs, toMs: startOf(i + 1), volume: 1 })
      }
    }
    for (const span of seg.spans) {
      const source = media.get(span.sourceId)
      const clip = seg.slide.media.get(span.sourceId)
      if (!source || !clip || clip.lengthMs <= 0) continue
      const { playback } = source
      const goesOn = clip.slides > 1
      const next: SoundClip = {
        url: source.url,
        fromMs: seg.startMs + span.fromMs,
        toMs: Math.min(seg.startMs + span.toMs, startOf(i + (goesOn ? clip.slides : 1))),
        startMs: playback.trimStartMs,
        lengthMs: clip.lengthMs,
        clipMs: span.clipMs,
        loop: clip.loop,
        volume: playback.volume,
        fadeInMs: playback.fadeInMs,
        fadeOutMs: playback.fadeOutMs,
      }
      out.push(next)
      if (goesOn) carried.push(next)
    }
  })
  return out.filter((clip) => clip.toMs > clip.fromMs)
}

/** A run of a file to schedule: when, from where in it, for how long; all in ms. */
export interface SoundPiece {
  atMs: number
  fileMs: number
  lengthMs: number
  /** where in the clip the run begins, for the fades */
  clipMs: number
}

/** The least a loop may be: a shorter one is a buzz and would take a node every few samples */
const LEAST_LOOP_MS = 50

/** What of a clip is heard between two times; `fileMs` is how long its file is. */
export function piecesOf(
  clip: SoundClip,
  fileMs: number,
  fromMs: number,
  toMs: number,
): SoundPiece[] {
  const lengthMs = Math.min(clip.lengthMs, fileMs - clip.startMs)
  if (lengthMs <= 0 || (clip.loop && lengthMs < LEAST_LOOP_MS)) return []
  const a = Math.max(fromMs, clip.fromMs)
  const b = Math.min(toMs, clip.toMs)
  const out: SoundPiece[] = []
  let at = a
  while (at < b) {
    let clipMs = clip.clipMs + at - clip.fromMs
    if (clip.loop) clipMs %= lengthMs
    // a hair short of the end is the end: rounding must not make pieces of nothing
    const left = lengthMs - clipMs
    if (left <= 0.01) {
      if (!clip.loop) break
      at += Math.max(left, 0.01)
      continue
    }
    const run = Math.min(left, b - at)
    out.push({ atMs: at, fileMs: clip.startMs + clipMs, lengthMs: run, clipMs })
    at += run
    if (!clip.loop) break
  }
  return out
}

/** How often a fade is measured */
const FADE_STEP_MS = 10

async function bytesOf(url: string): Promise<ArrayBuffer> {
  // the page may not fetch a data: address
  const data = /^data:[^,]*;base64,(.*)$/s.exec(url)
  if (data) return Uint8Array.from(atob(data[1]!), (c) => c.charCodeAt(0)).buffer
  return (await fetch(url)).arrayBuffer()
}

/** Mixes the clips a stretch at a time, in order; a file is held only while something still plays it. */
export class SoundMixer {
  private readonly files = new Map<string, Promise<AudioBuffer | null>>()

  constructor(private readonly clips: readonly SoundClip[]) {}

  private file(url: string): Promise<AudioBuffer | null> {
    let held = this.files.get(url)
    if (!held) {
      // a file without sound, or one that cannot be read, is silent
      held = bytesOf(url)
        .then((bytes) => new OfflineAudioContext(2, 1, AUDIO_RATE).decodeAudioData(bytes))
        .catch(() => null)
      this.files.set(url, held)
    }
    return held
  }

  /** The two channels between two sample positions of the whole. */
  async mix(from: number, to: number): Promise<[Float32Array, Float32Array]> {
    const ms = (sample: number) => (sample * 1000) / AUDIO_RATE
    const [fromMs, toMs] = [ms(from), ms(to)]
    const context = new OfflineAudioContext(2, Math.max(1, to - from), AUDIO_RATE)
    const heard = this.clips.filter((clip) => clip.fromMs < toMs && clip.toMs > fromMs)
    for (const clip of heard) {
      const file = await this.file(clip.url)
      if (!file) continue
      const fileMs = file.duration * 1000
      const bounds = { start: 0, end: Math.min(clip.lengthMs, fileMs - clip.startMs) / 1000 }
      for (const piece of piecesOf(clip, fileMs, fromMs, toMs)) {
        const at = (piece.atMs - fromMs) / 1000
        const seconds = piece.lengthMs / 1000
        const gain = context.createGain()
        const level = (ms: number) => clip.volume * fadeAt(clip, bounds, (piece.clipMs + ms) / 1000)
        const steps = Math.ceil(piece.lengthMs / FADE_STEP_MS)
        if ((clip.fadeInMs || clip.fadeOutMs) && steps > 1) {
          const curve = Float32Array.from({ length: steps + 1 }, (_, i) =>
            level((i * piece.lengthMs) / steps),
          )
          gain.gain.setValueCurveAtTime(curve, at, seconds)
        } else gain.gain.value = level(0)
        const source = context.createBufferSource()
        source.buffer = file
        source.connect(gain).connect(context.destination)
        source.start(at, piece.fileMs / 1000, seconds)
      }
    }
    const mixed = await context.startRendering()
    const later = new Set(this.clips.filter((c) => c.toMs > toMs).map((c) => c.url))
    for (const url of this.files.keys()) if (!later.has(url)) this.files.delete(url)
    return [mixed.getChannelData(0), mixed.getChannelData(1)]
  }
}
