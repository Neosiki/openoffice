/** Marks and memos of the recording that runs. Each is kept on the disk at once. */
import { useRef, useState, type Dispatch, type ReactElement, type SetStateAction } from 'react'
import { useImeEnterGuard } from '@genoffice/ui'
import { formatNoteTime, type NoteItem } from '@genoffice/voice-note'
import { IconButton } from '../components/controls'
import { Icon } from '../components/icons'
import { useTyped } from '../components/use-typed'
import { useI18n } from '../i18n/locale'

/** What is written and not entered yet. It is about the moment in which it was begun. */
export interface TypedMemo {
  text: string
  atMs: number | null
}
export const NO_MEMO: TypedMemo = { text: '', atMs: null }

export function Memos({
  items,
  fromMs,
  nowMs,
  typed,
  onTyped,
  onFailed,
}: {
  items: readonly NoteItem[]
  /** where this recording begins in its note */
  fromMs: number
  /** how long this recording is by now */
  nowMs: number
  /** Whoever ends the recording keeps it as well. */
  typed: TypedMemo
  onTyped: Dispatch<SetStateAction<TypedMemo>>
  onFailed(): void
}): ReactElement {
  const { t } = useI18n()
  const [adding, setAdding] = useState(false)
  const ime = useImeEnterGuard()
  const input = useRef<HTMLInputElement>(null)

  const add = async () => {
    const wanted = typed.text.trim()
    if (!wanted || adding) return
    setAdding(true)
    try {
      await window.voiceApi.addItem({ kind: 'memo', text: wanted, atMs: typed.atMs ?? nowMs })
      // What was typed meanwhile stays.
      onTyped((now) => (now.text.trim() === wanted ? NO_MEMO : now))
    } catch {
      onFailed()
    } finally {
      setAdding(false)
      input.current?.focus()
    }
  }

  return (
    <section className="vn-memos">
      <h2>{t('memos')}</h2>
      <ul>
        {items.map((item) => (
          <ItemRow
            key={item.id}
            item={item}
            time={formatNoteTime(item.atMs + fromMs)}
            later
            onEdit={(text) => void window.voiceApi.editItem(item.id, text).catch(onFailed)}
            onRemove={() => void window.voiceApi.removeItem(item.id).catch(onFailed)}
          />
        ))}
      </ul>
      <input
        ref={input}
        className="vn-field"
        aria-label={t('writeMemo')}
        placeholder={t('memoHint')}
        value={typed.text}
        onChange={({ target: { value } }) =>
          onTyped((now) => (value === '' ? NO_MEMO : { text: value, atMs: now.atMs ?? nowMs }))
        }
        onCompositionStart={ime.handleCompositionStart}
        onCompositionEnd={ime.handleCompositionEnd}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !ime.isImeConfirm(event.nativeEvent)) void add()
        }}
      />
      <p className="vn-cap">{t('stays')}</p>
    </section>
  )
}

/**
 * A mark or a memo, which can be written over and deleted. Every letter is kept at
 * once: a save does not take the keyboard out of the field first.
 */
export function ItemRow({
  item,
  time,
  later = false,
  onTime,
  onEdit,
  onRemove,
}: {
  item: NoteItem
  time: string
  /** `item` has what `onEdit` got only after a moment. */
  later?: boolean
  /** goes to its time, where there is something to go to */
  onTime?: () => void
  /** null: it is only read */
  onEdit: ((text: string) => void) | null
  onRemove(): void
}): ReactElement {
  const { t } = useI18n()
  const [shown, type, leave] = useTyped(item.text)
  /** what it was when the person began to change it */
  const before = useRef<string | null>(null)
  const ime = useImeEnterGuard()
  const change = (value: string) => {
    before.current ??= item.text
    const text = value.trim()
    // A memo without a word would not be seen any more; there is a button to delete it.
    const stays = text === '' && item.kind === 'memo'
    type(value, later ? null : stays ? item.text : text)
    if (!stays && text !== item.text) onEdit?.(text)
  }
  const done = (takeBack: boolean) => {
    const text = before.current
    before.current = null
    leave()
    if (text !== null && takeBack && text !== item.text) onEdit?.(text)
  }
  return (
    <li>
      {onTime ? (
        <button type="button" className="vn-time vn-seek" onClick={onTime}>
          {time}
        </button>
      ) : (
        <span className="vn-time">{time}</span>
      )}
      {item.kind === 'mark' && <Icon name="flag" />}
      <input
        className="vn-memo"
        aria-label={t('editMemo', { time })}
        placeholder={item.kind === 'mark' ? t('mark') : undefined}
        readOnly={!onEdit}
        value={shown}
        onChange={(event) => change(event.target.value)}
        onBlur={() => done(shown.trim() === '' && item.kind === 'memo')}
        onCompositionStart={ime.handleCompositionStart}
        onCompositionEnd={ime.handleCompositionEnd}
        onKeyDown={(event) => {
          if (ime.isImeConfirm(event.nativeEvent)) return
          if (event.key === 'Enter') done(shown.trim() === '' && item.kind === 'memo')
          if (event.key === 'Escape') done(true)
        }}
      />
      {onEdit && <IconButton icon="trash" label={t('removeMemo', { time })} onClick={onRemove} />}
    </li>
  )
}
