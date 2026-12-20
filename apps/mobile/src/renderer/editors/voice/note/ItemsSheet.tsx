/** Marks and memos of a note. They belong to the same history as its text. */
import { editItem, formatNoteTime, removeItem, type NoteItem } from '@genoffice/voice-note'
import { Sheet } from '../../../components/Sheet'
import { useMobileLocale } from '../../../i18n'
import type { VoiceDocument } from '../document'
import { Memo } from '../record/Memos'

export function ItemsSheet({
  open,
  doc,
  items,
  readOnly,
  onListen,
  onClose,
}: {
  readonly open: boolean
  readonly doc: VoiceDocument
  readonly items: readonly NoteItem[]
  readonly readOnly: boolean
  /** null: there is no sound */
  readonly onListen: ((atMs: number) => void) | null
  readonly onClose: () => void
}) {
  const { t } = useMobileLocale()
  return (
    <Sheet
      open={open}
      title={t('voiceItems')}
      closeLabel={t('voiceClose')}
      onClose={onClose}
      returnFocus={false}
      testId="voice-items"
    >
      <div className="voice-sheet">
        {items.length === 0 ? (
          <p className="mobile-muted">{t('voiceNoItems')}</p>
        ) : (
          <ul className="voice-memos">
            {items.map((item) => (
              <Memo
                key={item.id}
                item={item}
                time={formatNoteTime(item.atMs)}
                onTime={onListen && (() => onListen(item.atMs))}
                onEdit={
                  readOnly
                    ? null
                    : (text) => doc.edit(editItem(doc.note, item.id, text), `item ${item.id}`)
                }
                onRemove={() => doc.edit(removeItem(doc.note, item.id))}
              />
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  )
}
