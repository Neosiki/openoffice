// The strokes of a page while a recording is listened to: what was not written yet at this time is
// faint, and a tap on a stroke goes to where it was written. The list and its times are
// heardInk.ts; the canvas is that of the drawing layer.
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { hitTargets, isInkEngineReady } from '@genoffice/ink-engine'
import { viewToPdf } from '../../../../../../../pdf/src/renderer/annotations'
import type { PdfFeaturePage } from '../../edit/types'
import { InkPageCanvas, inkStrokeTargets, type InkStrokeItem } from '../ink/layer'
import { shownInk, type ShownInk, type StrokeTimes } from './heardInk'

/** How far beside a stroke a finger may come down (CSS px). */
const TAP_REACH_PX = 14

const never = () => () => {}
/** Later than any stroke: all of them are there. */
const ALL = () => Infinity

export function ListenedInk({
  page,
  items,
  id,
  times,
  tappable,
  onTap,
}: {
  readonly page: PdfFeaturePage
  readonly items: readonly InkStrokeItem[]
  readonly id: string
  /** Null: all of it is shown as it is (before the first sound, and as the listening ends). */
  readonly times: StrokeTimes | null
  readonly tappable: readonly InkStrokeItem[]
  readonly onTap: (item: InkStrokeItem) => void
}) {
  const atMs = useSyncExternalStore(times?.subscribe ?? never, times?.getMs ?? ALL)
  const shown = useRef<ShownInk | null>(null)
  shown.current = shownInk(shown.current, items, id, atMs)

  const root = useRef<HTMLDivElement>(null)
  const latest = useRef({ page, tappable, onTap })
  latest.current = { page, tappable, onTap }
  useEffect(() => {
    const box = root.current?.closest('.m-pdf-page')
    if (!box) return
    // before the links and the page's own taps, and only on a stroke
    const tap = (event: Event) => {
      const { page: at, tappable: strokes, onTap: go } = latest.current
      if (strokes.length === 0 || !isInkEngineReady()) return
      const { clientX, clientY } = event as MouseEvent
      const { left, top } = root.current!.getBoundingClientRect()
      const [x, y] = viewToPdf(at.geom, (clientX - left) / at.scale, (clientY - top) / at.scale)
      const reach = TAP_REACH_PX / at.scale / (at.geom.userUnit ?? 1)
      const hit = hitTargets(inkStrokeTargets(strokes), [x, y, reach]).at(-1)
      if (hit === undefined) return
      event.preventDefault()
      event.stopPropagation()
      go(strokes[hit]!)
    }
    box.addEventListener('click', tap, true)
    return () => box.removeEventListener('click', tap, true)
  }, [])

  return (
    <div ref={root} className="m-pdf-listened" data-testid={`pdf-listened-${page.pageIndex}`}>
      {items.length > 0 && <InkPageCanvas page={page} items={shown.current.list} />}
    </div>
  )
}
