/**
 * Export as Video: plays the show offline (every visible slide for its time, its transitions,
 * effects, videos and sounds) and encodes the frames into an MP4. The moments come from
 * timeline.ts, the sound from sound.ts; this puts each frame together and writes it.
 */
import type { RenderSlide } from '@genoffice/pptx-render'
import type { MediaData } from '../../shared/ipc'
import { buildSteps, computeNodeStates, hasLiveRepeat } from '../animation-play'
import { mediaOnSlide } from '../group-members'
import { clipOf } from '../media-run'
import { shownSlide } from '../shown-slide'
import { turnPlay } from '../show-turn'
import { mediaLength } from '../use-media-tools'
import { EncoderUnsupportedError, Mp4Writer } from './encoder'
import { FRAME_WAIT_MS, SlideFilms } from './film'
import type { FrameRenderer, SlideParts } from './frames'
import { AUDIO_RATE, soundClips, SoundMixer, type SlideSounds } from './sound'
import {
  buildTimeline,
  mediaAt,
  segmentAt,
  stepAt,
  totalDurationMs,
  withMediaLengths,
  type ClipInfo,
  type SlideInput,
  type SlideSegment,
} from './timeline'
import { drawTransition, WHOLE_PAGE } from './transitions'

export const VIDEO_FPS = 30
export const VIDEO_HEIGHTS = [2160, 1080, 720, 480] as const
/** The sound goes in a stretch ahead of the picture */
const AUDIO_CHUNK = AUDIO_RATE

export interface VideoExportOptions {
  /** Output height; the width follows the slide's shape */
  height: (typeof VIDEO_HEIGHTS)[number]
  /** How long a slide without a time of its own stays up */
  defaultSlideMs: number
  /** Go by the times saved with the slides, and play what was recorded over them */
  useTimings: boolean
}

export type VideoExportResult =
  | { ok: true; path: string }
  | { ok: false; reason: 'cancelled' | 'unsupported' }
  | { ok: false; reason: 'failed'; error: string }

/** Even output size at the requested height, keeping the slide's shape. */
export function outputSize(
  slide: Pick<RenderSlide, 'widthPx' | 'heightPx'>,
  height: number,
): { width: number; height: number } {
  return { width: Math.round(((slide.widthPx / slide.heightPx) * height) / 2) * 2, height }
}

/** What a video or a sound has to play. */
export function clipInfo(media: MediaData, lengthMs: number | undefined): ClipInfo {
  const { playback } = media
  const { start, end } = clipOf(playback, (lengthMs ?? NaN) / 1000)
  return {
    lengthMs: Number.isFinite(end) ? (end - start) * 1000 : 0,
    loop: playback.loop,
    rewind: playback.rewind,
    // only a sound goes on past its slide, as in the show
    slides: media.kind === 'audio' ? playback.slides : 1,
  }
}

interface LoadedSlide {
  input: SlideInput
  /** as the canvas draws it, and with what is hidden until it plays */
  slide: RenderSlide
  played: RenderSlide
  media: Map<string, MediaData>
  sounds: SlideSounds
}

/** Everything a slide plays, read from the deck before the first frame. */
async function loadSlides(
  slides: readonly RenderSlide[],
  opts: VideoExportOptions,
): Promise<LoadedSlide[]> {
  const api = window.slidesApi
  const timings = await api.getShowTimings()
  const visible = slides.map((slide, i) => ({ slide, i })).filter((e) => !e.slide.hidden)
  const out: LoadedSlide[] = []
  for (const [slot, { slide, i }] of visible.entries()) {
    const timing = timings[i]
    const { drawn, played } = shownSlide(slide, timing, opts.useTimings)
    const media = new Map<string, MediaData>()
    const clips = new Map<string, ClipInfo>()
    for (const node of mediaOnSlide(played.nodes)) {
      const data = await api.getMediaData(i, node.sourceId)
      if (!data) continue
      media.set(node.sourceId, data)
      clips.set(node.sourceId, clipInfo(data, await mediaLength(data, FRAME_WAIT_MS)))
    }
    const steps = buildSteps(withMediaLengths(await api.getAnimations(i), clips))
    const effects = new Map<string, string>()
    for (const { item } of steps.flatMap((s) => s.items)) {
      if (!item.sound || effects.has(item.sound)) continue
      const url = await api.getEffectSoundUrl(i, item.sound)
      if (url) effects.set(item.sound, url)
    }
    const sound = timing?.sound
    const url = sound?.kind === 'file' ? await api.getTransitionSoundUrl(i) : null
    const from = visible[slot - 1]?.i ?? null
    // a "random" slide plays the same one each time the deck is exported
    const pick = (slot * 0.618) % 1
    out.push({
      slide: drawn,
      played,
      media,
      sounds: {
        effects,
        ...(sound ? { transition: { sound, url } } : {}),
        media: new Map(
          [...media].flatMap(([id, { dataUrl, playback }]) =>
            playback.muted ? [] : [[id, { url: dataUrl, playback }] as const],
          ),
        ),
      },
      input: {
        index: i,
        play: turnPlay({ to: i, from, transition: timing?.transition }, pick),
        slideMs: (opts.useTimings ? timing?.advanceMs : null) ?? opts.defaultSlideMs,
        steps,
        media: clips,
      },
    })
  }
  return out
}

/** Lets the window paint; a timer would be held back in one that is out of sight. */
const breath = (): Promise<void> =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })

const canvasOf = (width: number, height: number): HTMLCanvasElement =>
  Object.assign(document.createElement('canvas'), { width, height })

/** Draws the pages of the show at any moment, forwards only. */
class PagePainter {
  private readonly page: { width: number; height: number; scale: number }
  private readonly out: HTMLCanvasElement
  /** the page of a slide at rest, by the steps done: a page that stands still is drawn once */
  private readonly rest = new Map<string, HTMLCanvasElement>()
  /** the page being left as it last looked, and the segment it is of */
  private left: { of: number; page: HTMLCanvasElement } | null = null
  private parts: { of: number; from: SlideParts; to: SlideParts } | null = null
  private films: { of: number; films: SlideFilms } | null = null

  constructor(
    private readonly renderer: FrameRenderer,
    private readonly loaded: readonly LoadedSlide[],
    private readonly segments: readonly SlideSegment[],
    private readonly keys: (slide: number) => Promise<Parameters<FrameRenderer['morphFrame']>[2]>,
  ) {
    const { width, height } = renderer
    this.page = { width, height, scale: width / loaded[0]!.slide.widthPx }
    this.out = canvasOf(width, height)
  }

  private statesAt(i: number, ms: number) {
    const seg = this.segments[i]!
    const { played, activeMs } = stepAt(seg, ms)
    // effects that repeat past their step go by when each step began
    const starts = seg.stepStartsMs.slice(0, played)
    const states = computeNodeStates(seg.slide.steps, played, activeMs, { now: ms, starts })
    return { played, activeMs, states, starts }
  }

  /** The slide as it stands `ms` into its segment, its videos drawn on it. */
  private async slideAt(i: number, ms: number): Promise<HTMLCanvasElement> {
    const seg = this.segments[i]!
    const { slide, played: whole, media } = this.loaded[i]!
    const { played, activeMs, states, starts } = this.statesAt(i, ms)
    const { steps } = seg.slide
    // a step may go on as a film does, long after what it moves stands still
    const running = activeMs != null
    const settled = !running || activeMs >= steps[played]!.effectsMs
    const key = `${i}:${played}:${running}`
    // an effect that goes on by itself keeps the page moving with no step running
    const still = settled && !hasLiveRepeat(steps, played, running, starts)
    let page = still ? this.rest.get(key) : undefined
    if (!page) {
      page = this.renderer.slideFrame(slide, states)
      if (still) {
        this.rest.clear()
        this.rest.set(key, page)
      }
    }
    if (this.films?.of !== i) {
      this.films?.films.dispose()
      this.films = { of: i, films: new SlideFilms(whole, media) }
    }
    const under = page
    let ctx: CanvasRenderingContext2D | null = null
    const drawn = await this.films.films.draw(
      () => {
        if (!ctx) {
          ctx = this.out.getContext('2d')!
          ctx.drawImage(under, 0, 0)
        }
        return ctx
      },
      this.page,
      (id) => mediaAt(seg, id, ms),
    )
    return drawn ? this.out : page
  }

  /** The page the transition into segment `i` leaves; black at the start of the show. */
  private async leaving(i: number): Promise<HTMLCanvasElement> {
    if (this.left?.of === i) return this.left.page
    const page = canvasOf(this.page.width, this.page.height)
    const ctx = page.getContext('2d')!
    if (i === 0) ctx.fillRect(0, 0, page.width, page.height)
    else ctx.drawImage(await this.slideAt(i - 1, this.segments[i - 1]!.durationMs), 0, 0)
    this.left = { of: i, page }
    return page
  }

  /** Both pages with their background and their content apart, for a transition that moves the content alone. */
  private partsOf(i: number): { from: SlideParts; to: SlideParts } {
    if (this.parts?.of === i) return this.parts
    const at = (k: number, ms: number) =>
      this.renderer.slideParts(this.loaded[k]!.slide, this.statesAt(k, ms).states)
    this.parts = {
      of: i,
      from: at(i - 1, this.segments[i - 1]!.durationMs),
      to: at(i, 0),
    }
    return this.parts
  }

  async frame(i: number, ms: number): Promise<HTMLCanvasElement> {
    const seg = this.segments[i]!
    const { play } = seg.slide
    if (!play || ms >= seg.transitionMs) return this.slideAt(i, ms)
    const u = ms / seg.transitionMs
    const { width, height } = this.page
    if (play.kind === 'morph') {
      const [from, to] = [this.segments[i - 1]!.slide.index, seg.slide.index]
      return this.renderer.morphFrame(
        this.loaded[i - 1]!.slide,
        this.loaded[i]!.slide,
        await this.keys(from),
        await this.keys(to),
        u,
        play.variant,
      )
    }
    const left = await this.leaving(i)
    const entered = await this.slideAt(i, 0)
    const ctx = this.out.getContext('2d')!
    // a page with a film on it is drawn whole: the film belongs to neither part
    if (
      i > 0 &&
      (WHOLE_PAGE.includes(play.kind) || play.kind === 'reveal') &&
      !this.hasFilm(i - 1)
    ) {
      const { from, to } = this.partsOf(i)
      drawTransition(ctx, from.content, to.content, play.kind, u, width, height, play.variant, {
        prev: from.backdrop,
        next: to.backdrop,
      })
    } else drawTransition(ctx, left, entered, play.kind, u, width, height, play.variant)
    return this.out
  }

  private hasFilm(i: number): boolean {
    const seg = this.segments[i]!
    return [...this.loaded[i]!.media].some(
      ([id, m]) => m.kind === 'video' && mediaAt(seg, id, seg.durationMs).phase !== 'ready',
    )
  }

  dispose(): void {
    this.films?.films.dispose()
  }
}

export async function exportVideo(
  input: {
    slides: readonly RenderSlide[]
    images: Map<string, HTMLImageElement>
    file: { id: number; path: string }
  },
  opts: VideoExportOptions,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<VideoExportResult> {
  const { id: fileId, path } = input.file
  let writer: Mp4Writer | undefined
  let renderer: FrameRenderer | undefined
  let painter: PagePainter | undefined
  let kept = false
  try {
    const loaded = await loadSlides(input.slides, opts)
    if (!loaded.length) return { ok: false, reason: 'failed', error: 'no slides' }
    const segments = buildTimeline(loaded.map((s) => s.input))
    const clips = soundClips(
      segments,
      loaded.map((s) => s.sounds),
    )
    const size = outputSize(loaded[0]!.slide, opts.height)
    writer = await Mp4Writer.create({ fileId, ...size, fps: VIDEO_FPS, audio: clips.length > 0 })
    const mixer = new SoundMixer(clips)
    // Loaded on demand: the Konva stages pull react-konva into every importer otherwise
    const frames = await import('./frames')
    renderer = new frames.FrameRenderer(size.width, size.height, input.images)
    const keys = new Map<number, ReturnType<typeof window.slidesApi.getShapeKeys>>()
    painter = new PagePainter(renderer, loaded, segments, (slide) => {
      const held = keys.get(slide) ?? window.slidesApi.getShapeKeys(slide)
      keys.set(slide, held)
      return held
    })

    const totalFrames = Math.max(1, Math.round((totalDurationMs(segments) / 1000) * VIDEO_FPS))
    const totalSamples = Math.round((totalFrames * AUDIO_RATE) / VIDEO_FPS)
    for (let f = 0; f < totalFrames; f++) {
      if (signal.aborted) return { ok: false, reason: 'cancelled' }
      const tMs = (f * 1000) / VIDEO_FPS
      const due = Math.min(totalSamples, Math.ceil(((f + 1) * AUDIO_RATE) / VIDEO_FPS))
      while (writer.hasAudio && writer.audioSamples < due) {
        const from = writer.audioSamples
        await writer.addAudio(await mixer.mix(from, Math.min(totalSamples, from + AUDIO_CHUNK)))
      }
      const i = segmentAt(segments, tMs)
      await writer.addFrame(await painter.frame(i, tMs - segments[i]!.startMs))
      if (f % 5 === 0) {
        onProgress(f / totalFrames)
        await breath()
      }
    }
    await writer.finish()
    await window.slidesApi.videoFileClose(fileId, true)
    kept = true
    onProgress(1)
    return { ok: true, path }
  } catch (e) {
    if (e instanceof EncoderUnsupportedError) return { ok: false, reason: 'unsupported' }
    return { ok: false, reason: 'failed', error: e instanceof Error ? e.message : String(e) }
  } finally {
    painter?.dispose()
    renderer?.dispose()
    if (!kept) {
      await writer?.abort().catch(() => {})
      await window.slidesApi.videoFileClose(fileId, false).catch(() => {})
    }
  }
}
