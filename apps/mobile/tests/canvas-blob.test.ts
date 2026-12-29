import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { canvasToBlob } from '../src/renderer/tools/engine/canvasBlob'

let waiting: Map<number, FrameRequestCallback>
/** One screen frame: runs what was asked for and returns how much that was. */
function frame(): number {
  const now = [...waiting.values()]
  waiting.clear()
  for (const run of now) run(0)
  return now.length
}

beforeEach(() => {
  let last = 0
  waiting = new Map()
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    waiting.set((last += 1), run)
    return last
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => waiting.delete(id))
})
afterEach(() => vi.unstubAllGlobals())

function slowCanvas() {
  let done: BlobCallback = () => undefined
  const toBlob = vi.fn((callback: BlobCallback) => (done = callback))
  const canvas = { toBlob } as unknown as HTMLCanvasElement
  return { canvas, toBlob, finish: (blob: Blob | null) => done(blob) }
}

it('asks for frames until the picture is there, then stops', async () => {
  const { canvas, toBlob, finish } = slowCanvas()
  const made = canvasToBlob(canvas, 'image/jpeg', 0.8)
  expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.8)
  for (let i = 0; i < 5; i++) expect(frame()).toBe(1)
  const blob = new Blob(['x'])
  finish(blob)
  expect(await made).toBe(blob)
  expect(frame()).toBe(0)
})

it('ends without a single frame, as in the background', async () => {
  const { canvas, finish } = slowCanvas()
  const made = canvasToBlob(canvas, 'image/png')
  finish(null)
  expect(await made).toBeNull()
  expect(frame()).toBe(0)
})

it('stops when the canvas may not be read back', async () => {
  const canvas = {
    toBlob: () => {
      throw new DOMException('tainted', 'SecurityError')
    },
  } as unknown as HTMLCanvasElement
  await expect(canvasToBlob(canvas, 'image/png')).rejects.toThrow('tainted')
  expect(frame()).toBe(0)
})
