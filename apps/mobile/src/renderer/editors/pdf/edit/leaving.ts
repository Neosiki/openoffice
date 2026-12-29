// What an open PDF still has to do before it is left, whichever way that is: Back goes through
// `onBack` of the Workspace's frame, and another document that opens asks `changesKnown`. The app
// asks about unsaved changes only after both, so what a step changes is part of that question.

/** Nothing to wait for: answers without a promise. */
export type LeavingStep = () => Promise<unknown> | void

export interface PdfLeaving {
  /** Steps run in the order they were added, one after the other. Returns the remove call. */
  add(step: LeavingStep): () => void
  /** Null: nothing had to be waited for, and all is done. While it runs, the same run for everybody. */
  run(): Promise<void> | null
  /** `leave` after the steps, at once when none waits. Pressed again meanwhile, it does nothing. */
  before(leave: () => void): () => void
}

export function createPdfLeaving(): PdfLeaving {
  const steps = new Set<LeavingStep>()
  let running: Promise<void> | null = null

  // a step that fails must not hold the person in the document
  const failed = (err: unknown) => console.error('[pdf] before leaving:', err)

  const start = (): Promise<void> | null => {
    const left = [...steps]
    const next = (): Promise<void> | null => {
      for (let step = left.shift(); step; step = left.shift()) {
        try {
          const work = step()
          if (work) return work.catch(failed).then(() => next() ?? undefined)
        } catch (err) {
          failed(err)
        }
      }
      return null
    }
    return next()
  }

  const run = (): Promise<void> | null => {
    if (running) return running
    const work = start()
    if (!work) return null
    running = work.finally(() => {
      running = null
    })
    return running
  }

  return {
    add(step) {
      steps.add(step)
      return () => steps.delete(step)
    },
    run,
    before: (leave) => () => {
      if (running) return
      const work = run()
      if (work) void work.then(leave)
      else leave()
    },
  }
}
