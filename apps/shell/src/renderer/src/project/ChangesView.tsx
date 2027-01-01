import { useEffect, useRef, useState, type ReactElement } from 'react'
import { projectFullTime } from '@genoffice/ui'
import type {
  BundleDone,
  ChangeList,
  DocumentRefusal,
  LeftText,
  RevertResult,
  TakeLeftResult,
} from '@genoffice/project-store/bundle-api'
import { useAiFeaturesOn } from '../ai-features'
import { useProjectTabText } from '../i18n/project-tab'
import type { ProjectTabKeys } from '../i18n/project-tab/types'
import { useI18n } from '../locale'
import { leftRow, Run } from './ChangeRun'
import { nameOf } from './document-path'
import { doneText } from './done-text'
import { useOpenDocument } from './open-document'
import { REFUSALS } from './refusal'
import { RefusalStep } from './RefusalStep'
import { useAnswer, useShown } from './use-answer'
import { useNextFocus } from './use-next-focus'
import { MessageLine, useMessage } from './view-message'
import { ViewHead } from './ViewHead'
import type { BundleViewProps } from './views'
import { cannotText } from './work/stop-text'
import { useEditText, useWorkText } from './work/work-text'
import './align.css'

export interface ChangesViewProps extends BundleViewProps {
  /** the document, relative to the project's folder */
  path: string
}

/** Taking the newest alignment back, or that taking back */
type Way = 'revert' | 'undoRevert'

const WAYS: Record<
  Way,
  Record<'label' | 'done' | 'failed', ProjectTabKeys['changes']> & { row: string }
> = {
  revert: { label: 'revert', done: 'reverted', failed: 'notReverted', row: 'way:revert' },
  undoRevert: { label: 'undo', done: 'undone', failed: 'notUndone', row: 'way:undoRevert' },
}

/** Where the common sentence would say something else about taking back */
const OWN_REFUSALS: Partial<Record<DocumentRefusal, ProjectTabKeys['changes']>> = {
  password: 'whyPassword',
  'no-copy': 'whyNoCopy',
  'changed-since': 'whyChangedSince',
}

/** What the app changed in one document, to confirm or to take back */
export function ChangesView(props: ChangesViewProps): ReactElement {
  const { projectId, snapshot, path, onBack } = props
  const tx = useProjectTabText('changes')
  const texts = useProjectTabText('documents')
  const shell = useProjectTabText('shell')
  const edit = useEditText()
  const workTx = useWorkText()
  const { lang } = useI18n()
  const aiOn = useAiFeaturesOn()
  const name = nameOf(path)

  const box = useRef<HTMLDivElement>(null)
  const isShown = useShown()
  const focusNext = useNextFocus(box)
  const said = useMessage()
  const { tell, clear } = said
  const open = useOpenDocument(projectId, said)
  const { answer, failed, load, drop } = useAnswer<ChangeList | null>(async () => {
    const list = await window.projectBundleApi?.changes({ projectId, path })
    if (list === undefined) throw new Error('no answer')
    return list
  }, snapshot)
  const [asking, setAsking] = useState<Way | null>(null)
  const busy = useRef(false)

  const runs = answer?.runs ?? []
  const count = runs.reduce((sum, run) => sum + run.places.length, 0)
  const leftCount = runs.reduce((sum, { byAi }) => sum + (byAi?.left.length ?? 0), 0)
  // one with nothing but left places changed nothing that could be taken back
  const newest = runs.find(({ places }) => places.length > 0)

  const once = async (action: () => Promise<void>): Promise<void> => {
    if (busy.current) return
    busy.current = true
    clear()
    try {
      await action()
    } catch {
      if (isShown.current) {
        tell({ text: shell('failed') })
        await load()
      }
    }
    busy.current = false
  }

  const refusal = (way: Way, why: DocumentRefusal): void => {
    const own = OWN_REFUSALS[why]
    tell({
      text: `${tx(WAYS[way].failed)} ${own ? tx(own) : texts(REFUSALS[why].why)}`,
      // there is nothing to open or to try for when the copies are gone with the password
      step: why !== 'password' && (
        <RefusalStep
          why={why}
          name={name}
          onOpen={() => open(path)}
          onAgain={() => void write(way, false)}
        />
      ),
    })
  }

  /** Without `force` main asks first when the document was edited since */
  const write = (way: Way, force: boolean): Promise<void> =>
    once(async () => {
      const done: RevertResult | undefined = await window.projectBundleApi?.[way]({
        projectId,
        path,
        force,
      })
      if (!isShown.current) return
      if (done?.status === 'ask') {
        setAsking(way)
        return tell({ text: tx('ask'), quiet: true })
      }
      drop()
      setAsking(null)
      if (done?.status === 'ok') {
        focusNext([WAYS[way === 'revert' ? 'undoRevert' : 'revert'].row])
        const isStuck = done.reopen === 'stuck'
        tell({ text: tx(isStuck ? 'stuck' : WAYS[way].done), quiet: !isStuck })
      } else if (done?.status === 'refused') refusal(way, done.why)
      else if (done?.status === 'nothing') tell({ text: tx('nothing') })
      else tell({ text: doneText(shell, done?.status) })
      await load()
    })

  /** Puts one text of the AI in where the person's own stayed, while that still reads as shown */
  const take = (run: string, left: LeftText): Promise<void> =>
    once(async () => {
      const done: TakeLeftResult | undefined = await window.projectBundleApi?.takeLeft({
        ...{ projectId, path, run, left: left.id },
      })
      if (!isShown.current) return
      drop()
      if (done?.status === 'ok') {
        const rows = runs.flatMap(
          ({ byAi, id }) => byAi?.left.map((one) => leftRow(id, one.id)) ?? [],
        )
        const at = rows.indexOf(leftRow(run, left.id))
        focusNext([...rows.slice(at + 1), ...rows.slice(0, at).reverse(), WAYS.revert.row])
        const isStuck = done.reopen === 'stuck'
        const text = isStuck ? tx('stuck') : edit(left.wanted ? 'taken' : 'takenRemove')
        tell({ text, quiet: !isStuck })
      } else if (done?.status === 'refused') notTaken(run, left, done.why)
      else if (done?.status === 'nothing') tell({ text: edit('nothingToTake') })
      else tell({ text: doneText(shell, done?.status) })
      await load()
    })

  const notTaken = (
    run: string,
    left: LeftText,
    why: Extract<TakeLeftResult, { status: 'refused' }>['why'],
  ): void => {
    if (why === 'changed-since') return tell({ text: edit('readsAnew') })
    if (why === 'tracked' || why === 'hides') {
      return tell({ text: `${edit('notTaken')} ${cannotText(workTx, why)}` })
    }
    const reason = why === 'no-copy' ? tx('whyNoCopy') : texts(REFUSALS[why].why)
    tell({
      text: `${edit('notTaken')} ${reason}`,
      step: (
        <RefusalStep
          why={why}
          name={name}
          onOpen={() => open(path)}
          onAgain={() => void take(run, left)}
        />
      ),
    })
  }

  const copy = async (text: string): Promise<void> => {
    clear()
    const isCopied = await navigator.clipboard.writeText(text).then(
      () => true,
      () => false,
    )
    tell({ text: edit(isCopied ? 'copied' : 'notCopied') })
  }

  const act = (
    call: () => Promise<BundleDone> | undefined,
    onDone: () => void,
    problem: (status: BundleDone['status'] | undefined) => string,
  ): Promise<void> =>
    once(async () => {
      const status = (await call())?.status
      if (!isShown.current) return
      if (status === 'ok') onDone()
      else tell({ text: problem(status) })
    })

  const confirm = (): Promise<void> =>
    act(
      () => window.projectBundleApi?.confirmChanges({ projectId, path }),
      onBack,
      (status) => doneText(shell, status),
    )
  const exportCopy = (): Promise<void> =>
    act(
      // done as well when the person closed the dialog: there is nothing to say
      () => window.projectBundleApi?.exportCopy({ projectId, path }),
      () => undefined,
      (status) => (status === 'unwritable' ? tx('exportFailed') : doneText(shell, status)),
    )

  const wayLine = (way: Way, note: string): ReactElement => (
    <WayLine
      row={WAYS[way].row}
      note={asking === way ? tx('ask') : note}
      label={tx(WAYS[way].label)}
      asking={asking === way}
      cancel={tx('askNo')}
      onRun={() => void write(way, asking === way)}
      onCancel={() => setAsking(null)}
    />
  )

  const title = ((): string => {
    if (count > 0) return tx('titleCount', { name, count })
    return leftCount > 0 ? edit('leftTitle', { name, count: leftCount }) : tx('title', { name })
  })()
  const exists = answer?.exists ?? false
  const openNote = answer?.open ? ` ${tx(aiOn ? 'openNote' : 'openNoteNoAi')}` : ''
  return (
    <div ref={box} className="project-view">
      <div>
        <ViewHead title={title} onBack={onBack} />
        {count > 0 && exists && <p className="project-lead">{tx('lead')}</p>}
      </div>
      <MessageLine message={said.message} />
      {answer === undefined &&
        (failed ? (
          <p className="project-notice">
            <span>{shell('readFailed')}</span>
            <button type="button" className="project-button" onClick={() => void load()}>
              {shell('tryAgain')}
            </button>
          </p>
        ) : (
          <p className="project-lead">{tx('reading')}</p>
        ))}
      {answer !== undefined && runs.length === 0 && !answer?.undo && (
        <p className="project-lead">{tx('none')}</p>
      )}
      {answer && !answer.exists && (
        <div className="project-notice">
          <p>{tx('gone')}</p>
          {newest && (
            <button type="button" className="project-button" onClick={() => void exportCopy()}>
              {tx('exportCopy')}
            </button>
          )}
        </div>
      )}
      {answer?.undo && exists && (
        <div className="project-frame">
          {wayLine(
            'undoRevert',
            tx('revertedAt', { when: projectFullTime(answer.undo.at, lang) }) + openNote,
          )}
        </div>
      )}
      {runs.map((run) => (
        <Run
          key={run.id}
          {...{ run, exists, openNote }}
          onTake={(left) => void take(run.id, left)}
          onCopy={(text) => void copy(text)}
        >
          {run === newest &&
            exists &&
            wayLine('revert', (run.byAi ? edit('revertNote') : tx('revertNote')) + openNote)}
        </Run>
      ))}
      {(runs.length > 0 || (answer?.undo && exists)) && (
        <div className="project-view-foot align-foot">
          <span className="project-space" />
          {exists && (
            <button type="button" className="project-button is-large" onClick={() => open(path)}>
              {texts('openDocument')}
            </button>
          )}
          {runs.length > 0 && (
            <button
              type="button"
              className="project-button is-large is-primary"
              onClick={() => void confirm()}
            >
              {tx('confirm')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

interface WayLineProps {
  row: string
  note: string
  label: string
  /** main said that later edits would go too */
  asking: boolean
  cancel: string
  onRun: () => void
  onCancel: () => void
}

/** A way back with what it means, and in its place the question whether to go on */
function WayLine(props: WayLineProps): ReactElement {
  const { asking } = props
  const line = useRef<HTMLDivElement>(null)
  const wasAsking = useRef(asking)
  useEffect(() => {
    if (wasAsking.current === asking) return
    wasAsking.current = asking
    // the careful answer first; and back to the button when it was given
    line.current?.querySelector<HTMLElement>(asking ? '[data-no]' : '[data-row-main]')?.focus()
  }, [asking])
  return (
    <div
      ref={line}
      className="align-line"
      data-row={props.row}
      role="group"
      aria-label={props.label}
      onKeyDown={(event) => {
        if (!asking || event.key !== 'Escape') return
        event.preventDefault()
        props.onCancel()
      }}
    >
      <p>{props.note}</p>
      <button
        type="button"
        className={`project-button${asking ? ' is-danger' : ''}`}
        data-row-main=""
        // the second half of a double click answers nothing
        onClick={(event) => {
          if (!asking || event.detail < 2) props.onRun()
        }}
      >
        {props.label}
      </button>
      {asking && (
        <button type="button" className="project-button" data-no="" onClick={props.onCancel}>
          {props.cancel}
        </button>
      )}
    </div>
  )
}
