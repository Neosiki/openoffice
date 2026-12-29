import type { ReactElement } from 'react'
import type { DocumentRefusal } from '@genoffice/project-store/bundle-api'
import { useProjectTabText } from '../i18n/project-tab'
import { REFUSALS } from './refusal'

export interface RefusalStepProps {
  why: DocumentRefusal
  /** the document's name, for a screen reader */
  name: string
  onOpen: () => void
  onAgain: () => void
}

/** The button for what the person can do about a document that is left out, if there is something */
export function RefusalStep({ why, name, onOpen, onAgain }: RefusalStepProps): ReactElement | null {
  const tx = useProjectTabText('documents')
  const shell = useProjectTabText('shell')
  const { step } = REFUSALS[why]
  if (!step) return null
  const label = step === 'open' ? tx('openDocument') : shell('tryAgain')
  return (
    <button
      type="button"
      className="project-button"
      aria-label={`${label}: ${name}`}
      onClick={step === 'open' ? onOpen : onAgain}
    >
      {label}
    </button>
  )
}
