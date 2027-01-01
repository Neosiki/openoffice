import type { ReactElement, ReactNode } from 'react'
import type { WorkSnapshot } from '@genoffice/project-store/work-api'
import { useI18n } from '../../locale'
import { summaryOf } from './notice-text'
import { sentencesText, useEditText, useWorkText } from './work-text'
import './work.css'

export interface WorkNoticeProps {
  work: WorkSnapshot | null
  aiOn: boolean
  /** [Go on with all] was pressed and nothing began yet */
  resuming: boolean
  onViewPlan: () => void
  onDiscardPlan: () => void
  onStopAll: () => void
  onGiveUp: () => void
  onUndo: () => void
  onResumeAll: () => void
  onChangeAi: () => void
}

/** Above the documents: a plan that waits, and how far the documents are that the AI writes */
export function WorkNotice(props: WorkNoticeProps): ReactElement {
  const { work, aiOn } = props
  const { lang } = useI18n()
  const tx = useWorkText()
  const edit = useEditText()
  const plan = aiOn ? work?.plan : null
  const dropped = aiOn ? (work?.dropped ?? 0) : 0
  const summary = work && summaryOf(work, aiOn, lang, tx)
  const state = aiOn ? summary?.state : undefined
  const planText = (count: number): string =>
    count > 0 ? tx('planWaits', { count }) : edit('planEmpty')
  return (
    <div className="work-notices">
      <NoticeLine text={plan ? planText(plan.documents.length) : ''}>
        <button
          type="button"
          className="project-button"
          data-row="work:plan"
          data-row-main=""
          onClick={props.onViewPlan}
        >
          {tx('viewPlan')}
        </button>
        <button type="button" className="project-button" onClick={props.onDiscardPlan}>
          {tx('discard')}
        </button>
      </NoticeLine>
      <NoticeLine text={dropped > 0 ? tx('takenOff', { count: dropped }) : ''}>
        <button
          type="button"
          className="project-button"
          data-row="work:undo"
          data-row-main=""
          onClick={props.onUndo}
        >
          {tx('undo')}
        </button>
      </NoticeLine>
      <NoticeLine
        cause={summary?.blocked ? summary.sentences[0] : undefined}
        text={sentencesText(lang, summary?.sentences.slice(summary.blocked ? 1 : 0) ?? [])}
      >
        {summary?.blocked && (
          <button type="button" className="project-button" onClick={props.onChangeAi}>
            {tx('changeAi')}
          </button>
        )}
        {state === 'stopped' && (
          <button key="give-up" type="button" className="project-button" onClick={props.onGiveUp}>
            {tx('giveUp')}
          </button>
        )}
        {state === 'stopped' && (
          <button
            key="resume"
            type="button"
            className="project-button"
            data-row="work:resume"
            data-row-main=""
            aria-busy={props.resuming}
            aria-disabled={props.resuming}
            onClick={props.onResumeAll}
          >
            {tx('resumeAll')}
          </button>
        )}
        {(state === 'running' || state === 'asking') && (
          <button
            key="stop"
            type="button"
            className="project-button"
            data-row="work:stop"
            data-row-main=""
            onClick={props.onStopAll}
          >
            {tx('stopAll')}
          </button>
        )}
      </NoticeLine>
    </div>
  )
}

/**
 * A sentence with what can be done about it. The live region is there before it has
 * something to say, so that is heard, and the buttons are not read out with it.
 */
function NoticeLine({
  cause,
  text,
  children,
}: {
  cause?: string | undefined
  text: string
  children: ReactNode
}): ReactElement {
  return (
    <div className={text ? 'project-notice' : undefined}>
      <span role="status">
        {cause && (
          <>
            <strong>{cause}</strong>{' '}
          </>
        )}
        {text}
      </span>
      {text && <div className="work-notice-buttons">{children}</div>}
    </div>
  )
}
