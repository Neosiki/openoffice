import { htmlLang, isLang } from '@genoffice/i18n'
import type { SpeechVoice } from './bridge'

/** Names that a language still has on older systems. */
const OLD_NAMES: Record<string, string> = { iw: 'he', in: 'id', cmn: 'zh' }

const partsOf = (tag: string): string[] => tag.toLowerCase().split(/[-_]/)

/** The language of a BCP-47 tag without its script and region. */
export function mainLanguage(tag: string): string {
  const name = partsOf(tag)[0]
  return OLD_NAMES[name] ?? name
}

/** The region of a tag, or the usual one of its Chinese script. Empty when it names neither. */
function regionOf(tag: string): string {
  const parts = partsOf(tag).slice(1)
  const region = parts.find((part) => /^(?:[a-z]{2}|\d{3})$/.test(part))
  return region ?? (parts.includes('hant') ? 'tw' : parts.includes('hans') ? 'cn' : '')
}

/**
 * The voice for a text in `lang`: the person's choice when it speaks that language, and otherwise
 * the one of the same language that fits best. Null when there is none. Never one of another
 * language: it would leave out the letters that it does not know.
 */
export function voiceFor(
  voices: readonly SpeechVoice[],
  lang: string,
  chosen: string | null,
): SpeechVoice | null {
  const language = mainLanguage(lang)
  const fitting = voices.filter((voice) => mainLanguage(voice.lang) === language)
  const own = fitting.find((voice) => voice.id === chosen)
  if (own) return own
  const region = regionOf(isLang(lang) ? htmlLang(lang) : lang)
  // `zh` and `zh-TW` of the app mean their region. With `en` the phone may prefer another than ours.
  const strict = language === 'zh' || regionOf(lang) !== ''
  const rank = (voice: SpeechVoice): number => {
    const its = regionOf(voice.lang)
    if (its === region) return (strict ? 4 : 2) + (voice.preferred ? 1.5 : 0)
    // A voice of Hong Kong speaks Cantonese.
    if (language === 'zh' && its === 'hk') return 0
    return voice.preferred ? 3 : 1
  }
  let best: SpeechVoice | null = null
  for (const voice of fitting) {
    const better = best && (rank(voice) - rank(best) || voice.quality - best.quality)
    if (!best || better! > 0 || (better === 0 && voice.id < best.id)) best = voice
  }
  return best
}
