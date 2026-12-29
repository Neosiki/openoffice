import { useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import type { ProjectId } from '@genoffice/project-store'
import type { BundleDone } from '@genoffice/project-store/bundle-api'
import type { RuleCard } from '@genoffice/project-store/work-api'
import { useProjectTabText } from '../../i18n/project-tab'
import { doneText } from '../done-text'
import { ProposalFrame } from '../ProposalFrame'
import { useAnswer, useShown } from '../use-answer'
import { usePanelText } from './work-text'

/** A sentence the person asked to have in the instructions. They answer once; main keeps the answer */
export function ProposedRule({
  projectId,
  id,
}: {
  projectId: ProjectId
  id: string
}): ReactElement | null {
  const tx = usePanelText()
  const proposal = useProjectTabText('proposal')
  const shell = useProjectTabText('shell')
  const box = useRef<HTMLElement>(null)
  const isShown = useShown()
  const [problem, setProblem] = useState<BundleDone['status'] | 'unanswered' | null>(null)
  /** an answer on its way: a second click is not a second one */
  const busy = useRef(false)
  const pressed = useRef(false)

  const {
    answer: card,
    failed,
    load,
  } = useAnswer<RuleCard>(async () => {
    const [found] = (await window.projectWorkApi?.rules({ projectId, ids: [id] })) ?? []
    if (!found) throw new Error('no answer')
    return found
  }, id)

  // the button that had the focus went with the choice
  const state = card?.state
  useLayoutEffect(() => {
    if (!pressed.current || state === 'open') return
    pressed.current = false
    if (document.activeElement === document.body) box.current?.focus({ preventScroll: true })
  }, [state])

  const settle = async (take: boolean): Promise<void> => {
    if (busy.current) return
    busy.current = true
    setProblem(null)
    let status: BundleDone['status'] | undefined
    try {
      status = (await window.projectWorkApi?.settleRule({ projectId, id, take }))?.status
    } catch {
      status = undefined
    }
    if (isShown.current) {
      pressed.current = true
      // after a refusal too: main knows whether it is still open
      await load()
      if (status !== 'ok') setProblem(status ?? 'unanswered')
    }
    busy.current = false
  }

  const title = tx('ruleTitle')
  if (!card) {
    if (!failed) return null
    return (
      <ProposalFrame title={title} state="failed" box={box}>
        <p className="ai-qcard-desc">{shell('readFailed')}</p>
        <div className="ai-qcard-actions">
          <button type="button" className="ai-qcard-btn-secondary" onClick={() => void load()}>
            {shell('tryAgain')}
          </button>
        </div>
      </ProposalFrame>
    )
  }
  if (card.state === 'unknown') {
    return (
      <ProposalFrame title={title} state="unknown" box={box}>
        <p className="ai-qcard-desc">{proposal('unknown')}</p>
      </ProposalFrame>
    )
  }
  const isOpen = card.state === 'open'
  return (
    <ProposalFrame
      title={title}
      state={card.state}
      {...(!isOpen && { badge: tx(card.state === 'taken' ? 'ruleTaken' : 'ruleDismissed') })}
      box={box}
    >
      <p className="work-rule-said" dir="auto">
        {card.text}
      </p>
      {isOpen && card.hasAddress && <p className="ai-qcard-desc">{tx('ruleAddress')}</p>}
      {problem && (
        <p className="ai-qcard-desc" role="alert">
          {doneText(shell, problem === 'unanswered' ? undefined : problem)}
        </p>
      )}
      {isOpen && (
        <div className="ai-qcard-actions">
          <button type="button" className="ai-qcard-btn-primary" onClick={() => void settle(true)}>
            {tx('ruleTake')}
          </button>
          <button
            type="button"
            className="ai-qcard-btn-secondary"
            onClick={() => void settle(false)}
          >
            {tx('ruleDismiss')}
          </button>
        </div>
      )}
    </ProposalFrame>
  )
}
