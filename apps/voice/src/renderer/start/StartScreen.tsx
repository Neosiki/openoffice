import { useEffect, useState, type ReactElement } from 'react'
import { Dropdown } from '@genoffice/ui'
import type { ModelsState, StartResult } from '../../shared/ipc'
import { Button } from '../components/controls'
import { languageName } from '../format'
import { useI18n, type StringKey } from '../i18n/locale'
import { useMeter, type Meter } from './use-meter'

const MICROPHONE_KEY = 'voice.microphone'
const LANGUAGE_KEY = 'voice.language'
const SYSTEM = ''
const BARS = 24

const WHY_NOT: Record<Extract<StartResult, { ok: false }>['why'], StringKey> = {
  'not-allowed': 'failNotAllowed',
  'no-recorder': 'failNoRecorder',
  disk: 'failDisk',
  'not-possible': 'failNotPossible',
  failed: 'failStart',
}

/** Loudness is heard in steps of equal ratio: 24 bars for 48 decibels. */
export const barsOf = (level: number): number =>
  level <= 0 ? 0 : Math.max(0, Math.min(BARS, Math.round(BARS + 10 * Math.log10(level))))

function soundText(meter: Meter): StringKey {
  if (meter.trouble === 'not-allowed') return 'microphoneNotAllowed'
  if (meter.trouble) return meter.microphones.length === 0 ? 'microphoneNone' : 'microphoneFailed'
  if (!meter.opened) return 'microphoneOpening'
  return meter.heard ? 'soundComes' : 'soundQuiet'
}

export function StartScreen({ nothingRecorded }: { nothingRecorded: boolean }): ReactElement {
  const { lang, t } = useI18n()
  const [microphone, setMicrophone] = useState(() => localStorage.getItem(MICROPHONE_KEY) ?? SYSTEM)
  const [language, setLanguage] = useState(() => localStorage.getItem(LANGUAGE_KEY) ?? 'auto')
  const [engine, setEngine] = useState<ModelsState | null>(null)
  const [starting, setStarting] = useState(false)
  const [failure, setFailure] = useState<StringKey | null>(null)
  const meter = useMeter(microphone || null)
  useEffect(() => {
    window.voiceApi.models().then(setEngine, () => {})
  }, [])

  const pick = (key: string, value: string, set: (value: string) => void) => {
    localStorage.setItem(key, value)
    set(value)
  }
  const start = async () => {
    setStarting(true)
    setFailure(null)
    const result = await window.voiceApi
      .record({ microphone: microphone || null, language })
      .catch((): StartResult => ({ ok: false, why: 'failed' }))
    // When it worked, the screen of the recording takes the place of this one.
    if (result.ok && !result.already) return
    setStarting(false)
    if (result.ok) return
    setFailure(WHY_NOT[result.why])
    // The microphone was given up for the recording.
    meter.again()
  }

  const systemName =
    microphone === SYSTEM && meter.opened
      ? t('systemMicrophoneNow', { name: meter.opened.name })
      : t('systemMicrophone')
  const known = meter.microphones.some(({ id }) => id === microphone)
  const bars = barsOf(meter.level)
  const languages = engine?.languages ?? []
  const uiLanguage = lang.split('-')[0]!
  const { power } = meter

  return (
    <main className="vn-mid">
      <div className="vn-start">
        <div className="vn-group">
          <h1>{t('startTitle')}</h1>
          <p className="vn-lead">
            {t('startStays')}
            <br />
            {t('startFits')}
          </p>
        </div>
        {nothingRecorded && (
          <p className="vn-say" role="status">
            {t('nothingRecorded')}
          </p>
        )}
        <div className="vn-group">
          <span className="vn-label">{t('microphone')}</span>
          <Dropdown
            value={known ? microphone : SYSTEM}
            ariaLabel={t('microphone')}
            options={[
              { value: SYSTEM, label: systemName },
              ...meter.microphones.map(({ id, name }) => ({ value: id, label: name })),
            ]}
            onPick={(value) => pick(MICROPHONE_KEY, value, setMicrophone)}
          />
          <div
            className="vn-meter"
            role="meter"
            aria-label={t('level')}
            aria-valuemin={0}
            aria-valuemax={BARS}
            aria-valuenow={bars}
          >
            {Array.from({ length: BARS }, (_, i) => (
              <i key={i} className={i < bars ? 'on' : undefined} />
            ))}
          </div>
          <p className="vn-cap" role="status">
            {t(soundText(meter))}
          </p>
          {meter.trouble && (
            <div className="vn-row">
              {meter.trouble === 'not-allowed' && (
                <Button onClick={() => window.voiceApi.openMicrophoneSettings()}>
                  {t('openSettings')}
                </Button>
              )}
              <Button onClick={meter.again}>{t('tryAgain')}</Button>
            </div>
          )}
        </div>
        <div className="vn-group">
          <span className="vn-label">{t('language')}</span>
          <Dropdown
            value={language}
            ariaLabel={t('language')}
            options={[
              { value: 'auto', label: t('languageAuto') },
              ...languages
                .map((code) => ({ value: code, label: languageName(code, lang) }))
                .sort((a, b) =>
                  a.value === uiLanguage
                    ? -1
                    : b.value === uiLanguage
                      ? 1
                      : a.label.localeCompare(b.label, lang),
                ),
            ]}
            onPick={(value) => pick(LANGUAGE_KEY, value, setLanguage)}
          />
          {engine && !engine.available && <p className="vn-cap">{t('noEngineHere')}</p>}
          {engine?.available && !languages.includes(uiLanguage) && (
            <p className="vn-cap">{t('languageUnknown', { name: languageName(lang, lang) })}</p>
          )}
        </div>
        <div className="vn-group">
          <div className="vn-row">
            <Button kind="primary" icon="mic" disabled={starting} onClick={() => void start()}>
              {t(starting ? 'starting' : 'startRecording')}
            </Button>
          </div>
          {failure && (
            <p className="vn-say danger" role="alert">
              {t(failure)}
            </p>
          )}
          <p className="vn-cap">{t('tellOthers')}</p>
          {meter.diskLow && <p className="vn-cap">{t('diskShort')}</p>}
          {power?.battery && <p className="vn-cap">{t('lidStops')}</p>}
          {power?.battery && power.screenKeptOn && <p className="vn-cap">{t('screenStaysOn')}</p>}
        </div>
      </div>
    </main>
  )
}
