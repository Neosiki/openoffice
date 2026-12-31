import {
  FREE_PARTNER_ID,
  freePartnerDataAllowed,
  freePartnerDataConsentInForce,
  isOpenRouterFreeModel,
  type AiSettings,
} from '@genoffice/ai-provider'
import type { AiRunGuard } from '@genoffice/electron-utils/ai-run-guard'
import type { HandoffWebContents } from '@genoffice/electron-utils/generate-handoff'

/**
 * Whether a provider and model are a free connection (decision 0085). Free
 * tiers may use what they receive to improve their models and offer no way
 * to turn that off, and Google's Workspace policy forbids handing Drive data
 * to a service that trains on it, so Drive files are not given to them.
 * OpenRouter counts only on a `:free` model; a Gemini key carries no free
 * marker, so Gemini always counts. So does Copilot (decision 0267): its
 * individual plans train on what they receive until the person turns that off
 * at GitHub, which the Drive consent did not ask about.
 */
export function isFreeAi(provider: string, model: string | undefined): boolean {
  if (provider === 'gemini' || provider === 'copilot') return true
  return provider === 'openrouter' && isOpenRouterFreeModel(model)
}

/**
 * Whether Solar Free's requests may be kept to train models now: its two
 * data consents are both on under the current wording, the same test that
 * puts `X-Collect-Log-Payload: true` on its requests (decision 0239 item 14).
 * Without that, Upstage stores nothing, and Drive files may go to it.
 */
export function solarFreeTrains(settings: Pick<AiSettings, 'freePartnerDataConsent'>): boolean {
  return freePartnerDataAllowed(freePartnerDataConsentInForce(settings.freePartnerDataConsent))
}

/**
 * Whether the AI the person chose is a free connection that may train on
 * what it receives; `auto` never lands on one. Solar Free counts only while
 * its data consents are on.
 */
export function freeAiInUse(
  settings: Pick<AiSettings, 'provider' | 'providers' | 'freePartnerDataConsent'>,
): boolean {
  const provider = settings.provider
  if (provider === FREE_PARTNER_ID) return solarFreeTrains(settings)
  if (provider === 'copilot') return true
  if (provider !== 'gemini' && provider !== 'openrouter') return false
  return isFreeAi(provider, settings.providers[provider]?.model)
}

export function createDriveRunGuard(deps: {
  documentOf(senderId: number): string | null
  isDrivePath(path: string): boolean
  /** why the run is refused: a free connection, or Solar Free with its data consents on */
  refusal(kind: 'free-ai' | 'solar-free'): string
  /** Solar Free's consents as they are at this send (`solarFreeTrains` on the stored settings) */
  solarFreeTrains?: (() => boolean) | undefined
  /** whether work without a window holds Drive content; without this it may */
  taskHoldsDrive?: ((taskId: string) => boolean) | undefined
  /** the window is about to be told what is in a Drive file */
  markWindow?: ((window: number) => void) | undefined
}): {
  check: AiRunGuard
  /** the window was given these files: a Drive one marks it until it closes */
  trackMaterials(contents: HandoffWebContents, paths: readonly string[]): void
  /** the window was given Drive content */
  mark(contents: HandoffWebContents): void
  /** the conversation that held the content is over */
  forgetMaterials(id: number): void
  /** the window has Drive content: its document, or what it was given */
  holdsMaterials(id: number): boolean
} {
  // The handoff is consumed before the first send, and its contents can remain
  // in the draft, conversation, or document when the provider changes later.
  const tabsWithDriveMaterial = new Set<number>()
  // a window forgotten and marked again is still followed by its first listener
  const followed = new Set<number>()
  const mark = (contents: HandoffWebContents): void => {
    const id = contents.id
    if (contents.isDestroyed()) return
    tabsWithDriveMaterial.add(id)
    if (followed.has(id)) return
    followed.add(id)
    contents.once('destroyed', () => {
      tabsWithDriveMaterial.delete(id)
      followed.delete(id)
    })
  }
  const holdsMaterials = (id: number): boolean => {
    if (tabsWithDriveMaterial.has(id)) return true
    const path = deps.documentOf(id)
    return path !== null && deps.isDrivePath(path)
  }
  return {
    check({ senderId, taskId, provider, model, files = [] }) {
      // read at every send: turning the consents off lets the next one through
      const kind = isFreeAi(provider, model)
        ? 'free-ai'
        : provider === FREE_PARTNER_ID && deps.solarFreeTrains?.() === true
          ? 'solar-free'
          : null
      const hasDriveFile = files.some(deps.isDrivePath)
      if (!kind) {
        // what the other provider says of the file is given to the window
        if (hasDriveFile && senderId !== undefined) deps.markWindow?.(senderId)
        return null
      }
      const holds =
        hasDriveFile ||
        (senderId === undefined
          ? (deps.taskHoldsDrive?.(taskId) ?? true)
          : holdsMaterials(senderId))
      return holds ? deps.refusal(kind) : null
    },
    trackMaterials(contents, paths) {
      if (paths.some(deps.isDrivePath)) mark(contents)
    },
    mark,
    forgetMaterials(id) {
      tabsWithDriveMaterial.delete(id)
    },
    holdsMaterials,
  }
}
