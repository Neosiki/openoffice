import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import type { ProjectId } from '@genoffice/project-store'
import type { SharedRow } from '@genoffice/project-store/bundle-api'
import type { PlannedDocument, WorkMode, WorkPlan } from '@genoffice/project-store/work-api'
import { useProjectTabText } from '../../i18n/project-tab'
import { doneText } from '../done-text'
import { useOpenDocument } from '../open-document'
import { useNextFocus } from '../use-next-focus'
import { MessageLine, useMessage } from '../view-message'
import { ViewHead } from '../ViewHead'
import { plannedStarts } from './plan-starts'
import { CannotRows, PlannedRows } from './PlanRows'
import { PlanValues, type ValueChange } from './PlanValues'
import { startMessage, useStart } from './use-start'
import type { Work } from './use-work'
import { cannotText } from './stop-text'
import { useEditText, useWorkText } from './work-text'
import './work.css'

export interface PlanViewProps {
  projectId: ProjectId
  plan: WorkPlan
  work: Work
  shared: readonly SharedRow[]
  quiet: boolean
  onBack: () => void
}

const isEdit = ({ how }: PlannedDocument): boolean => how === 'edit'
const rowOf = ({ id }: { id: string }): string => `plan:${id}`

/** What the AI is about to do: the person takes documents off, changes values and starts it */
export function PlanView(props: PlanViewProps): ReactElement {
  const { projectId, plan, work, shared } = props
  const { documents, left, values, cannot = [] } = plan
  const toEdit = documents.filter(isEdit)
  const toMake = documents.filter((each) => !isEdit(each))
  const settings = work.snapshot?.settings
  const tx = useWorkText()
  const edits = useEditText()
  const shell = useProjectTabText('shell')
  const box = useRef<HTMLDivElement>(null)
  const nextFocus = useNextFocus(box)
  const said = useMessage()
  const { message, tell, clear } = said
  const open = useOpenDocument(projectId, said)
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
    if (!result || result.gone || result.failed) return 'failed'
    return result.invalid ? 'invalid' : 'ok'
  }
  const changeDocuments = async (change: Edit, focus: string[]): Promise<void> => {
    if (isStarting) return
    clear()
    nextFocus(focus)
    if ((await edit(change)) === 'failed') tell({ text: shell('failed') })
  }

  const takeOff = (id: string): void => {
    const shown = [...toEdit, ...toMake]
    const rows = shown.map(rowOf)
    const at = shown.findIndex((each) => each.id === id)
    const others = [...rows.slice(at + 1), ...rows.slice(0, at).reverse()]
    void changeDocuments({ remove: id }, [...others, 'plan:left'])
  }

  /** A reference document becomes one the person makes, and goes up when it can be changed then */
  const moveUp = async (path: string, id: string): Promise<void> => {
    if (isStarting) return
    clear()
    nextFocus([rowOf({ id })])
    let result
    try {
      result = await window.projectWorkApi?.editPlan({
        projectId,
        planId: plan.id,
        edit: { move: path },
      })
    } catch {
      result = undefined
    }
    await work.reload()
    const why = result?.plan?.cannot?.find((each) => each.id === id)?.why
    if (!result || result.gone || result.failed) tell({ text: edits('notMoved') })
    else if (why) tell({ text: cannotText(tx, why), quiet: true })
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
    if (outcome.status === 'changed') tell({ text: edits('planChanged') })
    else if (outcome.status !== 'ok') tell(startMessage(tx, shell, outcome, 'plan'))
    if (outcome.status === 'invalid') setEditing({ id: outcome.value, refused: true })
    // started, the plan is gone, and this view with it
    await work.reload()
  }

  const all = [...documents, ...left]
  const hasEdits = all.some(isEdit)
  const hasNew = !all.every(isEdit)
  const isCopying = toMake.some(({ how }) => how === 'copy')
  // for one document there is no order to pick
  const hasOrder = all.length > 1
  const isAlone = plan.oneAtATime || plan.alwaysAsks
  const rowsProps = {
    starts,
    onTakeOff: takeOff,
    onWay: (id: string, how: 'new' | 'copy') =>
      void changeDocuments({ way: { id, how } }, [rowOf({ id })]),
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
        {hasEdits && (
          <section className="project-section" aria-labelledby="work-edits">
            <div className="project-section-head">
              <h2 id="work-edits">{edits('toEdit', { count: toEdit.length })}</h2>
              <p>{edits('toEditLead')}</p>
            </div>
            <PlannedRows
              {...rowsProps}
              labelledBy="work-edits"
              documents={toEdit}
              empty={edits('noneToEdit')}
            />
          </section>
        )}
        {hasNew && (
          <section className="project-section" aria-labelledby="work-documents">
            <div className="project-section-head">
              <h2 id="work-documents">{tx('documents', { count: toMake.length })}</h2>
              {!hasEdits && !isCopying && cannot.length === 0 && <p>{tx('documentsLead')}</p>}
            </div>
            <PlannedRows
              {...rowsProps}
              labelledBy="work-documents"
              documents={toMake}
              empty={tx('noDocuments')}
            />
            {isCopying && <p className="project-lead">{edits('copyLead')}</p>}
          </section>
        )}
        {left.length > 0 && (
          <p className="project-lead" data-row="plan:left">
            <span role="status">{tx('takenOff', { count: left.length })}</span>{' '}
            <button
              type="button"
              className="project-link"
              data-row-main=""
              onClick={() => void changeDocuments({ restore: true }, [rowOf(left[0]!)])}
            >
              {tx('putBack')}
            </button>
          </p>
        )}
        {cannot.length > 0 && (
          <CannotRows
            documents={cannot}
            onMove={(path, id) => void moveUp(path, id)}
            onOpen={open}
          />
        )}
      </div>
      {plan.answersAfter && <p className="project-lead">{tx('answersAfter')}</p>}
      {!plan.alwaysAsks && (
        <Choice
          type="checkbox"
          checked={noAsk}
          onChange={() => setNoAsk((last) => !last)}
          label={tx('noAsk')}
          hint={hasEdits ? `${tx('noAskHint')} ${edits('askAlways')}` : tx('noAskHint')}
        />
      )}
      <div className="work-start">
        {hasOrder && (
          <fieldset className="work-ways">
            <legend>{hasEdits ? edits(hasNew ? 'orderBoth' : 'orderEdit') : tx('order')}</legend>
            <Choice
              type="radio"
              checked={mode === 'turn' || plan.alwaysAsks}
              onChange={() => setMode('turn')}
              label={tx('turn')}
              hint={hasEdits ? edits('turnHint') : tx('turnHint')}
            />
            <Choice
              type="radio"
              checked={mode === 'together' && !plan.alwaysAsks}
              disabled={plan.alwaysAsks}
              onChange={() => setMode('together')}
              label={tx('together')}
              hint={isAlone ? (hasEdits ? edits : tx)('oneAtATime') : tx('togetherHint')}
            />
          </fieldset>
        )}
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
