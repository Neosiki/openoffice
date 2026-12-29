import type { ProjectId } from '@genoffice/project-store'

/** A text of the project's settings that was typed and not saved */
export interface SettingsDraft {
  /** what the file held when the typing began: a save asks when it holds something else by then */
  base: string
  text: string
}

export type SettingsDrafts = Partial<Record<'instructions' | 'memory', SettingsDraft>>

const keyOf = (projectId: ProjectId): string => `project-settings-drafts:${projectId}`

const isDraft = (value: unknown): value is SettingsDraft => {
  const draft = value as Partial<SettingsDraft> | null | undefined
  return typeof draft?.base === 'string' && typeof draft.text === 'string'
}

/** The project's tab closes without a question, so what was typed there waits for the next time */
export function readDrafts(projectId: ProjectId): SettingsDrafts {
  try {
    const raw = JSON.parse(localStorage.getItem(keyOf(projectId)) ?? '{}') as SettingsDrafts | null
    return {
      ...(isDraft(raw?.instructions) && { instructions: raw.instructions }),
      ...(isDraft(raw?.memory) && { memory: raw.memory }),
    }
  } catch {
    return {}
  }
}

export function keepDrafts(projectId: ProjectId, drafts: SettingsDrafts): void {
  try {
    if (drafts.instructions || drafts.memory) {
      localStorage.setItem(keyOf(projectId), JSON.stringify(drafts))
    } else localStorage.removeItem(keyOf(projectId))
  } catch {
    // no room: they last as long as the tab
  }
}
