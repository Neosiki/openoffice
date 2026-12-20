/** Who said what, in the order it was said, with the breaks of the recording. */
import { memo, useMemo, type ReactElement } from 'react'
import { formatNoteTime, speakerNames, type Turn } from '@genoffice/voice-note'
import { noteLabels } from '../../shared/labels'
import { useI18n } from '../i18n/locale'
import { comingText } from '../progress/coming'
import type { NoteView } from './open-note'

/** Colours only help to tell speakers apart: the name always stands beside them. */
export const SPEAKER_COLORS = 5

const BONES = [64, 48, 88, 72]

const TurnRow = memo(function TurnRow({
  turn,
  name,
  color,
  coming,
}: {
  turn: Turn
  name: string
  color: number
  /** It is known who speaks here, and the words are not written down yet. */
  coming: boolean
}): ReactElement {
  return (
    <div className="vn-turn" data-coming={coming || undefined}>
      <div className="vn-who">
        <span className="vn-name">
          <span className="vn-spot" data-color={color} aria-hidden="true" />
          <bdi>{name}</bdi>
        </span>
        <span className="vn-time">{formatNoteTime(turn.startMs)}</span>
      </div>
      {coming ? (
        <span
          className="vn-bone"
          style={{ width: `${BONES[Math.round(turn.startMs / 1_000) % BONES.length]}%` }}
        />
      ) : (
        <p dir="auto">{turn.text}</p>
      )}
    </div>
  )
})

export function TextView({ view }: { view: NoteView }): ReactElement {
  const { lang, t } = useI18n()
  const { note, heard, hearing } = view
  const writing = hearing.kind === 'hearing' && !hearing.again
  const labels = useMemo(() => noteLabels(lang), [lang])
  const text = useMemo(
    () => (writing ? comingText(note, heard) : note.transcript),
    [writing, note, heard],
  )
  const written = useMemo(
    () => new Set(note.transcript.turns.map(({ id }) => id)),
    [note.transcript.turns],
  )
  const names = useMemo(() => speakerNames(text, labels), [text, labels])
  const order = [...names.keys()]
  const rows = [
    ...text.turns.map((turn) => ({ atMs: turn.startMs, gap: null, turn })),
    ...note.notes.gaps.map((gap) => ({ atMs: gap.atMs, gap, turn: null })),
  ].sort((a, b) => a.atMs - b.atMs)

  return (
    <main className="vn-text" aria-label={t('text')}>
      <div>
        {rows.map(({ turn, gap }, i) =>
          turn ? (
            <TurnRow
              key={turn.id}
              turn={turn}
              name={names.get(turn.speaker) ?? ''}
              color={order.indexOf(turn.speaker) % SPEAKER_COLORS}
              coming={!written.has(turn.id)}
            />
          ) : (
            <p key={`gap-${i}`} className="vn-gap">
              <span className="vn-time">{formatNoteTime(gap.atMs)}</span>
              {labels.gap(gap.lengthMs, gap.reason as Parameters<typeof labels.gap>[1])}
            </p>
          ),
        )}
        {text.turns.length === 0 && note.transcript.state !== 'done' && (
          <p className="vn-cap">{t('emptyNote')}</p>
        )}
        {writing && <p className="vn-cap">{t('moreComing')}</p>}
      </div>
    </main>
  )
}
