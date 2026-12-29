import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactElement,
} from 'react'
import type { ProjectId } from '@genoffice/project-store'
import type { BundleFailure } from '@genoffice/project-store/bundle-api'
import { WORK_LIMITS, type RulesDraft } from '@genoffice/project-store/work-api'
import { hasAddress } from '../../../../shared/rule-address'
import { useProjectTabText } from '../../i18n/project-tab'
import { doneText } from '../done-text'
import { useNextFocus } from '../use-next-focus'
import type { ViewMessage } from '../view-message'
import { titleOf, usePanelText, useWorkText } from './work-text'

type ReadyDraft = Extract<RulesDraft, { state: 'ready' }>

interface Sentence {
  text: string
  from: string[]
  isPicked: boolean
}

export interface DraftRulesProps {
  projectId: ProjectId
  draft: ReadyDraft
  /** the live region of the view */
  say: Pick<ViewMessage, 'tell' | 'clear'>
  /** so many sentences are in the instructions now */
  onAdded: (count: number) => void
  onDiscard: () => void
}

/** Sentences for the instructions, for the person to choose from. No file changes before [Add] */
export function DraftRules({
  projectId,
  draft,
  say: { tell, clear },
  onAdded,
  onDiscard,
}: DraftRulesProps): ReactElement {
  const tx = usePanelText()
  const work = useWorkText()
  const shell = useProjectTabText('shell')
  const box = useRef<HTMLDivElement>(null)
  const nextFocus = useNextFocus(box)
  const [sentences, setSentences] = useState<Sentence[]>(() =>
    draft.rules.map(({ text, from, hasAddress: isOut }) => ({ text, from, isPicked: !isOut })),
  )
  const [editing, setEditing] = useState<number | null>(null)
  const busy = useRef(false)
  const picked = sentences.filter(({ isPicked }) => isPicked)

  const change = (index: number, patch: Partial<Sentence>): void =>
    setSentences((last) => last.map((each, i) => (i === index ? { ...each, ...patch } : each)))
  const closeEditor = (index: number): void => {
    nextFocus([`rule:${index}`])
    setEditing(null)
  }

  const add = async (): Promise<void> => {
    if (busy.current) return
    clear()
    // what is typed there is in no sentence yet
    if (editing !== null) return tell({ text: tx('ruleOpen') })
    busy.current = true
    let status: BundleFailure | 'ok' | undefined
    try {
      const rules = picked.map(({ text }) => text)
      status = (await window.projectWorkApi?.addRules({ projectId, rules }))?.status
    } catch {
      status = undefined
    }
    busy.current = false
    if (status === 'ok') onAdded(picked.length)
    else tell({ text: doneText(shell, status) })
  }

  return (
    <div ref={box} className="project-view">
      <p className="project-lead">
        {draft.files > 0 ? tx('rulesLead', { count: draft.files }) : tx('rulesLeadAbout')}
      </p>
      <div className="project-frame">
        <ul className="project-rows" aria-label={tx('rulesTitle')}>
          {sentences.map((sentence, index) => (
            // the draft keeps its sentences in their places
            <li key={index} data-row={`rule:${index}`}>
              {editing === index ? (
                <SentenceEditor
                  text={sentence.text}
                  onSave={(text) => {
                    // changed without an address in it, it is one the person wants
                    change(index, { text, ...(!hasAddress(text) && { isPicked: true }) })
                    closeEditor(index)
                  }}
                  onClose={() => closeEditor(index)}
                />
              ) : (
                <SentenceLine
                  sentence={sentence}
                  onPick={(isPicked) => change(index, { isPicked })}
                  onEdit={() => {
                    clear()
                    setEditing(index)
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      </div>
      <div className="project-view-foot">
        <p>{tx('rulesFoot')}</p>
        <button type="button" className="project-button is-large" onClick={onDiscard}>
          {work('discard')}
        </button>
        <button
          type="button"
          className="project-button is-primary is-large"
          disabled={picked.length === 0}
          onClick={() => void add()}
        >
          {tx('rulesAdd', { count: picked.length })}
        </button>
      </div>
    </div>
  )
}

/** Files named under a sentence; the rest are counted */
const NAMED = 2

function SentenceLine({
  sentence: { text, from, isPicked },
  onPick,
  onEdit,
}: {
  sentence: Sentence
  onPick: (isPicked: boolean) => void
  onEdit: () => void
}): ReactElement {
  const tx = usePanelText()
  const shared = useProjectTabText('shared')
  const id = useId()
  const names = from.slice(0, NAMED).map(titleOf).join(', ')
  const more = from.length - NAMED
  const source = more > 0 ? tx('ruleFromMore', { names, count: more }) : names
  const address = hasAddress(text) && tx(isPicked ? 'ruleHolds' : 'ruleLeftOut')
  return (
    <div className="work-rule">
      <label className="work-choice">
        <input
          type="checkbox"
          checked={isPicked}
          aria-labelledby={`${id}-text`}
          aria-describedby={`${id}-notes`}
          onChange={(event) => onPick(event.target.checked)}
        />
        <span className="work-rule-text">
          <span id={`${id}-text`}>
            <bdi>{text}</bdi>
          </span>
          <span id={`${id}-notes`} className="work-choice-hint">
            {[source, address].filter(Boolean).map((note, index) => (
              <span key={index} className="work-rule-note">
                {note}
              </span>
            ))}
          </span>
        </span>
      </label>
      <button
        type="button"
        className="project-link"
        data-row-main=""
        aria-label={`${shared('edit')}: ${text}`}
        onClick={onEdit}
      >
        {shared('edit')}
      </button>
    </div>
  )
}

/** Changing one sentence in its place */
function SentenceEditor({
  text,
  onSave,
  onClose,
}: {
  text: string
  onSave: (text: string) => void
  onClose: () => void
}): ReactElement {
  const tx = usePanelText()
  const shared = useProjectTabText('shared')
  const id = useId()
  const field = useRef<HTMLTextAreaElement>(null)
  const [raw, setRaw] = useState(text)
  const [isInvalid, setInvalid] = useState(false)
  useEffect(() => field.current?.focus(), [])

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    // a rule is one line
    const line = raw.replace(/\s+/g, ' ').trim()
    const isFit = line !== '' && Array.from(line).length <= WORK_LIMITS.ruleChars
    setInvalid(!isFit)
    if (isFit) onSave(line)
    else field.current?.focus()
  }
  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    } else if (event.key === 'Enter' && event.target === field.current) {
      event.preventDefault()
      event.currentTarget.requestSubmit()
    }
  }

  return (
    <form className="project-editor" noValidate onSubmit={submit} onKeyDown={onKeyDown}>
      <textarea
        ref={field}
        className="settings-text work-rule-field"
        rows={2}
        dir="auto"
        aria-label={tx('ruleField')}
        aria-invalid={isInvalid}
        aria-describedby={isInvalid ? `${id}-error` : undefined}
        value={raw}
        onChange={(event) => setRaw(event.target.value)}
      />
      {isInvalid && (
        <p id={`${id}-error`} className="project-field-error" role="alert">
          {tx('ruleInvalid', { most: WORK_LIMITS.ruleChars })}
        </p>
      )}
      <div className="project-editor-foot">
        <button type="button" className="project-button" onClick={onClose}>
          {shared('cancel')}
        </button>
        <button type="submit" className="project-button">
          {shared('save')}
        </button>
      </div>
    </form>
  )
}
