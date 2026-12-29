import { useCallback, useEffect, useRef, useState } from 'react'
import type { ProjectId } from '@genoffice/project-store'
import type { BundleSnapshot } from '@genoffice/project-store/bundle-api'

export interface Bundle {
  /** the last answer, kept on screen while a newer one is on its way */
  snapshot: BundleSnapshot | null
  /** `missing`: the project or its folder is gone; `failed`: nothing could be read yet */
  state: 'reading' | 'ok' | 'missing' | 'failed'
  /** asks again now; done when that answer, or a newer one, is on screen */
  reload: () => Promise<void>
}

/** Several reasons to ask again that come together (a tab shown, its window active) are one */
const TOGETHER_MS = 60

/**
 * Calls `read` after `subscribe` told of a change and whenever the page is looked at
 * again, once for what comes together. Returns what ends it.
 */
export function whenChanged(
  subscribe: (soon: () => void) => (() => void) | undefined,
  read: () => void,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const soon = (): void => {
    timer ??= setTimeout(() => {
      timer = undefined
      read()
    }, TOGETHER_MS)
  }
  const onVisible = (): void => {
    if (document.visibilityState === 'visible') soon()
  }
  const stop = subscribe(soon)
  window.addEventListener('focus', soon)
  document.addEventListener('visibilitychange', onVisible)
  return () => {
    clearTimeout(timer)
    stop?.()
    window.removeEventListener('focus', soon)
    document.removeEventListener('visibilitychange', onVisible)
  }
}

/** What main knows of a project's documents, read again whenever it may have changed */
export function useBundle(projectId: ProjectId): Bundle {
  const [answer, setAnswer] = useState<Pick<Bundle, 'snapshot' | 'state'>>({
    snapshot: null,
    state: 'reading',
  })
  const asked = useRef(0)
  const shown = useRef(0)

  const reload = useCallback(async (): Promise<void> => {
    const number = ++asked.current
    let result
    try {
      result = await window.projectBundleApi?.open({ projectId })
    } catch {
      result = undefined
    }
    if (number < shown.current) return
    if (!result) {
      // what is on screen is still the best there is
      setAnswer((last) => (last.state === 'reading' ? { ...last, state: 'failed' } : last))
      return
    }
    shown.current = number
    const next = result
    setAnswer((last) =>
      next.status === 'ok'
        ? { snapshot: next, state: 'ok' }
        : { snapshot: last.snapshot, state: 'missing' },
    )
  }, [projectId])

  useEffect(() => {
    void reload()
    const stop = whenChanged(
      (soon) =>
        window.projectBundleApi?.onChanged((event) => {
          if (event.projectId === projectId) soon()
        }),
      () => void reload(),
    )
    return () => {
      stop()
      // an answer on its way belongs to a screen that is gone
      shown.current = asked.current + 1
      asked.current = shown.current
    }
  }, [projectId, reload])

  return { ...answer, reload }
}
