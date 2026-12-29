/** The videos of the slide on screen, each brought to the frame it shows and drawn where it lies. */
import type { PictureRenderNode, RenderSlide } from '@genoffice/pptx-render'
import type { MediaData } from '../../shared/ipc'
import { mediaOnSlide } from '../group-members'
import type { MediaPhase } from '../media-run'

/** A busy computer may take seconds over a frame; past this the file itself will not give it. */
export const FRAME_WAIT_MS = 30_000

/** A video brought to one frame after another. */
export class Film {
  private readonly el = document.createElement('video')
  private readonly ready: Promise<boolean>
  /** no frame came: it stays at the last one that did, instead of waiting again for each */
  private stuck = false

  constructor(url: string) {
    // the frames are read back: without it the canvas they are drawn on could not be
    this.el.crossOrigin = 'anonymous'
    this.el.muted = true
    this.el.preload = 'auto'
    this.ready = this.until('loadeddata')
    this.el.src = url
  }

  private until(event: 'loadeddata' | 'seeked'): Promise<boolean> {
    return new Promise((resolve) => {
      const done = (ok: boolean) => {
        window.clearTimeout(wait)
        this.el.removeEventListener(event, came)
        this.el.removeEventListener('error', failed)
        resolve(ok)
      }
      const came = () => done(true)
      const failed = () => done(false)
      const wait = window.setTimeout(failed, FRAME_WAIT_MS)
      this.el.addEventListener(event, came)
      this.el.addEventListener('error', failed)
    })
  }

  /** The frame at `seconds`; null when there is none to show. */
  async frame(seconds: number): Promise<HTMLVideoElement | null> {
    if (!(await this.ready)) return null
    // the last frame ends at the duration, which itself has none
    const at = Math.min(seconds, Math.max(0, this.el.duration - 0.001))
    if (!this.stuck && Math.abs(this.el.currentTime - at) > 0.0005) {
      const seeked = this.until('seeked')
      this.el.currentTime = at
      this.stuck = !(await seeked)
    }
    return this.el.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA ? this.el : null
  }

  dispose(): void {
    this.el.removeAttribute('src')
    this.el.load()
  }
}

/** Where a video is drawn on a page of that size; `full` gives it the page, black around it. */
export function drawFilm(
  ctx: CanvasRenderingContext2D,
  picture: CanvasImageSource,
  size: { w: number; h: number },
  node: Pick<PictureRenderNode, 'box' | 'srcRect'>,
  page: { width: number; height: number; scale: number },
  full: boolean,
): void {
  ctx.save()
  if (full) {
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, page.width, page.height)
    const fit = Math.min(page.width / size.w, page.height / size.h)
    const [w, h] = [size.w * fit, size.h * fit]
    ctx.drawImage(picture, (page.width - w) / 2, (page.height - h) / 2, w, h)
  } else {
    const { x, y, w, h, rotationDeg = 0, flipH, flipV } = node.box
    const k = page.scale
    const { l, t, r, b } = node.srcRect ?? { l: 0, t: 0, r: 0, b: 0 }
    ctx.translate((x + w / 2) * k, (y + h / 2) * k)
    ctx.rotate((rotationDeg * Math.PI) / 180)
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1)
    ctx.drawImage(
      picture,
      l * size.w,
      t * size.h,
      (1 - l - r) * size.w,
      (1 - t - b) * size.h,
      (-w / 2) * k,
      (-h / 2) * k,
      w * k,
      h * k,
    )
  }
  ctx.restore()
}

/** The videos of one slide, opened as they first show something. */
export class SlideFilms {
  private readonly films = new Map<string, Film>()
  private readonly nodes: PictureRenderNode[]

  constructor(
    slide: RenderSlide,
    private readonly media: ReadonlyMap<string, MediaData>,
  ) {
    this.nodes = mediaOnSlide(slide.nodes).filter((n) => media.get(n.sourceId)?.kind === 'video')
  }

  /** Draws those that show something over the page; false when none does. */
  async draw(
    canvas: () => CanvasRenderingContext2D,
    page: { width: number; height: number; scale: number },
    at: (sourceId: string) => { phase: MediaPhase; clipMs: number },
  ): Promise<boolean> {
    let drawn = false
    for (const node of this.nodes) {
      const { phase, clipMs } = at(node.sourceId)
      const { playback, dataUrl } = this.media.get(node.sourceId)!
      if (phase === 'ready' || (phase === 'over' && playback.hideWhenStopped)) continue
      let film = this.films.get(node.sourceId)
      if (!film) this.films.set(node.sourceId, (film = new Film(dataUrl)))
      const el = await film.frame((playback.trimStartMs + clipMs) / 1000)
      if (!el) continue
      const size = { w: el.videoWidth, h: el.videoHeight }
      drawFilm(canvas(), el, size, node, page, playback.fullScreen && phase !== 'over')
      drawn = true
    }
    return drawn
  }

  dispose(): void {
    for (const film of this.films.values()) film.dispose()
    this.films.clear()
  }
}
