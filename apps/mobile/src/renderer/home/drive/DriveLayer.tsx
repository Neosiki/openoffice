// What Google Drive has to say wherever the person is: a save that needs their word, and what
// became of the others. Drawn once, above every screen (HomeAppLayer).
import { useEffect, useRef, useState } from 'react'
import {
  answerDriveQuestion,
  driveAnswersOf,
  takeDriveNotices,
  wakeDrive,
  type DriveAnswer,
  type DriveNotice,
  type DriveQuestionKind,
} from '@genoffice/mobile-bridge/drive'
import { Sheet } from '../../components/Sheet'
import { Button } from '../../ds'
import { useMobileLocale, type MobileStringKey } from '../../i18n'
import type { HomeHost } from '../homeHost'
import { refreshDrive, setDriveState, useDriveChanges, useDriveState } from './driveStore'
import './drive.css'

const ASKS: Readonly<Record<DriveQuestionKind, MobileStringKey>> = {
  changed: 'driveAskChanged',
  'read-only': 'driveAskReadOnly',
  gone: 'driveAskGone',
}

const ANSWERS: Readonly<Record<Exclude<DriveAnswer, 'later'>, MobileStringKey>> = {
  copy: 'driveCopy',
  overwrite: 'driveOverwrite',
  keep: 'driveKeep',
}

const NOTICES: Readonly<Record<DriveNotice['kind'], MobileStringKey>> = {
  'saved-office-copy': 'driveSavedOffice',
  'saved-copy': 'driveSavedCopy',
  'upload-failed': 'driveUploadFailed',
}

export function DriveLayer({ host }: { readonly host: HomeHost }) {
  const { t } = useMobileLocale()
  const client = host.client
  const drive = useDriveState(client)
  const changes = useDriveChanges()
  const there = drive !== null
  const live = useRef({ host, t })
  live.current = { host, t }
  const [answered, setAnswered] = useState<number | null>(null)

  useEffect(() => {
    if (!there) return
    void takeDriveNotices(client)
      .then((notices) => {
        if (!notices.length) return
        const { host, t } = live.current
        host.showToast({
          message: notices.map(({ kind, ...names }) => t(NOTICES[kind], names)).join(' '),
          tone: notices.some(({ kind }) => kind === 'upload-failed') ? 'error' : 'info',
        })
        // a copy in Drive has a name of its own in the recent list
        void host.refreshHome()
      })
      .catch(() => {})
  }, [client, there, changes])

  useEffect(() => {
    if (!there) return
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      void wakeDrive(client).catch(() => {})
      void refreshDrive(client)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [client, there])

  const question = drive?.questions.find(({ id }) => id !== answered) ?? null
  const answer = (choice: DriveAnswer) => {
    if (!question) return
    setAnswered(question.id)
    answerDriveQuestion(client, question.id, choice, t('driveCopySuffix')).then(
      setDriveState,
      () => {
        setAnswered(null)
        host.showToast({ message: t('homeActFailed'), tone: 'error' })
      },
    )
  }

  return (
    <Sheet
      open={question !== null}
      title={question?.kind === 'changed' ? t('driveChangedTitle') : t('driveTitle')}
      closeLabel={t('homeActCancel')}
      onClose={() => answer('later')}
      initialDetent="auto"
      testId="drive-question"
    >
      {question && (
        <div className="drive-question">
          <p>{t(ASKS[question.kind], { name: question.name })}</p>
          <p className="mobile-muted">{t('driveAskDetail')}</p>
          {driveAnswersOf(question.kind).map((choice, at) =>
            choice === 'later' ? null : (
              <Button
                key={choice}
                variant={at === 0 ? 'primary' : 'secondary'}
                wide
                data-testid={`drive-answer-${choice}`}
                onClick={() => answer(choice)}
              >
                {t(ANSWERS[choice])}
              </Button>
            ),
          )}
        </div>
      )}
    </Sheet>
  )
}
