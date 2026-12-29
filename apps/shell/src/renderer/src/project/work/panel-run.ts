import type { AiProviderId, AiSettings } from '@genoffice/ai-provider/browser'
import type { WorkAi } from '@genoffice/project-store/work-api'
import type { PanelProjectSkillOptions, ProjectActiveChat } from '@genoffice/ui'
import { exactAi } from '../../../../shared/project-ai-pick'
import { changeAiSettings, readAiSettings } from '../../settings-ai'
import type { Work } from './use-work'

/** What the question panel does for a project beyond asking: handing over, and its own AI */

export interface WorkToolsDeps {
  /** the chat the run answers in */
  chat: () => ProjectActiveChat | null
  /** the person's message the run answers */
  said: () => string
  /** values wait on a card of the shared content */
  onProposal: (id: string) => void
  onRule: (id: string) => void
}

/** The tools of a project's own tab that hand documents over and propose a rule */
export function workToolsOf(
  deps: WorkToolsDeps,
): Pick<PanelProjectSkillOptions, 'documents' | 'rules'> {
  const api = window.projectWorkApi
  if (!api) return {}
  return {
    documents: {
      request: (args) => {
        const chat = deps.chat()
        if (chat?.kind !== 'project') throw new Error('the question has no chat')
        return api.request({ ...args, chatId: chat.chatId, said: deps.said() })
      },
      onProposed: deps.onProposal,
    },
    rules: { propose: (args) => api.proposeRule(args), onProposed: deps.onRule },
  }
}

/**
 * "Continue with ..." in a project that has an AI of its own: that pick is another one now, and
 * the app's choice is `appProvider` as it was. null: it could not be written
 */
export async function continueProjectWith(
  provider: AiProviderId,
  work: Pick<Work, 'changeSettings'>,
  appProvider: AiSettings['provider'] | undefined,
): Promise<{ app: AiSettings; talkAi: WorkAi } | null> {
  let app = await readAiSettings()
  // the Upstage key the notice takes becomes the app's choice when it is connected
  if (provider === 'upstage' && app?.provider === provider && appProvider) {
    app = await changeAiSettings((current) => ({ ...current, provider: appProvider }))
  }
  if (!app) return null
  const talkAi = exactAi(app, provider)
  return (await work.changeSettings({ talkAi })) ? { app, talkAi } : null
}
