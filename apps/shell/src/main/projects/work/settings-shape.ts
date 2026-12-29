import {
  DEFAULT_WORK_SETTINGS,
  type WorkAi,
  type WorkSettings,
} from '@genoffice/project-store/work-api'

/** The settings of the work as they are stored: this PC's file, which a person may have edited */

const TEXT_CHARS = 300

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && value.length <= TEXT_CHARS

/**
 * null stands for the app's own choice. A pick nobody can read is none: it stays a pick that
 * cannot be used, or the project would go on with an AI the person did not pick for it.
 */
function aiOf(value: unknown): WorkAi | null {
  if (value === null || value === undefined) return null
  const { provider, model, endpointId, server } = value as Record<string, unknown>
  return {
    provider: isText(provider) ? provider : '',
    ...(isText(model) && { model }),
    ...(isText(endpointId) && { endpointId }),
    ...(isText(server) && { server }),
  }
}

const flagOf = (value: unknown, otherwise: boolean): boolean =>
  typeof value === 'boolean' ? value : otherwise

/** Whatever is not what it should be reads as the starting value */
export function workSettingsOf(raw: unknown): WorkSettings {
  const given = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const { ask, stayAwake, notify } = DEFAULT_WORK_SETTINGS
  return {
    ask: flagOf(given.ask, ask),
    mode: given.mode === 'together' ? 'together' : 'turn',
    cap: given.cap === 2 || given.cap === 3 ? given.cap : 'auto',
    stayAwake: flagOf(given.stayAwake, stayAwake),
    notify: flagOf(given.notify, notify),
    talkAi: aiOf(given.talkAi),
    writeAi: aiOf(given.writeAi),
  }
}
