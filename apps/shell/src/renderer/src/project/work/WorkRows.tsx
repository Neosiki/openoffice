import type { ReactElement } from 'react'
import type { WorkDocument, WorkState } from '@genoffice/project-store/work-api'
import { FileBadge } from '../../Home'
import { useProjectTabText } from '../../i18n/project-tab'
import type { ProjectTabKeys } from '../../i18n/project-tab/types'
import { nameOf } from '../document-path'
import { MoreButton, type MenuPoint } from '../row-menu'
import { stopText } from './stop-text'
import { fromText, titleOf, useWorkText, type WorkText } from './work-text'
import './work.css'

/** What a line can have done to a document the AI is asked for. By its id */
export interface WorkActions {
  stop: (id: string) => void
  resume: (id: string) => void
  takeOff: (id: string) => void
  answer: (id: string) => void
  /** what was pressed and has not begun yet */
  pressed: string | null
}

type WorkKey = ProjectTabKeys['work']
const STEPS = {
  thinking: 'stepThinking',
  reading: 'stepReadingAny',
  writing: 'stepWriting',
  building: 'stepBuilding',
} as const satisfies Record<Extract<WorkState, { kind: 'writing' }>['step'], WorkKey>

function waitText(tx: WorkText, reason: Extract<WorkState, { kind: 'waiting' }>['for']): string {
  if (!reason) return tx('waitsSoon')
  if (!('name' in reason)) return tx(reason.how === 'memory' ? 'waitsMemory' : 'waitsConnection')
  return tx(reason.how === 'turn' ? 'waitsTurn' : 'waitsAfter', { name: titleOf(reason.name) })
}

/** The second line of a document that is not opened yet */
function stateText(tx: WorkText, { state, from }: WorkDocument, aiOn: boolean): string | null {
  if (state.kind === 'done') return fromText(tx, 'made', from)
  if (!aiOn) return tx('aiIsOff')
  if (state.kind === 'waiting') return waitText(tx, state.for)
  if (state.kind === 'asking') return tx('asks')
  if (state.kind === 'stopped') return stopText(tx, state.stop, state.started)
  if (state.step === 'reading' && state.file) {
    return tx('stepReading', { file: nameOf(state.file) })
  }
  return tx(STEPS[state.step])
}

export interface WorkRowContentProps {
  work: WorkDocument
  /** null while AI is off: the lines stay, and nothing can be done from them */
  actions: WorkActions | null
  open: (path: string) => void
  /** its buttons are in the tab order */
  reachable: boolean
  hasMenu: boolean
  menuOpen: boolean
  onMenu: (at: MenuPoint) => void
}

/** The line of a document the AI is asked for, for as long as the folder has no file to show */
export function WorkRowContent(props: WorkRowContentProps): ReactElement {
  const { work, actions } = props
  const { state } = work
  const tx = useWorkText()
  const text = stateText(tx, work, actions !== null)
  const tabIndex = props.reachable ? 0 : -1

  const action = (key: WorkKey, run: (id: string) => void, more: object = {}): ReactElement => (
    <button
      // another button: a second click meant for the one before does not reach it
      key={key}
      type="button"
      className={key === 'takeOff' ? 'project-link' : 'project-button'}
      tabIndex={tabIndex}
      aria-label={`${tx(key)}: ${work.name}`}
      onClick={() => run(work.id)}
      {...more}
    >
      {tx(key)}
    </button>
  )

  return (
    <>
      <div role="gridcell" className="project-row-text work-row-text">
        <span className="project-row-icon">
          <FileBadge ext={work.format} size={28} />
        </span>
        <div className="project-row-lines">
          <div className="project-row-name">{work.name}</div>
          {text && <div className="project-row-sub">{text}</div>}
        </div>
      </div>
      <div role="gridcell" className="project-row-state">
        {state.kind === 'waiting' && (
          <>
            <span>{tx('waiting')}</span>
            {actions && action('takeOff', actions.takeOff)}
          </>
        )}
        {state.kind === 'writing' && (
          <>
            <strong>{tx('writing')}</strong>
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
