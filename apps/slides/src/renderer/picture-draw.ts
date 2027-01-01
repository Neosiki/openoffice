/**
 * A picture put together the way PowerPoint does it before any effect: fill, image, crop to
 * a shape, and the line, which stands outside the picture. Its effects are cast from the
 * pixels that come out. The canvas and the SVG export lay the same bitmaps.
 */
import type {
  PictureRenderNode,
  RenderNode,
  RenderStroke,
  ShapeRenderNode,
  TableRenderNode,
} from '@genoffice/pptx-render'
import { STRANDS } from '@genoffice/pptx-render'
import { imageHasAlpha, normalizeColor, tracePictureClip, type cropToKonva } from './konva-adapter'
import { projectedPicture } from './picture-projection'
import {
  castGlow,
  castShadow,
  keepLaid,
  laidOver,
  sheet,
  softenEdges,
  type Laid,
} from './silhouette'

export type PictureCrop = ReturnType<typeof cropToKonva>
type Img = HTMLImageElement | HTMLCanvasElement

/**
 * Where the line of a flat picture runs: around it, so that its inner side lies on the edge
 * whatever its width. A frame grows by half the line; another outline is drawn twice as
 * wide and only its outer half shows.
 */
export type PictureLine =
  | { kind: 'frame'; x: number; y: number; w: number; h: number; r: number; widthPx: number }
  | { kind: 'path'; d: string; widthPx: number }

export function pictureLine(
  pic: Pick<PictureRenderNode, 'box' | 'clip' | 'stroke' | 'body'>,
): PictureLine | undefined {
  const width = pic.stroke?.widthPx ?? 0
  if (!(width > 0)) return undefined
  const { clip, box } = pic
  const d = clip?.pathData ?? (clip?.polygonPoints && polygonData(clip.polygonPoints))
  if (d) return { kind: 'path', d, widthPx: pic.body ? width : width * 2 }
  const r = Math.min(clip?.cornerRadiusPx ?? 0, box.w / 2, box.h / 2)
  const out = pic.body ? 0 : width / 2
  return {
    kind: 'frame',
    x: 0 - out,
    y: 0 - out,
    w: box.w + 2 * out,
    h: box.h + 2 * out,
    r: r > 0 ? r + out : 0,
    widthPx: width,
  }
}

function polygonData(points: number[]): string {
  let d = ''
  for (let i = 0; i + 1 < points.length; i += 2)
    d += `${i ? 'L' : 'M'}${points[i]} ${points[i + 1]}`
  return `${d}Z`
}

/** Everything but the inside of `d`, to be filled or clipped to with the even-odd rule */
export function outsideOf(d: string, w: number, h: number, reach: number): string {
  const r = reach + 1
  return `M${-r} ${-r}H${w + r}V${h + r}H${-r}Z${d}`
}

/** Whether the image hides the inner half of its line, so that the line can be drawn first */
export function coversFrame(pic: PictureRenderNode, img: Img, srcKey: string, crop: PictureCrop) {
  return !pic.body && crop.x === undefined && (pic.opacity ?? 1) >= 1 && !imageHasAlpha(img, srcKey)
}

/** What is drawn of the line's width, from the picture outward; all of it when it is not compound */
export const bandsOf = ({ compound }: RenderStroke): Array<[from: number, to: number]> =>
  ((compound && STRANDS[compound]) || [[0, 1]])
    // the first strand of a compound line is the outermost one
    .map(([middle, part]): [number, number] => [
      Math.max(0, 0.5 - middle - part / 2),
      0.5 - middle + part / 2,
    ])

function drawLine(
  ctx: CanvasRenderingContext2D,
  pic: PictureRenderNode,
  line: PictureLine,
  stroke: RenderStroke,
  hidden: boolean,
): void {
  const bands = bandsOf(stroke)
  ctx.save()
  ctx.strokeStyle = normalizeColor(stroke.color)
  // the edges of a solid body are sharp, whatever the line says
  ctx.lineJoin = pic.body ? 'miter' : (stroke.join ?? 'round')
  if (stroke.cap) ctx.lineCap = stroke.cap
  if (stroke.dash) ctx.setLineDash(stroke.dash)
  if (line.kind === 'path') {
    const { w, h } = pic.box
    const path = new Path2D(line.d)
    const band = (width: number, erase: boolean) => {
      ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over'
      ctx.lineWidth = width
      ctx.stroke(path)
    }
    if (!hidden && !pic.body) ctx.clip(new Path2D(outsideOf(line.d, w, h, line.widthPx)), 'evenodd')
    // from the outside in: each band is filled down to the edge, and what is under it cut out
    if (pic.body) band(line.widthPx, false)
    else
      for (const [from, to] of bands) {
        band(line.widthPx * to, false)
        if (from > 1e-6) band(line.widthPx * from, true)
      }
  } else {
    const w = line.widthPx
    // the middle of the whole line is what `line` gives
    for (const [from, to] of bands) {
      const out = ((from + to) / 2 - 0.5) * w
      ctx.lineWidth = (to - from) * w
      ctx.beginPath()
      const at = [line.x - out, line.y - out, line.w + 2 * out, line.h + 2 * out] as const
      if (line.r) ctx.roundRect(...at, Math.max(0, line.r + out))
      else ctx.rect(...at)
      ctx.stroke()
    }
  }
  ctx.restore()
}

/** The picture as it is before any effect. `solid` leaves its transparency out. */
export function composedPicture(
  pic: PictureRenderNode,
  img: Img,
  srcKey: string,
  crop: PictureCrop,
  density: number,
  solid = false,
): Laid | null {
  const { w, h } = pic.box
  const line = pictureLine(pic)
  const pad = pic.stroke && line ? pic.stroke.widthPx + 1 : 0
  const s = sheet(-pad, -pad, w + 2 * pad, h + 2 * pad, density)
  if (!s) return null
  const { ctx } = s
  const hides = coversFrame(pic, img, srcKey, crop)
  if (line && pic.stroke && hides) drawLine(ctx, pic, line, pic.stroke, true)
  ctx.save()
  ctx.beginPath()
  const path = pic.clip && tracePictureClip(ctx, pic.clip, w, h)
  if (!pic.clip) ctx.rect(0, 0, w, h)
  if (path) ctx.clip(path)
  else ctx.clip()
  if (pic.fill) {
    ctx.fillStyle =
      pic.fill.kind === 'solid'
        ? normalizeColor(pic.fill.color)
        : pic.fill.kind === 'gradient'
          ? normalizeColor(pic.fill.stops[0]?.color ?? '#ffffff')
          : '#ffffff'
    ctx.fillRect(0, 0, w, h)
  }
  const [dx, dy] = [crop.x ?? 0, crop.y ?? 0]
  const [dw, dh] = [crop.width ?? w, crop.height ?? h]
  if (pic.bgColor && (pic.opacity ?? 1) >= 1) {
    ctx.fillStyle = normalizeColor(pic.bgColor)
    ctx.fillRect(dx, dy, dw, dh)
  }
  if (!solid) ctx.globalAlpha = pic.opacity ?? 1
  if (crop.crop) {
    const c = crop.crop
    ctx.drawImage(img, c.x, c.y, c.width, c.height, dx, dy, dw, dh)
  } else ctx.drawImage(img, dx, dy, dw, dh)
  ctx.restore()
  if (line && pic.stroke && !hides) drawLine(ctx, pic, line, pic.stroke, false)
  return s
}

export interface PictureLayers {
  /** Below the picture, in painter order */
  under: Laid[]
  /** The picture itself, where its image, crop and line cannot be drawn one by one */
  drawn?: Laid
  /** How much of `drawn` shows through (1 when left out) */
  opacity?: number
  /** Over the picture: a shadow inside it */
  over: Laid[]
}

const PLAIN: PictureLayers = { under: [], over: [] }

/** The effects of a picture as bitmaps to lay under it, over it, or in its place. */
export function pictureLayers(
  pic: PictureRenderNode,
  img: Img,
  srcKey: string,
  crop: PictureCrop,
): PictureLayers {
  const { shadow, glow, projection, box } = pic
  const softEdgePx = pic.body ? 0 : (pic.softEdgePx ?? 0)
  const banded = !!pic.stroke?.compound && pic.stroke.compound !== 'sng'
  if (!(shadow || glow || softEdgePx || projection || banded)) return PLAIN
  if (box.w < 1 || box.h < 1) return PLAIN
  const ratio = Math.min(globalThis.devicePixelRatio || 1, 2)
  // a picture that is drawn from the bitmap keeps the pixels its image has
  const own = crop.crop ? crop.crop.width / (crop.width ?? box.w) : img.width / box.w
  const whole = !!(softEdgePx || projection || banded)
  const density = whole ? Math.min(Math.max(own, ratio, 2), 3) : ratio
  const look = JSON.stringify([
    srcKey,
    img.width,
    img.height,
    box.w,
    box.h,
    crop,
    pic.clip,
    pic.stroke,
    pic.fill,
    pic.bgColor,
    pic.opacity,
    density,
    projection,
    softEdgePx,
  ])
  const flat = () => {
    const put = composedPicture(pic, img, srcKey, crop, density, !!projection)
    return put && softEdgePx ? softenEdges(put, softEdgePx) : put
  }
  const made = keepLaid(look, () => {
    if (!projection) return flat()
    const plain = flat()
    return plain && projectedPicture(pic, projection, plain, imageHasAlpha(img, srcKey))
  })
  if (!made) return PLAIN
  const layers: PictureLayers = { under: [], over: [] }
  if (whole) layers.drawn = made
  if (projection && pic.opacity != null) layers.opacity = pic.opacity
  const glowKey = `${look}|glow:${JSON.stringify(glow)}`
  const lit = glow && keepLaid(glowKey, () => castGlow(made, glow))
  if (shadow) {
    const cast = keepLaid(`${glowKey}|${JSON.stringify(shadow)}`, () =>
      castShadow(lit && !shadow.inner ? laidOver(lit, made) : made, shadow, box.w, box.h),
    )
    if (cast) (shadow.inner ? layers.over : layers.under).push(cast)
  }
  if (lit) layers.under.push(lit)
  return layers
}

/** What the reflection of a node shows: of a table the fills and the lines alone. */
export function reflected(node: RenderNode): RenderNode {
  const plain = { ...node, reflection: undefined } as RenderNode
  if (plain.type !== 'table') return plain
  const cells = (plain as TableRenderNode).cells.map(({ text: _text, ...cell }) => cell)
  return { ...plain, shadow: undefined, cells } as RenderNode
}

/**
 * From where to where a node is drawn (local y), and how far it goes past its box: a
 * reflection starts under the line, not under the edge of the box.
 */
export function reflectedSpan(node: RenderNode): { top: number; bottom: number; reach: number } {
  const { w, h } = node.box
  if (node.type === 'picture') {
    const pic = node as PictureRenderNode
    const b = pic.projection?.bounds
    if (b) {
      const reach = Math.max(0, -b.x, -b.y, b.x + b.w - w, b.y + b.h - h)
      return { top: b.y, bottom: b.y + b.h, reach }
    }
    const line = (pic.stroke?.widthPx ?? 0) / (pic.body ? 2 : 1)
    return { top: 0 - line, bottom: h + line, reach: line }
  }
  const { stroke, base } = node as ShapeRenderNode
  const half = (stroke?.widthPx ?? 0) / 2
  if (base) return { top: base.y, bottom: base.stand, reach: half }
  return { top: 0 - half, bottom: h + half, reach: half }
}
