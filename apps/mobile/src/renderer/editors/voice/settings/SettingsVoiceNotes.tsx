import { lazy, Suspense } from 'react'
import type { HomeHost } from '../../../home/homeHost'
import { hasVoiceNotes } from '../released'

const VoiceSettings = lazy(() => import('./VoiceSettings'))

/** The settings' part of voice notes. Nothing without them. */
export function SettingsVoiceNotes({ host }: { readonly host: HomeHost }) {
  if (!hasVoiceNotes) return null
  return (
    <Suspense fallback={null}>
      <VoiceSettings host={host} />
    </Suspense>
  )
}
