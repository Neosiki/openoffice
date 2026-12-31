/** The engine of the kit, which tells voices apart. */
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** @typedef {{ t0Ms: number, t1Ms: number, speakerId: number }} Turn */
/**
 * @typedef {object} DiarizeStream
 * @property {(pcm: Float32Array) => Promise<{ segments: Turn[] }>} feed
 * @property {() => Promise<{ segments: Turn[] }>} flush
 */
/**
 * @typedef {object} Model
 * @property {(options: { nThreads: number }) => { stream(): Promise<DiarizeStream> }} createDiarizeSession
 */

/**
 * @param {string} kit
 * @param {string} model
 * @returns {Promise<Model>}
 */
export async function loadModel(kit, model) {
  const file = join(kit, 'node_modules', 'transcribe-cpp', 'dist', 'index.js')
  const { TranscribeModel } = await import(pathToFileURL(file).href)
  return TranscribeModel.load(model, { backend: 'cpu' })
}
