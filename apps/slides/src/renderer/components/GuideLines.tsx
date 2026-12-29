/**
 * The drawing guides over a slide, a slide master or a layout. Its own guides are dragged, dropped
 * off the page or double-clicked to go, and right-clicked for their menu; those it shows from the
 * layer above are only drawn.
 */
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import type { ViewGuide } from '../../shared/ipc'
import { guideLineColor, type GuideKind } from '../guide-colors'
import { isDuplicateDragModifier } from '../platform-modifiers'

export interface GuideEdit {
  preview: (guides: ViewGuide[]) => void
  commit: (guides: ViewGuide[]) => void
  menu: (index: number, x: number, y: number) => void
  /** where the guide is while it is dragged; null when it is let go */
  readout?: (at: { x: number; y: number; axis: 'v' | 'h'; pos: number } | null) => void
  tip: string
}

/** How far off the page a guide is dropped to go */
const OFF_PAGE_PX = 24

export function GuideLines({
  guides,
  kind,
  edit,
}: {
  guides: readonly ViewGuide[]
  kind: GuideKind
  edit?: GuideEdit
}) {
  const drag = (e: ReactPointerEvent<HTMLDivElement>, index: number) => {
    if (!edit || e.button !== 0) return
    e.preventDefault()
    const line = e.currentTarget
    const page = line.parentElement!.getBoundingClientRect()
    const guide = guides[index]!
    // with the key that copies an object the guide stays and a copy of it is dragged
    const copying = isDuplicateDragModifier(e)
    const at = copying ? guides.length : index
    let moved: ViewGuide[] | null = null
    const move = (ev: PointerEvent) => {
      const across =
        guide.axis === 'v'
          ? (ev.clientX - page.left) / page.width
          : (ev.clientY - page.top) / page.height
      const pos = Math.min(1, Math.max(0, across))
      moved = [...guides]
      moved[at] = { ...guide, pos }
      if (copying) delete moved[at]!.userDrawn
      edit.preview(moved)
      edit.readout?.({ x: ev.clientX, y: ev.clientY, axis: guide.axis, pos })
    }
    const settle = (ev: PointerEvent) => {
      line.removeEventListener('pointermove', move)
      line.removeEventListener('pointerup', settle)
      line.removeEventListener('pointercancel', settle)
      edit.readout?.(null)
      if (!moved) return
      const off =
        ev.clientX < page.left - OFF_PAGE_PX ||
        ev.clientX > page.right + OFF_PAGE_PX ||
        ev.clientY < page.top - OFF_PAGE_PX ||
        ev.clientY > page.bottom + OFF_PAGE_PX
      if (ev.type === 'pointercancel') edit.preview([...guides])
      else edit.commit(off ? moved.filter((_, i) => i !== at) : moved)
    }
    line.setPointerCapture(e.pointerId)
    line.addEventListener('pointermove', move)
    line.addEventListener('pointerup', settle)
    line.addEventListener('pointercancel', settle)
  }
  return (
    <>
      {guides.map((g, i) => (
        <div
          key={`${g.axis}${i}`}
          className={`guide-line guide-${g.axis}${edit ? ' guide-draggable' : ''}`}
          data-guide={kind}
          style={
            {
              '--slides-guide-color': guideLineColor(g, kind),
              [g.axis === 'v' ? 'left' : 'top']: `${g.pos * 100}%`,
            } as CSSProperties
          }
          {...(edit && {
            'data-tip': edit.tip,
            onPointerDown: (e) => drag(e, i),
            onDoubleClick: () => edit.commit(guides.filter((_, k) => k !== i)),
            onContextMenu: (e) => {
              e.preventDefault()
              e.stopPropagation()
              edit.menu(i, e.clientX, e.clientY)
            },
          })}
        />
      ))}
    </>
  )
}
