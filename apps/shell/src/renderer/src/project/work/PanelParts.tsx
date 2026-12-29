import type { ReactElement } from 'react'
import type { AiSettings } from '@genoffice/ai-provider/browser'
import type { AiSubscriptionStatuses } from '@genoffice/ai-provider/browser'
import type { WorkAi } from '@genoffice/project-store/work-api'
import type { ShowView } from '../views'
import { aiInUse } from './ai-choices'
import { usePanelText, useWorkText } from './work-text'
import './panel.css'

/** What a project's AI panel has beside the question panel of home */

/** In a new conversation of a project that has no instructions */
export function DraftOffer({ onShow }: { onShow: ShowView }): ReactElement {
  const tx = usePanelText()
  return (
    <div className="work-offer">
      <p>{tx('draftOfferLead')}</p>
      <button type="button" className="project-button" onClick={() => onShow({ kind: 'draft' })}>
        {tx('draftOffer')}
      </button>
    </div>
  )
}

export interface OwnAiLineProps {
  /** the app's own settings */
  settings: AiSettings
  statuses: AiSubscriptionStatuses
  /** what the project uses in the place of the app's choice, and for what */
  picked: WorkAi
  use: 'talk' | 'write'
  onShow: ShowView
}

/** Why the panel asks for a connection although the app's own AI may well be there */
export function OwnAiLine({
  settings,
  statuses,
  picked,
  use,
  onShow,
}: OwnAiLineProps): ReactElement {
  const tx = usePanelText()
  const work = useWorkText()
  const { name } = aiInUse({ settings, statuses }, picked)
  return (
    <p className="kb-ask-login" data-own-ai={use}>
      {tx(use === 'talk' ? 'ownTalkAi' : 'ownWriteAi', { name })}{' '}
      <button
        type="button"
        className="kb-ask-login-link"
        onClick={() => onShow({ kind: 'settings', section: 'work' })}
      >
        {work('changeAi')}
      </button>
    </p>
  )
}
