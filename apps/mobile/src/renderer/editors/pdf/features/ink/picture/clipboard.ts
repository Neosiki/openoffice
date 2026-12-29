// The picture copied last: in app memory while the app runs, across documents, as the lasso's
// clipboard. It never goes to the system clipboard or the network.
import type { PictureDrawing, PictureFrame } from './pictureModel'

export interface CopiedPicture
  extends Pick<PictureDrawing, 'image' | 'format'>, Pick<PictureFrame, 'w' | 'h' | 'deg'> {}

let copied: CopiedPicture | null = null
const listeners = new Set<() => void>()

export const pictureClipboard = {
  get: (): CopiedPicture | null => copied,
  set(next: CopiedPicture | null): void {
    copied = next
    for (const listener of [...listeners]) listener()
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}
