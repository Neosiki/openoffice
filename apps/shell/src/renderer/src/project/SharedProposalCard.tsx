import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import type { Lang } from '@genoffice/i18n'
import type { ProjectId } from '@genoffice/project-store'
import type { BundleDone, ProposalView } from '@genoffice/project-store/bundle-api'
import { useProjectTabText } from '../i18n/project-tab'
import { useI18n } from '../locale'
import { doneText } from './done-text'
import { ProposalFrame } from './ProposalFrame'
import { useAnswer, useShown } from './use-answer'

type ProposedItem = ProposalView['items'][number]

/** What main does not keep of a card, remembered while the tab is open */
interface Remembered {
  /** the current values when the card was first shown, in the words of each language */
  first: Map<Lang, (string | undefined)[]>
  /** what the person took over, by position */
  taken?: ReadonlySet<number>
}

const cards = new Map<string, Remembered>()

function rememberedOf(projectId: ProjectId, id: string): Remembered {
  const key = `${projectId}/${id}`
  const known = cards.get(key) ?? { first: new Map() }
  cards.set(key, known)
  return known
}

export interface SharedProposalCardProps {
  projectId: ProjectId
  /** the proposal's number, all a chat keeps of it */
  id: string
  /** the person took values over; the ids of the items that had another value before */
  onTaken: (shared: string[]) => void
}

/**
 * Changes of the shared content an AI proposed, for the person to decide on.
 * Everything on it comes from main, now: neither the chat nor the AI's answer
 * has the current values.
 */
export function SharedProposalCard({
  projectId,
  id,
  onTaken,
}: SharedProposalCardProps): ReactElement | null {
  const { lang } = useI18n()
  const tx = useProjectTabText('proposal')
  const shell = useProjectTabText('shell')
  const remembered = rememberedOf(projectId, id)
  const box = useRef<HTMLElement>(null)
  const isShown = useShown()
  const [leftOut, setLeftOut] = useState<ReadonlySet<number>>(new Set())
  const [problem, setProblem] = useState<BundleDone['status'] | 'unanswered' | null>(null)
  /** an answer on its way: a second click is not a second one */
  const busy = useRef(false)
  const pressed = useRef(false)

  const {
    answer: view,
    failed,
    load,
  } = useAnswer<ProposalView>(async () => {
    const [found] = (await window.projectBundleApi?.proposals({ projectId, ids: [id] })) ?? []
    if (!found) throw new Error('no answer')
    if (!remembered.first.has(lang)) {
      remembered.first.set(
        lang,
        found.items.map(({ now }) => now),
      )
    }
    return found
  }, lang)

  // settled in another window, or a value changed meanwhile
  useEffect(() => {
    const again = (): void => void load()
    const stop = window.projectBundleApi?.onChanged((event) => {
      if (event.projectId === projectId) again()
    })
    window.addEventListener('focus', again)
    return () => {
      stop?.()
      window.removeEventListener('focus', again)
    }
  }, [projectId, load])

  // the button that had the focus went with the choice
  const state = view?.state
  useLayoutEffect(() => {
    if (!pressed.current || state === 'open') return
    pressed.current = false
    if (document.activeElement === document.body) box.current?.focus({ preventScroll: true })
  }, [state])

  const settle = async (answer: { accept: number[] } | 'dismiss'): Promise<void> => {
    if (busy.current || !view) return
    busy.current = true
    setProblem(null)
    let status: BundleDone['status'] | undefined
    try {
      status = (await window.projectBundleApi?.settleProposal({ projectId, id, answer }))?.status
    } catch {
      status = undefined
    }
    if (status === 'ok' && answer !== 'dismiss') remembered.taken = new Set(answer.accept)
    if (isShown.current) {
      pressed.current = true
      if (status === 'ok' && answer !== 'dismiss') {
        onTaken(answer.accept.flatMap((index) => view.items[index]?.sharedId ?? []))
      }
      // a refusal can mean that it was settled elsewhere: then the card says so
      await load()
      if (status !== 'ok') setProblem(status ?? 'unanswered')
    }
    busy.current = false
  }

  if (!view) {
    if (!failed) return null
    return (
      <ProposalFrame title={tx('title')} state="failed" box={box}>
        <p className="ai-qcard-desc">{shell('readFailed')}</p>
        <div className="ai-qcard-actions">
          <button type="button" className="ai-qcard-btn-secondary" onClick={() => void load()}>
            {shell('tryAgain')}
          </button>
        </div>
      </ProposalFrame>
    )
  }

  if (view.state === 'unknown') {
    return (
      <ProposalFrame title={tx('title')} state="unknown" box={box}>
        <p className="ai-qcard-desc">{tx('unknown')}</p>
      </ProposalFrame>
    )
  }

  if (view.state !== 'open') {
    const taken = view.state === 'applied' ? remembered.taken : undefined
    return (
      <ProposalFrame title={tx('title')} state={view.state} badge={tx(view.state)} box={box}>
        {view.state === 'applied' && !taken && view.items.length > 1 && (
          <p className="ai-qcard-desc">{tx('tickedOnly')}</p>
        )}
        <ul className="ai-qcard-summary">
          {view.items.map(({ name, to }, index) => (
            <li key={index} className="ai-qcard-summary-row">
              <bdi className="ai-qcard-summary-label">{name}</bdi>
              <bdi className="ai-qcard-summary-answer">{to}</bdi>
              {taken && !taken.has(index) && (
                <span className="ai-qcard-summary-muted">({tx('leftOut')})</span>
              )}
            </li>
          ))}
        </ul>
      </ProposalFrame>
    )
  }

  const accept = view.items.flatMap((_item, index) => (leftOut.has(index) ? [] : [index]))
  const picked = accept.length > 0 ? accept.map((index) => view.items[index]!) : view.items
  const changesOne = picked.some(({ sharedId }) => sharedId !== undefined)
  const flip = (index: number): void =>
    setLeftOut((last) => {
      const next = new Set(last)
      if (!next.delete(index)) next.add(index)
      return next
    })
  return (
    <ProposalFrame title={tx('title')} state="open" box={box}>
      <p className="ai-qcard-desc">{tx('lead')}</p>
      <ul className="proposal-items">
        {view.items.map((item, index) => (
          <ProposedLine
            key={index}
            item={item}
            first={remembered.first.get(lang)?.[index]}
            ticked={!leftOut.has(index)}
            onFlip={() => flip(index)}
          />
        ))}
      </ul>
      {problem && (
        <p className="ai-qcard-desc" role="alert">
          {doneText(shell, problem === 'unanswered' ? undefined : problem)}
        </p>
      )}
      <div className="ai-qcard-actions">
        <button
          type="button"
          className="ai-qcard-btn-primary"
          disabled={accept.length === 0}
          onClick={() => void settle({ accept })}
        >
          {tx(changesOne ? 'apply' : 'add')}
        </button>
        <button
          type="button"
          className="ai-qcard-btn-secondary"
          onClick={() => void settle('dismiss')}
        >
          {tx('dismiss')}
        </button>
      </div>
    </ProposalFrame>
  )
}

/** One proposed value with its tick */
function ProposedLine({
  item,
  first,
  ticked,
  onFlip,
}: {
  item: ProposedItem
  /** the current value when the card was first shown */
  first: string | undefined
  ticked: boolean
  onFlip: () => void
}): ReactElement {
  const tx = useProjectTabText('proposal')
  const id = useId()
  const { name, now, to, from } = item
  return (
    <li>
      <label className="proposal-item">
        <input
          type="checkbox"
          checked={ticked}
          aria-labelledby={`${id}-name ${id}-change`}
          aria-describedby={`${id}-notes`}
          onChange={onFlip}
        />
        <span className="proposal-item-text">
          <span id={`${id}-name`} className="proposal-name">
            <bdi>{name}</bdi>
          </span>
          <span id={`${id}-change`} className="proposal-change">
            {now === undefined ? (
              <span className="proposal-now">{tx('isNew')}</span>
            ) : (
              <>
                <bdi className="proposal-now">{now}</bdi>{' '}
                <span className="proposal-arrow" aria-hidden="true">
                  →
                </span>
                <span className="project-said">{tx('becomes')}</span>
              </>
            )}{' '}
            <bdi className="proposal-to">{to}</bdi>
          </span>
          <span id={`${id}-notes`} className="proposal-notes">
            {first !== undefined && now !== first && (
              <span>{tx(now === undefined ? 'goneSince' : 'changedSince')}</span>
            )}
            {from && <span>{tx('from', { file: from })}</span>}
          </span>
        </span>
      </label>
    </li>
  )
}
