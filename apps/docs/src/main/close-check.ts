/** Asks a page of Word whether it has changes nobody saved: only the page itself knows */

export interface DocsCloseState {
  dirty: boolean
  autoSave: boolean
  /** Open file path (for recovery-copy cleanup on "Don't Save") */
  filePath?: string | null
  /** The renderer never replied to the close check (busy or wedged) */
  unresponsive?: boolean
}

interface Page {
  readonly id: number
  isDestroyed(): boolean
  send(channel: string): void
}

/** A page that is up and says nothing for so long is busy or wedged */
export const SILENT_MS = 2_000
/** One that was opened a moment ago hears no question yet, and has no changes to lose */
export const COMING_UP_MS = 4_000

/**
 * No reply in time fails CLOSED: a busy or wedged renderer may well hold unsaved changes, so
 * the caller prompts instead of closing silently.
 */
export class CloseChecks {
  private readonly up = new Set<number>()
  private readonly waiters = new Map<number, (state: DocsCloseState) => void>()
  /** Concurrent callers share one: a second request would strand the first until its timeout */
  private readonly asked = new Map<number, Promise<DocsCloseState>>()

  /** The page can answer from now on */
  isUp(page: Page): void {
    this.up.add(page.id)
    // the question of before was lost
    if (this.waiters.has(page.id)) page.send('docs:close-check')
  }

  ask(page: Page): Promise<DocsCloseState> {
    if (page.isDestroyed()) return Promise.resolve({ dirty: false, autoSave: false })
    const { id } = page
    const pending = this.asked.get(id)
    if (pending) return pending
    const answer = new Promise<DocsCloseState>((resolve) => {
      const timer = setTimeout(
        () => this.answered(id, { dirty: true, autoSave: false, unresponsive: true }),
        this.up.has(id) ? SILENT_MS : COMING_UP_MS,
      )
      this.waiters.set(id, (state) => {
        clearTimeout(timer)
        resolve(state)
      })
      page.send('docs:close-check')
    }).finally(() => this.asked.delete(id))
    this.asked.set(id, answer)
    return answer
  }

  /** false when nobody asked */
  answered(id: number, state: DocsCloseState): boolean {
    const waiter = this.waiters.get(id)
    this.waiters.delete(id)
    waiter?.(state)
    return waiter !== undefined
  }

  gone(id: number): void {
    this.up.delete(id)
    this.answered(id, { dirty: false, autoSave: false })
  }
}
