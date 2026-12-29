/**
 * Handwriting to text, on the phone. No stroke and no text leaves it.
 *
 * Android has ML Kit (`MlKitInkRuntime.kt`): it follows the strokes, and fetches a model from
 * Google once for each language. iOS has Vision (`IeumHandwritingPlugin.swift`): it reads a picture
 * of the strokes, and there is nothing to fetch.
 *
 * ML Kit tells Google how it is used, never what was written. The person has to be told before the
 * first download or recognition; asking for the state does not start it.
 */
import { type Lang, LANGS } from '@genoffice/i18n'
import type { MobileClient } from '../transport'
import { cleanInk, type InkStroke, textBefore } from './ink'
import { ML_KIT_TAGS, visionTag } from './languages'

export type { InkStroke } from './ink'

export interface HandwritingLanguage {
  /** The app's code of the language. */
  readonly lang: Lang
  /** The engine's name for it, which the calls below take. */
  readonly tag: string
  /** It can be read now. With Vision that is so for all that are listed. */
  readonly downloaded: boolean
  readonly downloading: boolean
}

export interface HandwritingState {
  readonly available: boolean
  readonly engine: 'mlkit' | 'vision' | null
  readonly usesMlKit: boolean
  /** Those that the engine reads, out of the app's languages. Korean first. */
  readonly languages: readonly HandwritingLanguage[]
}

export interface HandwritingCandidate {
  readonly text: string
  /** Vision: 0 to 1, higher is better. ML Kit gives none for writing. */
  readonly score?: number
}

export interface HandwritingLine {
  readonly tag: string
  /** One line of writing, its strokes in the order in which they were written. */
  readonly strokes: readonly InkStroke[]
  /** The room for the line, in the unit of the strokes. It tells an `o` from an `O`. */
  readonly area?: { readonly width: number; readonly height: number }
  /** The text that comes right before it. */
  readonly before?: string
}

const REFUSALS = [
  /** There is no network, or it was lost on the way. */
  'offline',
  /** Only Wi-Fi was allowed, and there is none. */
  'no-wifi',
  /** The phone has too little room for the model. */
  'space',
  /** The model of this language is not on the phone. */
  'no-model',
  /** The engine does not read this language, or the phone has none. */
  'not-available',
  'failed',
] as const

export type HandwritingRefusalWord = (typeof REFUSALS)[number]

export class HandwritingRefusal extends Error {
  constructor(readonly word: HandwritingRefusalWord) {
    super(`handwriting: ${word}`)
    this.name = 'HandwritingRefusal'
  }
}

/** The window event of `onChange`. It carries nothing. */
export const HANDWRITING_EVENT = 'ieum:handwriting'

interface NativeState {
  readonly engine: 'mlkit' | 'vision' | null
  /** The tags that can be read now. */
  readonly ready: readonly string[]
  readonly downloading: readonly string[]
}

const KOREAN_FIRST = [...LANGS].sort((a, b) => Number(b === 'ko') - Number(a === 'ko'))

export type HandwritingBridge = ReturnType<typeof handwritingBridge>

export function handwritingBridge({ transport }: Pick<MobileClient, 'transport'>) {
  const ask = async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
    try {
      return await transport.invoke<T>(command, args)
    } catch (error) {
      throw new HandwritingRefusal(REFUSALS.find((word) => word === error) ?? 'failed')
    }
  }
  return {
    /** Does not start ML Kit. */
    state: async (): Promise<HandwritingState> => {
      const { engine, ready, downloading } = await ask<NativeState>('mobile_handwriting_state')
      const languages = KOREAN_FIRST.flatMap((lang): HandwritingLanguage[] => {
        const tag = engine === 'mlkit' ? ML_KIT_TAGS[lang] : visionTag(lang, ready)
        if (!engine || !tag) return []
        return [
          { lang, tag, downloaded: ready.includes(tag), downloading: downloading.includes(tag) },
        ]
      })
      return {
        available: languages.length > 0,
        engine,
        usesMlKit: engine === 'mlkit',
        languages,
      }
    },

    /**
     * Fetches the model of a language, 10 to 17 MB. It is there when this resolves, at once if it
     * was before. ML Kit does not tell how far it is. A download goes on when the screen is left:
     * asking again for the same language waits for the same one.
     */
    download: (tag: string, { wifiOnly = false }: { readonly wifiOnly?: boolean } = {}) =>
      ask<null>('mobile_handwriting_download', { tag, wifiOnly }),

    /** Deletes the model. With Vision there is nothing to delete. */
    remove: (tag: string) => ask<null>('mobile_handwriting_remove', { tag }),

    /**
     * What one line of writing says, the likeliest first, and nothing when it cannot be read. The
     * caller splits the lines: an engine takes all it gets for one.
     *
     * Times: pass those of the pen events, for all strokes from the same clock. Leave `t` out for
     * strokes that were saved without them; do not make any up. If one point lacks its time, or the
     * times stand still or jump back (as when each stroke counts from 0), the whole line is read
     * without. ML Kit reads it then too, but may be wrong more often. Vision does not use them.
     *
     * Order: strokes that were added later, in the middle of a line, are better read on their own.
     * If the order is not known, pass them from left to right, or as the language is written.
     */
    recognize: async ({
      tag,
      strokes,
      area,
      before = '',
    }: HandwritingLine): Promise<{ readonly candidates: readonly HandwritingCandidate[] }> => {
      const ink = cleanInk(strokes)
      if (ink.length === 0) return { candidates: [] }
      return ask('mobile_handwriting_recognize', {
        tag,
        strokes: ink,
        area: area ?? null,
        before: textBefore(before),
      })
    },

    /** A download has ended, or a model was deleted: `state` has changed. */
    onChange: (hear: () => void): (() => void) => {
      const listener = () => hear()
      window.addEventListener(HANDWRITING_EVENT, listener)
      return () => window.removeEventListener(HANDWRITING_EVENT, listener)
    },
  }
}
