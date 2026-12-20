/** The words a note does not hold itself, for a preview, for documents and for an AI. */
import type { Lang } from '@genoffice/i18n'
import { noteToPlainText, type ExportLabels, type VoiceNote } from '@genoffice/voice-note'

const REASONS = {
  ko: {
    pause: '잠시 멈춤',
    call: '전화',
    microphone: '마이크 빠짐',
    sleep: 'PC가 잠듦',
    recorder: '녹음 오류',
    system: '시스템',
  },
  en: {
    pause: 'paused',
    call: 'call',
    microphone: 'no microphone',
    sleep: 'computer asleep',
    recorder: 'recording error',
    system: 'system',
  },
} as const

/** Korean or English: a note that goes to others reads the same way as the screen it comes from. */
export function noteLabels(lang: Lang): Omit<ExportLabels, 'title'> {
  const ko = lang === 'ko'
  return {
    speaker: (number) => (ko ? `화자 ${number}` : `Speaker ${number}`),
    gap: (lengthMs, reason) => {
      if (reason === 'append') return ko ? '이어서 녹음' : 'recorded later'
      const minutes = Math.round(lengthMs / 60_000)
      const seconds = Math.max(1, Math.round(lengthMs / 1_000))
      const length = ko
        ? minutes > 0
          ? `${minutes}분`
          : `${seconds}초`
        : minutes > 0
          ? `${minutes} min`
          : `${seconds} s`
      const why = reason && REASONS[ko ? 'ko' : 'en'][reason]
      return `${length} ${ko ? '끊김' : 'missing'}${why ? ` (${why})` : ''}`
    },
    itemsHeading: ko ? '표시와 메모' : 'Marks and memos',
    mark: ko ? '표시' : 'Mark',
    memo: ko ? '메모' : 'Memo',
  }
}

/** Everything that was written down, for somebody who looks at the file without opening it. */
export const noteAsText = (note: VoiceNote, lang: Lang): string =>
  noteToPlainText(note, noteLabels(lang), { speakers: true, times: true, items: true })
