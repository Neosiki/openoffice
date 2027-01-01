/** Glyphs of the 3D Model tab, in the line and on the grid of icons.tsx. */
import { rotationMatrix, type Vec3 } from '@genoffice/pptx-engine/model3d-view'
import { MODEL3D_VIEWS, MODEL3D_VIEW_NAMES, type Model3dViewName } from '../model3d/views'
import { IconGlyph } from './icons'

/** A chair, which looks different from every side: the middle and the half sides of its two blocks */
const CHAIR: ReadonlyArray<readonly [Vec3, Vec3]> = [
  [
    [0, -4.2, 0.4],
    [5.6, 2, 5.8],
  ],
  [
    [0, 2.7, -4],
    [5.6, 4.9, 1.4],
  ],
]

function chairFrom(name: Model3dViewName): string {
  const m = rotationMatrix(MODEL3D_VIEWS[name])
  const seen = (v: Vec3): Vec3 => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) as Vec3
  const faces: Array<{ depth: number; front: boolean; d: string }> = []
  for (const [middle, half] of CHAIR) {
    for (const axis of [0, 1, 2] as const) {
      for (const side of [1, -1]) {
        const out = [0, 0, 0] as Vec3
        out[axis] = side
        if (seen(out)[2] < 1e-6) continue
        const [u, v] = [(axis + 1) % 3, (axis + 2) % 3] as [0 | 1 | 2, 0 | 1 | 2]
        const corners = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([a, b]) => {
          const p = [...middle] as Vec3
          p[axis] += side * half[axis]
          p[u] += a! * half[u]
          p[v] += b! * half[v]
          return seen(p)
        })
        faces.push({
          depth: corners.reduce((sum, c) => sum + c[2], 0),
          front: axis === 2 && side === 1,
          d: `M ${corners.map((c) => `${(12 + c[0]).toFixed(2)} ${(12 - c[1]).toFixed(2)}`).join(' L ')} z`,
        })
      }
    }
  }
  return faces
    .sort((a, b) => a.depth - b.depth)
    .map(
      ({ d, front }) =>
        `<path d="${d}" fill="var(--surface, #fff)"/>` +
        (front ? `<path d="${d}" fill="currentColor" fill-opacity="0.16" stroke="none"/>` : ''),
    )
    .join('')
}

const CUBE =
  '<path d="M 12 8.4 l 3.1 1.8 v 3.6 L 12 15.6 l -3.1 -1.8 v -3.6 z M 12 12 l 3.1 -1.8 M 12 12 8.9 10.2 M 12 12 v 3.6"/>'

const GLYPHS: Record<string, string> = {
  ...Object.fromEntries(MODEL3D_VIEW_NAMES.map((name) => [name, chairFrom(name)])),
  reset: `${CUBE}<path d="M 19.4 12 a 7.4 7.4 0 1 1 -2.3 -5.3 M 17.4 3.8 v 3.2 h -3.2"/>`,
  resetSize: `${CUBE}<path d="M 4.6 8 V 4.6 H 8 M 4.6 4.6 7.6 7.6 M 19.4 16 v 3.4 H 16 M 19.4 19.4 l -3 -3"/>`,
  panZoom:
    '<path d="M 9.8 4.6 v 10.4 M 4.6 9.8 H 15 M 8.2 6.2 l 1.6 -1.6 1.6 1.6 M 8.2 13.4 l 1.6 1.6 1.6 -1.6 M 6.2 8.2 l -1.6 1.6 1.6 1.6 M 13.4 8.2 l 1.6 1.6 -1.6 1.6"/>' +
    '<circle cx="16.4" cy="16.4" r="2.6"/><path d="m 18.3 18.3 1.6 1.6"/>',
}

export type Model3dGlyph = Model3dViewName | 'reset' | 'resetSize' | 'panZoom'

export function Model3dIcon({ name, size }: { name: Model3dGlyph; size?: number }) {
  return <IconGlyph body={GLYPHS[name]!} size={size} />
}
