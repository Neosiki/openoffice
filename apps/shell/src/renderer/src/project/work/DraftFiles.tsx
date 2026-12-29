import { useId, type FormEvent, type ReactElement } from 'react'
import { WORK_LIMITS, type DraftFile } from '@genoffice/project-store/work-api'
import { useProjectTabText } from '../../i18n/project-tab'
import { PickList } from '../PickList'
import { usePanelText } from './work-text'

/** What a draft of the instructions is made from */
export type DraftSource = { paths: string[] } | { about: string }

export interface DraftFilesProps {
  /** undefined until main listed them */
  files: readonly DraftFile[] | undefined
  /** they could not be listed */
  failed: boolean
  onAgain: () => void
  /** what the person ticked; null: they changed nothing yet */
  picked: readonly string[] | null
  onPick: (paths: string[]) => void
  /** the work in the person's words, for a folder without a document the AI can read */
  about: string
  onAbout: (about: string) => void
  /** [Make a draft] was pressed and nothing began yet */
  isStarting: boolean
  onStart: (from: DraftSource) => void
}

/** Choosing what the AI reads before it drafts the instructions */
export function DraftFiles(props: DraftFilesProps): ReactElement {
  const { files, failed, about, isStarting } = props
  const tx = usePanelText()
  const documents = useProjectTabText('documents')
  const shell = useProjectTabText('shell')
  const id = useId()
  const listed = new Set(files?.map(({ path }) => path))
  const ticked =
    props.picked?.filter((path) => listed.has(path)) ??
    (files ?? []).flatMap(({ path, picked }) => (picked ? [path] : []))
  const hasFiles = !!files?.length
  const isReady = hasFiles ? ticked.length > 0 : about.trim() !== ''

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (!files || !isReady || isStarting) return
    props.onStart(hasFiles ? { paths: ticked } : { about: about.trim() })
  }

  if (failed && !files) {
    return (
      <p className="project-notice" role="alert">
        <span>{shell('readFailed')}</span>
        <button type="button" className="project-button" onClick={props.onAgain}>
          {shell('tryAgain')}
        </button>
      </p>
    )
  }
  if (!files) {
    return (
      <p className="project-lead" role="status">
        {documents('pickReading')}
      </p>
    )
  }
  const isFull = ticked.length >= WORK_LIMITS.draftFiles
  return (
    <form className="project-view" onSubmit={submit}>
      <p className="project-lead">{tx(hasFiles ? 'draftLead' : 'draftAboutLead')}</p>
      {hasFiles ? (
        <PickList
          label={tx('draftTitle')}
          files={files}
          ticked={new Set(ticked)}
          isFull={isFull}
          onTick={(path) =>
            props.onPick(
              ticked.includes(path) ? ticked.filter((each) => each !== path) : [...ticked, path],
            )
          }
        />
      ) : (
        <div className="work-about">
          <label htmlFor={`${id}-about`}>{tx('draftAbout')}</label>
          <textarea
            id={`${id}-about`}
            className="settings-text"
            maxLength={WORK_LIMITS.whatChars}
            placeholder={tx('draftAboutHint')}
            value={about}
            onChange={(event) => props.onAbout(event.target.value)}
          />
        </div>
      )}
      <div className="project-view-foot">
        <p role="status">
          {hasFiles && tx('draftPicked', { count: ticked.length, most: WORK_LIMITS.draftFiles })}
        </p>
        <button
          type="submit"
          className="project-button is-primary is-large"
          disabled={!isReady}
          aria-disabled={isStarting}
          aria-busy={isStarting}
        >
          {tx('draftMake')}
        </button>
      </div>
    </form>
  )
}
