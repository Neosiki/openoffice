/** Who said what, in the order it was said, with the breaks of the recording. */
import { memo, useMemo } from 'react'
import { formatNoteTime, speakerNames, type Turn } from '@genoffice/voice-note'
import { comingText } from '../../../../../../voice/src/renderer/progress/coming'
import { noteLabels } from '../../../../../../voice/src/shared/labels'
import { useMobileLocale } from '../../../i18n'
import type { NoteView } from '../document'

/** As many as the engine tells apart. They only help: the name always stands beside them. */
export const SPEAKER_COLORS = 8

const HANGUL = /[가-힣]/

const BONES = [64, 48, 88, 72]

const TurnRow = memo(function TurnRow({
  turn,
  name,
  color,
  coming,
}: {
  readonly turn: Turn
  readonly name: string
  readonly color: number
  /** It is known who speaks here, and the words are not written down yet. */
  readonly coming: boolean
}) {
  return (
    <div className="voice-turn" data-coming={coming || undefined}>
      <div className="voice-who">
        <span className="voice-name">
          <span className="voice-spot" data-speaker={color} aria-hidden="true" />
          <bdi>{name}</bdi>
        </span>
        <span className="voice-time">{formatNoteTime(turn.startMs)}</span>
      </div>
      {coming ? (
        <span
          className="voice-bone"
          style={{ width: `${BONES[Math.round(turn.startMs / 1_000) % BONES.length]}%` }}
        />
      ) : (
        <p dir="auto" data-korean={HANGUL.test(turn.text) || undefined}>
          {turn.text}
        </p>
      )}
    </div>
  )
})

export function NoteText({ view }: { readonly view: NoteView }) {
  const { lang, t } = useMobileLocale()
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
    <main className="voice-text" aria-label={t('voiceText')}>
      <div className="voice-text-column">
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
            <p key={`gap-${i}`} className="voice-gap">
              <span className="voice-time">{formatNoteTime(gap.atMs)}</span>
              {labels.gap(gap.lengthMs, gap.reason as Parameters<typeof labels.gap>[1])}
            </p>
          ),
        )}
        {text.turns.length === 0 && note.transcript.state !== 'done' && (
          <p className="voice-caption">{t('voiceEmptyNote')}</p>
        )}
      </div>
    </main>
  )
}
