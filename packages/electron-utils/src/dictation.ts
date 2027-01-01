/// Dictation in the AI panel: what a page and the shell say to each other. The
/// page opens the microphone and shows the words; the shell hears them on this
/// computer. No sound is kept, and none leaves the computer.
/// Types and constants only: sandboxed preloads import this.

/** the window property the preloads expose the bridge (dictation-bridge.ts) under */
export const DICTATION_BRIDGE_KEY = 'aiOfficeDictation'

export const DICTATION_CHANNELS = {
  state: 'dictation:state',
  getModel: 'dictation:get-model',
  cancelModel: 'dictation:cancel-model',
  modelProgress: 'dictation:model-progress',
  start: 'dictation:start',
  sound: 'dictation:sound',
  finish: 'dictation:finish',
  drop: 'dictation:drop',
  event: 'dictation:event',
} as const

export interface DictationState {
  /** false: this computer has no engine, or the app does not offer dictation yet */
  available: boolean
  /** the bytes still to be fetched for the language asked about; 0 when its model is there */
  missingBytes: number
  /** the languages it can be spoken in, as codes */
  languages: readonly string[]
}

export type DictationFailure =
  /** the system does not let the app use the microphone */
  | 'denied'
  /** something is recorded, or written down with no room for more beside it */
  | 'busy'
  | 'no-model'
  | 'connection'
  | 'no-space'
  /** the engine, the model or the disk */
  | 'failed'

export type DictationResult = { ok: true } | { ok: false; reason: DictationFailure | 'canceled' }

export type DictationEvent =
  /** what is being said, in place of the last one; `settled` hardly changes any more */
  | { kind: 'saying'; settled: string; loose: string }
  /** what was said up to a pause; it stays */
  | { kind: 'said'; text: string }
  /** the last one of a dictation */
  | { kind: 'ended'; reason?: DictationFailure }

export interface DictationBridge {
  /** `language` is one of the codes, here and below */
  state(language: string): Promise<DictationState>
  /** `onProgress` hears 0 to 1 */
  getModel(language: string, onProgress: (done: number) => void): Promise<DictationResult>
  cancelModel(): void
  /** lets this page open the microphone */
  start(language: string, onEvent: (event: DictationEvent) => void): Promise<DictationResult>
  /** 16 kHz, one channel */
  sound(samples: Int16Array): void
  /** writes down what is left; `ended` comes after it */
  finish(): void
  /** ends it without another word */
  drop(): void
}
