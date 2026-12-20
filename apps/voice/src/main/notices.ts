/** What the recorder has to say, as a system notification: the person may be in another program. */
import type { Notice } from '@genoffice/voice-recorder'
import { tm } from './i18n-main'

export interface Message {
  title: string
  body: string
}

const inMinutes = (ms: number): string => String(Math.max(1, Math.round(ms / 60_000)))

export function messageOf(notice: Notice): Message {
  switch (notice.type) {
    case 'ask-after-break':
      return {
        title: tm('noticeAskBreak', { minutes: inMinutes(notice.lengthMs) }),
        body: tm('noticeAskBreakBody'),
      }
    case 'ask-after-sleep':
      return { title: tm('noticeAskSleep'), body: tm('noticeAskSleepBody') }
    case 'switched':
      return { title: tm('noticeSwitched'), body: notice.device.name }
    case 'no-microphone':
      return { title: tm('noticeNoMicrophone'), body: tm('noticeNoMicrophoneBody') }
    case 'microphone-not-allowed':
      return { title: tm('noticeNotAllowed'), body: tm('noticeNotAllowedBody') }
    case 'not-recording':
      return { title: tm('noticeNotRecording'), body: tm('noticeNotRecordingBody') }
    case 'no-sound':
      return { title: tm('noticeNoSound'), body: tm('noticeNoSoundBody') }
    case 'no-speech':
      return { title: tm('noticeNoSpeech'), body: tm('noticeNoSpeechBody') }
    case 'paused-long':
      return { title: tm('noticePausedLong'), body: tm('noticePausedLongBody') }
    case 'disk-low':
      return { title: tm('noticeDiskLow'), body: tm('noticeDiskLowBody') }
    case 'cannot-write':
      return { title: tm('noticeCannotWrite'), body: tm('noticeCannotWriteBody') }
  }
}

export const lostMessage = (): Message => ({ title: tm('noticeLost'), body: tm('noticeLostBody') })

export const diskFullMessage = (): Message => ({
  title: tm('noticeEndedDisk'),
  body: tm('noticeEndedBody'),
})
