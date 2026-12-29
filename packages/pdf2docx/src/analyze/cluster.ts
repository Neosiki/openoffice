/**
 * Proximity clustering of rects. A map or a drawing puts tens of thousands of
 * line pieces on one page, so comparing every pair is out of the question.
 *
 * The rects go into a packed tree whose nodes carry the extremes of the rects
 * below them. A cluster grows from its first rect: whatever touches it leaves
 * the tree and is searched around in turn. Every rect is found once, and a
 * branch with nothing left is never entered again, so page-sized rects and
 * thousands of rects in one place cost no more than scattered ones.
 */
import type { Rect } from '../geometry'

/** children per tree node */
const FANOUT = 8

const byKey = (keys: Float64Array) => (a: number, b: number) => keys[a]! - keys[b]! || a - b

/** rect indices laid out so that neighbours in the list are neighbours on the page */
function spatialOrder(boxes: readonly Rect[]): Uint32Array {
  const n = boxes.length
  const xs = new Float64Array(n)
  const ys = new Float64Array(n)
  // an all-Infinity box (a path without a finite point) has no center; any place will do
  const key = (lo: number, hi: number): number => (Number.isFinite(lo + hi) ? lo + hi : 0)
  for (let i = 0; i < n; i++) {
    xs[i] = key(boxes[i]!.x0, boxes[i]!.x1)
    ys[i] = key(boxes[i]!.y0, boxes[i]!.y1)
  }
  const order = Uint32Array.from(boxes, (_, i) => i).sort(byKey(xs))
  const strip = FANOUT * Math.ceil(Math.sqrt(n / FANOUT))
  for (let at = 0; at < n; at += strip) order.subarray(at, at + strip).sort(byKey(ys))
  return order
}

export const clusterRects = (boxes: readonly Rect[], tol: number): Rect[][] =>
  clusterBy(boxes, (box) => box, tol)

/**
 * Groups of items whose rects touch, directly or through others, when each
 * side may be `tol` apart. Groups come in the order of their first item, and
 * items keep their input order inside a group.
 */
export function clusterBy<T>(items: readonly T[], boxOf: (item: T) => Rect, tol: number): T[][] {
  const n = items.length
  if (n === 0) return []
  const boxes = items.map(boxOf)
  const order = spatialOrder(boxes)

  // level 0 = the rects, the last level = one root; `start` = where each level begins
  const start = [0]
  let total = n
  for (let size = n; size > 1;) {
    start.push(total)
    size = Math.ceil(size / FANOUT)
    total += size
  }
  const x0 = new Float64Array(total).fill(Infinity)
  const y0 = new Float64Array(total).fill(Infinity)
  const x1 = new Float64Array(total).fill(-Infinity)
  const y1 = new Float64Array(total).fill(-Infinity)
  /** rects below a node that no cluster has taken yet */
  const left = new Uint32Array(total)
  const parentOf = (node: number, level: number): number =>
    start[level + 1]! + Math.floor((node - start[level]!) / FANOUT)

  for (let i = 0; i < n; i++) {
    const box = boxes[order[i]!]!
    x0[i] = box.x0
    y0[i] = box.y0
    x1[i] = box.x1
    y1[i] = box.y1
    left[i] = 1
  }
  for (let level = 0; level + 1 < start.length; level++) {
    for (let node = start[level]!; node < start[level + 1]!; node++) {
      const up = parentOf(node, level)
      // plain comparisons, not Math.min: a NaN side touches nothing, but it
      // must not hide its neighbours in the node
      if (x0[node]! < x0[up]!) x0[up] = x0[node]!
      if (y0[node]! < y0[up]!) y0[up] = y0[node]!
      if (x1[node]! > x1[up]!) x1[up] = x1[node]!
      if (y1[node]! > y1[up]!) y1[up] = y1[node]!
      left[up]! += left[node]!
    }
  }

  const take = (leaf: number): void => {
    left[leaf] = 0
    for (let level = 0, node = leaf; level + 1 < start.length; level++) {
      node = parentOf(node, level)
      left[node]!--
    }
  }

  const leafOf = new Uint32Array(n)
  for (let i = 0; i < n; i++) leafOf[order[i]!] = i

  /** a node's children are `below[node]` and up to FANOUT - 1 after it, within their level */
  const below = new Int32Array(total)
  const end = new Int32Array(total)
  for (let level = 1; level < start.length; level++) {
    const above = level + 1 < start.length ? start[level + 1]! : total
    for (let node = start[level]!; node < above; node++) {
      below[node] = start[level - 1]! + (node - start[level]!) * FANOUT
      end[node] = Math.min(below[node]! + FANOUT, start[level]!)
    }
  }

  const clusterOf = new Int32Array(n)
  const clusters: T[][] = []
  const open: number[] = []
  for (let first = 0; first < n; first++) {
    const seed = leafOf[first]!
    if (left[seed] === 0) continue
    take(seed)
    const members = [seed]
    for (let m = 0; m < members.length; m++) {
      const at = members[m]!
      clusterOf[order[at]!] = clusters.length
      const ax0 = x0[at]!
      const ay0 = y0[at]!
      const ax1 = x1[at]! + tol
      const ay1 = y1[at]! + tol
      open.push(total - 1)
      while (open.length > 0) {
        const node = open.pop()!
        // the same test for a node as for a rect: extremes that do not touch
        // cannot hold a rect that does
        if (
          left[node] === 0 ||
          !(ax0 <= x1[node]! + tol && x0[node]! <= ax1) ||
          !(ay0 <= y1[node]! + tol && y0[node]! <= ay1)
        )
          continue
        if (node < n) {
          take(node)
          members.push(node)
        } else for (let child = below[node]!; child < end[node]!; child++) open.push(child)
      }
    }
    clusters.push([])
  }
  for (let i = 0; i < n; i++) clusters[clusterOf[i]!]!.push(items[i]!)
  return clusters
}
