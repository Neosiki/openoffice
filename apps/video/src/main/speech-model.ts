/**
 * The model that hears speech: fetched once, when the person first asks for
 * captions from speech and agrees, and kept with the app's data.
 *
 * Cohere Transcribe 2 Nano (Apache-2.0, 14 languages), in the form the engine
 * reads (vendor/speech-kit). The file is pinned by the commit it is in and by
 * its hash; what does not hash to it is never used.
 */
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, rename, rm, stat } from 'node:fs/promises'
import { dirname } from 'node:path'

export interface SpeechModel {
  file: string
  url: string
  bytes: number
  sha256: string
}

export const SPEECH_MODEL: SpeechModel = {
  file: 'cohere-transcribe-2.0-nano-Q5_K_M.gguf',
  url: 'https://huggingface.co/handy-computer/cohere-transcribe-2.0-nano-gguf/resolve/e964315c3683c5c767418452ccce0819f455ac11/cohere-transcribe-2.0-nano-Q5_K_M.gguf',
  bytes: 385788960,
  sha256: 'b4777c482d026ef4f9b9df26692e41abf0a214cf4324ebbee86756e97c16286f',
}

const sizeOf = (path: string): Promise<number> =>
  stat(path).then(
    (found) => found.size,
    () => -1,
  )

/** Whether the model is there. Its hash was checked before it got its name. */
export async function hasModel(path: string, model = SPEECH_MODEL): Promise<boolean> {
  return (await sizeOf(path)) === model.bytes
}

/** Megabytes the model takes on the disk, a part of it an earlier try left as well; 0: nothing is there. */
export async function modelSize(path: string): Promise<number> {
  const sizes = await Promise.all([sizeOf(path), sizeOf(`${path}.part`)])
  return Math.ceil(sizes.reduce((sum, size) => sum + Math.max(0, size), 0) / 1e6)
}

/** Takes the model away. A process that just had it open lets go of it a moment later. */
export async function removeModel(path: string): Promise<void> {
  for (const file of [path, `${path}.part`]) {
    await rm(file, { force: true, maxRetries: 10, retryDelay: 100 })
  }
}

async function hashOf(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

export interface FetchModelOptions {
  fetch: (url: string, init: RequestInit) => Promise<Response>
  signal: AbortSignal
  onProgress?: (done: number) => void
  model?: SpeechModel
}

/**
 * Fetches the model to `path`. What an earlier try left is gone on with; a
 * file that turns out to be another one is taken away and reported.
 */
export async function fetchModel(path: string, options: FetchModelOptions): Promise<void> {
  const { fetch, signal, onProgress = () => {}, model = SPEECH_MODEL } = options
  const part = `${path}.part`
  await mkdir(dirname(path), { recursive: true })
  let have = Math.max(0, await sizeOf(part))
  if (have > model.bytes) {
    await rm(part, { force: true })
    have = 0
  }
  if (have < model.bytes) {
    const headers: Record<string, string> = have ? { Range: `bytes=${have}-` } : {}
    const response = await fetch(model.url, { headers, signal, redirect: 'follow' })
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
    // a server that gives the whole file again is taken from its start
    if (response.status !== 206) have = 0
    const out = await open(part, have ? 'a' : 'w')
    try {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        signal.throwIfAborted()
        await out.write(chunk)
        have += chunk.byteLength
        if (have > model.bytes) break
        onProgress(have / model.bytes)
      }
    } finally {
      await out.close()
    }
  }
  signal.throwIfAborted()
  if (have < model.bytes) throw new Error('the connection ended early')
  if (have !== model.bytes || (await hashOf(part)) !== model.sha256) {
    await rm(part, { force: true })
    throw new Error('the file is not the one expected')
  }
  await rename(part, path)
}
