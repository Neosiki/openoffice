/** What dictation looks like in an input box: the button, the words over the text, the row below, the line above. */
import { useEffect, useRef, type KeyboardEvent, type ReactElement } from 'react'
import type { Lang } from '@genoffice/i18n'
import { IconCheck, IconClose, IconMicrophone } from '../icons'
import { dictationText, type DictationStringKey } from '../strings-dictation'
import type { DictationFailure } from './bridge'
import { BARS, type Dictation } from './use-dictation'

interface PartProps {
  dictation: Dictation
  lang: Lang
}

const FAILURES: Record<DictationFailure, DictationStringKey> = {
  denied: 'denied',
  busy: 'busy',
  'no-model': 'failed',
  connection: 'connection',
  'no-space': 'noSpace',
  failed: 'failed',
}

const ALONE = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab', 'HangulMode'])

/**
 * A key in the box while somebody speaks. True: it was for dictation. With any
 * key that writes, the words are the person's to edit from that moment on, and
 * the key does what it always does.
 */
export function dictationKey(dictation: Dictation | null, e: KeyboardEvent): boolean {
  if (!dictation || dictation.phase === 'off') return false
  if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
    e.preventDefault()
    if (dictation.phase !== 'ending') dictation.finish()
    return true
  }
  if (!ALONE.has(e.key)) dictation.settle()
  return false
}

/** A right click, or the menu key, asks which language is spoken. */
export function DictationButton({ dictation, lang }: PartProps): ReactElement {
  const label = dictationText(lang, 'dictate')
  return (
    <button
      type="button"
      className="ai-composer-icon-btn ai-dictate-btn"
      // the cursor stays where it is: the words go there
      onMouseDown={(e) => e.preventDefault()}
      onClick={dictation.start}
      onContextMenu={(e) => {
        e.preventDefault()
        dictation.askLanguage()
      }}
      data-tip={label}
      aria-label={label}
    >
      <IconMicrophone size={16} />
    </button>
  )
}

/** Over the box, in place of its text. The box keeps the keyboard under it. */
export function DictationWords({ dictation }: { dictation: Dictation }): ReactElement {
  const { before, after, settled, loose } = dictation.words
  const here = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    here.current?.scrollIntoView?.({ block: 'nearest' })
  }, [settled, loose])
  return (
    // changing words are not read out; the start and the end are (DictationRow)
    <div
      className="ai-dictation-words"
      dir="auto"
      aria-hidden
      onMouseDown={(e) => {
        e.preventDefault()
        dictation.settle()
      }}
    >
      {before}
      {settled}
      <span className="ai-dictation-loose">{loose}</span>
      <span className="ai-dictation-here" ref={here} />
      {after}
    </div>
  )
}

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/** The row under the text while somebody speaks. */
export function DictationRow({ dictation, lang }: PartProps): ReactElement {
  const { phase, levels, seconds } = dictation
  const say = dictationText(
    lang,
    phase === 'starting' ? 'starting' : phase === 'ending' ? 'ending' : 'listening',
  )
  const bars = [...Array.from({ length: BARS - levels.length }, () => 0), ...levels]
  return (
    <div className="ai-input-footer ai-dictation-row" data-phase={phase}>
      <button
        type="button"
        className="ai-composer-icon-btn"
        onClick={dictation.drop}
        data-tip={dictationText(lang, 'discard')}
        aria-label={dictationText(lang, 'discard')}
      >
        <IconClose size={16} />
      </button>
      {phase === 'listening' ? (
        <div className="ai-dictation-wave" aria-hidden>
          {bars.map((level, i) => (
            <i key={i} style={{ height: `${2 + Math.round(level * 18)}px` }} />
          ))}
        </div>
      ) : null}
      <span className="ai-dictation-state" role="status">
        {say}
      </span>
      <span className="ai-dictation-time" aria-hidden>
        {clock(seconds)}
      </span>
      <button
        type="button"
        className="ai-send-btn"
        onClick={dictation.finish}
        disabled={phase === 'ending'}
        data-tip={dictationText(lang, 'done')}
        aria-label={dictationText(lang, 'done')}
      >
        <IconCheck size={16} />
      </button>
    </div>
  )
}

const nameOf = (code: string, lang: Lang): string => {
  try {
    return new Intl.DisplayNames([lang], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}

/** Above the text: what has to be asked or told before somebody can speak. */
export function DictationNoticeLine({ dictation, lang }: PartProps): ReactElement | null {
  const { notice, missingBytes, languages, language } = dictation
  if (!notice) return null
  const say = (key: DictationStringKey, params?: Record<string, string>) =>
    dictationText(lang, key, params)
  const button = (key: DictationStringKey, onClick: () => void, isFirst = false) => (
    <button
      type="button"
      className={`ai-dictation-link${isFirst ? ' primary' : ''}`}
      onClick={onClick}
    >
      {say(key)}
    </button>
  )
  const size = `${Math.round(missingBytes / 1e6)} MB`
  return (
    <div
      className="ai-dictation-notice"
      role={notice.kind === 'failed' ? 'alert' : 'status'}
      data-notice={notice.kind}
    >
      {notice.kind === 'model' && (
        <>
          <span>{say('ask', { size })}</span>
          {button('later', dictation.dismiss)}
          {button('get', dictation.getModel, true)}
        </>
      )}
      {notice.kind === 'getting' && (
        <>
          <span>{say('getting', { percent: String(Math.floor(notice.done * 100)) })}</span>
          {button('cancel', dictation.cancelModel)}
        </>
      )}
      {notice.kind === 'ready' && (
        <>
          <span>{say('ready')}</span>
          {button('close', dictation.dismiss)}
        </>
      )}
      {notice.kind === 'language' && (
        <>
          <label>
            <span>{say('language')}</span>
            <select
              value={language}
              aria-label={say('language')}
              onChange={(e) => dictation.setLanguage(e.target.value)}
            >
              {languages.map((code) => (
                <option key={code} value={code}>
                  {nameOf(code, lang)}
                </option>
              ))}
            </select>
          </label>
          {button('close', () => dictation.setLanguage(language))}
        </>
      )}
      {notice.kind === 'failed' && (
        <>
          <span>{say(FAILURES[notice.reason])}</span>
          {button('close', dictation.dismiss)}
        </>
      )}
    </div>
  )
}
