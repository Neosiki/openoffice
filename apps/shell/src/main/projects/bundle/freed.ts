import { canonicalPath, comparablePath } from '../paths'
import type { ShownDocument } from './on-save'

/**
 * Tells who waits for a document that it may be free now: it was saved, it was closed or left
 * its own window, or no AI is at work in its tab any more. A listener looks for itself what
 * is true; nobody tells when another program lets go of a file.
 */
export class FreedDocuments {
  private readonly listeners = new Set<(path: string) => void>()
  /** By comparable path, as the windows spell them */
  private open = new Map<string, { path: string; isApart: boolean }>()
  private atWork = new Map<string, string>()

  constructor(
    private readonly deps: {
      platform: NodeJS.Platform
      log(message: string, error?: unknown): void
    },
  ) {}

  /** `path` is canonical */
  onFreed(listener: (path: string) => void): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  /** An editor wrote the document to its file */
  saved(path: string): void {
    this.tell([path])
  }

  /** Everything that is open now, after something of it changed */
  shown(documents: readonly Pick<ShownDocument, 'path' | 'tabId'>[]): void {
    const now = new Map<string, { path: string; isApart: boolean }>()
    for (const { path, tabId } of documents) {
      const key = this.keyOf(path)
      now.set(key, { path, isApart: tabId === null || (now.get(key)?.isApart ?? false) })
    }
    const before = this.open
    this.open = now
    this.tell(
      [...before].flatMap(([key, { path, isApart }]) => {
        const is = now.get(key)
        return !is || (isApart && !is.isApart) ? [path] : []
      }),
    )
  }

  /** The documents in whose windows an AI is at work now, after that may have changed */
  aiAtWorkIn(paths: readonly string[]): void {
    const now = new Map(paths.map((path) => [this.keyOf(path), path]))
    const before = this.atWork
    this.atWork = now
    this.tell([...before].flatMap(([key, path]) => (now.has(key) ? [] : [path])))
  }

  private tell(paths: readonly string[]): void {
    for (const path of paths) {
      const canonical = canonicalPath(path)
      for (const listener of this.listeners) {
        try {
          listener(canonical)
        } catch (error) {
          this.deps.log('[bundle] who waited for a document could not go on', error)
        }
      }
    }
  }

  private keyOf(path: string): string {
    return comparablePath(path, this.deps.platform)
  }
}
