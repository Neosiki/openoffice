/**
 * The other kinds of 3D files PowerPoint takes, made into the glTF binary a deck keeps. Each reader
 * loads when a file of its kind is opened.
 */
import type { BufferGeometry, Material, Mesh, Object3D } from 'three'
import { assertZipInflatesWithinLimits } from '@genoffice/zip-gate'
import { isInsideModel } from './scene'

/** A surface that does not say its color */
const PLAIN = 0x999999

/** What the file dialog offers, as PowerPoint's does */
export type Model3dFileKind = 'glb' | 'fbx' | 'obj' | '3mf' | 'ply' | 'stl'

const bufferOf = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

async function read(bytes: Uint8Array, kind: Exclude<Model3dFileKind, 'glb'>): Promise<Object3D> {
  const THREE = await import('three')
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((url) => (isInsideModel(url) ? url : 'data:,'))
  const solid = (geometry: BufferGeometry): Object3D => {
    if (!geometry.attributes.normal) geometry.computeVertexNormals()
    const colored = !!geometry.attributes.color
    return new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ color: colored ? 0xffffff : PLAIN, vertexColors: colored }),
    )
  }
  const buffer = bufferOf(bytes)
  if (kind === 'stl') {
    const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js')
    return solid(new STLLoader(manager).parse(buffer))
  }
  if (kind === 'ply') {
    const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js')
    return solid(new PLYLoader(manager).parse(buffer))
  }
  if (kind === 'obj') {
    const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js')
    return new OBJLoader(manager).parse(new TextDecoder().decode(bytes))
  }
  if (kind === '3mf') {
    // a 3MF is a zip, and its reader unpacks whatever it is given
    await assertZipInflatesWithinLimits(bytes)
    const { ThreeMFLoader } = await import('three/examples/jsm/loaders/3MFLoader.js')
    return new ThreeMFLoader(manager).parse(buffer)
  }
  const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js')
  return new FBXLoader(manager).parse(buffer, '')
}

type Painted = Material & {
  color?: { getHex(): number }
  map?: unknown
  isMeshStandardMaterial?: boolean
}

export async function toGlb(bytes: Uint8Array, kind: Model3dFileKind): Promise<Uint8Array> {
  if (kind === 'glb') return bytes
  const THREE = await import('three')
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js')
  const model = await read(bytes, kind)
  // glTF knows one kind of surface: the older ones become it, with their color and picture
  const surface = (m: Painted): Material => {
    if (m.isMeshStandardMaterial) return m
    const out = new THREE.MeshStandardMaterial({
      name: m.name,
      color: m.color?.getHex() ?? PLAIN,
      opacity: m.opacity,
      transparent: m.transparent,
      side: m.side,
      vertexColors: m.vertexColors,
      metalness: 0,
      roughness: 0.8,
    })
    if (m.map) Object.assign(out, { map: m.map })
    return out
  }
  let meshes = 0
  model.traverse((node) => {
    const mesh = node as Mesh
    if (!mesh.isMesh) return
    meshes++
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(surface)
      : surface(mesh.material as Painted)
  })
  if (!meshes) throw new Error('The file has no model in it')
  return new Uint8Array(
    (await new GLTFExporter().parseAsync(model, { binary: true })) as ArrayBuffer,
  )
}
