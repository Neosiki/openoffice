import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { AppPlatform } from '@genoffice/mobile-bridge/home'
import type {
  RecorderNotice,
  RecorderRequest,
  RecorderStatus,
} from '@genoffice/mobile-bridge/voice'
import { formatNoteTime } from '@genoffice/voice-note'
import {
  IconVoiceFlag,
  IconVoiceMic,
  IconVoicePause,
  IconVoiceStop,
} from '../../../components/icons/voice'
import { Button, IconButton, iconPx } from '../../../ds'
import { useMobileLocale, type MobileStringKey } from '../../../i18n'
import { whyNotRecording } from '../document'
import type { VoiceService } from '../host/service'
import { VoiceFrame } from '../VoiceFrame'
import { Memos, type TypedMemo } from './Memos'
import { Questions } from './Questions'
import { Wave } from './Wave'

const MARKED_MS = 2_500

/** Sound is being kept right now. Nobody may take anything else for that. */
export const isRecording = (status: RecorderStatus | null): boolean =>
  status?.state === 'recording' && status.openGap === null && !status.saving

/** What the recording is doing, in a few words. */
export function stateText(status: RecorderStatus | null): MobileStringKey {
  if (!status) return 'voiceStarting'
  if (status.saving || status.state === 'finished') return 'voiceFinishing'
  switch (status.state) {
    case 'recording':
      return isRecording(status) ? 'voiceRecording' : 'voiceWaitingMicrophone'
    case 'paused':
      return 'voicePaused'
    case 'asking':
    case 'waiting-user':
      return 'voiceWaitingYou'
    default:
      return 'voiceWaitingMicrophone'
  }
}

export const NOTICES: Record<
  Exclude<RecorderNotice['type'], 'ask-after-break'>,
  MobileStringKey
> = {
  switched: 'voiceNoticeSwitched',
  'not-recording': 'voiceNoticeNotRecording',
  'no-microphone': 'voiceNoticeNoMicrophone',
  'microphone-not-allowed': 'voiceNoticeNotAllowed',
  'open-app': 'voiceNoticeOpenApp',
  'no-sound': 'voiceNoticeNoSound',
  'no-speech': 'voiceNoticeNoSpeech',
  'paused-long': 'voiceNoticePausedLong',
  'disk-low': 'voiceNoticeDiskLow',
  'cannot-write': 'voiceNoticeCannotWrite',
}

export function RecordScreen({
  service,
  platform,
  onBack,
}: {
  readonly service: VoiceService
  readonly platform: AppPlatform
  readonly onBack: () => void
}) {
  const { t } = useMobileLocale()
  const { desk, bridge } = service
  const { live, recorder } = useSyncExternalStore(desk.subscribe, desk.getView, desk.getView)
  const broken = live === null ? (recorder?.interrupted ?? null) : null
  const typed = useRef<TypedMemo>({ text: '', atMs: null })
  const [failure, setFailure] = useState<MobileStringKey | null>(null)
  const [finishing, setFinishing] = useState(false)
  useEffect(() => desk.watch(), [desk])
  useEffect(() => desk.showScreen(), [desk])
  const [marked, setMarked] = useState<string | null>(null)
  useEffect(() => {
    if (marked === null) return
    const timer = setTimeout(() => setMarked(null), MARKED_MS)
    return () => clearTimeout(timer)
  }, [marked])

  const status = live?.status ?? null
  const fromMs = live?.appendFromMs ?? 0
  const state = finishing
    ? 'voiceFinishing'
    : broken !== null
      ? 'voiceBrokeOffTitle'
      : stateText(status)
  // It stands still until the person says so; a lost microphone is waited for by itself.
  const stands = status?.state === 'paused' || status?.state === 'waiting-user'
  const busy = state === 'voiceFinishing' || status === null

  const order = async (request: RecorderRequest, said: MobileStringKey = 'voiceCommandFailed') => {
    setFailure(null)
    try {
      await desk.send(request)
      return true
    } catch {
      setFailure(said)
      return false
    }
  }
  const mark = () => {
    const atMs = desk.view.live?.status?.durationMs ?? 0
    desk.addItem('mark', '', atMs)
    setMarked(t('voiceMarkAdded', { time: formatNoteTime(fromMs + atMs) }))
  }
  const resumeBroken = async () => {
    setFailure(null)
    await desk.resume(broken!).catch((error) => setFailure(whyNotRecording(error)))
  }
  const finish = async () => {
    setFinishing(true)
    if (broken !== null) {
      await desk.finishBroken(broken).catch(() => setFailure('voiceFinishFailed'))
      return setFinishing(false)
    }
    const { text, atMs } = typed.current
    if (text.trim()) desk.addItem('memo', text.trim(), atMs ?? undefined)
    typed.current = { text: '', atMs: null }
    // When it worked, the note takes the place of this screen.
    if (!(await order({ type: 'finish' }, 'voiceFinishFailed'))) setFinishing(false)
  }

  return (
    <VoiceFrame
      title={t('voiceNewNote')}
      state={t(state)}
      live={state === 'voiceRecording'}
      onBack={onBack}
      foot={
        <>
          <IconButton
            className="voice-foot-icon"
            label={t('voiceAddMark')}
            icon={<IconVoiceFlag size={iconPx('m')} />}
            disabled={busy}
            onClick={mark}
            data-testid="voice-mark"
          />
          <Button
            icon={
              stands ? <IconVoiceMic size={iconPx('m')} /> : <IconVoicePause size={iconPx('m')} />
            }
            disabled={busy}
            onClick={() => void order({ type: stands ? 'resume' : 'pause' })}
            data-testid="voice-pause"
          >
            {t(stands ? 'voiceResume' : 'voicePause')}
          </Button>
          <Button
            className="voice-foot-main"
            variant="primary"
            icon={<IconVoiceStop size={iconPx('m')} />}
            disabled={status === null && broken === null}
            busy={state === 'voiceFinishing'}
            busyLabel={t('voiceFinishing')}
            onClick={() => void finish()}
            data-testid="voice-finish"
          >
            {t('voiceFinish')}
          </Button>
        </>
      }
    >
      <div className="voice-group">
        <div className="voice-clock">
          <p className="voice-title voice-num" role="timer">
            {formatNoteTime(fromMs + (status?.durationMs ?? 0))}
          </p>
          <span className="mobile-muted">{status?.microphone?.name}</span>
        </div>
        {status && !isRecording(status) && !busy && (
          <p className="voice-not-now">{t('voiceNotNow')}</p>
        )}
        {fromMs > 0 && (
          <p className="voice-caption">{t('voiceGoesOnFrom', { time: formatNoteTime(fromMs) })}</p>
        )}
      </div>
      {failure && (
        <p className="voice-say voice-danger" role="alert">
          {t(failure)}
        </p>
      )}
      {broken !== null && (
        <div className="voice-say" role="alert" data-testid="voice-broke-off">
          <p>{t('voiceBrokeOffText')}</p>
          <Button disabled={finishing} onClick={() => void resumeBroken()}>
            {t('voiceResumeRecording')}
          </Button>
        </div>
      )}
      {status && !busy && (
        <Questions
          status={status}
          fromMs={fromMs}
          platform={platform}
          order={(request) => void order(request)}
        />
      )}
      {status?.notices.map((notice) =>
        notice.type === 'ask-after-break' ? null : (
          <div key={notice.type} className="voice-say" role="status">
            <p>
              {t(
                NOTICES[notice.type],
                notice.type === 'switched' ? { name: notice.device.name } : undefined,
              )}
            </p>
            {notice.type === 'microphone-not-allowed' && (
              <Button onClick={() => void bridge.openSettings().catch(() => {})}>
                {t('voiceOpenSettings')}
              </Button>
            )}
          </div>
        ),
      )}
      <div className="voice-wave-box">
        <Wave at={status?.durationMs ?? 0} level={status?.level ?? 0} live={isRecording(status)} />
        <span className="voice-marked" role="status">
          {marked}
        </span>
      </div>
      <Memos desk={desk} items={live?.items ?? []} fromMs={fromMs} typed={typed} />
      {isRecording(status) && (
        <p className="voice-caption">
          {t(platform === 'ios' ? 'voiceStaysIos' : 'voiceStaysAndroid')}
        </p>
      )}
    </VoiceFrame>
  )
}
