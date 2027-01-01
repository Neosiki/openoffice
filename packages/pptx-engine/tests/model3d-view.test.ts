/** How a 3D model is framed, turned, panned and zoomed, against what PowerPoint did with one. */
import { describe, expect, it } from 'vitest'
import {
  addModel3d,
  createBlankPptx,
  model3dViewOf,
  openPptx,
  savePptx,
  setModel3dView,
  type PictureElement,
} from '../src/index'
import { MODEL3D_EMU_PER_METER, MODEL3D_FOV, model3dFraming, model3dXml } from '../src/model3d'
import {
  fittedFrame,
  pannedView,
  readModel3dView,
  resetView,
  rotationMatrix,
  setModel3dViewXml,
  turnedBy,
  uprightFov,
  zoomedView,
  type Model3dView,
} from '../src/model3d-view'
import ppt from './ppt-model3d.json'

const DEG = 60000
const EMU_PER_PT = 12700
const rot = (x: number, y: number, z: number) => ({ ax: x * DEG, ay: y * DEG, az: z * DEG })
const bounds = { center: [0, 0.5, 0], size: [2, 1.6, 1] } as {
  center: [number, number, number]
  size: [number, number, number]
}
const xml = (viewport?: number, cx = 4230238, cy = 3384189) =>
  model3dXml({
    id: 2,
    name: 'm',
    offset: { x: 0, y: 0, cx, cy },
    modelRId: 'rId1',
    posterRId: 'rId2',
    bounds,
    ...(viewport ? { viewport } : {}),
  })
const front = readModel3dView(xml(ppt.viewport))
const turned = (r: number[]): Model3dView => ({ ...front, rot: rot(r[0]!, r[1]!, r[2]!) })

describe('the frame of a turned model', () => {
  // In these PowerPoint's frame is up to 4% larger than the model it draws, which is as large as ours
  const loose = new Set(['10,0,0', '30,0,0', '60,0,0', '90,0,0', '0,45,30', '-20,70,35'])
  it.each(ppt.turned.map((t) => [t.rot.join(','), t] as const))('%s', (name, t) => {
    const f = fittedFrame(ppt.points, turned(t.rot))!
    const [w, h] = [f.cx / EMU_PER_PT, f.cy / EMU_PER_PT]
    for (const [ours, theirs] of [
      [w, t.frame[0]!],
      [h, t.frame[1]!],
    ] as const) {
      if (loose.has(name)) {
        expect(ours).toBeLessThan(theirs + 0.1)
        expect(ours / theirs).toBeGreaterThan(0.955)
      } else expect(Math.abs(ours - theirs)).toBeLessThan(0.1)
    }
  })

  it('has no frame of its own once panned', () => {
    expect(fittedFrame(ppt.points, { ...front, viewport: null })).toBeNull()
  })
})

describe('the view in the XML', () => {
  it('reads what is written, and the viewport of a frame resized since', () => {
    expect(front.viewport).toBe(ppt.viewport)
    expect(front.camera).toEqual({
      pos: [0, 0, model3dFraming(bounds).cameraZ],
      up: [0, MODEL3D_EMU_PER_METER, 0],
      lookAt: [0, 0, 0],
      fov: MODEL3D_FOV,
    })
    expect(front.place.unit).toBe(0.5)
    expect(front.place.preTrans).toEqual([0, -9000000, 0])
    // twice as wide, half as tall: the model halves
    expect(
      readModel3dView(xml(ppt.viewport), { cx: 8460476, cy: 1692094 }).viewport! / ppt.viewport,
    ).toBeCloseTo(0.5, 3)
  })

  it('a panned view goes to am3d:winViewport and back', () => {
    const frame = { cx: 4230238, cy: 3384189 }
    const panned = pannedView(front, frame, 0, 0)
    const out = setModel3dViewXml(xml(ppt.viewport), { ...panned, frame })
    expect(out).toContain('<am3d:winViewport/>')
    // PowerPoint wrote 1740494 for this very frame
    expect(Number(/fov="(\d+)"/.exec(out)![1])).toBeCloseTo(1740494, -2)
    const reset = resetView(readModel3dView(out), frame, front.camera.pos[2])
    expect(reset.viewport! / ppt.viewport).toBeCloseTo(1, 3)
    expect(setModel3dViewXml(out, reset)).toMatch(/<am3d:objViewport viewportSz="54186\d\d"\/>/)
  })
})

describe('turning by hand', () => {
  it('turns about x first, then y, then z', () => {
    // the model's +y, turned 90° about x, faces the viewer; a turn about z then leaves it there
    const m = rotationMatrix(rot(90, 0, 40))
    expect(m.map((r) => r[1])).toEqual([expect.closeTo(0), expect.closeTo(0), expect.closeTo(1)])
  })

  it('follows the pointer on the screen however the model is already turned', () => {
    for (const from of [rot(0, 0, 0), rot(0, 180, 0), rot(90, 0, 0), rot(20, 330, 350)]) {
      // what faces the viewer now goes right, and down
      const seen = (r: typeof from) => {
        const [a, b] = [rotationMatrix(from), rotationMatrix(r)]
        const side = [a[2][0], a[2][1], a[2][2]]
        return b.map((row) => row[0] * side[0]! + row[1] * side[1]! + row[2] * side[2]!)
      }
      const right = seen(turnedBy(from, 10, 0))
      expect(right[0]).toBeCloseTo(Math.sin(Math.PI / 18))
      expect(right[1]).toBeCloseTo(0)
      const down = seen(turnedBy(from, 0, 10))
      expect(down[0]).toBeCloseTo(0)
      expect(down[1]).toBeCloseTo(-Math.sin(Math.PI / 18))
    }
    expect(turnedBy(rot(0, 0, 0), -90, 0)).toEqual(rot(0, 270, 0))
  })

  it('says a turn past the side as the angle it is, and stays itself when nothing moved', () => {
    expect(turnedBy(rot(0, 90, 0), 30, 0)).toEqual(rot(0, 120, 0))
    expect(turnedBy(rot(0, 300, 0), -60, 0)).toEqual(rot(0, 240, 0))
    for (const r of [rot(145, 330, 200), rot(90, 60, 90), rot(10, 90, 40), rot(10, 270, 40)]) {
      expect(turnedBy(r, 0, 0)).toEqual(r)
    }
  })
})

describe('Pan & Zoom', () => {
  const frame = { cx: 4230238, cy: 3384189 }
  /** Where the middle of the model is seen, from the frame's own middle, in EMUs */
  const middle = (v: Model3dView) => {
    const d = v.camera.pos[2]
    const k = frame.cy / (2 * Math.tan((v.camera.fov / DEG / 360) * Math.PI)) / d
    return [-v.camera.pos[0] * k, v.camera.pos[1] * k]
  }
  it('moves the model as far as the pointer, zoomed or not', () => {
    for (const v of [front, zoomedView(front, frame, 2)]) {
      const p = pannedView(v, frame, 500000, -250000)
      expect(p.viewport).toBeNull()
      expect(middle(p)[0]).toBeCloseTo(500000, -1)
      expect(middle(p)[1]).toBeCloseTo(-250000, -1)
      expect(p.camera.lookAt.slice(0, 2)).toEqual(p.camera.pos.slice(0, 2))
    }
  })

  it('zooms the picture by the factor asked for, within what a lens can do', () => {
    const tan = (v: Model3dView) => Math.tan((uprightFov(v, frame.cy) * Math.PI) / 360)
    expect(tan(front) / tan(zoomedView(front, frame, 2))).toBeCloseTo(2)
    expect(zoomedView(front, frame, 1e6).camera.fov).toBe(1 * DEG)
    expect(zoomedView(front, frame, 1e-6).camera.fov).toBe(170 * DEG)
  })
})

describe('setModel3dView', () => {
  const OFF = { x: 1000000, y: 500000, cx: 3000000, cy: 2000000 }
  const model = async () => {
    const opened = await openPptx(await createBlankPptx())
    addModel3d(opened, 0, {
      bytes: Buffer.from('Z2xURgIAAAAYAAAABAAAAEpTT057fSAg', 'base64'),
      ext: 'glb',
      offset: OFF,
      viewport: 4000000,
    })
    return { opened, el: opened.deck.slides[0]!.elements.at(-1) as PictureElement }
  }

  it('keeps the frame, the camera and the viewport given with a turn', async () => {
    const { opened, el } = await model()
    const view = model3dViewOf(el)!
    const frame = { x: 900000, y: 400000, cx: 3200000, cy: 2200000 }
    const camera = { ...view.camera, fov: 40 * DEG }
    setModel3dView(opened, opened.deck.slides[0]!, el.id, { rot: rot(0, 30, 0), camera, frame })
    const back = (await openPptx(await savePptx(opened))).deck.slides[0]!.elements.at(
      -1,
    ) as PictureElement
    expect(back.transform.offset).toEqual(frame)
    // the turn resized the frame, not the model
    expect(model3dViewOf(back)).toEqual({ ...view, rot: rot(0, 30, 0), camera, viewport: 4000000 })
  })

  it('turning a model resized since keeps the size it was given', async () => {
    const { opened, el } = await model()
    el.transform.offset = { ...OFF, cx: 6000000, cy: 4000000 }
    el.dirtyTransform = true
    setModel3dView(opened, opened.deck.slides[0]!, el.id, { rot: rot(0, 30, 0) })
    const back = (await openPptx(await savePptx(opened))).deck.slides[0]!.elements.at(-1)
    expect(model3dViewOf(back)!.viewport).toBe(8000000)
  })
})
