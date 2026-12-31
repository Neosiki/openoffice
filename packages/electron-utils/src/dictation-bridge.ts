/// The preload side of dictation (dictation.ts): what an editor exposes as
/// `window.aiOfficeDictation`. Runs in sandboxed preloads: imports only
/// electron and Node-free modules.
import { ipcRenderer } from 'electron'
import {
  DICTATION_BRIDGE_KEY,
  DICTATION_CHANNELS,
  type DictationBridge,
  type DictationEvent,
  type DictationResult,
  type DictationState,
} from './dictation'

export { DICTATION_BRIDGE_KEY }

const FAILED: DictationResult = { ok: false, reason: 'failed' }

export function dictationBridge(): DictationBridge {
  let stopHearing = (): void => {}
  return {
    // no shell answering (an editor on its own): there is no dictation
    state: (language) =>
      ipcRenderer
        .invoke(DICTATION_CHANNELS.state, String(language))
        .catch((): DictationState => ({ available: false, missingBytes: 0, languages: [] })),
    async getModel(language, onProgress) {
      const hear = (_event: unknown, done: unknown) => onProgress(Number(done))
      ipcRenderer.on(DICTATION_CHANNELS.modelProgress, hear)
      try {
        return await ipcRenderer
          .invoke(DICTATION_CHANNELS.getModel, String(language))
          .catch(() => FAILED)
      } finally {
        ipcRenderer.removeListener(DICTATION_CHANNELS.modelProgress, hear)
      }
    },
    cancelModel: () => ipcRenderer.send(DICTATION_CHANNELS.cancelModel),
    async start(language, onEvent) {
      stopHearing()
      const hear = (_event: unknown, told: DictationEvent) => {
        if (told.kind === 'ended') stopHearing()
        onEvent(told)
      }
      ipcRenderer.on(DICTATION_CHANNELS.event, hear)
      stopHearing = () => {
        ipcRenderer.removeListener(DICTATION_CHANNELS.event, hear)
        stopHearing = () => {}
      }
      const result: DictationResult = await ipcRenderer
        .invoke(DICTATION_CHANNELS.start, String(language))
        .catch(() => FAILED)
      if (!result.ok) stopHearing()
      return result
    },
    sound: (samples) => ipcRenderer.send(DICTATION_CHANNELS.sound, samples),
    finish: () => ipcRenderer.send(DICTATION_CHANNELS.finish),
    drop: () => {
      stopHearing()
      ipcRenderer.send(DICTATION_CHANNELS.drop)
    },
  }
}
