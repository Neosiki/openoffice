import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import type { ProjectId } from '@genoffice/project-store'
import type { SharedRow } from '@genoffice/project-store/bundle-api'
import type { PlannedDocument, WorkMode, WorkPlan } from '@genoffice/project-store/work-api'
import { FileBadge } from '../../Home'
import { useProjectTabText } from '../../i18n/project-tab'
import { useI18n } from '../../locale'
import { doneText } from '../done-text'
import { useNextFocus } from '../use-next-focus'
import { MessageLine, useMessage } from '../view-message'
import { ViewHead } from '../ViewHead'
import { plannedStarts, type PlannedStart } from './plan-starts'
import { PlanValues, type ValueChange } from './PlanValues'
import { startMessage, useStart } from './use-start'
import type { Work } from './use-work'
import { fromText, joined, titleOf, useWorkText } from './work-text'
import './work.css'

export interface PlanViewProps {
  projectId: ProjectId
  plan: WorkPlan
  work: Work
  shared: readonly SharedRow[]
  quiet: boolean
  onBack: () => void
}

/** What the AI is about to write: the person takes documents off, changes values and starts it */
export function PlanView(props: PlanViewProps): ReactElement {
  const { projectId, plan, work, shared } = props
  const { documents, left, values } = plan
  const settings = work.snapshot?.settings
  const tx = useWorkText()
  const shell = useProjectTabText('shell')
  const box = useRef<HTMLDivElement>(null)
  const nextFocus = useNextFocus(box)
  const { message, tell, clear } = useMessage()
  const { pressed, isChecking, begin } = useStart()
  const isStarting = pressed !== null
  const [mode, setMode] = useState<WorkMode>(settings?.mode ?? 'turn')
  const [noAsk, setNoAsk] = useState(settings ? !settings.ask : false)
  const [editing, setEditing] = useState<{ id: string; refused: boolean } | null>(null)

  // what is typed belongs to this value alone: with it goes the field
  const isValueGone = editing !== null && !values.some(({ id }) => id === editing.id)
  useEffect(() => {
    if (!isValueGone) return
    if (document.activeElement === document.body) nextFocus([])
    setEditing(null)
    tell({ text: doneText(shell, 'missing') })
    // `shell` is another one with every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isValueGone])

  const progress = work.snapshot?.progress
  const starts = useMemo(
    () =>
      plannedStarts(documents, {
        oneByOne: mode === 'turn' || plan.oneAtATime || plan.alwaysAsks,
        behind: !!progress && progress.writing + progress.waiting > 0,
      }),
    [documents, mode, plan.oneAtATime, plan.alwaysAsks, progress],
  )

  type Edit = Parameters<NonNullable<typeof window.projectWorkApi>['editPlan']>[0]['edit']
  const edit = async (change: Edit): Promise<'ok' | 'invalid' | 'failed'> => {
    let result
    try {
      result = await window.projectWorkApi?.editPlan({ projectId, planId: plan.id, edit: change })
    } catch {
      result = undefined
    }
    await work.reload()
    if (!result || result.gone) return 'failed'
    return result.invalid ? 'invalid' : 'ok'
  }
  const changeDocuments = async (change: Edit, focus: string[]): Promise<void> => {
    if (isStarting) return
    clear()
    nextFocus(focus)
    if ((await edit(change)) === 'failed') tell({ text: shell('failed') })
  }

  const takeOff = (id: string): void => {
    const rows = documents.map((each) => `plan:${each.id}`)
    const at = documents.findIndex((each) => each.id === id)
    const others = [...rows.slice(at + 1), ...rows.slice(0, at).reverse()]
    void changeDocuments({ remove: id }, [...others, 'plan:left'])
  }

  const changeValue = async (
    id: string,
    { raw, short }: ValueChange,
  ): Promise<'ok' | 'invalid' | 'failed'> => {
    const result = await edit({ value: id, raw, ...(short !== undefined && { short }) })
    if (result === 'ok') setEditing(null)
    return result
  }

  const start = async (): Promise<void> => {
    if (isStarting || documents.length === 0) return
    clear()
    // what is typed there is in no document yet
    if (editing) return tell({ text: tx('valueOpen') })
    const outcome = await begin(plan.id, () =>
      window.projectWorkApi?.start({
        projectId,
        planId: plan.id,
        // what this connection does not leave to the person stays as it was picked before
        mode: plan.alwaysAsks && settings ? settings.mode : mode,
        ask: plan.alwaysAsks ? (settings?.ask ?? true) : !noAsk,
      }),
    )
    if (!outcome) return
    if (outcome.status !== 'ok') tell(startMessage(tx, shell, outcome, 'plan'))
    if (outcome.status === 'invalid') setEditing({ id: outcome.value, refused: true })
    // started, the plan is gone, and this view with it
    await work.reload()
  }

  return (
    <div ref={box} className="project-view work-plan">
      <ViewHead title={tx('planTitle')} onBack={props.onBack} quiet={props.quiet} />
      <MessageLine message={isChecking ? { text: tx('checking'), number: 0 } : message} />
      <div>
        {values.length > 0 && (
          <PlanValues
            key={editing?.refused ? `refused:${editing.id}` : 'values'}
            values={values}
            shared={shared}
            locked={isStarting}
            editing={editing?.id ?? null}
            onEditing={(id) => setEditing(id === null ? null : { id, refused: false })}
            refused={editing?.refused ?? false}
            onChange={changeValue}
          />
        )}
        <section className="project-section" aria-labelledby="work-documents">
          <div className="project-section-head">
            <h2 id="work-documents">{tx('documents', { count: documents.length })}</h2>
            <p>{tx('documentsLead')}</p>
          </div>
          <div className="project-frame">
            {documents.length > 0 ? (
              <ul className="project-rows" aria-labelledby="work-documents">
                {documents.map((each) => (
                  <PlannedRow
                    key={each.id}
                    document={each}
                    start={starts.get(each.id)!}
                    onTakeOff={() => takeOff(each.id)}
                  />
                ))}
              </ul>
            ) : (
              <p className="project-empty">{tx('noDocuments')}</p>
            )}
          </div>
          {left.length > 0 && (
            <p className="project-lead" data-row="plan:left">
              <span role="status">{tx('takenOff', { count: left.length })}</span>{' '}
              <button
                type="button"
                className="project-link"
                data-row-main=""
                onClick={() => void changeDocuments({ restore: true }, [`plan:${left[0]!.id}`])}
              >
                {tx('putBack')}
              </button>
            </p>
          )}
        </section>
      </div>
      {plan.answersAfter && <p className="project-lead">{tx('answersAfter')}</p>}
      {!plan.alwaysAsks && (
        <Choice
          type="checkbox"
          checked={noAsk}
          onChange={() => setNoAsk((last) => !last)}
          label={tx('noAsk')}
          hint={tx('noAskHint')}
        />
      )}
      <div className="work-start">
        <fieldset className="work-ways">
          <legend>{tx('order')}</legend>
          <Choice
            type="radio"
            checked={mode === 'turn' || plan.alwaysAsks}
            onChange={() => setMode('turn')}
            label={tx('turn')}
            hint={tx('turnHint')}
          />
          <Choice
            type="radio"
            checked={mode === 'together' && !plan.alwaysAsks}
            disabled={plan.alwaysAsks}
            onChange={() => setMode('together')}
            label={tx('together')}
            hint={tx(plan.oneAtATime || plan.alwaysAsks ? 'oneAtATime' : 'togetherHint')}
          />
        </fieldset>
        <button
          type="button"
          className="project-button is-primary is-large"
          disabled={documents.length === 0}
          aria-disabled={isStarting}
          aria-busy={isStarting}
          onClick={() => void start()}
        >
          {tx('start')}
        </button>
      </div>
    </div>
  )
}

/** A radio button or a check box with a line about what it means */
function Choice({
  type,
  checked,
  disabled = false,
  onChange,
  label,
  hint,
}: {
  type: 'radio' | 'checkbox'
  checked: boolean
  disabled?: boolean
  onChange: () => void
  label: string
  hint: string
}): ReactElement {
  return (
    <label className="work-choice">
      <input
        type={type}
        name={type === 'radio' ? 'work-order' : undefined}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
      <span>
        <span className="work-choice-name">{label}</span>
        <span className="work-choice-hint">{hint}</span>
      </span>
    </label>
  )
}

function PlannedRow({
  document,
  start,
  onTakeOff,
}: {
  document: PlannedDocument
  start: PlannedStart
  onTakeOff: () => void
}): ReactElement {
  const tx = useWorkText()
  const { lang } = useI18n()
  const when = {
    now: () => tx('startsNow'),
    behind: () => tx('startsBehind'),
    nth: () => tx('startsNth', { place: start.how === 'nth' ? start.place : 0 }),
    after: () =>
      tx('startsAfter', {
        names: start.how === 'after' ? joined(lang, start.names.map(titleOf)) : '',
      }),
  }[start.how]()
  return (
    <li className="project-row work-planned" data-row={`plan:${document.id}`}>
      <div className="project-row-text">
        <span className="project-row-icon">
          <FileBadge ext={document.format} size={28} />
        </span>
        <div className="project-row-lines">
          <div className="project-row-name">{document.name}</div>
          <div className="project-row-sub">{fromText(tx, 'written', document.from)}</div>
        </div>
      </div>
      <div className="project-row-state">
        <span>{when}</span>
        <button
          type="button"
          className="project-link"
          data-row-main=""
          aria-label={`${tx('takeOff')}: ${document.name}`}
          onClick={onTakeOff}
        >
          {tx('takeOff')}
        </button>
      </div>
    </li>
  )
}
