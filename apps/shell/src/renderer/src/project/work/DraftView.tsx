import { useEffect, useRef, useState, type ReactElement } from 'react'
import type { ProjectId } from '@genoffice/project-store'
import type { DraftFile, RulesDraft } from '@genoffice/project-store/work-api'
import { useProjectTabText } from '../../i18n/project-tab'
import { useI18n } from '../../locale'
import { useAnswer } from '../use-answer'
import { whenChanged } from '../use-bundle'
import { MessageLine, useMessage, type Message } from '../view-message'
import { ViewHead } from '../ViewHead'
import type { ShowView } from '../views'
import { DraftFiles, type DraftSource } from './DraftFiles'
import { DraftRules } from './DraftRules'
import { blockedText, isBlocked, stopText } from './stop-text'
import { startMessage, useStart, type StartOutcome } from './use-start'
import { usePanelText, useWorkText } from './work-text'
import './work.css'
import '../project-settings.css'

export interface DraftViewProps {
  projectId: ProjectId
  /** on screen: once opened it stays, with what was ticked and changed in it */
  active: boolean
  onBack: () => void
  onShow: ShowView
}

type Step = 'files' | 'running' | 'stopped' | 'none-found' | 'ready'

const stepOf = (draft: RulesDraft): Step => {
  if (draft.state === 'none') return 'files'
  if (draft.state !== 'ready') return draft.state
  return draft.rules.length > 0 ? 'ready' : 'none-found'
}

/** Drafting the instructions with the AI: what it reads, how it goes on, what the person takes */
export function DraftView({ projectId, active, onBack, onShow }: DraftViewProps): ReactElement {
  const tx = usePanelText()
  const work = useWorkText()
  const shell = useProjectTabText('shell')
  const { lang } = useI18n()
  const box = useRef<HTMLDivElement>(null)
  const { message, tell, clear } = useMessage()
  const { pressed, isChecking, begin } = useStart('talk')
  const [picked, setPicked] = useState<readonly string[] | null>(null)
  const [about, setAbout] = useState('')
  /** what the last draft was asked from, for another try */
  const lastSource = useRef<DraftSource | null>(null)

  const {
    answer: draft,
    failed,
    load,
  } = useAnswer<RulesDraft>(async () => {
    const found = await window.projectWorkApi?.draft({ projectId })
    if (!found) throw new Error('no answer')
    return found
  }, projectId)
  useEffect(
    () =>
      whenChanged(
        (soon) =>
          window.projectWorkApi?.onChanged((event) => {
            if (event.projectId === projectId) soon()
          }),
        () => void load(),
      ),
    [projectId, load],
  )
  const step = draft && stepOf(draft)

  const isListed = active && step === 'files'
  const files = useAnswer<DraftFile[] | undefined>(
    async () => (isListed ? await window.projectWorkApi?.draftFiles({ projectId }) : undefined),
    isListed,
  )

  // Another step gives its title the focus, unless the person is somewhere else by then
  const wasActive = useRef(false)
  const head = `${active}:${step}`
  const quietFor = useRef({ head: '', isQuiet: false })
  if (quietFor.current.head !== head) {
    const focused = document.activeElement
    const isElsewhere = focused !== document.body && !box.current?.contains(focused)
    quietFor.current = { head, isQuiet: !active || (wasActive.current && isElsewhere) }
  }
  useEffect(() => {
    wasActive.current = active
  }, [active])

  const start = async (from: DraftSource): Promise<void> => {
    clear()
    lastSource.current = from
    const outcome = await begin('draft', () =>
      window.projectWorkApi?.startDraft({ projectId, ...from }),
    )
    if (!outcome) return
    if (outcome.status !== 'ok') tell(refusal(outcome))
    // the files it was asked from may not be there any more
    if (outcome.status === 'gone') await files.load()
    await load()
  }
  const refusal = (outcome: StartOutcome): Message => {
    if (outcome.status === 'gone') return { text: tx('draftFilesGone') }
    if (outcome.status === 'no-tools') return { text: tx('draftNoTools') }
    return startMessage(work, shell, outcome, 'document')
  }

  /** Ends a draft that runs, or throws a finished one away */
  const drop = async (): Promise<boolean> => {
    clear()
    let isDropped = true
    try {
      await window.projectWorkApi?.dropDraft({ projectId })
    } catch {
      isDropped = false
      tell({ text: shell('failed') })
    }
    await load()
    return isDropped
  }

  const why = (): string => {
    if (draft?.state !== 'stopped') return ''
    const { stop } = draft
    if (isBlocked(stop)) return blockedText(lang, work, stop)
    if (stop.why === 'failed' && stop.reason === 'no-document') return tx('draftUnread')
    return stopText(work, stop, true)
  }

  const isFromWords =
    draft?.state === 'ready'
      ? draft.files === 0
      : lastSource.current !== null && 'about' in lastSource.current
  const isFinished = step === 'ready' || step === 'none-found'
  return (
    <div ref={box} className="project-view work-draft" hidden={!active}>
      <ViewHead
        key={head}
        title={tx(isFinished ? 'rulesTitle' : 'draftTitle')}
        onBack={onBack}
        quiet={quietFor.current.isQuiet}
      />
      {!draft && failed && (
        <p className="project-notice" role="alert">
          <span>{shell('readFailed')}</span>
          <button type="button" className="project-button" onClick={() => void load()}>
            {shell('tryAgain')}
          </button>
        </p>
      )}
      <MessageLine message={isChecking ? { text: work('checking'), number: 0 } : message} />
      {step === 'files' && (
        <DraftFiles
          files={files.answer}
          failed={files.failed}
          onAgain={() => void files.load()}
          picked={picked}
          onPick={setPicked}
          about={about}
          onAbout={setAbout}
          isStarting={pressed !== null}
          onStart={(from) => void start(from)}
        />
      )}
      {draft?.state === 'running' && (
        <>
          <div className="project-notice">
            <span className="work-draft-said" role="status">
              {draft.files > 0
                ? tx('draftRunning', { count: draft.files })
                : tx('draftRunningAbout')}
            </span>
            <button type="button" className="project-button" onClick={() => void drop()}>
              {work('stop')}
            </button>
          </div>
          <p className="project-lead">{tx('draftGoesOn')}</p>
        </>
      )}
      {(step === 'stopped' || step === 'none-found') && (
        <div className="project-notice">
          <span className="work-draft-said" role="status">
            {step === 'stopped' ? why() : tx('rulesNone')}
          </span>
          <div className="work-notice-buttons">
            <button type="button" className="project-button" onClick={() => void drop()}>
              {isFromWords ? shell('tryAgain') : tx('draftOtherFiles')}
            </button>
            {step === 'stopped' && lastSource.current && !isFromWords && (
              <button
                type="button"
                className="project-button"
                aria-disabled={pressed !== null}
                aria-busy={pressed !== null}
                onClick={() => void start(lastSource.current!)}
              >
                {shell('tryAgain')}
              </button>
            )}
          </div>
        </div>
      )}
      {draft?.state === 'ready' && step === 'ready' && (
        <DraftRules
          // the same draft read again keeps what was ticked and changed in it
          key={JSON.stringify(draft.rules)}
          projectId={projectId}
          draft={draft}
          say={{ tell, clear }}
          onAdded={(added) => {
            void load()
            onShow({ kind: 'settings', section: 'instructions', added })
          }}
          onDiscard={() => void drop().then((isDropped) => isDropped && onBack())}
        />
      )}
    </div>
  )
}
