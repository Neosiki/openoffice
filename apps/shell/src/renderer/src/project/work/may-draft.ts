import { useEffect } from 'react'
import type { ProjectDetail, ProjectId } from '@genoffice/project-store'
import { useAnswer } from '../use-answer'

/** A draft is offered where there is nothing to write over and the app may write */
export const canDraftInstructions = ({
  project,
  trust,
  instructions,
}: Pick<ProjectDetail, 'project' | 'trust' | 'instructions'>): boolean =>
  trust === 'use' && !project.unwritable && !project.missing && instructions.trim() === ''

/** Whether the project's AI panel offers a draft of the instructions; false until it is known */
export function useMayDraft(projectId: ProjectId): boolean {
  const { answer, load } = useAnswer(async () => {
    const detail = await window.projectFolderApi?.getProjectDetail?.({ projectId })
    return !!detail && canDraftInstructions(detail)
  }, projectId)
  useEffect(
    () =>
      window.projectFolderApi?.onProjectChanged?.((event) => {
        if (event.projectId !== projectId) return
        if (event.part === 'instructions' || event.part === 'settings') void load()
      }),
    [projectId, load],
  )
  return answer ?? false
}
