import { lazy, Suspense } from 'react'
import type { HomeHost } from '../../../home/homeHost'
import { hasVoiceNotes } from '../released'

const VoiceOnHome = lazy(() => import('./VoiceOnHome'))

/** The home's part of voice notes, which loads behind the home. Nothing without them. */
export function HomeVoiceNotes(props: {
  readonly host: HomeHost
  readonly onLive: (live: boolean) => void
}) {
  if (!hasVoiceNotes) return null
  return (
    <Suspense fallback={null}>
      <VoiceOnHome {...props} />
    </Suspense>
  )
}
