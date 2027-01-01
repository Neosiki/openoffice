/**
 * What a screen needs of dictation. The shapes mirror
 * @genoffice/electron-utils/dictation (this package does not depend on the
 * preload-side package); the bridge exposed as `window.aiOfficeDictation` fits.
 */
export interface DictationState {
  available: boolean
  missingBytes: number
  languages: readonly string[]
}
export type DictationFailure = 'denied' | 'busy' | 'no-model' | 'connection' | 'no-space' | 'failed'
export type DictationResult = { ok: true } | { ok: false; reason: DictationFailure | 'canceled' }
export type DictationEvent =
  | { kind: 'saying'; settled: string; loose: string }
  | { kind: 'said'; text: string }
  | { kind: 'ended'; reason?: DictationFailure }

export interface DictationBridge {
  state(language: string): Promise<DictationState>
  getModel(language: string, onProgress: (done: number) => void): Promise<DictationResult>
  cancelModel(): void
  start(language: string, onEvent: (event: DictationEvent) => void): Promise<DictationResult>
  sound(samples: Int16Array): void
  finish(): void
  drop(): void
}

/** The window's own, or none: an editor that runs without the shell. */
export const windowDictation = (): DictationBridge | undefined =>
  typeof window === 'undefined'
    ? undefined
    : (window as { aiOfficeDictation?: DictationBridge }).aiOfficeDictation
