/** Files with a 3D model in them, made into the .glb a deck keeps. */
import { beforeAll, describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { glbBounds, glbJson } from '@genoffice/pptx-engine/glb-bounds'
import { Matrix3, Matrix4, Euler, Vector3 } from 'three'
import { MODEL3D_VIEWS, MODEL3D_VIEW_NAMES, viewNamed } from '../src/renderer/model3d/views'
import { MAX_RENDERING_PX, isInsideModel, renderingSize } from '../src/renderer/model3d/scene'
import { toGlb } from '../src/renderer/model3d/to-glb'
import { rotationMatrix } from '@genoffice/pptx-engine/model3d-view'

// of this realm: three asks whether what it is given is an ArrayBuffer
const text = (s: string) => Uint8Array.from(new TextEncoder().encode(s))

beforeAll(() => {
  // three's exporter reads its own blob back, which jsdom's reader does only for blobs of its own
  class Reader {
    result: unknown = null
    onloadend: (() => void) | null = null
    readAsArrayBuffer(blob: Blob) {
      void blob.arrayBuffer().then((b) => {
        this.result = b
        this.onloadend?.()
      })
    }
  }
  Object.assign(globalThis, { FileReader: Reader })
})

/** A tetrahedron 2 wide, 3 tall and 4 deep */
const OBJ = 'v 0 0 0\nv 2 0 0\nv 0 3 0\nv 0 0 4\nf 1 3 2\nf 1 2 4\nf 1 4 3\nf 2 3 4\n'
const FACES = [
  [0, 0, 0, 0, 3, 0, 2, 0, 0],
  [0, 0, 0, 2, 0, 0, 0, 0, 4],
  [0, 0, 0, 0, 0, 4, 0, 3, 0],
  [2, 0, 0, 0, 3, 0, 0, 0, 4],
]
const STL = `solid t\n${FACES.map(
  (f) =>
    `facet normal 0 0 0\nouter loop\nvertex ${f.slice(0, 3).join(' ')}\nvertex ${f.slice(3, 6).join(' ')}\nvertex ${f.slice(6).join(' ')}\nendloop\nendfacet`,
).join('\n')}\nendsolid t\n`
const PLY =
  'ply\nformat ascii 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\n' +
  'element face 4\nproperty list uchar int vertex_indices\nend_header\n' +
  '0 0 0\n2 0 0\n0 3 0\n0 0 4\n3 0 2 1\n3 0 1 3\n3 0 3 2\n3 1 2 3\n'

const threeMf = async () => {
  const zip = new JSZip()
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="r" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
  )
  zip.file(
    '3D/3dmodel.model',
    '<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="2" y="0" z="0"/><vertex x="0" y="3" z="0"/><vertex x="0" y="0" z="4"/></vertices><triangles><triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/><triangle v1="0" v2="3" v3="2"/><triangle v1="1" v2="2" v3="3"/></triangles></mesh></object></resources><build><item objectid="1"/></build></model>',
  )
  return zip.generateAsync({ type: 'uint8array' })
}

describe('files made into a .glb', () => {
  it.each([
    ['obj', async () => text(OBJ)],
    ['stl', async () => text(STL)],
    ['ply', async () => text(PLY)],
    ['3mf', threeMf],
  ] as const)('%s', async (kind, file) => {
    const glb = await toGlb(await file(), kind)
    expect(glbJson(glb)).not.toBeNull()
    expect(glbBounds(glb)?.size.map((v) => Math.round(v * 1000) / 1000)).toEqual([2, 3, 4])
  })

  it('keeps a .glb as it is, byte for byte', async () => {
    const bytes = text('glTF as it came')
    expect(await toGlb(bytes, 'glb')).toBe(bytes)
  })

  it('refuses a file with no model in it, and a 3MF that is no zip', async () => {
    await expect(toGlb(text('# nothing\n'), 'obj')).rejects.toThrow()
    await expect(toGlb(text('not a zip'), '3mf')).rejects.toThrow(/zip/)
  })
})

describe('what a model may load', () => {
  it('is only what is in its own file', () => {
    expect(isInsideModel('blob:genoffice-app://slides/1')).toBe(true)
    expect(isInsideModel('data:image/png;base64,AA')).toBe(true)
    for (const url of ['https://a.example/t.png', 'texture.png', 'file:///C:/t.png', '//a/t.png']) {
      expect(isInsideModel(url)).toBe(false)
    }
  })
})

describe('3D Model Views', () => {
  /** The side of the model that faces the viewer */
  const facing = (name: (typeof MODEL3D_VIEW_NAMES)[number]) =>
    rotationMatrix(MODEL3D_VIEWS[name])[2].map((v) => Math.round(v))
  it('turn the named side to the viewer', () => {
    expect(facing('ribbonModel3dFront')).toEqual([0, 0, 1])
    expect(facing('ribbonModel3dBack').map((v) => v + 0)).toEqual([0, 0, -1])
    expect(facing('ribbonModel3dLeft').map((v) => v + 0)).toEqual([-1, 0, 0])
    expect(facing('ribbonModel3dRight').map((v) => v + 0)).toEqual([1, 0, 0])
    expect(facing('ribbonModel3dTop').map((v) => v + 0)).toEqual([0, 1, 0])
    expect(facing('ribbonModel3dBottom').map((v) => v + 0)).toEqual([0, -1, 0])
  })

  it('show the side they say, with the model upright', () => {
    for (const name of MODEL3D_VIEW_NAMES) {
      const m = rotationMatrix(MODEL3D_VIEWS[name])
      const [x, y, z] = m[2]
      if (name.includes('Above')) expect(y).toBeGreaterThan(0.1)
      if (name.includes('Below')) expect(y).toBeLessThan(-0.1)
      if (/(?:Above|Below)Front/.test(name)) expect(z).toBeGreaterThan(0.5)
      if (/(?:Above|Below)Back/.test(name)) expect(z).toBeLessThan(-0.5)
      if (name.endsWith('Left')) expect(x).toBeLessThan(-0.1)
      if (name.endsWith('Right')) expect(x).toBeGreaterThan(0.1)
    }
  })

  it('are known again from their angles, a turn more or less', () => {
    for (const name of MODEL3D_VIEW_NAMES) expect(viewNamed(MODEL3D_VIEWS[name])).toBe(name)
    expect(viewNamed({ ax: -5400000, ay: 0, az: 21600000 })).toBe('ribbonModel3dBottom')
    expect(viewNamed({ ax: 60000, ay: 0, az: 0 })).toBeNull()
  })

  it('are turned by three.js as the engine turns them', () => {
    const rad = (u: number) => ((u / 60000) * Math.PI) / 180
    for (const { ax, ay, az } of Object.values(MODEL3D_VIEWS)) {
      const three = new Matrix3().setFromMatrix4(
        new Matrix4().makeRotationFromEuler(new Euler(rad(ax), rad(ay), rad(az), 'ZYX')),
      )
      const v = new Vector3(1, 2, 3).applyMatrix3(three).toArray()
      rotationMatrix({ ax, ay, az }).forEach((r, i) =>
        expect(r[0] + 2 * r[1] + 3 * r[2]).toBeCloseTo(v[i]!),
      )
    }
  })
})

it('stores renderings at twice the frame, capped on the longer side', () => {
  expect(renderingSize(300, 200)).toEqual({ width: 600, height: 400 })
  expect(renderingSize(2000, 1000)).toEqual({
    width: MAX_RENDERING_PX,
    height: MAX_RENDERING_PX / 2,
  })
})
