import {
  AI_PROVIDERS,
  resolveCustomEndpoints,
  type AiProviderSelection,
  type AiSettings,
} from '@genoffice/ai-provider/browser'
import type { WorkAi } from '@genoffice/project-store/work-api'

/**
 * The AI a project has of its own. Main and the project's tab both ask with these settings, so
 * a pick that cannot be used is refused on either side and never replaced by another one.
 */

/**
 * Tells one server from another. A hash (FNV-1a, 64 bit), because the query of an address may
 * hold a key, and this is kept in more files than the settings are
 */
function serverOf(address: string | undefined, kind = ''): string | undefined {
  let url = address?.trim()
  if (!url) return undefined
  try {
    url = new URL(url).toString()
  } catch {
    // compared as it was typed
  }
  let hash = 0xcbf29ce484222325n
  for (const char of `${kind} ${url.replace(/\/+$/, '')}`) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(char.codePointAt(0)!)) * 0x100000001b3n)
  }
  return hash.toString(16)
}

/** Exactly what the settings name for a provider now, for a pick that outlives them */
export function exactAi(
  settings: AiSettings,
  provider: AiProviderSelection,
  endpointId = settings.customEndpoint,
): WorkAi {
  const endpoint =
    provider === 'custom'
      ? settings.customEndpoints?.find(({ id }) => id === endpointId)
      : undefined
  const config = provider === 'auto' ? undefined : (endpoint ?? settings.providers[provider])
  const server = serverOf(config?.baseUrl, endpoint?.kind)
  return {
    provider,
    ...(config?.model && { model: config.model }),
    ...(endpoint && { endpointId: endpoint.id }),
    ...(server && { server }),
  }
}

/** No server: nothing can be asked with these settings */
const withoutServer = (settings: AiSettings): AiSettings =>
  resolveCustomEndpoints({ ...settings, provider: 'custom', customEndpoint: '' })

/**
 * The app's settings with `ai` as the chosen one; null: as they are. When its server has another
 * address now, they are settings nothing can be asked with
 */
export function settingsWith(settings: AiSettings, ai: WorkAi | null): AiSettings {
  if (!ai) return settings
  const provider = AI_PROVIDERS.find(({ id }) => id === ai.provider)?.id
  const model = ai.model ?? ''
  if (provider === 'custom') {
    const server = settings.customEndpoints?.find(({ id }) => id === ai.endpointId)
    if (!server || serverOf(server.baseUrl, server.kind) !== ai.server) {
      return withoutServer(settings)
    }
    return resolveCustomEndpoints({
      ...settings,
      provider,
      customEndpoint: server.id,
      customEndpoints: settings.customEndpoints?.map((one) =>
        one.id === server.id ? { ...one, model } : one,
      ),
    })
  }
  if (!provider) return withoutServer(settings)
  const config = settings.providers[provider]
  // the key was given for the address of then
  const isOther = serverOf(config?.baseUrl) !== ai.server
  return {
    ...settings,
    provider,
    providers: {
      ...settings.providers,
      [provider]: { ...config, model, ...(isOther && { apiKey: '' }) },
    },
  }
}
