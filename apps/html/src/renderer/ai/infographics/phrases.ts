/**
 * The words an infographic writes into the document, picked by the page's
 * `<html lang>`. The table itself is shared with the other editors in
 * `@genoffice/pipelines/infographics`; this file only maps a language tag
 * onto it.
 */
import { normalizeLang, type Lang } from '@genoffice/i18n'
import {
  INFOGRAPHIC_PHRASES as SHARED_PHRASES,
  type InfographicPhrases,
} from '@genoffice/pipelines/infographics'

export type { InfographicPhrases }

/** The shared table, typed by the app's languages (it must hold every one of them). */
export const INFOGRAPHIC_PHRASES: Readonly<Record<Lang, InfographicPhrases>> = SHARED_PHRASES

/** The phrases for a document language tag such as `ko-KR`; English when the tag is empty or unknown. */
export function infographicPhrases(lang: string): InfographicPhrases {
  return INFOGRAPHIC_PHRASES[normalizeLang(lang)]
}
