/**
 * How a 3D model is seen: its rotation, where the camera is and how the frame cuts the picture,
 * read from and written to am3d:model3d, with the arithmetic PowerPoint does on them. Pure, so the
 * editor's window, the main process and the tests share it.
 *
 * Measured against PowerPoint 16 (decision 0309):
 *  - am3d:rot turns the model about its x axis first, then y, then z (matrix Rz·Ry·Rx);
 *  - am3d:objViewport: the field of view spans a square of viewportSz, and the frame is cut from
 *    its middle, as far out as the farthest point of the model on each axis. Turning the model
 *    therefore resizes the frame about its centre;
 *  - am3d:winViewport (after Pan & Zoom): the field of view spans the frame's height, whatever
 *    the frame's shape, and turning leaves the frame alone.
 */
import {
  MODEL3D_EMU_PER_METER,
  MODEL3D_FOV,
  NO_ROTATION,
  frameScale,
  readModel3dRotation,
  setModel3dRotationXml,
  type FrameSize,
  type Model3dRotation,
} from './model3d'

export type { FrameSize } from './model3d'

export type Vec3 = [number, number, number]
/** Rows of a rotation */
export type Mat3 = [Vec3, Vec3, Vec3]

/** am3d:camera: EMUs (36,000,000 per meter) and 60,000ths of a degree */
export interface Model3dCamera {
  pos: Vec3
  up: Vec3
  lookAt: Vec3
  fov: number
}

/** am3d:trans without the rotation: meters per model unit, then EMUs */
export interface Model3dPlace {
  unit: number
  preTrans: Vec3
  scale: Vec3
  postTrans: Vec3
}

export interface Model3dView {
  rot: Model3dRotation
  camera: Model3dCamera
  place: Model3dPlace
  /** am3d:objViewport's side in EMUs, or null for am3d:winViewport */
  viewport: number | null
}

/** A new model's viewport, as a part of the slide's width */
export const MODEL3D_VIEWPORT_RATIO = 4 / 9
const DEG = 60000
const TURN = 360 * DEG
/** The narrowest and widest field of view Zoom reaches, in degrees */
const MIN_FOV = 1
const MAX_FOV = 170

const rad = (units: number): number => ((units / DEG) * Math.PI) / 180
const units = (radians: number): number => ((radians * 180) / Math.PI) * DEG
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

// ── XML ────────────────────────────────────────────────────────────────

const tagOf = (xml: string, name: string): string =>
  new RegExp(`<am3d:${name}\\b[^>]*>`).exec(xml)?.[0] ?? ''
const attr = (tag: string, name: string, fallback: number): number => {
  const v = Number(new RegExp(`\\b${name}="(-?\\d+)"`).exec(tag)?.[1] ?? NaN)
  return Number.isFinite(v) ? v : fallback
}
const triple = (tag: string, names: [string, string, string], fallback: Vec3): Vec3 => [
  attr(tag, names[0], fallback[0]),
  attr(tag, names[1], fallback[1]),
  attr(tag, names[2], fallback[2]),
]
const ratio = (xml: string, name: string): number => {
  const tag = tagOf(xml, name)
  return attr(tag, 'n', 1) / (attr(tag, 'd', 1) || 1)
}
const D: [string, string, string] = ['dx', 'dy', 'dz']
const P: [string, string, string] = ['x', 'y', 'z']
const ORIGIN: Vec3 = [0, 0, 0]

const MODEL_EXT = /(<am3d:spPr>\s*<a:xfrm\b[^>]*>[\s\S]*?<a:ext )cx="(\d+)" cy="(\d+)"/
const VIEWPORT = /<am3d:(?:objViewport|winViewport)\b[^>]*\/>/

/** The view stored in a model's XML. `frame` is the frame now, when it was resized since. */
export function readModel3dView(xml: string, frame?: FrameSize): Model3dView {
  const own = MODEL_EXT.exec(xml)
  const size = attr(tagOf(xml, 'objViewport'), 'viewportSz', 0)
  return {
    rot: readModel3dRotation(xml),
    camera: {
      pos: triple(tagOf(xml, 'pos'), P, [0, 0, MODEL3D_EMU_PER_METER * 2]),
      up: triple(tagOf(xml, 'up'), D, [0, MODEL3D_EMU_PER_METER, 0]),
      lookAt: triple(tagOf(xml, 'lookAt'), P, ORIGIN),
      fov: attr(tagOf(xml, 'perspective'), 'fov', MODEL3D_FOV),
    },
    place: {
      unit: ratio(xml, 'meterPerModelUnit'),
      preTrans: triple(tagOf(xml, 'preTrans'), D, ORIGIN),
      scale: [ratio(xml, 'sx'), ratio(xml, 'sy'), ratio(xml, 'sz')],
      postTrans: triple(tagOf(xml, 'postTrans'), D, ORIGIN),
    },
    viewport: size
      ? size * (own && frame ? frameScale({ cx: Number(own[2]), cy: Number(own[3]) }, frame) : 1)
      : null,
  }
}

/** What a command changes of a view; `frame` is the size the model's frame has afterwards. */
export interface Model3dViewChange {
  rot?: Model3dRotation
  camera?: Model3dCamera
  viewport?: number | null
  frame?: FrameSize
}

const point = (name: string, [x, y, z]: Vec3, names: [string, string, string]): string =>
  `<am3d:${name} ${names[0]}="${Math.round(x)}" ${names[1]}="${Math.round(y)}" ${names[2]}="${Math.round(z)}"/>`

export function setModel3dViewXml(xml: string, change: Model3dViewChange): string {
  let out = change.rot ? setModel3dRotationXml(xml, change.rot) : xml
  const { camera, viewport, frame } = change
  if (camera) {
    out = out.replace(
      /<am3d:camera>[\s\S]*?<\/am3d:camera>/,
      () =>
        `<am3d:camera>${point('pos', camera.pos, P)}${point('up', camera.up, D)}` +
        `${point('lookAt', camera.lookAt, P)}<am3d:perspective fov="${Math.round(camera.fov)}"/></am3d:camera>`,
    )
  }
  if (viewport !== undefined) {
    out = out.replace(
      VIEWPORT,
      viewport === null
        ? '<am3d:winViewport/>'
        : `<am3d:objViewport viewportSz="${Math.max(1, Math.round(viewport))}"/>`,
    )
  }
  if (frame) {
    out = out.replace(
      MODEL_EXT,
      (_m, head: string) => `${head}cx="${Math.round(frame.cx)}" cy="${Math.round(frame.cy)}"`,
    )
  }
  return out
}

// ── Turning ────────────────────────────────────────────────────────────

const multiply = (a: Mat3, b: Mat3): Mat3 =>
  a.map((row) =>
    [0, 1, 2].map((c) => row[0] * b[0][c]! + row[1] * b[1][c]! + row[2] * b[2][c]!),
  ) as Mat3
const apply = (m: Mat3, v: Vec3): Vec3 =>
  m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) as Vec3
const about = {
  x: (a: number): Mat3 => [
    [1, 0, 0],
    [0, Math.cos(a), -Math.sin(a)],
    [0, Math.sin(a), Math.cos(a)],
  ],
  y: (a: number): Mat3 => [
    [Math.cos(a), 0, Math.sin(a)],
    [0, 1, 0],
    [-Math.sin(a), 0, Math.cos(a)],
  ],
  z: (a: number): Mat3 => [
    [Math.cos(a), -Math.sin(a), 0],
    [Math.sin(a), Math.cos(a), 0],
    [0, 0, 1],
  ],
}

export const rotationMatrix = ({ ax, ay, az }: Model3dRotation): Mat3 =>
  multiply(about.z(rad(az)), multiply(about.y(rad(ay)), about.x(rad(ax))))

/** An angle from 0 up to a full turn, as PowerPoint gives it */
export const wholeTurn = (angle: number): number => ((Math.round(angle) % TURN) + TURN) % TURN

const apart = (a: number, b: number): number => {
  const d = wholeTurn(a - b)
  return Math.min(d, TURN - d)
}

/** The angles of a rotation. Two sets of them always say the same: the one nearer `near` is given. */
function anglesOf(m: Mat3, near: Model3dRotation): Model3dRotation {
  const sin = clamp(-m[2][0], -1, 1)
  const whole = (x: number, y: number, z: number): Model3dRotation => ({
    ax: wholeTurn(units(x)),
    ay: wholeTurn(units(y)),
    az: wholeTurn(units(z)),
  })
  if (Math.abs(sin) > 1 - 1e-9) {
    // seen along the y axis x and z turn alike: z stays, and x has all of it
    const z = rad(near.az)
    const x = sin > 0 ? z + Math.atan2(m[0][1], m[0][2]) : -z + Math.atan2(-m[0][1], -m[0][2])
    return whole(x, Math.asin(sin), z)
  }
  const [x, y, z] = [Math.atan2(m[2][1], m[2][2]), Math.asin(sin), Math.atan2(m[1][0], m[0][0])]
  const [one, other] = [whole(x, y, z), whole(x + Math.PI, Math.PI - y, z + Math.PI)]
  const far = (r: Model3dRotation) =>
    apart(r.ax, near.ax) + apart(r.ay, near.ay) + apart(r.az, near.az)
  return far(one) <= far(other) ? one : other
}

/**
 * The model turned as it is seen: `right` degrees about the upright axis of the screen, the side
 * facing the viewer going right, and `down` degrees about the level one, its top coming forward.
 */
export const turnedBy = (rot: Model3dRotation, right: number, down: number): Model3dRotation =>
  anglesOf(
    multiply(about.y(rad(right * DEG)), multiply(about.x(rad(down * DEG)), rotationMatrix(rot))),
    rot,
  )

// ── The frame ──────────────────────────────────────────────────────────

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const along = (v: Vec3, k: number): Vec3 => [v[0] * k, v[1] * k, v[2] * k]
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const normal = (v: Vec3, fallback: Vec3): Vec3 => {
  const n = Math.hypot(...v)
  return n > 0 ? along(v, 1 / n) : fallback
}

/** The camera's own axes: right, up, and backwards, away from what it looks at */
function cameraAxes({ pos, up, lookAt }: Model3dCamera): Mat3 {
  const back = normal(sub(pos, lookAt), [0, 0, 1])
  const right = normal(cross(up, back), [1, 0, 0])
  return [right, cross(back, right), back]
}

const halfTan = (fov: number): number => Math.tan(rad(fov) / 2)

/**
 * The frame that holds the whole model at `view`: symmetric about the middle of the picture, out to
 * its farthest point each way. `points` are x, y, z in model units. Null when nothing is in sight or
 * the view has no viewport to measure in.
 */
export function fittedFrame(points: ArrayLike<number>, view: Model3dView): FrameSize | null {
  const { viewport, camera, place } = view
  if (viewport === null) return null
  // model units to camera space in one matrix: this runs over every vertex while the model turns
  const axes = cameraAxes(camera)
  const turn = multiply(axes, rotationMatrix(view.rot))
  const s = place.scale
  const k = place.unit * MODEL3D_EMU_PER_METER
  const [r0, r1, r2] = turn.map((r) => [r[0] * s[0] * k, r[1] * s[1] * k, r[2] * s[2] * k]) as Mat3
  const shift = add(
    apply(turn, [place.preTrans[0] * s[0], place.preTrans[1] * s[1], place.preTrans[2] * s[2]]),
    apply(axes, sub(place.postTrans, camera.pos)),
  )
  let w = 0
  let h = 0
  for (let i = 0; i + 2 < points.length; i += 3) {
    const x = points[i]!
    const y = points[i + 1]!
    const z = points[i + 2]!
    const depth = -(r2[0] * x + r2[1] * y + r2[2] * z + shift[2])
    if (!(depth > 0)) continue
    w = Math.max(w, Math.abs(r0[0] * x + r0[1] * y + r0[2] * z + shift[0]) / depth)
    h = Math.max(h, Math.abs(r1[0] * x + r1[1] * y + r1[2] * z + shift[1]) / depth)
  }
  if (!(w > 0) || !(h > 0)) return null
  const scale = viewport / halfTan(camera.fov)
  return { cx: Math.max(1, Math.round(w * scale)), cy: Math.max(1, Math.round(h * scale)) }
}

/** The upright field of view a frame `cy` tall shows, in degrees */
export const uprightFov = (view: Model3dView, cy: number): number =>
  (2 *
    Math.atan(halfTan(view.camera.fov) * (view.viewport === null ? 1 : cy / view.viewport)) *
    180) /
  Math.PI

// ── Pan & Zoom ─────────────────────────────────────────────────────────

/** The same picture with the field of view given for the frame, which is how a panned one is kept */
const framed = (view: Model3dView, cy: number): Model3dView => ({
  ...view,
  camera: { ...view.camera, fov: uprightFov(view, cy) * DEG },
  viewport: null,
})

/** The model moved in its frame by `dx`, `dy` EMUs: the camera slides the other way. */
export function pannedView(
  view: Model3dView,
  frame: FrameSize,
  dx: number,
  dy: number,
): Model3dView {
  const out = framed(view, frame.cy)
  const { camera } = out
  const [right, up] = cameraAxes(camera)
  const distance = Math.hypot(...sub(camera.pos, camera.lookAt)) || MODEL3D_EMU_PER_METER
  const perEmu = (2 * distance * halfTan(camera.fov)) / frame.cy
  const shift = add(along(right, -dx * perEmu), along(up, dy * perEmu))
  return {
    ...out,
    camera: { ...camera, pos: add(camera.pos, shift), lookAt: add(camera.lookAt, shift) },
  }
}

/** The model `factor` times as large in its frame */
export function zoomedView(view: Model3dView, frame: FrameSize, factor: number): Model3dView {
  const out = framed(view, frame.cy)
  const half = Math.atan(halfTan(out.camera.fov) / factor)
  const fov = clamp((half * 360) / Math.PI, MIN_FOV, MAX_FOV) * DEG
  return { ...out, camera: { ...out.camera, fov } }
}

const FRONT = (cameraZ: number): Model3dCamera => ({
  pos: [0, 0, cameraZ],
  up: [0, MODEL3D_EMU_PER_METER, 0],
  lookAt: [0, 0, 0],
  fov: MODEL3D_FOV,
})

/** A new model as PowerPoint first shows it: from the front, `viewport` EMUs across */
export const newModel3dView = (
  { unit, preTrans, cameraZ }: { unit: number; preTrans: Vec3; cameraZ: number },
  viewport: number,
): Model3dView => ({
  rot: NO_ROTATION,
  camera: FRONT(cameraZ),
  place: { unit, preTrans, scale: [1, 1, 1], postTrans: [0, 0, 0] },
  viewport,
})

/** Looked at from the front again, `viewport` across; the model keeps its size when it is not given */
export function resetView(
  view: Model3dView,
  frame: FrameSize,
  cameraZ: number,
  viewport?: number,
): Model3dView {
  const distance = Math.hypot(...sub(view.camera.pos, view.camera.lookAt)) || cameraZ
  // a panned view shows `cy` over its field of view: the square that shows the model as large
  const kept =
    view.viewport ??
    (frame.cy * halfTan(MODEL3D_FOV) * cameraZ) / (halfTan(view.camera.fov) * distance)
  return {
    ...view,
    rot: NO_ROTATION,
    camera: FRONT(cameraZ),
    viewport: viewport ?? kept,
  }
}
