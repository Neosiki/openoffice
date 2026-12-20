/** The last seconds of a recording as bars. It shows that sound comes in, and is not measured by. */
import { useRef } from 'react'
import { useMobileLocale } from '../../../i18n'

const BARS = 60

/** `at` is the length of the recording, which tells one moment from the next. */
export function Wave({ at, level }: { readonly at: number; readonly level: number }) {
  const { t } = useMobileLocale()
  const bars = useRef<number[]>(new Array<number>(BARS).fill(0))
  const last = useRef(at)
  if (at !== last.current) {
    const still =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    // Without motion a new bar comes once a second.
    if (!still || Math.floor(at / 1_000) !== Math.floor(last.current / 1_000)) {
      bars.current = [...bars.current.slice(1), level]
    }
    last.current = at
  }
  return (
    <div className="voice-wave" role="img" aria-label={t('voiceWave')}>
      {bars.current.map((height, i) => (
        <i key={i} style={{ height: `${Math.max(4, Math.min(100, Math.sqrt(height) * 100))}%` }} />
      ))}
    </div>
  )
}
