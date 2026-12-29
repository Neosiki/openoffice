import { useId, useRef, useState, type FormEvent, type ReactElement } from 'react'
import type { ProjectId } from '@genoffice/project-store'
import { SHARED_LIMITS } from '@genoffice/project-store/bundle-api'
import { useProjectTabText } from '../i18n/project-tab'
import { doneText } from './done-text'
import { invalidKey } from './SharedEditor'

export interface ShortQuestionProps {
  projectId: ProjectId
  sharedId: string
  /** the short form the documents still have */
  short: string
  /** says what is wrong to a screen reader; it stands below the field as well */
  onProblem: (text: string) => void
  /** the new one is kept; the places are to be read again */
  onAnswered: () => Promise<void>
}

/** Asks for the short form of a value that was changed without one */
export function ShortQuestion(props: ShortQuestionProps): ReactElement {
  const tx = useProjectTabText('align')
  const shared = useProjectTabText('shared')
  const shell = useProjectTabText('shell')
  const id = useId()
  const [short, setShort] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const busy = useRef(false)

  const refuse = (text: string): void => {
    setProblem(text)
    props.onProblem(text)
  }

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (busy.current) return
    busy.current = true
    setProblem(null)
    try {
      const { projectId, sharedId } = props
      const done = await window.projectBundleApi?.setShort({
        projectId,
        id: sharedId,
        short: short.trim(),
      })
      if (done?.status === 'ok') await props.onAnswered()
      else if (done?.status === 'invalid') refuse(shared(invalidKey(done.field, 'text')))
      else refuse(doneText(shell, done?.status))
    } catch {
      refuse(shell('failed'))
    }
    busy.current = false
  }

  return (
    <form
      className="align-short"
      noValidate
      data-row={`short:${props.sharedId}`}
      onSubmit={(event) => void submit(event)}
    >
      <label htmlFor={id}>{tx('short', { short: props.short })}</label>
      <div className="project-field-line">
        <input
          id={id}
          className="project-input"
          data-row-main=""
          autoComplete="off"
          maxLength={SHARED_LIMITS.shortChars}
          value={short}
          aria-invalid={problem !== null}
          aria-describedby={problem ? `${id}-problem` : undefined}
          onChange={(event) => setShort(event.target.value)}
        />
        <button type="submit" className="project-button">
          {tx('shortSave')}
        </button>
      </div>
      {problem && (
        <p id={`${id}-problem`} className="project-field-error">
          {problem}
        </p>
      )}
    </form>
  )
}
