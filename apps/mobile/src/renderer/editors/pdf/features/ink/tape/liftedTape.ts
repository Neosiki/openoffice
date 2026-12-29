// Which strips are lifted, for one opened document: kept apart from the edits (it is never saved and
// is no change of the document) and shared by the pages, the tape window and the zoom writing strip.
import { useSyncExternalStore } from 'react'
import { NO_TAPE_LIFTED, type LiftedTape } from './tapeModel'

interface LiftStore {
  get(): LiftedTape
  set(next: LiftedTape): void
  subscribe(listener: () => void): () => void
}

const stores = new WeakMap<object, LiftStore>()

/** `doc`: the services of the opened document, the same ones through its saves. */
export function liftedTapeOf(doc: object): LiftStore {
  let store = stores.get(doc)
  if (!store) {
    let lifted = NO_TAPE_LIFTED
    const listeners = new Set<() => void>()
    store = {
      get: () => lifted,
      set(next) {
        lifted = next
        for (const listener of [...listeners]) listener()
      },
      subscribe(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    }
    stores.set(doc, store)
  }
  return store
}

export function useLiftedTape(doc: object): LiftedTape {
  const store = liftedTapeOf(doc)
  return useSyncExternalStore(store.subscribe, store.get)
}
