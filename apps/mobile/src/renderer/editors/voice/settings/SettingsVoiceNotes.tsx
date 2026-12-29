import { lazy, Suspense } from 'react'
import type { HomeHost } from '../../../home/homeHost'
import { hasVoiceNotes } from '../released'

// Only then: a build without them does not carry them.
const VoiceSettings = hasVoiceNotes ? lazy(() => import('./VoiceSettings')) : null

export interface VoiceSettingsProps {
  readonly host: HomeHost
  /** Told what the models take, each time it is known. */
  readonly onBytes?: (bytes: number) => void
}

/** The settings' part of voice notes. Nothing without them. */
export function SettingsVoiceNotes(props: VoiceSettingsProps) {
  if (!VoiceSettings) return null
  return (
    <Suspense fallback={null}>
      <VoiceSettings {...props} />
    </Suspense>
  )
}
