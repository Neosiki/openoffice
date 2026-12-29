import { lazy, Suspense, useEffect, useState, type ReactElement } from 'react'
import type { SaveNoticeApi, SaveNoticeLine } from '../../../shared/save-notice-api'
import './save-notice.css'

declare global {
  interface Window {
    aiOfficeSaveNotice?: SaveNoticeApi
  }
}

// home starts without the strings of the project's tab
const SaveNoticeBar = lazy(() =>
  import('./SaveNoticeBar').then((module) => ({ default: module.SaveNoticeBar })),
)

/** The lines above documents in which the person changed a shared value by hand */
export function SaveNoticeLines(): ReactElement {
  const [lines, setLines] = useState<SaveNoticeLine[]>([])
  const [said, setSaid] = useState('')
  useEffect(() => {
    let isAlive = true
    let isTold = false
    const off = window.aiOfficeSaveNotice?.onChanged((next) => {
      isTold = true
      setLines(next)
    })
    void window.aiOfficeSaveNotice?.get().then(
      (next) => {
        if (isAlive && !isTold) setLines(next)
      },
      () => undefined,
    )
    return () => {
      isAlive = false
      off?.()
    }
  }, [])
  return (
    <>
      {/* a screen reader hears only what changes in a region that was there before */}
      <div className="save-notice-said" role="status">
        {said}
      </div>
      {lines.length > 0 && (
        <Suspense fallback={null}>
          <SaveNoticeBar lines={lines} onSay={setSaid} />
        </Suspense>
      )}
    </>
  )
}
