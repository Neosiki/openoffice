import { useId, type ReactElement, type ReactNode, type RefObject } from 'react'
import './proposal.css'

/** The frame of the cards in a conversation, as the question card has it */
export function ProposalFrame({
  title,
  state,
  badge,
  box,
  children,
}: {
  title: string
  /** of an open one the buttons are there; the others only tell */
  state: 'open' | 'applied' | 'taken' | 'dismissed' | 'unknown' | 'failed'
  badge?: string
  box: RefObject<HTMLElement | null>
  children: ReactNode
}): ReactElement {
  const id = useId()
  const isLocked = state !== 'open' && state !== 'failed'
  return (
    <section
      ref={box}
      className={`ai-qcard proposal-card${isLocked ? ' ai-qcard-locked' : ''}`}
      data-state={state}
      aria-labelledby={id}
      tabIndex={-1}
    >
      <div className="ai-qcard-header" id={id}>
        <span className="ai-qcard-title">{title}</span>
        {badge && <span className="ai-qcard-badge">{badge}</span>}
      </div>
      {children}
    </section>
  )
}
