/**
 * Bookmarks, recordings and pictures of a file as the phone gets them: asked of the engine worker,
 * whose answers cross over without a copy being left behind.
 */
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import type { SavePdfRequest } from '../../pdf/src/shared/ipc'
import {
  createPdfEngineClient,
  type EngineWorkerLike,
} from '../src/renderer/editors/pdf/engine/client'
import { handleEngineRequest } from '../src/renderer/editors/pdf/engine/dispatch'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import {
  transferablesOf,
  type PdfEngineRequest,
  type PdfEngineResponse,
} from '../src/renderer/editors/pdf/engine/protocol'
import { signaturePng } from './pdf-engine/samples'

class CloningWorker implements EngineWorkerLike {
  onmessage: ((event: { data: PdfEngineResponse }) => void) | null = null
  onerror: ((event: { message?: string }) => void) | null = null
  /** How many buffers each answer moves out of the worker */
  readonly moved: number[] = []
  postMessage(message: PdfEngineRequest): void {
    void handleEngineRequest(message).then((data) => {
      this.moved.push(transferablesOf('result' in data ? data.result : null).length)
      queueMicrotask(() => this.onmessage?.({ data: structuredClone(data) }))
    })
  }
  terminate(): void {}
}

const sound = Uint8Array.from({ length: 3_000 }, (_, i) => (i * 31) & 255)

async function studied(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([300, 400])
  doc.addPage([300, 400])
  const request: SavePdfRequest = {
    path: 'x.pdf',
    markups: [],
    formValues: [],
    stamps: [],
    drawings: [
      {
        kind: 'picture',
        pageIndex: 1,
        box: [10, 10, 110, 60],
        angle: 0,
        image: signaturePng(),
        format: 'png',
      },
    ],
    bookmarks: { add: [{ title: '다시 볼 곳', pageIndex: 1, top: 300 }] },
    recordings: {
      add: [
        {
          id: 'rec-1',
          name: '1교시',
          createdMs: Date.UTC(2026, 11, 25),
          durationMs: 61_000,
          fileName: '1교시.opus',
          mime: 'audio/ogg',
          bytes: sound,
        },
      ],
    },
  }
  return createInThreadPdfEngine().applyEdits(await doc.save(), request)
}

describe('what a document keeps for studying', () => {
  it('comes through the worker', async () => {
    const bytes = await studied()
    const worker = new CloningWorker()
    const engine = createPdfEngineClient({ createWorker: () => worker })
    try {
      expect(await engine.readStudyParts(bytes)).toEqual({
        bookmarks: [{ index: 0, title: '다시 볼 곳', pageIndex: 1, top: 300, path: [0] }],
        recordings: [
          {
            id: 'rec-1',
            label: '1교시.opus',
            name: '1교시',
            createdMs: Date.UTC(2026, 11, 25),
            durationMs: 61_000,
            mime: 'audio/ogg',
            size: 3_000,
          },
        ],
      })
      expect([...(await engine.readRecordingSound(bytes, 'rec-1'))!]).toEqual([...sound])
      expect(await engine.readRecordingSound(bytes, 'none')).toBeNull()
      const [page] = await engine.readSavedAnnots(bytes, [1])
      const image = await engine.readPictureImage(bytes, 1, page!.pictures![0]!.objNum)
      expect(image).toMatchObject({ format: 'rgba', width: 16, height: 16 })
      expect(await engine.readPictureImage(bytes, 0, page!.pictures![0]!.objNum)).toBeNull()
      // The sound and the pixels are moved out; the others hold no bytes.
      expect(worker.moved).toEqual([0, 1, 0, 0, 1, 0])
    } finally {
      engine.dispose()
    }
  })
})
