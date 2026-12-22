/** Marks and memos of the recording that runs. Each is kept on the phone at once. */
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useImeEnterGuard } from '@genoffice/ui'
import { formatNoteTime, type NoteItem } from '@genoffice/voice-note'
import { useTyped } from '../../../../../../voice/src/renderer/components/use-typed'
import { IconVoiceFlag, IconVoicePlay, IconVoiceTrash } from '../../../components/icons/voice'
import { IconButton, iconPx } from '../../../ds'
import { useMobileLocale } from '../../../i18n'
import type { RecordingDesk } from '../host/recorder'

/** What is written and not entered yet. It is about the moment in which it was begun. */
export interface TypedMemo {
  text: string
  atMs: number | null
}

export function Memos({
  desk,
  items,
  fromMs,
  typed,
}: {
  readonly desk: RecordingDesk
  readonly items: readonly NoteItem[]
  /** where this recording begins in its note */
  readonly fromMs: number
  /** for whoever ends the recording */
  readonly typed: RefObject<TypedMemo>
}) {
  const { t } = useMobileLocale()
  const [text, setText] = useState('')
  const ime = useImeEnterGuard()

  const write = (next: string) => {
    const begun = typed.current.atMs ?? desk.view.live?.status?.durationMs ?? null
    typed.current = { text: next, atMs: next === '' ? null : begun }
    setText(next)
  }
  const add = () => {
    const wanted = text.trim()
    if (!wanted) return
    desk.addItem('memo', wanted, typed.current.atMs ?? undefined)
    write('')
  }

  return (
    <section className="voice-group" aria-labelledby="voice-memos">
      <h2 id="voice-memos" className="voice-label">
        {t('voiceMemos')}
      </h2>
      {items.length > 0 && (
        <ul className="voice-memos">
          {items.map((item) => (
            <Memo
              key={item.id}
              item={item}
              time={formatNoteTime(item.atMs + fromMs)}
              onEdit={(next) => desk.editItem(item.id, next)}
              onRemove={() => desk.removeItem(item.id)}
            />
          ))}
        </ul>
      )}
      <input
        className="mobile-input"
        aria-label={t('voiceWriteMemo')}
        placeholder={t('voiceMemoHint')}
        enterKeyHint="done"
        value={text}
        onChange={(event) => write(event.target.value)}
        onCompositionStart={ime.handleCompositionStart}
        onCompositionEnd={ime.handleCompositionEnd}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !ime.isImeConfirm(event.nativeEvent)) add()
        }}
        data-testid="voice-memo"
      />
    </section>
  )
}

/**
 * One of them, here and in the list of a finished note. Every letter is kept at once: Back takes
 * the whole list away, and a field that goes with it tells nobody that it was left.
 */
export function Memo({
  item,
  time,
  onTime = null,
  onEdit,
  onRemove,
}: {
  readonly item: NoteItem
  readonly time: string
  /** null: there is nothing to hear */
  readonly onTime?: (() => void) | null
  /** null: it can only be read */
  readonly onEdit: ((text: string) => void) | null
  readonly onRemove: () => void
}) {
  const { t } = useMobileLocale()
  const [shown, type, leave] = useTyped(item.text)
  /** what it was when the person began to change it */
  const before = useRef<string | null>(null)
  const ime = useImeEnterGuard()
  // All of it is seen, however long it is.
  const box = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const { current } = box
    if (!current) return
    current.style.height = 'auto'
    current.style.height = `${current.scrollHeight}px`
  }, [shown])
  const change = (value: string) => {
    before.current ??= item.text
    const text = value.trim()
    // A memo without a word would not be seen any more; there is a button to delete it.
    const kept = text === '' && item.kind === 'memo' ? before.current : text
    type(value, kept)
    if (kept !== item.text) onEdit?.(kept)
  }
  return (
    <li>
      {onTime ? (
        <button
          type="button"
          className="voice-time voice-seek"
          aria-label={t('voiceListenFrom', { time })}
          onClick={onTime}
        >
          <IconVoicePlay size={iconPx('s')} />
          {time}
        </button>
      ) : (
        <span className="voice-time">{time}</span>
      )}
      {item.kind === 'mark' && <IconVoiceFlag size={iconPx('s')} />}
      <textarea
        ref={box}
        rows={1}
        readOnly={onEdit === null}
        className="voice-memo-text"
        aria-label={t('voiceEditMemo', { time })}
        placeholder={item.kind === 'mark' ? t('voiceMark') : undefined}
        enterKeyHint="done"
        value={shown}
        onChange={(event) => change(event.target.value)}
        onBlur={() => {
          before.current = null
          leave()
        }}
        onCompositionStart={ime.handleCompositionStart}
        onCompositionEnd={ime.handleCompositionEnd}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || ime.isImeConfirm(event.nativeEvent)) return
          event.preventDefault()
          event.currentTarget.blur()
        }}
      />
      {onEdit && (
        <IconButton
          label={t('voiceRemoveMemo', { time })}
          icon={<IconVoiceTrash size={iconPx('m')} />}
          onClick={onRemove}
        />
      )}
    </li>
  )
}
