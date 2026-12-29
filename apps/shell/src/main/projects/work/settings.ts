import { AI_PROVIDERS } from '@genoffice/ai-provider'
import type { ProjectId } from '@genoffice/project-store'
import type { WorkAi, WorkSettings } from '@genoffice/project-store/work-api'
import { updateProjectsSettings, type StoredProjectsSettings } from '../../app-settings'
import { workSettingsOf } from './settings-shape'

/**
 * How the person hands over work in each project. On this PC only: a folder somebody else
 * sent must not bring its own permission along.
 */
export class WorkSettingsStore {
  constructor(
    private readonly settingsPath: string,
    /** Reads the file only when it is another one */
    private readonly read: () => StoredProjectsSettings,
  ) {}

  of(projectId: ProjectId): WorkSettings {
    return workSettingsOf(this.read().work?.[projectId])
  }

  /** `patch` was checked by `settingsPatch` */
  change(projectId: ProjectId, patch: Partial<WorkSettings>): WorkSettings {
    const next = { ...this.of(projectId), ...patch }
    updateProjectsSettings(this.settingsPath, (settings) => {
      settings.work = { ...settings.work, [projectId]: next }
    })
    return next
  }
}

const CHARS = 300

function aiPick(value: unknown): WorkAi | null | undefined {
  if (value === null) return null
  if (!value || typeof value !== 'object') return undefined
  const { provider, model, endpointId, server } = value as Record<string, unknown>
  const isText = (text: unknown) => typeof text === 'string' && text.length <= CHARS
  if (!AI_PROVIDERS.some(({ id }) => id === provider)) return undefined
  if (model !== undefined && !isText(model)) return undefined
  if (endpointId !== undefined && !isText(endpointId)) return undefined
  if (server !== undefined && !isText(server)) return undefined
  return {
    provider: provider as string,
    ...(model ? { model: model as string } : {}),
    ...(endpointId ? { endpointId: endpointId as string } : {}),
    ...(server ? { server: server as string } : {}),
  }
}

/** What a screen may change, with values of their kinds only; null for anything else */
export function settingsPatch(raw: unknown): Partial<WorkSettings> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const patch: Partial<WorkSettings> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue
    switch (key) {
      case 'ask':
      case 'stayAwake':
      case 'notify':
        if (typeof value !== 'boolean') return null
        patch[key] = value
        break
      case 'mode':
        if (value !== 'turn' && value !== 'together') return null
        patch.mode = value
        break
      case 'cap':
        if (value !== 'auto' && value !== 2 && value !== 3) return null
        patch.cap = value
        break
      case 'talkAi':
      case 'writeAi': {
        const ai = aiPick(value)
        if (ai === undefined) return null
        patch[key] = ai
        break
      }
      default:
        return null
    }
  }
  return patch
}
