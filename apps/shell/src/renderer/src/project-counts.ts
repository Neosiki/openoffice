import { useEffect, useState } from 'react'
import type { ProjectId } from '@genoffice/project-store'
import type { BundleCounts } from '@genoffice/project-store/bundle-api'
import type { WorkCounts } from '@genoffice/project-store/work-api'
import { useProjectTabText } from './i18n/project-tab'

/** What a bridge last counted, asked again on its changes and when the window is back in front */
function useCounts<T>(
  active: boolean,
  bridge: { onChanged(listener: () => void): () => void } | undefined,
  ask: () => Promise<Record<ProjectId, T>> | undefined,
): Record<ProjectId, T> {
  const [counts, setCounts] = useState<Record<ProjectId, T>>({})
  useEffect(() => {
    if (!active) return
    let alive = true
    const read = (): void => {
      void ask()?.then(
        (next) => {
          if (alive) setCounts(next)
        },
        () => undefined,
      )
    }
    read()
    const stop = bridge?.onChanged(read)
    window.addEventListener('focus', read)
    return () => {
      alive = false
      stop?.()
      window.removeEventListener('focus', read)
    }
    // the bridges stay the ones the preload made
  }, [active])
  return counts
}

/**
 * What the line of a project says on home, '' for nothing: the work handed to the AI, then
 * what the last look at its documents left. No document is read for it.
 */
export function useProjectCounts(active: boolean): (id: ProjectId) => string {
  const { projectBundleApi, projectWorkApi } = window
  const left = useCounts<BundleCounts[ProjectId]>(active, projectBundleApi, () =>
    projectBundleApi?.lastCounts(),
  )
  const work = useCounts<WorkCounts>(active, projectWorkApi, () => projectWorkApi?.counts())
  const say = useProjectTabText('settings')
  const sign = useProjectTabText('workSigns')

  return (id) => {
    const { asking = 0, stopped = 0, made = 0, writing = 0 } = work[id] ?? {}
    const { old = 0, unconfirmed = 0 } = left[id] ?? {}
    return [
      asking > 0 && sign('homeAsking', { count: asking }),
      stopped > 0 && sign('homeStopped', { count: stopped }),
      made > 0 && sign('homeMade', { count: made }),
      old > 0 && say('homeOld', { count: old }),
      unconfirmed > 0 && say('homeToConfirm', { count: unconfirmed }),
      writing > 0 && sign('homeWriting', { count: writing }),
    ]
      .filter(Boolean)
      .join(' · ')
  }
}
