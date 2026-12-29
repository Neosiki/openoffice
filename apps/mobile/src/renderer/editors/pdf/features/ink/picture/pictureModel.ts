// Pictures on a page (photos the person put there), without React: where each one stands, what a
// drag of its frame makes of that, and the edit ops that write it down.
//
// The file knows a picture as a box turned about its centre in PDF user space (ipc.ts
// PicturePlace: y up, degrees counter-clockwise, the page's /Rotate not applied). On screen it is
// a frame in page view units at 100% (y down, the page as shown, degrees clockwise), so a drag
// goes where the finger goes on a turned page too.
import {
  geomDispSize,
  pdfToView,
  viewToPdf,
  type PageGeom,
} from '../../../../../../../../pdf/src/renderer/annotations'
import {
  savedAnnotKey,
  type SavedOtherAnnot,
} from '../../../../../../../../pdf/src/renderer/edit-state'
import type { DrawingInput, PicturePlace } from '../../../../../../../../pdf/src/shared/ipc'
import type { PdfRect, SavedPictureRead } from '../../../../../../../../pdf/src/shared/saved-annots'
import type { EditSnapshot, Op } from '../../../edit/types'

export type PictureDrawing = Extract<DrawingInput, { kind: 'picture' }>

/** One picture as it stands now. */
export interface PictureItem {
  /** Stable within the session: `p:<drawing id>` or `p:s<object number>`. */
  readonly key: string
  readonly pageIndex: number
  readonly place: PicturePlace
  readonly locked: boolean
  readonly source:
    | { readonly kind: 'pending'; readonly id: string; readonly drawing: PictureDrawing }
    /** `moved`: the page bitmap still shows it where the file has it. */
    | { readonly kind: 'saved'; readonly annot: SavedPictureRead; readonly moved: boolean }
}

/** The page's pictures, bottom to top: the file's (deleted ones left out), then the new ones. */
export function picturesOn(
  pageIndex: number,
  edits: Pick<EditSnapshot, 'drawings' | 'annotDeletes' | 'pictureMoves'>,
  saved: readonly SavedPictureRead[] | undefined,
): PictureItem[] {
  const gone = new Set(edits.annotDeletes.map((d) => savedAnnotKey(d.annot)))
  const moves = new Map((edits.pictureMoves ?? []).map((m) => [savedAnnotKey(m.annot), m]))
  const out: PictureItem[] = []
  for (const annot of saved ?? []) {
    const id = savedAnnotKey(annot)
    if (annot.pageIndex !== pageIndex || gone.has(id)) continue
    const move = moves.get(id)
    out.push({
      key: `p:s${annot.objNum}`,
      pageIndex,
      place: move ?? annot,
      locked: annot.locked === true,
      source: { kind: 'saved', annot, moved: move !== undefined },
    })
  }
  for (const { id, input } of edits.drawings) {
    if (input.kind !== 'picture' || input.pageIndex !== pageIndex) continue
    out.push({
      key: `p:${id}`,
      pageIndex,
      place: input,
      locked: false,
      source: { kind: 'pending', id, drawing: input },
    })
  }
  return out
}

// ── the frame on screen ─────────────────────────────────────────────────────

/** A turned box in page view units; `deg` clockwise. */
export interface PictureFrame {
  readonly cx: number
  readonly cy: number
  readonly w: number
  readonly h: number
  readonly deg: number
}

/** (-180, 180] */
const halfTurn = (deg: number): number => {
  const d = ((deg % 360) + 360) % 360
  return d > 180 ? d - 360 : d
}

export function frameOf({ box, angle }: PicturePlace, geom: PageGeom): PictureFrame {
  const [x1, y1, x2, y2] = box
  const [cx, cy] = pdfToView(geom, (x1 + x2) / 2, (y1 + y2) / 2)
  const unit = geom.userUnit ?? 1
  const [w, h] = [Math.abs(x2 - x1) * unit, Math.abs(y2 - y1) * unit]
  // the page turns clockwise, the picture's own angle counts the other way
  return { cx, cy, w, h, deg: halfTurn(geom.rot - angle) }
}

export function placeOf({ cx, cy, w, h, deg }: PictureFrame, geom: PageGeom): PicturePlace {
  const [x, y] = viewToPdf(geom, cx, cy)
  const unit = geom.userUnit ?? 1
  const [hw, hh] = [w / unit / 2, h / unit / 2]
  return { box: [x - hw, y - hh, x + hw, y + hh], angle: halfTurn(geom.rot - deg) }
}

/** A point given from the frame's centre along its own sides, in page view units. */
const fromCentre = (f: PictureFrame, x: number, y: number): [number, number] => {
  const rad = (f.deg * Math.PI) / 180
  const [cos, sin] = [Math.cos(rad), Math.sin(rad)]
  return [f.cx + x * cos - y * sin, f.cy + x * sin + y * cos]
}

/** The same the other way round. */
const toCentre = (f: PictureFrame, x: number, y: number): [number, number] => {
  const rad = (f.deg * Math.PI) / 180
  const [cos, sin] = [Math.cos(rad), Math.sin(rad)]
  const [dx, dy] = [x - f.cx, y - f.cy]
  return [dx * cos + dy * sin, dy * cos - dx * sin]
}

/** The picture's own corners, clockwise from its top left. */
export const FRAME_CORNERS = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'] as const
export type FrameCorner = (typeof FRAME_CORNERS)[number]
export const CORNER_SIGN: Readonly<Record<FrameCorner, readonly [number, number]>> = {
  topLeft: [-1, -1],
  topRight: [1, -1],
  bottomRight: [1, 1],
  bottomLeft: [-1, 1],
}

export const cornerAt = (f: PictureFrame, corner: FrameCorner): [number, number] => {
  const [sx, sy] = CORNER_SIGN[corner]
  return fromCentre(f, (sx * f.w) / 2, (sy * f.h) / 2)
}

export const frameHolds = (f: PictureFrame, x: number, y: number): boolean => {
  const [dx, dy] = toCentre(f, x, y)
  return Math.abs(dx) <= f.w / 2 && Math.abs(dy) <= f.h / 2
}

/** The page area the turned picture takes up, PDF user space. */
export function turnedBounds({ box, angle }: PicturePlace): PdfRect {
  const [x1, y1, x2, y2] = box
  const rad = (angle * Math.PI) / 180
  const [cos, sin] = [Math.abs(Math.cos(rad)), Math.abs(Math.sin(rad))]
  const [w, h] = [Math.abs(x2 - x1), Math.abs(y2 - y1)]
  const [hw, hh] = [(cos * w + sin * h) / 2, (sin * w + cos * h) / 2]
  const [cx, cy] = [(x1 + x2) / 2, (y1 + y2) / 2]
  return [cx - hw, cy - hh, cx + hw, cy + hh]
}

// ── dragging it ─────────────────────────────────────────────────────────────

/** Shortest side a picture can be dragged to, page view units: still wide enough to hold. */
export const MIN_PICTURE_SIDE = 16

/** Turns this near a quarter turn are taken for it. */
const SQUARE_DEG = 4

/** Moved by (dx, dy); its centre stays on the page, so it can always be reached again. */
export function moveFrame(f: PictureFrame, dx: number, dy: number, geom: PageGeom): PictureFrame {
  const { width, height } = geomDispSize(geom)
  return {
    ...f,
    cx: Math.min(Math.max(f.cx + dx, 0), width),
    cy: Math.min(Math.max(f.cy + dy, 0), height),
  }
}

/** One corner dragged to (x, y): the opposite one stays and the picture keeps its shape. */
export function resizeFrame(
  f: PictureFrame,
  corner: FrameCorner,
  x: number,
  y: number,
): PictureFrame {
  const [sx, sy] = CORNER_SIGN[corner]
  const [px, py] = toCentre(f, x, y)
  // from the fixed corner to the finger, along the picture's diagonal
  const [ax, ay] = [px * sx + f.w / 2, py * sy + f.h / 2]
  const along = (ax * f.w + ay * f.h) / (f.w * f.w + f.h * f.h)
  const least = Math.min(1, MIN_PICTURE_SIDE / Math.min(f.w, f.h))
  const k = Math.max(along, least)
  const [cx, cy] = fromCentre(f, (sx * f.w * (k - 1)) / 2, (sy * f.h * (k - 1)) / 2)
  return { ...f, cx, cy, w: f.w * k, h: f.h * k }
}

/** Turned so that its top points to (x, y), straightened when nearly upright or on its side. */
export function turnFrame(f: PictureFrame, x: number, y: number): PictureFrame {
  if (Math.hypot(x - f.cx, y - f.cy) < 1) return f
  const deg = (Math.atan2(y - f.cy, x - f.cx) * 180) / Math.PI + 90
  const square = Math.round(deg / 90) * 90
  return { ...f, deg: halfTurn(Math.abs(deg - square) <= SQUARE_DEG ? square : deg) }
}

/** Two fingers: scaled by `k` and turned by `deg` about its centre, which moved by (dx, dy). */
export function pinchFrame(
  f: PictureFrame,
  by: { readonly k: number; readonly deg: number; readonly dx: number; readonly dy: number },
  geom: PageGeom,
): PictureFrame {
  const k = Math.max(by.k, Math.min(1, MIN_PICTURE_SIDE / Math.min(f.w, f.h)))
  const turned = f.deg + by.deg
  const square = Math.round(turned / 90) * 90
  const deg = halfTurn(Math.abs(turned - square) <= SQUARE_DEG ? square : turned)
  return moveFrame({ ...f, w: f.w * k, h: f.h * k, deg }, by.dx, by.dy, geom)
}

/** A part of the upright picture, as shares of its width and height from its top left. */
export interface PictureCrop {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

/** Where a point lies in the picture, as shares of its width and height from its top left. */
export const shareAt = (f: PictureFrame, x: number, y: number): [number, number] => {
  const [dx, dy] = toCentre(f, x, y)
  return [dx / f.w + 0.5, dy / f.h + 0.5]
}

export const WHOLE_PICTURE: PictureCrop = { left: 0, top: 0, right: 1, bottom: 1 }

/** The crop with one of its corners dragged to a share of the picture; what is left can be held. */
export function dragCrop(
  crop: PictureCrop,
  corner: FrameCorner,
  [x, y]: readonly [number, number],
  f: PictureFrame,
): PictureCrop {
  const [sx, sy] = CORNER_SIGN[corner]
  const [w, h] = [Math.min(1, MIN_PICTURE_SIDE / f.w), Math.min(1, MIN_PICTURE_SIDE / f.h)]
  return {
    left: sx < 0 ? Math.max(0, Math.min(x, crop.right - w)) : crop.left,
    right: sx > 0 ? Math.min(1, Math.max(x, crop.left + w)) : crop.right,
    top: sy < 0 ? Math.max(0, Math.min(y, crop.bottom - h)) : crop.top,
    bottom: sy > 0 ? Math.min(1, Math.max(y, crop.top + h)) : crop.bottom,
  }
}

/** The frame of what a crop leaves: that part of the picture stays where it was. */
export function cropFrame(f: PictureFrame, crop: PictureCrop): PictureFrame {
  const [cx, cy] = fromCentre(
    f,
    ((crop.left + crop.right - 1) * f.w) / 2,
    ((crop.top + crop.bottom - 1) * f.h) / 2,
  )
  return { ...f, cx, cy, w: f.w * (crop.right - crop.left), h: f.h * (crop.bottom - crop.top) }
}

/**
 * Where a new picture stands: upright in the middle of the part of the page on screen
 * (`visible`, page view units), at most 60% as wide and half as tall as that, and no larger than
 * its own pixels.
 */
export function firstFrame(
  image: { readonly width: number; readonly height: number },
  visible: {
    readonly x: number
    readonly y: number
    readonly width: number
    readonly height: number
  },
): PictureFrame {
  const k = Math.min(1, (visible.width * 0.6) / image.width, (visible.height * 0.5) / image.height)
  return {
    cx: visible.x + visible.width / 2,
    cy: visible.y + visible.height / 2,
    w: image.width * k,
    h: image.height * k,
    deg: 0,
  }
}

// ── writing it down ─────────────────────────────────────────────────────────

const savedPictureOf = (a: SavedPictureRead): SavedOtherAnnot => ({
  pageIndex: a.pageIndex,
  objNum: a.objNum,
  type: 'stamp',
  rect: [...a.rect],
  ...(a.locked ? { locked: true as const } : {}),
})

export const placePictureOp = ({ source }: PictureItem, { box, angle }: PicturePlace): Op =>
  source.kind === 'pending'
    ? { op: 'patchPicture', id: source.id, patch: { box, angle } }
    : { op: 'placeSavedPicture', annot: savedPictureOf(source.annot), box, angle }

export const deletePictureOp = ({ source }: PictureItem): Op =>
  source.kind === 'pending'
    ? { op: 'removeDrawing', id: source.id }
    : { op: 'deleteSavedAnnot', annot: savedPictureOf(source.annot) }

/** The picture itself changes (a crop): a saved one is written anew, and the old one goes. */
export function replacePictureOp(
  { source, pageIndex }: PictureItem,
  image: Pick<PictureDrawing, 'image' | 'format'>,
  { box, angle }: PicturePlace,
): Op {
  if (source.kind === 'pending')
    return { op: 'patchPicture', id: source.id, patch: { ...image, box, angle } }
  const drawing: PictureDrawing = { kind: 'picture', pageIndex, ...image, box, angle }
  return {
    op: 'rewriteSavedAnnot',
    annot: savedPictureOf(source.annot),
    drawings: [drawing],
  }
}
