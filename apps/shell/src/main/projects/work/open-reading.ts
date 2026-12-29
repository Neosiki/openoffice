import type { Lang } from '@genoffice/i18n'
import { createProjectRun, panelProjectSkill } from '@genoffice/ui/project-skill'
import type { ProjectGuide } from '../project-guide'
import type { ProjectFolderTools } from '../project-tools'
import type { OpenReading } from './reading'

export interface OpenReadingDeps {
  guide: Pick<ProjectGuide, 'readContextWithoutWindow'>
  tools: Pick<ProjectFolderTools, 'openScope' | 'closeScope' | 'listFiles' | 'search' | 'read'>
  language(): Lang
}

/**
 * The project's part of a run without a window: the skill of the AI panels over functions of
 * the main process. Its scope belongs to the task, which no window can name.
 */
export function createOpenReading({ guide, tools, language }: OpenReadingDeps): OpenReading {
  return async ({ taskId, projectId }) => {
    const run = createProjectRun({
      projectId: () => projectId,
      bridge: {
        readContext: () => guide.readContextWithoutWindow(projectId),
        openScope: (args) => tools.openScope(taskId, args),
        closeScope: async (args) => tools.closeScope(taskId, args),
        listFiles: (args) => tools.listFiles(taskId, args),
        search: (args) => tools.search(taskId, args),
        read: (args) => tools.read(taskId, args),
        remember: async () => ({ status: 'refused', reason: 'disabled' }),
      },
    })
    const prepared = await run!.prepare()
    if (prepared.status === 'failed') throw new Error(prepared.error)
    const [reading] = prepared.status === 'ok' ? panelProjectSkill({ run, lang: language }) : []
    return reading ? { reading, close: () => run!.finish() } : null
  }
}
