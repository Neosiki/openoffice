// The recordings of the document: a press listens, [⋮] renames or deletes. It comes first when there
// are several, and from [⋮] while one is listened to.
import { useState } from 'react'
import { htmlLang, type Lang } from '@genoffice/i18n'
import { formatNoteTime } from '@genoffice/voice-note'
import type { RecordingInfo } from '../../../../../../../pdf/src/shared/ipc'
import { IconEdit, IconMore } from '../../../../components/MobileIcons'
import { IconVoiceTrash } from '../../../../components/icons/voice'
import { Sheet } from '../../../../components/Sheet'
import { ActionList, Button, IconButton, iconPx, ListRow } from '../../../../ds'
import type { PdfFeatureContext } from '../../edit/types'

const dateText = (ms: number, lang: Lang): string =>
  new Intl.DateTimeFormat(htmlLang(lang), { dateStyle: 'medium', timeStyle: 'short' }).format(ms)

export interface RecordingsSheetProps {
  readonly open: boolean
  readonly recordings: readonly RecordingInfo[]
  readonly canEdit: boolean
  readonly lang: Lang
  readonly t: PdfFeatureContext['t']
  readonly onListen: (recording: RecordingInfo) => void
  readonly onRename: (recording: RecordingInfo, name: string) => void
  readonly onDelete: (recording: RecordingInfo) => void
  readonly onClose: () => void
}

export function RecordingsSheet(props: RecordingsSheetProps) {
  const { open, recordings, canEdit, lang, t, onClose } = props
  const [chosen, setChosen] = useState<RecordingInfo | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState('')
  const back = () => {
    setChosen(null)
    setRenaming(false)
  }
  const close = () => {
    back()
    onClose()
  }
  const save = () => {
    const next = name.trim()
    if (chosen && next && next !== chosen.name) props.onRename(chosen, next)
    back()
  }
  return (
    <>
      <Sheet
        open={open}
        title={t('pdfRecordList')}
        closeLabel={t('voiceClose')}
        onClose={close}
        testId="pdf-recordings"
      >
        <ul className="m-pdf-recordings">
          {recordings.map((recording) => (
            <li key={recording.id} className="m-pdf-recording">
              <ListRow
                title={recording.name}
                subtitle={
                  <>
                    {dateText(recording.createdMs, lang)} ·{' '}
                    <span dir="ltr">{formatNoteTime(recording.durationMs)}</span>
                  </>
                }
                onPress={() => {
                  close()
                  props.onListen(recording)
                }}
                testId={`pdf-recording-${recording.id}`}
              />
              {canEdit && (
                <IconButton
                  label={t('pdfRecordMore', { name: recording.name })}
                  icon={<IconMore size={iconPx('m')} />}
                  aria-haspopup="dialog"
                  onClick={() => setChosen(recording)}
                  data-testid={`pdf-recording-more-${recording.id}`}
                />
              )}
            </li>
          ))}
        </ul>
      </Sheet>
      <Sheet
        open={open && chosen !== null}
        title={renaming ? t('homeActRename') : (chosen?.name ?? '')}
        closeLabel={t('voiceClose')}
        onClose={back}
        initialDetent="auto"
        testId="pdf-recording-menu"
      >
        {renaming ? (
          <form
            className="m-pdf-recording-name"
            onSubmit={(event) => {
              event.preventDefault()
              save()
            }}
          >
            <input
              ref={(el) => el?.focus()}
              className="mobile-input"
              aria-label={t('homeActNewName')}
              value={name}
              onChange={(event) => setName(event.target.value)}
              data-testid="pdf-recording-name"
            />
            <Button
              type="submit"
              variant="primary"
              wide
              disabled={!name.trim()}
              data-testid="pdf-recording-name-save"
            >
              {t('homeActRenameSave')}
            </Button>
          </form>
        ) : (
          <ActionList
            items={[
              {
                id: 'rename',
                label: t('homeActRename'),
                icon: <IconEdit size={iconPx('m')} />,
                onSelect: () => {
                  setName(chosen?.name ?? '')
                  setRenaming(true)
                },
                testId: 'pdf-recording-rename',
              },
              {
                id: 'delete',
                label: t('voiceHomeDelete'),
                icon: <IconVoiceTrash size={iconPx('m')} />,
                danger: true,
                onSelect: () => {
                  if (chosen) props.onDelete(chosen)
                  back()
                },
                testId: 'pdf-recording-delete',
              },
            ]}
          />
        )}
      </Sheet>
    </>
  )
}
