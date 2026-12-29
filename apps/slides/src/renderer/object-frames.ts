/**
 * Several objects selected at once each keep a frame of their own (PowerPoint). A handle of one of them
 * resizes or turns the others with it, each where it stands: by the same proportion from the edge
 * across, by the same angle about its own center.
 */
export interface Placed {
  /** center, in the coordinates of the parent */
  x: number
  y: number
  w: number
  h: number
  /** degrees */
  rotation: number
}

/** The side a handle pulls: -1 the left or top one, 1 the right or bottom one, 0 neither */
export function pulledSides(anchor: string | null): { x: -1 | 0 | 1; y: -1 | 0 | 1 } {
  const has = (side: string) => !!anchor?.includes(side)
  return {
    x: has('left') ? -1 : has('right') ? 1 : 0,
    y: has('top') ? -1 : has('bottom') ? 1 : 0,
  }
}

/** Where one object goes while another is pulled from `from` to `to` by `anchor` */
export function follow(
  start: Placed,
  from: Placed,
  to: Placed,
  anchor: string | null,
  { centered = false, keepRatio = false }: { centered?: boolean; keepRatio?: boolean } = {},
): Placed {
  if (anchor === 'rotater') {
    return { ...start, rotation: start.rotation + to.rotation - from.rotation }
  }
  let kx = from.w > 0 ? to.w / from.w : 1
  let ky = from.h > 0 ? to.h / from.h : 1
  const side = pulledSides(anchor)
  // at a corner, one that keeps its proportions goes by the larger change
  if (keepRatio && side.x && side.y) kx = ky = Math.abs(kx - 1) > Math.abs(ky - 1) ? kx : ky
  const w = start.w * kx
  const h = start.h * ky
  const dx = centered ? 0 : (side.x * (w - start.w)) / 2
  const dy = centered ? 0 : (side.y * (h - start.h)) / 2
  const a = (start.rotation * Math.PI) / 180
  return {
    x: start.x + dx * Math.cos(a) - dy * Math.sin(a),
    y: start.y + dx * Math.sin(a) + dy * Math.cos(a),
    w,
    h,
    rotation: start.rotation,
  }
}
