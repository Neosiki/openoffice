import type { VoiceApi } from '../shared/ipc'

declare global {
  interface Window {
    voiceApi: VoiceApi
  }
}
