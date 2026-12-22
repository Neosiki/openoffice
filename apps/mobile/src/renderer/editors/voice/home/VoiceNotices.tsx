import { useEffect, useRef } from 'react'
import { TOAST_MS } from '../../../components/Toast'
import type { HomeAppScreen } from '../../../home/HomeAppLayer'
import type { HomeHost } from '../../../home/homeHost'
import { useMobileLocale } from '../../../i18n'
import { voiceService } from '../host/service'
import { noticeText } from '../record/noticeText'

/** Longer than a toast: the timer that takes the one before away must not take the next one. */
const NEXT_MS = TOAST_MS + 1_000

/**
 * Tells what the recorder has to tell, wherever in the app the person is, once each and one after
 * the other. The recording screen shows by itself what stands, and the question after it why the
 * recording ended: a toast would lie on its [Save]. While the app is not in front the recorder
 * posts notifications; what still holds when the person comes back is told here.
 */
export default function VoiceNotices({
  host,
  screen,
}: {
  readonly host: HomeHost
  readonly screen: HomeAppScreen
}) {
  const { t } = useMobileLocale()
  const { desk } = voiceService(host.client.transport)
  /** The last one has its time until then. */
  const until = useRef(0)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const look = () => {
      clearTimeout(timer)
      if (document.visibilityState === 'hidden') return
      // The settings cover it without closing it.
      const onScreen = desk.hasScreen && screen === 'editor'
      if (onScreen) desk.shownStanding()
      const wait = until.current - performance.now()
      if (wait > 0) {
        timer = setTimeout(look, wait)
        return
      }
      const notice = desk.nextNotice(onScreen)
      if (!notice) return
      host.showToast({
        message: noticeText(notice, desk.view.live?.appendFromMs ?? 0, t),
        tone: notice.type === 'switched' ? 'info' : 'error',
      })
      until.current = performance.now() + NEXT_MS
      timer = setTimeout(look, NEXT_MS)
    }
    look()
    const stop = desk.subscribe(look)
    document.addEventListener('visibilitychange', look)
    return () => {
      clearTimeout(timer)
      stop()
      document.removeEventListener('visibilitychange', look)
    }
  }, [desk, host, screen, t])
  return null
}
