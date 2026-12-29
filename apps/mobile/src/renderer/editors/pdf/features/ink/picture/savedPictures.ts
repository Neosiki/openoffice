// The images of pictures in the file, read when one is picked or stands elsewhere than in the
// file: from then on this app draws it, and it is left out of the page's picture. One store per
// opened document, so a save's reload begins anew.
import type { SavedPictureRead } from '../../../../../../../../pdf/src/shared/saved-annots'
import { documentReadPassword } from '../../../edit/readPassword'
import type { PdfEngine } from '../../../engine'
import type { PdfOpenedDocument } from '../../../view'
import type { PictureSource } from './pictureImage'

type Asked = Pick<SavedPictureRead, 'pageIndex' | 'objNum'>

export interface SavedPictureStore {
  /** Undefined while it is not read. */
  get(objNum: number): PictureSource | undefined
  /** Null when the file has it in a way this app does not read. */
  load(picture: Asked): Promise<PictureSource | null>
  version(): number
  subscribe(listener: () => void): () => void
}

const stores = new WeakMap<PdfOpenedDocument, SavedPictureStore>()

export function savedPictureStoreFor(
  model: PdfOpenedDocument,
  engine: () => Pick<PdfEngine, 'readPictureImage'>,
): SavedPictureStore {
  let store = stores.get(model)
  if (store) return store
  const have = new Map<number, PictureSource>()
  const reads = new Map<number, Promise<PictureSource | null>>()
  const listeners = new Set<() => void>()
  let version = 0
  store = {
    get: (objNum) => have.get(objNum),
    load({ pageIndex, objNum }) {
      let running = reads.get(objNum)
      if (!running) {
        running = engine()
          .readPictureImage(model.originalBytes, pageIndex, objNum, documentReadPassword(model))
          .then((image) => {
            if (!image) return null
            have.set(objNum, image)
            version += 1
            for (const listener of [...listeners]) listener()
            return image
          })
          .catch(() => {
            // the worker was stopped: the next one who asks starts it again
            reads.delete(objNum)
            return null
          })
        reads.set(objNum, running)
      }
      return running
    },
    version: () => version,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  stores.set(model, store)
  return store
}
