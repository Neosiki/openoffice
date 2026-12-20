/** The line above the text: what writing down is at, and what the person can do about it. */
import type { ReactElement, ReactNode } from 'react'
import { Button } from '../components/controls'
import { Icon } from '../components/icons'
import { modelFailure } from '../dialogs/ModelsDialog'
import { sizeText } from '../format'
import { useI18n, type StringKey } from '../i18n/locale'
import type { NoteView } from '../note/open-note'
import type { Models } from './use-models'

function Line({ children }: { children: ReactNode }): ReactElement {
  return <div className="vn-hearing">{children}</div>
}

function Progress({
  label,
  before,
  text,
  done,
  onStop,
}: {
  label: string
  before?: ReactNode
  text: string
  done: number
  onStop(): void
}): ReactElement {
  const { lang, t } = useI18n()
  const part = Math.max(0, Math.min(1, done))
  const percent = new Intl.NumberFormat(lang, { style: 'percent' }).format(part)
  return (
    <Line>
      {before}
      <b>
        {text} <span className="vn-num">{percent}</span>
      </b>
      <progress max={1} value={part} aria-label={label} />
      <Button onClick={onStop}>{t('stop')}</Button>
    </Line>
  )
}

const FAILED: Partial<Record<string, StringKey>> = { sound: 'failedSound' }

export function HearingBar({
  view,
  models,
  onGetModels,
}: {
  view: NoteView
  models: Models
  onGetModels(): void
}): ReactElement | null {
  const { lang, t } = useI18n()
  const { hearing, note } = view
  const stop = () => void window.voiceApi.stopHearing()
  const goOn = () => void window.voiceApi.goOnHearing()

  if (models.done !== null) {
    const bytes = models.missing.reduce((sum, model) => sum + model.bytes, 0)
    const text = `${t('gettingModels')}${bytes > 0 ? ` (${sizeText(bytes, lang)})` : ''}`
    return (
      <Progress label={t('gettingModels')} text={text} done={models.done} onStop={models.cancel} />
    )
  }
  switch (hearing.kind) {
    case 'idle':
      if (note.transcript.state !== 'done' || note.transcript.turns.length > 0) return null
      return (
        <Line>
          <span role="status">{t('noSpeech')}</span>
        </Line>
      )
    case 'no-engine':
      return <Line>{t('noEngineHere')}</Line>
    case 'no-models':
      return (
        <Line>
          <span role="status">
            {t(models.failure ? modelFailure(models.failure) : 'needsModels')}
          </span>
          <span className="vn-grow" />
          <Button onClick={onGetModels}>{t('getModels')}</Button>
        </Line>
      )
    case 'waiting':
      return (
        <Line>
          <span role="status">{t('waitingTurn', { count: hearing.ahead })}</span>
          <span className="vn-grow" />
          <Button onClick={stop}>{t('stop')}</Button>
        </Line>
      )
    case 'hearing': {
      const words = hearing.step === 'words'
      return (
        <Progress
          label={t('hearingProgress')}
          before={
            words && (
              <span className="vn-done">
                <Icon name="check" />
                {t('voicesDone')}
              </span>
            )
          }
          text={t(hearing.again ? 'wordsAgain' : words ? 'wordsNow' : 'voicesNow')}
          done={hearing.atMs / Math.max(1, note.manifest.durationMs)}
          onStop={stop}
        />
      )
    }
    case 'stopped':
      return (
        <Line>
          <span role="status">{t('stopped')}</span>
          <span className="vn-grow" />
          <Button onClick={goOn}>{t('goOn')}</Button>
        </Line>
      )
    case 'failed': {
      const noModel = hearing.code === 'no-model' || hearing.code === 'model'
      return (
        <Line>
          <span role="alert">
            {t(noModel ? 'needsModels' : (FAILED[hearing.code] ?? 'failedEngine'))}
          </span>
          <span className="vn-grow" />
          <Button onClick={noModel ? onGetModels : goOn}>
            {t(noModel ? 'getModels' : 'tryAgain')}
          </Button>
        </Line>
      )
    }
  }
}
