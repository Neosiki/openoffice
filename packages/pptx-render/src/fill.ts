/**
 * 2.2 Fill / stroke resolution — converts pptx-engine Fill/Stroke (final values after
 * inheritance) into RenderFill/RenderStroke the render layer can consume directly
 * (px line width, angle in degrees, image dataUrl).
 */
import type { ArrowEnd, Fill, GeometryFill, Stroke, ShadowEffect } from '@genoffice/pptx-engine'
import type { RenderFill, RenderStroke, RenderShadow, ShapeRenderNode } from './render-tree'
import { emuToPx, EMU_PER_PT, type Viewport } from './coords'
import { imageDpiFromDataUrl } from './image-dpi'
import { isSheerColor } from './scene3d'

/** Lookup function for image mediaRef → dataUrl (injected by the caller, may lazy-load). */
export type MediaResolver = (mediaRef: string) => string | undefined

/** Box a tile grid anchors to, in shape-local px (a table cell passes the whole table). */
export type TileFrame = { x: number; y: number; w: number; h: number }

export function resolveFill(
  fill: Fill | undefined,
  vp: Viewport,
  media?: MediaResolver,
  tileFrame?: TileFrame,
): RenderFill {
  if (!fill) return { kind: 'none' }
  switch (fill.type) {
    case 'none':
      return { kind: 'none' }
    case 'solid':
      return { kind: 'solid', color: fill.color }
    case 'gradient':
      return {
        kind: 'gradient',
        stops: fill.stops.map((s) => ({ pos: s.pos, color: s.color })),
        angleDeg: fill.angle != null ? fill.angle / 60000 : 0,
        ...(fill.scaled ? { scaled: true } : {}),
        ...(fill.path ? { radial: true, path: fill.path } : {}),
        ...(fill.path && fill.fillTo
          ? {
              center: {
                x: (fill.fillTo.l + (1 - fill.fillTo.r)) / 2,
                y: (fill.fillTo.t + (1 - fill.fillTo.b)) / 2,
              },
            }
          : {}),
        ...(fill.path && fill.tileRect ? { tileRect: fill.tileRect } : {}),
      }
    case 'image': {
      const dataUrl = media?.(fill.mediaRef)
      // Tile natural size: the bitmap's own dpi tag (PowerPoint measured: 75dpi JFIF texture,
      // 150dpi PNG photo); dpi-less bitmaps lay out at 144dpi (page_transparent_bitmap:
      // 94px tile = 0.653in), i.e. 2/3 of a 96dpi unit
      const dpi = fill.tile ? imageDpiFromDataUrl(dataUrl) : undefined
      const pxPerImagePxX = vp.scale * (96 / (dpi?.x ?? 144))
      const pxPerImagePxY = vp.scale * (96 / (dpi?.y ?? 144))
      return {
        kind: 'image',
        dataUrl,
        mode: fill.mode ?? 'stretch',
        ...(fill.alpha != null ? { alpha: fill.alpha } : {}),
        ...(fill.fillRect ? { fillRect: fill.fillRect } : {}),
        ...(fill.duotone ? { duotone: fill.duotone } : {}),
        ...(fill.lum ? { lum: fill.lum } : {}),
        ...(fill.clrChange ? { clrChange: fill.clrChange } : {}),
        ...(fill.biLevel != null ? { biLevel: fill.biLevel } : {}),
        ...(fill.tile
          ? {
              tile: {
                scaleX: pxPerImagePxX * fill.tile.sx,
                scaleY: pxPerImagePxY * fill.tile.sy,
                txPx: emuToPx(fill.tile.tx, vp.scale),
                tyPx: emuToPx(fill.tile.ty, vp.scale),
                algn: fill.tile.algn,
                ...(tileFrame ? { frame: tileFrame } : {}),
              },
            }
          : {}),
      }
    }
    case 'pattern':
      // 8x8 preset mask, one mask pixel per 96dpi pixel (PowerPoint measured on n820786)
      return {
        kind: 'pattern',
        preset: fill.preset,
        fg: fill.fg,
        bg: fill.bg,
        cellPx: 8 * vp.scale,
      }
    default:
      return { kind: 'none' }
  }
}

const isHead = (end: ArrowEnd | undefined): boolean => !!end && end.type !== 'none'

export function resolveStroke(stroke: Stroke | undefined, vp: Viewport): RenderStroke | undefined {
  if (!stroke) return undefined
  const rf = stroke.fill
  let color = '#000000'
  let gradient: RenderStroke['gradient']
  if (rf.type === 'solid') color = rf.color
  else if (rf.type === 'gradient' && rf.stops.length) {
    gradient = {
      stops: rf.stops.map((s) => ({ pos: s.pos, color: s.color })),
      angleDeg: rf.angle != null ? rf.angle / 60000 : 0,
      ...(rf.scaled ? { scaled: true } : {}),
    }
    color = rf.stops[0]!.color
  } else if (rf.type === 'none') return undefined
  // A patterned line is mostly foreground ink, so a solid fg stroke is a far closer
  // approximation than the #000000 fallback (resolveFill renders pattFill the same way).
  // An image-filled line has no colour to borrow — returning undefined beats painting black.
  else if (rf.type === 'pattern') color = rf.fg
  else if (rf.type === 'image') return undefined
  const widthEmu = stroke.width ?? 12700
  const widthPx = Math.max(emuToPx(widthEmu, vp.scale), 0.5)
  const widthPt = widthEmu / EMU_PER_PT
  const dash = dashPreset(stroke.dash, widthPx, stroke.cap)
  const capMap = { flat: 'butt', round: 'round', square: 'square' } as const
  return {
    color,
    widthPx,
    widthPt,
    ...(dash ? { dash } : {}),
    ...(stroke.dash && stroke.dash !== 'solid' ? { dashPreset: stroke.dash } : {}),
    ...(stroke.cap ? { cap: capMap[stroke.cap] } : {}),
    ...(stroke.join ? { join: stroke.join } : {}),
    ...(stroke.compound ? { compound: stroke.compound } : {}),
    ...(isHead(stroke.headEnd) ? { headEnd: stroke.headEnd } : {}),
    ...(isHead(stroke.tailEnd) ? { tailEnd: stroke.tailEnd } : {}),
    ...(gradient ? { gradient } : {}),
  }
}

/** Outer shadow EMU/angle → px offsets (OOXML dir is clockwise, y-down, matching canvas). */
export function resolveGlow(
  glow: import('@genoffice/pptx-engine').GlowEffect | undefined,
  vp: Viewport,
): import('./render-tree').RenderGlow | undefined {
  if (!glow) return undefined
  return { color: glow.color, blurPx: emuToPx(glow.radius, vp.scale) }
}

export function resolveReflection(
  reflection: import('@genoffice/pptx-engine').ReflectionEffect | undefined,
  vp: Viewport,
): import('./render-tree').RenderReflection | undefined {
  if (!reflection) return undefined
  return {
    blurPx: emuToPx(reflection.blurRad, vp.scale),
    startAlpha: reflection.startA,
    endPos: reflection.endPos,
    distPx: emuToPx(reflection.dist, vp.scale),
  }
}

export function resolveShadow(
  shadow: ShadowEffect | undefined,
  vp: Viewport,
): RenderShadow | undefined {
  if (!shadow) return undefined
  const distPx = emuToPx(shadow.dist, vp.scale)
  const rad = (shadow.dirDeg * Math.PI) / 180
  return {
    color: shadow.color,
    blurPx: emuToPx(shadow.blurRad, vp.scale),
    offsetX: Math.cos(rad) * distPx,
    offsetY: Math.sin(rad) * distPx,
    distPx,
    dirDeg: shadow.dirDeg,
    ...(shadow.inner ? { inner: true } : {}),
    ...(shadow.sx != null ? { scaleX: shadow.sx } : {}),
    ...(shadow.sy != null ? { scaleY: shadow.sy } : {}),
    ...(shadow.kxDeg ? { skewXDeg: shadow.kxDeg } : {}),
    ...(shadow.kyDeg ? { skewYDeg: shadow.kyDeg } : {}),
    ...(shadow.algn ? { algn: shadow.algn } : {}),
  }
}

/** Dash and gap lengths of the OOXML presets, in line widths (as PowerPoint draws flat ends). */
const DASHES = new Map<string | undefined, readonly number[]>([
  ['dot', [1, 3]],
  ['sysDot', [1, 1]],
  ['dash', [4, 3]],
  ['sysDash', [3, 1]],
  ['lgDash', [8, 3]],
  ['dashDot', [4, 3, 1, 3]],
  ['sysDashDot', [3, 1, 1, 1]],
  ['lgDashDot', [8, 3, 1, 3]],
  ['lgDashDotDot', [8, 3, 1, 3, 1, 3]],
  ['dashDotDot', [4, 3, 1, 3, 1, 3]],
  ['sysDashDotDot', [3, 1, 1, 1, 1, 1]],
])

/**
 * OOXML preset dash name → canvas dash array. Round and square ends reach half a line width past
 * a dash on both sides: PowerPoint shortens the dash by as much, so that it looks as long as before.
 */
function dashPreset(
  name: string | undefined,
  width: number,
  cap: Stroke['cap'],
): number[] | undefined {
  const reach = cap === 'round' || cap === 'square' ? 1 : 0
  return DASHES.get(name)?.map((n, i) => (i % 2 ? n + reach : n - reach) * width)
}

type Tint = NonNullable<GeometryFill['tint']>

/** What PowerPoint lays over the fill of a shaded part: a grey level, and how much of it. */
const TINTS: Record<Tint, readonly [level: number, amount: number]> = {
  darken: [0, 0.4],
  darkenLess: [0, 50 / 255],
  lighten: [255, 0.4],
  lightenLess: [255, 50 / 255],
}

/** A colour as the render tree holds it (#RRGGBB, #RRGGBBAA or rgba()), its transparency kept. */
function tintColor(color: string, tint: Tint): string {
  const [level, amount] = TINTS[tint]
  const mix = (v: number) => Math.round(v + (level - v) * amount)
  const hex = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(color)
  if (hex)
    return `#${hex[1]!.replace(/../g, (c) => mix(parseInt(c, 16)).toString(16).padStart(2, '0'))}${hex[2] ?? ''}`
  let channel = 0
  return color.replace(/[\d.]+/g, (v) => (channel++ < 3 ? String(mix(Number(v))) : v))
}

function tintFill(fill: RenderFill, tint: Tint): RenderFill {
  if (fill.kind === 'solid') return { ...fill, color: tintColor(fill.color, tint) }
  if (fill.kind === 'gradient')
    return { ...fill, stops: fill.stops.map((s) => ({ ...s, color: tintColor(s.color, tint) })) }
  if (fill.kind === 'pattern')
    return { ...fill, fg: tintColor(fill.fg, tint), bg: tintColor(fill.bg, tint) }
  return fill
}

/** Whether what lies under a fill shows. */
export function seeThrough(fill: RenderFill): boolean {
  if (fill.kind === 'solid') return isSheerColor(fill.color)
  if (fill.kind === 'gradient') return fill.stops.some((s) => isSheerColor(s.color))
  if (fill.kind === 'pattern') return isSheerColor(fill.fg) || isSheerColor(fill.bg)
  return fill.kind === 'image' && (fill.alpha ?? 1) < 1
}

/** Presets whose corners PowerPoint keeps sharp even where the file says round (found by drawing them all) */
const SHARP =
  /^(?:star(?:4|5|8|10|12|16|24|32)|math(?:Plus|Minus|Multiply|Equal|NotEqual)|(?:right|up|down|upDown|leftUp|bentUp|notchedRight|stripedRight)Arrow|(?:left|leftRight|upDown|quad)ArrowCallout|ellipseRibbon2?|chevron|cube|moon|plus)$/

/** The outline of a shape as it is drawn. */
export function outlineStroke(shape: ShapeRenderNode): RenderStroke | undefined {
  const { stroke, presetGeometry } = shape
  const round = stroke && (stroke.join ?? 'round') === 'round'
  return round && presetGeometry && SHARP.test(presetGeometry)
    ? { ...stroke, join: 'miter' }
    : stroke
}

/** One path to fill, by the even-odd rule. */
export interface FillLayer {
  path: string
  fill: RenderFill
  /** It casts the shadow of the shape */
  shadow: boolean
}

/**
 * What to fill of a shape that is drawn from paths, in order. PowerPoint fills the paths of a
 * geometry one by one, so where two of a see-through shape overlap, both are seen. An opaque one
 * starts with its whole outline: it casts the shadow, and leaves no light seam between the parts.
 */
export function fillLayers(shape: ShapeRenderNode): FillLayer[] {
  const outline = shape.fillPathData ?? shape.pathData
  if (!outline || shape.fill.kind === 'none') return []
  const whole = { path: outline, fill: shape.fill, shadow: true }
  if (!shape.fills) return [whole]
  const apart = seeThrough(shape.fill)
  const parts = shape.fills.flatMap(({ path, tint }): FillLayer[] => {
    // a picture cannot be mixed ahead: the shade goes over it
    if (!tint || shape.fill.kind !== 'image')
      return [{ path, fill: tint ? tintFill(shape.fill, tint) : shape.fill, shadow: apart }]
    const [level, amount] = TINTS[tint]
    const veil: RenderFill = {
      kind: 'solid',
      color: `rgba(${level}, ${level}, ${level}, ${amount})`,
    }
    return [
      { path, fill: shape.fill, shadow: apart },
      { path, fill: veil, shadow: false },
    ]
  })
  return apart ? parts : [whole, ...parts]
}
