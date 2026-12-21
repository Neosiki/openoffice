/**
 * In-renderer registry of currently open scan draft views.
 *
 * Ensures spec section 11 ("opening the same bundle from two places focuses the already open
 * view instead of opening a second copy") works cleanly alongside the Rust draft lock.
 */

const openDraftFocusHandlers = new Map<string, () => void>()

/** Registers a focus callback for an open draft and returns its cleanup function. */
export function registerOpenScanDraft(draftId: string, onFocus: () => void): () => void {
  openDraftFocusHandlers.set(draftId, onFocus)
  return () => {
    if (openDraftFocusHandlers.get(draftId) === onFocus) {
      openDraftFocusHandlers.delete(draftId)
    }
  }
}

/** Focuses an already-open draft view if one is registered. Returns true if handled. */
export function focusOpenScanDraft(draftId: string): boolean {
  const handler = openDraftFocusHandlers.get(draftId)
  if (!handler) return false
  handler()
  return true
}

/** Returns true when a view for `draftId` is currently mounted in the renderer. */
export function isScanDraftRegistered(draftId: string): boolean {
  return openDraftFocusHandlers.has(draftId)
}

/** Clears the registry between unit tests. */
export function resetOpenScanDraftRegistryForTest(): void {
  openDraftFocusHandlers.clear()
}
