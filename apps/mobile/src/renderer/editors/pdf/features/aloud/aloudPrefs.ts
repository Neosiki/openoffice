// How fast and with which voice it reads, remembered on the device.
import { mainLanguage } from '@genoffice/mobile-bridge/speech'

export const ALOUD_KEY = 'ieum.mobile.pdf.aloud'
export const RATES = [0.8, 1, 1.2, 1.5, 2] as const

export interface AloudPrefs {
  readonly rate: number
  /** The chosen voice for each language, by the phone's own names. */
  readonly voices: Readonly<Record<string, string>>
}

const USUAL: AloudPrefs = { rate: 1, voices: {} }

export function loadAloudPrefs(): AloudPrefs {
  try {
    const kept = JSON.parse(window.localStorage.getItem(ALOUD_KEY) ?? '{}') as Partial<AloudPrefs>
    const voices = Object.entries(kept.voices ?? {}).filter(([, id]) => typeof id === 'string')
    return {
      rate: RATES.find((rate) => rate === kept.rate) ?? USUAL.rate,
      voices: Object.fromEntries(voices),
    }
  } catch {
    return USUAL
  }
}

export function saveAloudPrefs(prefs: AloudPrefs): void {
  try {
    window.localStorage.setItem(ALOUD_KEY, JSON.stringify(prefs))
  } catch {
    // not remembered: the usual ones next time
  }
}

export const chosenVoice = (prefs: AloudPrefs, lang: string): string | null =>
  prefs.voices[mainLanguage(lang)] ?? null
