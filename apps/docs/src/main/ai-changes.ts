/**
 * "The AI settings or the state of a connection may have changed": the screens hear it over
 * IPC, work the main process runs without a window hears it here. Electron-free.
 */

const listeners = new Set<() => void>()

/** Hear every change; returns the unsubscribe */
export function onAiChanged(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function noteAiChanged(): void {
  for (const listener of [...listeners]) {
    try {
      listener()
    } catch (error) {
      console.warn('[ai] a listener of the AI settings failed:', error)
    }
  }
}
