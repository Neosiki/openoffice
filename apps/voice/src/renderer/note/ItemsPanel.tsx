/** Marks and memos of a note. They belong to the same history as its text. */
import type { ReactElement } from 'react'
import { editItem, formatNoteTime, removeItem, type NoteItem } from '@genoffice/voice-note'
import { useI18n } from '../i18n/locale'
import { ItemRow } from '../record/Memos'
import type { OpenNote } from './open-note'

export function ItemsPanel({
  open,
  items,
  readOnly,
  onListen,
}: {
  open: OpenNote
  items: readonly NoteItem[]
  readOnly: boolean
  onListen(atMs: number): void
}): ReactElement {
  const { t } = useI18n()
  return (
    <section>
      <h2>{t('items')}</h2>
      {items.length === 0 ? (
        <p className="vn-cap">{t('noItems')}</p>
      ) : (
        <ul className="vn-items">
          {items.map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              time={formatNoteTime(item.atMs)}
              onTime={() => onListen(item.atMs)}
              onEdit={
                readOnly
                  ? null
                  : (text) => open.edit(editItem(open.note, item.id, text), `item ${item.id}`)
              }
              onRemove={() => open.edit(removeItem(open.note, item.id))}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
