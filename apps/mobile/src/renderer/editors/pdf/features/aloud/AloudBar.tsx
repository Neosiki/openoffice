// The bar of reading aloud: a sentence back, play or pause, a sentence on, how fast, whose voice.
import './aloud.css'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { htmlLang, type Lang, type Params } from '@genoffice/i18n'
import {
  mainLanguage,
  speechBridge,
  voiceFor,
  type SpeechVoice,
} from '@genoffice/mobile-bridge/speech'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import { IconClose } from '../../../../components/MobileIcons'
import { Sheet } from '../../../../components/Sheet'
import { ChoiceGroup, IconButton, iconPx, Spinner, useDelayedVisible } from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'
import { chosenVoice, RATES, type AloudPrefs } from './aloudPrefs'
import type { AloudReader } from './aloudReader'
import { IconAloud, IconAloudNext, IconAloudPause, IconAloudPlay, IconAloudPrevious } from './icons'

type Translate = (key: MobileStringKey, params?: Params) => string

/** Names like `ko-kr-x-ism-local`, which say nothing to anybody. */
const TECHNICAL_NAME = /^[a-z]{2,3}[-_]/i

/** The language of the text in words of the app's language. */
export function languageName(lang: Lang, of: string): string {
  try {
    return new Intl.DisplayNames([htmlLang(lang)], { type: 'language' }).of(mainLanguage(of)) ?? of
  } catch {
    return of
  }
}

function VoiceSheet({
  client,
  textLang,
  chosen,
  lang,
  t,
  onChoose,
  onClose,
}: {
  readonly client: MobileClient
  readonly textLang: string
  readonly chosen: string | null
  readonly lang: Lang
  readonly t: Translate
  readonly onChoose: (id: string) => void
  readonly onClose: () => void
}) {
  const [voices, setVoices] = useState<readonly SpeechVoice[] | null>(null)
  useEffect(() => {
    let live = true
    const look = () =>
      void speechBridge(client)
        .voices()
        .then(({ voices: all }) => all)
        .catch(() => [])
        .then((all) => {
          const main = mainLanguage(textLang)
          if (live) setVoices(all.filter((voice) => mainLanguage(voice.lang) === main))
        })
    look()
    // back from the settings of the phone with a new one
    document.addEventListener('visibilitychange', look)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', look)
    }
  }, [client, textLang])
  // a speech engine that is waking up takes seconds to name its voices
  const waits = useDelayedVisible(voices === null)
  const now = voices && voiceFor(voices, textLang, chosen)
  const language = languageName(lang, textLang)
  return (
    <Sheet
      open
      title={t('pdfAloudVoice')}
      closeLabel={t('pdfToolsClose')}
      onClose={onClose}
      modal={false}
      initialDetent="auto"
      testId="pdf-aloud-voices"
    >
      <div className="m-pdf-aloud-sheet">
        {waits && (
          <p className="m-pdf-aloud-wait" data-testid="pdf-aloud-voices-wait">
            <Spinner label={t('pdfViewLoading')} immediate size="s" />
            <span aria-hidden="true">{t('pdfViewLoading')}</span>
          </p>
        )}
        {voices?.length === 0 && <p role="status">{t('pdfAloudNoVoice', { language })}</p>}
        {voices && voices.length > 0 && (
          <ChoiceGroup
            label={t('pdfAloudVoice')}
            tiles="list"
            value={now?.id ?? null}
            onChange={onChoose}
            options={voices.map((voice, i) => ({
              value: voice.id,
              label: TECHNICAL_NAME.test(voice.name)
                ? t('pdfAloudVoiceNumber', { language, n: i + 1 })
                : voice.name,
            }))}
          />
        )}
      </div>
    </Sheet>
  )
}

export interface AloudBarProps {
  readonly client: MobileClient
  readonly reader: AloudReader
  readonly prefs: AloudPrefs
  readonly lang: Lang
  readonly t: Translate
  readonly onPrefs: (prefs: AloudPrefs) => void
  /** A step was asked for: the pages follow the reading again. */
  readonly onStep: () => void
  readonly onClose: () => void
}

export function AloudBar({
  client,
  reader,
  prefs,
  lang,
  t,
  onPrefs,
  onStep,
  onClose,
}: AloudBarProps) {
  const state = useSyncExternalStore(reader.subscribe, reader.getState)
  const [open, setOpen] = useState<'rate' | 'voice' | null>(null)
  const textLang = state.sentence?.lang ?? lang
  const number = new Intl.NumberFormat(htmlLang(lang))
  const times = (rate: number) => t('voiceTimes', { times: number.format(rate) })
  const reads = state.phase === 'speaking' || state.phase === 'waiting'
  const step = (go: () => Promise<void>) => () => {
    onStep()
    void go()
  }
  return (
    <>
      <div
        className="m-pdf-aloud-bar"
        role="toolbar"
        aria-label={t('pdfAloudMenu')}
        data-testid="pdf-aloud-bar"
      >
        <IconButton
          className="m-pdf-aloud-turns"
          label={t('pdfAloudPrevious')}
          icon={<IconAloudPrevious size={iconPx('m')} />}
          onClick={step(() => reader.previous())}
          data-testid="pdf-aloud-previous"
        />
        <button
          type="button"
          className="m-pdf-aloud-play"
          aria-label={t(reads ? 'pdfAloudPause' : 'pdfAloudPlay')}
          title={t(reads ? 'pdfAloudPause' : 'pdfAloudPlay')}
          onClick={() => reader.toggle()}
          data-testid="pdf-aloud-play"
        >
          {reads ? <IconAloudPause size={iconPx('l')} /> : <IconAloudPlay size={iconPx('l')} />}
        </button>
        <IconButton
          className="m-pdf-aloud-turns"
          label={t('pdfAloudNext')}
          icon={<IconAloudNext size={iconPx('m')} />}
          onClick={step(() => reader.next())}
          data-testid="pdf-aloud-next"
        />
        <button
          type="button"
          className="m-pdf-aloud-rate"
          aria-label={`${t('voiceSpeed')}, ${times(prefs.rate)}`}
          aria-expanded={open === 'rate'}
          onClick={() => setOpen(open === 'rate' ? null : 'rate')}
          data-testid="pdf-aloud-rate"
        >
          {times(prefs.rate)}
        </button>
        <IconButton
          label={t('pdfAloudVoice')}
          icon={<IconAloud size={iconPx('m')} />}
          aria-expanded={open === 'voice'}
          onClick={() => setOpen(open === 'voice' ? null : 'voice')}
          data-testid="pdf-aloud-voice"
        />
        <IconButton
          label={t('pdfAloudClose')}
          icon={<IconClose size={iconPx('m')} />}
          onClick={onClose}
          data-testid="pdf-aloud-close"
        />
      </div>
      <Sheet
        open={open === 'rate'}
        title={t('voiceSpeed')}
        closeLabel={t('pdfToolsClose')}
        onClose={() => setOpen(null)}
        modal={false}
        initialDetent="auto"
        testId="pdf-aloud-rates"
      >
        <div className="m-pdf-aloud-sheet">
          <ChoiceGroup
            label={t('voiceSpeed')}
            layout="row"
            value={String(prefs.rate)}
            onChange={(value) => onPrefs({ ...prefs, rate: Number(value) })}
            options={RATES.map((rate) => ({ value: String(rate), label: times(rate) }))}
          />
        </div>
      </Sheet>
      {open === 'voice' && (
        <VoiceSheet
          client={client}
          textLang={textLang}
          chosen={chosenVoice(prefs, textLang)}
          lang={lang}
          t={t}
          onChoose={(id) =>
            onPrefs({ ...prefs, voices: { ...prefs.voices, [mainLanguage(textLang)]: id } })
          }
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}
