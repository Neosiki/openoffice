import { type ReactElement } from 'react'
import type { QuestionSurfaceView } from '@genoffice/agent-core'
import type { ProjectId } from '@genoffice/project-store'
import type { WorkQuestion } from '@genoffice/project-store/work-api'
import { QuestionFields, useQuestionForm } from '@genoffice/ui'
import { useProjectTabText } from '../../i18n/project-tab'
import { useI18n } from '../../locale'
import { useAnswer } from '../use-answer'
import { MessageLine, useMessage } from '../view-message'
import { ViewHead } from '../ViewHead'
import { startMessage, useStart } from './use-start'
import type { Work } from './use-work'
import { useWorkText } from './work-text'
import './work.css'

export interface QuestionViewProps {
  projectId: ProjectId
  /** the document that asks */
  id: string
  work: Work
  onBack: () => void
}

/** What the AI asks about one document. Any of it may stay open */
export function QuestionView({ projectId, id, work, onBack }: QuestionViewProps): ReactElement {
  const tx = useWorkText()
  const shell = useProjectTabText('shell')
  const {
    answer: question,
    failed,
    load,
  } = useAnswer<WorkQuestion | null>(async () => {
    const found = await window.projectWorkApi?.question({ projectId, id })
    if (found === undefined) throw new Error('no answer')
    return found
  }, id)
  const listed = work.snapshot?.documents.find((each) => each.id === id)
  const name = question?.name ?? listed?.name ?? ''
  return (
    <div className="project-view">
      <ViewHead title={name} onBack={onBack} />
      {question && (
        <Questions
          view={question.view as QuestionSurfaceView}
          projectId={projectId}
          id={id}
          work={work}
          onBack={onBack}
        />
      )}
      {question === null && (
        <p className="project-notice" role="status">
          {tx('questionGone')}
        </p>
      )}
      {question === undefined && failed && (
        <p className="project-notice" role="alert">
          <span>{shell('readFailed')}</span>
          <button type="button" className="project-button" onClick={() => void load()}>
            {shell('tryAgain')}
          </button>
        </p>
      )}
    </div>
  )
}

function Questions({
  view,
  projectId,
  id,
  work,
  onBack,
}: QuestionViewProps & { view: QuestionSurfaceView }): ReactElement {
  const tx = useWorkText()
  const shell = useProjectTabText('shell')
  const { lang } = useI18n()
  const form = useQuestionForm(view, true)
  const { message, tell, clear } = useMessage()
  const { pressed, isChecking, begin } = useStart()
  const isSending = pressed !== null

  const send = async (): Promise<void> => {
    if (isSending) return
    clear()
    const answer = form.submission()
    const outcome = await begin(id, () => window.projectWorkApi?.answer({ projectId, id, answer }))
    if (!outcome) return
    if (outcome.status !== 'ok') return tell(startMessage(tx, shell, outcome, 'document'))
    // the documents show what became of it as soon as they are back
    await work.reload()
    onBack()
  }

  return (
    <>
      <div>
        <p className="project-lead">{tx('questionLead')}</p>
        {[view.title, view.description].map(
          (text, index) =>
            text && (
              <p key={index} className="project-lead work-said" dir="auto">
                {text}
              </p>
            ),
        )}
      </div>
      <MessageLine message={isChecking ? { text: tx('checking'), number: 0 } : message} />
      <div className="project-frame work-questions">
        <QuestionFields view={view} lang={lang} form={form} />
      </div>
      {view.footer && (
        <p className="project-lead work-said" dir="auto">
          {view.footer}
        </p>
      )}
      <div className="project-view-foot">
        <p>{tx('questionBlank')}</p>
        <button
          type="button"
          className="project-button is-primary is-large"
          aria-disabled={isSending}
          aria-busy={isSending}
          onClick={() => void send()}
        >
          {tx('questionSend')}
        </button>
      </div>
    </>
  )
}
