/**
 * A glTF binary drawn as PowerPoint draws a 3D model: placed, turned and looked at as am3d:model3d
 * says (pptx-engine/model3d-view.ts), under PowerPoint's default lights. three.js loads on first use.
 */
import type { Group, Material, Mesh, PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import {
  MODEL3D_EMU_PER_METER,
  MODEL3D_LIGHTS,
  MODEL3D_RATIO_ONE,
} from '@genoffice/pptx-engine/model3d'
import {
  uprightFov,
  type FrameSize,
  type Model3dView,
  type Vec3,
} from '@genoffice/pptx-engine/model3d-view'

/**
 * am3d gives its lights in lux and candela for Office's own renderer, which also lights a model from
 * all around. These map them to three.js: fitted to the colors PowerPoint gives six materials seen
 * from seventeen sides (decision 0309), 9 of 255 apart on average.
 */
const POINT_SCALE = 0.2347
const AROUND: Vec3 = [1.1311, 1.3018, 1.2671]
/** How much brighter it is from above than from the side */
const FROM_ABOVE = 0.6193
const EXPOSURE = 3.8993
/** A rendering stored in the file is at most this many pixels on its longer side. */
export const MAX_RENDERING_PX = 1600

export interface ModelView {
  canvas: HTMLCanvasElement
  /** x, y, z of every point of the model, in model units */
  points: Float32Array
  /** Draw it as `view` says in a frame of `frame` EMUs, on `width` × `height` CSS pixels. */
  draw(view: Model3dView, frame: FrameSize, width: number, height: number, ratio?: number): void
  /** A PNG of it, `width` × `height` pixels. */
  png(view: Model3dView, frame: FrameSize, width: number, height: number): Promise<Uint8Array>
  dispose(): void
}

const radians = (units: number) => ((units / 60000) * Math.PI) / 180
const meters = (v: Vec3): Vec3 => [
  v[0] / MODEL3D_EMU_PER_METER,
  v[1] / MODEL3D_EMU_PER_METER,
  v[2] / MODEL3D_EMU_PER_METER,
]

/** What a model may load while it is read: what is in the file itself, never an address in it. */
export const isInsideModel = (url: string): boolean => /^(?:blob|data):/i.test(url)

export async function loadModel(
  bytes: Uint8Array,
  canvas = document.createElement('canvas'),
): Promise<ModelView> {
  const THREE = await import('three')
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
  // highlights flatten out as they do in PowerPoint instead of being cut off
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
    'vec3 CustomToneMapping( vec3 color ) { return color; }',
    'vec3 CustomToneMapping( vec3 color ) { return 1.0 - exp( - color * toneMappingExposure ); }',
  )
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((url) => (isInsideModel(url) ? url : 'data:,'))
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  const gltf = await new GLTFLoader(manager).parseAsync(buffer as ArrayBuffer, '')

  const model = gltf.scene
  const meshes: Mesh[] = []
  model.updateMatrixWorld(true)
  model.traverse((node) => {
    if ((node as Mesh).isMesh) meshes.push(node as Mesh)
  })
  const points = new Float32Array(
    meshes.reduce((n, m) => n + (m.geometry.attributes.position?.count ?? 0) * 3, 0),
  )
  const point = new THREE.Vector3()
  let at = 0
  for (const mesh of meshes) {
    const count = mesh.geometry.attributes.position?.count ?? 0
    for (let i = 0; i < count; i++, at += 3) {
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).toArray(points, at)
    }
    for (const material of [mesh.material].flat()) {
      // a material that takes no light keeps the color it has
      if ((material as { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial) {
        material.toneMapped = false
      }
    }
  }
  if (!points.length) throw new Error('The model has nothing to draw')

  const scene: Scene = new THREE.Scene()
  // scaled and centred, then stretched, then turned, then moved: the order of am3d:trans
  const centred: Group = new THREE.Group().add(model)
  const stretched: Group = new THREE.Group().add(centred)
  const turned: Group = new THREE.Group().add(stretched)
  turned.rotation.order = 'ZYX'
  scene.add(turned)

  for (const light of MODEL3D_LIGHTS.points) {
    const [r, g, b] = light.rgb
    const lamp = new THREE.PointLight(
      new THREE.Color().setRGB(r / 100000, g / 100000, b / 100000, THREE.LinearSRGBColorSpace),
      (light.intensity / MODEL3D_RATIO_ONE) * POINT_SCALE * Math.PI,
      0,
      2,
    )
    lamp.position.set(...meters([...light.pos]))
    scene.add(lamp)
  }

  const renderer: WebGLRenderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  })
  renderer.toneMapping = THREE.CustomToneMapping
  renderer.toneMappingExposure = EXPOSURE

  // the light from all around is a surrounding, so that a metal has something to reflect
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(10, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      toneMapped: false,
      uniforms: {
        around: { value: new THREE.Vector3(...AROUND).divideScalar(Math.PI) },
        above: { value: (FROM_ABOVE * 3) / (2 * Math.PI) },
      },
      vertexShader:
        'varying vec3 way; void main() { way = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader:
        'varying vec3 way; uniform vec3 around; uniform float above; void main() { gl_FragColor = vec4( max( around + above * normalize( way ).y, 0.0 ), 1.0 ); }',
    }),
  )
  const surrounding = new THREE.Scene()
  surrounding.add(sky)
  const maker = new THREE.PMREMGenerator(renderer)
  const lit = maker.fromScene(surrounding)
  scene.environment = lit.texture
  maker.dispose()
  sky.geometry.dispose()
  sky.material.dispose()

  const camera: PerspectiveCamera = new THREE.PerspectiveCamera()

  const draw = (
    view: Model3dView,
    frame: FrameSize,
    width: number,
    height: number,
    ratio: number,
  ) => {
    const { place, rot } = view
    centred.scale.setScalar(place.unit)
    centred.position.set(...meters(place.preTrans))
    stretched.scale.set(...place.scale)
    turned.rotation.set(radians(rot.ax), radians(rot.ay), radians(rot.az))
    turned.position.set(...meters(place.postTrans))
    camera.up.set(...meters(view.camera.up)).normalize()
    camera.position.set(...meters(view.camera.pos))
    camera.lookAt(...meters(view.camera.lookAt))
    camera.fov = uprightFov(view, frame.cy)
    camera.aspect = frame.cx / frame.cy
    camera.near = 0.01
    camera.far = camera.position.length() + 100
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(ratio)
    renderer.setSize(width, height, false)
    renderer.render(scene, camera)
  }

  return {
    canvas,
    points,
    draw: (view, frame, width, height, ratio = window.devicePixelRatio || 1) =>
      draw(view, frame, width, height, ratio),
    async png(view, frame, width, height) {
      draw(view, frame, width, height, 1)
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
      if (!blob) throw new Error('3D model rendering failed')
      return new Uint8Array(await blob.arrayBuffer())
    },
    dispose() {
      for (const mesh of meshes) {
        mesh.geometry.dispose()
        for (const material of [mesh.material].flat()) disposeMaterial(material)
      }
      lit.dispose()
      renderer.dispose()
      // a page may hold few of these at once: give it back now, not when it is collected
      renderer.forceContextLoss()
    },
  }
}

function disposeMaterial(material: Material): void {
  for (const value of Object.values(material)) {
    if ((value as { isTexture?: boolean } | null)?.isTexture)
      (value as { dispose(): void }).dispose()
  }
  material.dispose()
}

/** The size of a stored rendering for a frame of `width` × `height` slide pixels. */
export function renderingSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(2, MAX_RENDERING_PX / Math.max(width, height, 1))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}
