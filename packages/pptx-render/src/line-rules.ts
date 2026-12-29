/**
 * Where PowerPoint may end a line, and which of a run's two faces draws a character.
 *
 * Measured on PowerPoint for Windows (Microsoft 365, 16.0): 180 characters against Hangul, Hanja,
 * Latin letters and digits, in text marked Korean, Japanese, English and not at all, with
 * latinLnBrk on and off (`tests/ppt-parity/line-breaks.json`, `tools/slides-parity`). The rules:
 *
 * 1. A character belongs to a word or stands alone. Wide characters stand alone: a line may end on
 *    either side of them. In a run marked Korean (lang or altLang) nothing does, Hanja and symbols
 *    included, unless the paragraph allows breaks inside words (latinLnBrk="1").
 * 2. Inside a word a line ends only after a hyphen or a dash.
 * 3. A mark that may not start a line keeps the character before it, by the language of the mark;
 *    one that may not end a line keeps the one after it, by its own language. Text of no East
 *    Asian language has no such marks.
 * 4. The last mark of a line may hang past the edge when its language lets it.
 */
import type { TextRun } from '@genoffice/pptx-engine'
import { isWideChar } from './metrics'

/** A run's resolved East Asian line-breaking language ('none' = tagged non-East-Asian). */
export type EaLang = Exclude<NonNullable<TextRun['eaLang']>, 'none'>

/** Whether a line may end on either side of the character wherever it stands. */
export function standsAlone(cp: number): boolean {
  // enclosed numbers and letters are wide to PowerPoint, the wide currency signs are not
  if (cp >= 0x2460 && cp <= 0x24ff) return true
  return isWideChar(cp) && !(cp >= 0xffe0 && cp <= 0xffe6)
}

/** Hyphens and dashes a line may end after (U+2011, the non-breaking hyphen, is not one). */
export const BREAK_AFTER_DASH: ReadonlySet<number> = new Set([0x2d, 0x2010, 0x2012, 0x2013, 0x2014])

export interface LineEndMarks {
  /** may hang past the edge at a line end, and never starts a line */
  hang: ReadonlySet<string>
  /** never starts a line */
  noStart: ReadonlySet<string>
  /** never ends a line */
  noEnd: ReadonlySet<string>
}
const marks = (hang: string, pull: string, noEnd: string): LineEndMarks => ({
  hang: new Set(hang),
  noStart: new Set(hang + pull),
  noEnd: new Set(noEnd),
})

/** Korean and Japanese as measured on Windows; the Chinese sets come from PowerPoint for Mac 16.66. */
export const LINE_END_MARKS: Record<EaLang, LineEndMarks> = {
  ja: marks(
    '、。,.，．',
    '々!?:;)]}%！？：；）］｝％〉》」』】〕｡｣､･ｰﾞﾟ・ーぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ゛゜ゝゞヽヾ°’”‰′″℃￠',
    '([{$\\（［｛＄〈《「『【〔｢￡￥‘“',
  ),
  sc: marks(
    '、。,.!?:;)]}，！？：；）］｝〉》」』】〕〗’”',
    '々．〃＂＇｀｜～·ˇ‖…',
    '([{（［｛〈《「『【〔‘“〖',
  ),
  tc: marks(
    '、。,.!?:;)]}，！？：；）〉》」』】〕’”',
    '．′〞｜·…‥–﹐﹒﹔﹕﹖﹗︰︱︳︴︶︸︺︼︾﹀﹂﹄﹚﹜﹞﹏',
    '([{（〈《「『【〔〝‘“︵︷︹︻︽︿﹁﹃﹙﹛﹝',
  ),
  ko: marks(
    '、。,.!?:;)]}，．！？：；）］｝〉》」』】〕’”',
    '>%％°℃￠',
    '([{<$€\\（［｛＄〈《「『【〔￡￥￦‘“',
  ),
}

/** Scripts drawn with the face the run resolved to (a:cs, a symbol font), never a:latin or a:ea. */
const OWN_FACE_RE =
  /[\u0590-\u08ff\u0900-\u109f\u1780-\u17ff\ue000-\uf8ff\ufb1d-\ufdff\ufe70-\ufeff]/

/** Symbols PowerPoint draws with a:ea though most Latin faces hold them. */
const EA_SYMBOL_RE =
  /[\u00a7\u00a8\u00b0\u00b1\u00b4\u00d7\u00f7\u203c\u2122\u2194-\u2199\u2460-\u24ff\u25a0-\u25ff\u2600-\u27bf]/

/** The face a character is drawn with: the run's a:latin, its a:ea, or the one the run resolved to. */
export function faceSlot(ch: string, ea: EaLang | undefined): 'latin' | 'ea' | 'own' {
  const cp = ch.codePointAt(0) ?? 0
  if (cp < 0xa7) return 'latin'
  if (OWN_FACE_RE.test(ch)) return 'own'
  // curly quotes follow the language: East Asian text sets them with its own face
  if (cp >= 0x2018 && cp <= 0x201f) return ea ? 'ea' : 'latin'
  if (EA_SYMBOL_RE.test(ch) || (cp >= 0x1100 && cp <= 0x11ff) || cp >= 0x2e80) return 'ea'
  return 'latin'
}
