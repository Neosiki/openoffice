import { useRef, useState, type ReactElement } from 'react'
import {
  SHARED_LIMITS,
  type BundleDone,
  type SharedSuggestion,
} from '@genoffice/project-store/bundle-api'
import { useProjectTabText } from '../i18n/project-tab'
import type { ProjectTabKeys } from '../i18n/project-tab/types'
import { useI18n } from '../locale'
import { nameOf } from './document-path'
import { doneText } from './done-text'
import { formatValue } from './format-value'
import { useAnswer, useShown } from './use-answer'
import { useNextFocus } from './use-next-focus'
import { MessageLine, useMessage } from './view-message'
import { ViewHead } from './ViewHead'
import type { BundleViewProps } from './views'
import './align.css'

export type SuggestionsViewProps = BundleViewProps

/** The most frequent ones come first; the rest is asked for */
const SHOWN = 5

const KIND_NAMES: Record<SharedSuggestion['kind'], ProjectTabKeys['shared']> = {
  date: 'kindDate',
  time: 'kindTime',
  amount: 'kindAmount',
}

/** What the person decided about a suggestion */
interface Draft {
  ticked?: boolean
  name?: string
  unlinked?: boolean
}

const rowOf = (key: string): string => `suggestion:${key}`

/** Values the documents repeat, to be taken into the shared content */
export function SuggestionsView({
  projectId,
  snapshot,
  onBack,
}: SuggestionsViewProps): ReactElement {
  const tx = useProjectTabText('suggest')
  const shared = useProjectTabText('shared')
  const shell = useProjectTabText('shell')

  const box = useRef<HTMLDivElement>(null)
  const isShown = useShown()
  const focusNext = useNextFocus(box)
  const { message, tell, clear } = useMessage()
  const { answer, failed, load } = useAnswer<SharedSuggestion[]>(async () => {
    const found = await window.projectBundleApi?.suggestions({ projectId })
    if (!found) throw new Error('no answer')
    return found
  }, snapshot)
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Draft>>(new Map())
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set())
  const [all, setAll] = useState(false)
  const busy = useRef(false)

  const suggestions = (answer ?? []).filter(({ key }) => !dismissed.has(key))
  const shown = all ? suggestions : suggestions.slice(0, SHOWN)
  const ticked = suggestions.filter(({ key }) => drafts.get(key)?.ticked)

  const draft = (key: string, change: Draft): void =>
    setDrafts((last) => new Map(last).set(key, { ...last.get(key), ...change }))
  const nameFor = (each: SharedSuggestion): string =>
    (drafts.get(each.key)?.name ?? each.name).trim() || shared(KIND_NAMES[each.kind])

  const act = async (
    call: () => Promise<BundleDone> | undefined,
    onDone: () => void,
  ): Promise<void> => {
    if (busy.current) return
    busy.current = true
    clear()
    let status: BundleDone['status'] | undefined
    try {
      status = (await call())?.status
    } catch {
      status = undefined
    }
    if (isShown.current) {
      if (status === 'ok') onDone()
      else {
        tell({ text: doneText(shell, status) })
        await load()
      }
    }
    busy.current = false
  }

  const add = (): void => {
    if (ticked.length === 0) return
    const items = ticked.map((each) => ({
      key: each.key,
      name: nameFor(each),
      link: !!each.link && !drafts.get(each.key)?.unlinked,
    }))
    void act(() => window.projectBundleApi?.addSuggestions({ projectId, items }), onBack)
  }

  const dismiss = (each: SharedSuggestion): void => {
    const at = shown.indexOf(each)
    const beside = [shown[at + 1], shown[at - 1]]
    void act(
      () => window.projectBundleApi?.dismissSuggestion({ projectId, key: each.key }),
      () => {
        focusNext(beside.flatMap((next) => (next ? rowOf(next.key) : [])))
        setDismissed((last) => new Set(last).add(each.key))
        tell({ text: tx('dismissed', { name: nameFor(each) }), quiet: true })
      },
    )
  }

  const count = suggestions.length
  return (
    <div ref={box} className="project-view">
      <div>
        <ViewHead title={count > 0 ? tx('titleCount', { count }) : tx('title')} onBack={onBack} />
        {count > 0 && <p className="project-lead">{tx('lead')}</p>}
      </div>
      <MessageLine message={message} />
      {answer === undefined && failed ? (
        <p className="project-notice">
          <span>{shell('readFailed')}</span>
          <button type="button" className="project-button" onClick={() => void load()}>
            {shell('tryAgain')}
          </button>
        </p>
      ) : (
        count === 0 && (
          <p className="project-lead">
            {tx(answer === undefined || snapshot.counting ? 'reading' : 'none')}
          </p>
        )
      )}
      {count > 0 && (
        <div className="project-frame">
          <ul className="project-rows">
            {shown.map((each) => (
              <Suggestion
                key={each.key}
                suggestion={each}
                draft={drafts.get(each.key) ?? {}}
                name={nameFor(each)}
                placeholder={shared(KIND_NAMES[each.kind])}
                onDraft={(change) => draft(each.key, change)}
                onDismiss={() => dismiss(each)}
              />
            ))}
          </ul>
          {count > shown.length && (
            <button
              type="button"
              className="project-more-files"
              onClick={() => {
                focusNext([rowOf(suggestions[shown.length]!.key)])
                setAll(true)
              }}
            >
              {tx('more', { count: count - shown.length })}
            </button>
          )}
        </div>
      )}
      <div className="project-view-foot align-foot">
        <p>{tx('textHint')}</p>
        <button type="button" className="project-button is-large" onClick={onBack}>
          {tx('cancel')}
        </button>
        {count > 0 && (
          <button
            type="button"
            className="project-button is-large is-primary"
            disabled={ticked.length === 0}
            onClick={add}
          >
            {tx('add', { count: ticked.length })}
          </button>
        )}
      </div>
    </div>
  )
}

interface SuggestionProps {
  suggestion: SharedSuggestion
  draft: Draft
  /** as it would be added */
  name: string
  placeholder: string
  onDraft: (change: Draft) => void
  onDismiss: () => void
}

function Suggestion(props: SuggestionProps): ReactElement {
  const { suggestion, draft, name, onDraft } = props
  const tx = useProjectTabText('suggest')
  const { lang } = useI18n()
  const { kind, link, documents, places, examples } = suggestion
  const value = formatValue(kind, suggestion, lang)
  return (
    <li className="align-suggestion" data-row={rowOf(suggestion.key)}>
      <div className="align-suggestion-head">
        <label className="align-tick">
          <input
            type="checkbox"
            data-row-main=""
            aria-label={tx('take', { name })}
            checked={draft.ticked ?? false}
            onChange={(event) => onDraft({ ticked: event.target.checked })}
          />
        </label>
        <input
          className="project-input"
          aria-label={tx('name', { value })}
          autoComplete="off"
          maxLength={SHARED_LIMITS.nameChars}
          placeholder={props.placeholder}
          value={draft.name ?? suggestion.name}
          onChange={(event) => onDraft({ name: event.target.value })}
        />
        <strong>{value}</strong>
        <span className="align-suggestion-end">
          {tx('used', { documents, places })}
          <button
            type="button"
            className="project-link"
            aria-label={`${tx('dismiss')}: ${name}`}
            onClick={props.onDismiss}
          >
            {tx('dismiss')}
          </button>
        </span>
      </div>
      <ul className="align-examples">
        {examples.map((each) => (
          <li key={each.path} className="align-place-text">
            <bdi className="align-where" title={each.path}>
              {nameOf(each.path)}
            </bdi>
            <bdi className="align-sentence">
              {each.before}
              <strong>{each.hit}</strong>
              {each.after}
            </bdi>
          </li>
        ))}
      </ul>
      {link && (
        <label className="align-link">
          <input
            type="checkbox"
            checked={!draft.unlinked}
            onChange={(event) => onDraft({ unlinked: !event.target.checked })}
          />
          <span title={link.path}>
            {tx('link', { file: nameOf(link.path), label: link.label })}
          </span>
        </label>
      )}
    </li>
  )
}
