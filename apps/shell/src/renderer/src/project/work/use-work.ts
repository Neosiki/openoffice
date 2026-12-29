import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ProjectId } from '@genoffice/project-store'
import type { WorkSettings, WorkSnapshot } from '@genoffice/project-store/work-api'
import { useAnswer } from '../use-answer'
import { whenChanged } from '../use-bundle'

export interface Work {
  /** null: there is none, or main can't say */
  snapshot: WorkSnapshot | null
  /** main answered, or did not: nothing more is on its way */
  isRead: boolean
  /** asks again now; done when the answer is on screen */
  reload: () => Promise<void>
  /**
   * Writes these settings. They hold here at once, so that nothing more goes to an AI the person
   * just picked away from; false: they were not saved, and those of before are back
   */
  changeSettings: (patch: Partial<WorkSettings>) => Promise<boolean>
}

interface Read {
  snapshot: WorkSnapshot | null
  /** the last change of the settings that was written before main was asked */
  asOf: number
}

/** The documents the project's AI is asked for, read again whenever they may have changed */
export function useWork(projectId: ProjectId): Work {
  const made = useRef(0)
  const written = useRef(0)
  const { answer, failed, load } = useAnswer<Read>(async () => {
    const asOf = written.current
    return { snapshot: (await window.projectWorkApi?.open({ projectId })) ?? null, asOf }
  }, projectId)
  useEffect(
    () =>
      whenChanged(
        (soon) =>
          window.projectWorkApi?.onChanged((event) => {
            if (event.projectId === projectId) soon()
          }),
        () => void load(),
      ),
    [projectId, load],
  )

  const [changes, setChanges] = useState<{ number: number; patch: Partial<WorkSettings> }[]>([])
  const lastWrite = useRef<Promise<unknown>>(Promise.resolve())
  const changeSettings = useCallback<Work['changeSettings']>(
    (patch) => {
      const number = ++made.current
      setChanges((last) => [...last, { number, patch }])
      const write = lastWrite.current.then(async () => {
        try {
          const settings = await window.projectWorkApi?.setSettings({ projectId, settings: patch })
          if (!settings) throw new Error('no answer')
          written.current = number
        } catch {
          setChanges((last) => last.filter((change) => change.number !== number))
          return false
        }
        await load()
        return true
      })
      lastWrite.current = write
      return write
    },
    [projectId, load],
  )

  const snapshot = useMemo(() => {
    if (!answer?.snapshot) return null
    const ahead = changes.filter(({ number }) => number > answer.asOf)
    const settings = Object.assign(
      { ...answer.snapshot.settings },
      ...ahead.map(({ patch }) => patch),
    ) as WorkSettings
    return { ...answer.snapshot, settings }
  }, [answer, changes])
  return { snapshot, isRead: answer !== undefined || failed, reload: load, changeSettings }
}
