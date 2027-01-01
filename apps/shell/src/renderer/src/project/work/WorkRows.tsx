import type { ReactElement } from 'react'
import type { DocumentRow } from '@genoffice/project-store/bundle-api'
import type { WorkDocument } from '@genoffice/project-store/work-api'
import { FileBadge } from '../../Home'
import { useProjectTabText } from '../../i18n/project-tab'
import type { ProjectTabKeys } from '../../i18n/project-tab/types'
import { folderOf } from '../document-path'
import { MoreButton, type MenuPoint } from '../row-menu'
import { isChanging, stateText, waitsInDocument } from './state-text'
import { changedText, useEditText, useWorkText } from './work-text'
import './work.css'

/** What a line can have done to a document the AI is asked for. By its id */
export interface WorkActions {
  stop: (id: string) => void
  resume: (id: string) => void
  takeOff: (id: string) => void
  answer: (id: string) => void
  /** makes a plan to bring changed sources into the document at this path */
  reflect: (path: string) => void
  /** what was pressed and has not begun yet */
  pressed: string | null
}

type WorkKey = ProjectTabKeys['work']

export interface WorkRowContentProps {
  work: WorkDocument
  /** the file that is being changed, when the project lists it */
  document?: DocumentRow | undefined
  /** null: the line stays, and nothing can be done from it while AI is off */
  actions: WorkActions | null
  aiOn: boolean
  open: (path: string) => void
  /** shows what was changed in the document before and nobody confirmed */
  showChanges: (path: string) => void
  /** its buttons are in the tab order */
  reachable: boolean
  hasMenu: boolean
  menuOpen: boolean
  onMenu: (at: MenuPoint) => void
}

/** The line of a document the AI is asked for: one without a file yet, or one it changes */
export function WorkRowContent(props: WorkRowContentProps): ReactElement {
  const { work, document, actions } = props
  const { state, base } = work
  const tx = useWorkText()
  const edit = useEditText()
  const documents = useProjectTabText('documents')
  const text = stateText(tx, edit, work, props.aiOn)
  const tabIndex = props.reachable ? 0 : -1
  const folder = work.how === 'edit' && base ? folderOf(document?.path ?? base) : ''

  const button = (label: string, run: () => void, more: object = {}): ReactElement => (
    <button
      // another button: a second click meant for the one before does not reach it
      key={label}
      type="button"
      className="project-button"
      tabIndex={tabIndex}
      aria-label={`${label}: ${work.name}`}
      onClick={run}
      {...more}
    >
      {label}
    </button>
  )
  const action = (key: WorkKey, run: (id: string) => void, more: object = {}): ReactElement =>
    button(tx(key), () => run(work.id), more)

  return (
    <>
      <div role="gridcell" className="project-row-text work-row-text">
        <span className="project-row-icon">
          <FileBadge ext={work.format} size={28} />
        </span>
        <div className="project-row-lines">
          <div className="project-row-name">
            {work.name}
            {folder && <span className="project-faint"> {folder}</span>}
          </div>
          {text && <div className="project-row-sub">{text}</div>}
        </div>
      </div>
      <div role="gridcell" className="project-row-state">
        {document && document.changed > 0 && (
          <ChangedLink
            row={document}
            tabIndex={tabIndex}
            onShow={() => props.showChanges(document.path)}
          />
        )}
        {state.kind === 'waiting' && (
          <>
            <span>{tx('waiting')}</span>
            {base !== undefined && waitsInDocument(work)
              ? button(documents('openDocument'), () => props.open(base))
              : actions && action('takeOff', actions.takeOff, { className: 'project-link' })}
          </>
        )}
        {state.kind === 'writing' && (
          <>
            <strong>{isChanging(work) ? edit('editing') : tx('writing')}</strong>
            {actions && action('stop', actions.stop)}
          </>
        )}
        {state.kind === 'asking' && (
          <>
            <strong>{tx('asking', { count: state.count })}</strong>
            {actions && action('answer', actions.answer)}
          </>
        )}
        {state.kind === 'stopped' && (
          <>
            <strong>{tx('stopped')}</strong>
            {actions &&
              action('resume', actions.resume, {
                'aria-disabled': actions.pressed !== null,
                'aria-busy': actions.pressed === work.id,
              })}
          </>
        )}
        {state.kind === 'done' && (
          <NewDocument name={work.name} tabIndex={tabIndex} onOpen={() => props.open(state.path)} />
        )}
      </div>
      {props.hasMenu && (
        <div role="gridcell" className="project-row-more">
          <MoreButton
            name={work.name}
            tabIndex={tabIndex}
            open={props.menuOpen}
            onMenu={props.onMenu}
          />
        </div>
      )}
    </>
  )
}

/** Unconfirmed changes of a document whose line tells something else first */
export function ChangedLink({
  row,
  tabIndex,
  onShow,
}: {
  row: DocumentRow
  tabIndex: number
  onShow: () => void
}): ReactElement {
  const edit = useEditText()
  const documents = useProjectTabText('documents')
  const label = changedText(documents, edit, row)
  return (
    <button
      type="button"
      className="project-link"
      tabIndex={tabIndex}
      aria-label={`${label}: ${row.name}`}
      onClick={onShow}
    >
      {label}
    </button>
  )
}

/** The mark of a made document nobody opened yet */
export function NewDocument({
  name,
  tabIndex,
  onOpen,
}: {
  name: string
  tabIndex: number
  onOpen: () => void
}): ReactElement {
  const tx = useWorkText()
  const documents = useProjectTabText('documents')
  return (
    <>
      <strong>{tx('isNew')}</strong>
      <button
        type="button"
        className="project-button"
        tabIndex={tabIndex}
        aria-label={`${documents('open')}: ${name}`}
        onClick={onOpen}
      >
        {documents('open')}
      </button>
    </>
  )
}
