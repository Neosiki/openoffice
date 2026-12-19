/**
 * What one AI run did to a text document, for the undo of its change card. Going
 * back is refused once the text is none the run left (the person wrote in it since),
 * and what the person changed between two edits of the run stays as they left it.
 */
export interface AiRunSource {
  /** One edit of the AI: the text right before it and right after it. */
  edited(previous: string, next: string): void
  /** The text to go back to, or null when `current` holds changes of the person. */
  undoTarget(current: string): string | null
}

export function createAiRunSource(): AiRunSource {
  let before: string | null = null
  // every text of the run: the toolbar's undo may have stepped back to one of them
  const texts = new Set<string>()
  return {
    edited(previous, next) {
      if (!texts.has(previous)) {
        before = previous
        texts.clear()
        texts.add(previous)
      }
      texts.add(next)
    },
    undoTarget: (current) => (texts.has(current) ? before : null),
  }
}
