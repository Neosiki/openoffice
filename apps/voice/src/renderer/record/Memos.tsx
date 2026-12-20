/** Marks and memos of the recording that runs. Each is kept on the disk at once. */
import { useRef, useState, type ReactElement, type RefObject } from 'react'
import { useImeEnterGuard } from '@genoffice/ui'
import { formatNoteTime, type NoteItem } from '@genoffice/voice-note'
import { IconButton } from '../components/controls'
import { Icon } from '../components/icons'
import { useI18n } from '../i18n/locale'

export function Memos({
  items,
  fromMs,
  typed,
  onFailed,
}: {
  items: readonly NoteItem[]
  /** where this recording begins in its note */
  fromMs: number
  /** What is written and not entered yet, for whoever ends the recording. */
  typed: RefObject<string>
  onFailed(): void
}): ReactElement {
  const { t } = useI18n()
  const [text, setText] = useState('')
  const [adding, setAdding] = useState(false)
  const ime = useImeEnterGuard()
  const input = useRef<HTMLInputElement>(null)
  typed.current = text

  const add = async () => {
    const wanted = text.trim()
    if (!wanted || adding) return
    setAdding(true)
    try {
      await window.voiceApi.addItem({ kind: 'memo', text: wanted })
      // What was typed meanwhile stays.
      setText((now) => (now.trim() === wanted ? '' : now))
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
        value={text}
        onChange={(event) => setText(event.target.value)}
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

/** A mark or a memo, which can be written over and deleted. */
export function ItemRow({
  item,
  time,
  onTime,
  onEdit,
  onRemove,
}: {
  item: NoteItem
  time: string
  /** goes to its time, where there is something to go to */
  onTime?: () => void
  /** null: it is only read */
  onEdit: ((text: string) => void) | null
  onRemove(): void
}): ReactElement {
  const { t } = useI18n()
  const [draft, setDraft] = useState<string | null>(null)
  const ime = useImeEnterGuard()
  const keep = () => {
    if (draft === null) return
    setDraft(null)
    const text = draft.trim()
    // A memo without a word would not be seen any more; there is a button to delete it.
    if (text === item.text || (text === '' && item.kind === 'memo')) return
    onEdit?.(text)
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
        value={draft ?? item.text}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={keep}
        onCompositionStart={ime.handleCompositionStart}
        onCompositionEnd={ime.handleCompositionEnd}
        onKeyDown={(event) => {
          if (ime.isImeConfirm(event.nativeEvent)) return
          if (event.key === 'Enter') keep()
          if (event.key === 'Escape') setDraft(null)
        }}
      />
      {onEdit && (
        <IconButton icon="trash" label={t('removeMemo', { time })} onClick={onRemove} />
      )}
    </li>
  )
}
