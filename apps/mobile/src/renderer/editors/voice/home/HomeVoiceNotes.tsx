import { lazy, Suspense } from 'react'
import type { HomeHost } from '../../../home/homeHost'
import { hasVoiceNotes } from '../released'

// Only then: a build without them does not carry them.
const VoiceOnHome = hasVoiceNotes ? lazy(() => import('./VoiceOnHome')) : null

/** The home's part of voice notes, which loads behind the home. Nothing without them. */
export function HomeVoiceNotes(props: {
  readonly host: HomeHost
  readonly onLive: (live: boolean) => void
}) {
  if (!VoiceOnHome) return null
  return (
    <Suspense fallback={null}>
      <VoiceOnHome {...props} />
    </Suspense>
  )
}
