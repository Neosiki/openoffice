/**
 * The View tab's grid, guides and zoom: what is on screen, what a drag snaps to, and the dialogs.
 * App hands `ribbon` to the ribbon and the menus, draws `dialogs` and `readout`, and lays `overlay`
 * over the slide.
 */
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { RenderSlide } from '@genoffice/pptx-render'
import type { InheritedGuides } from '../shared/ipc'
import { GridOptionsDialog } from './components/GridOptionsDialog'
import { GuideLines } from './components/GuideLines'
import { ViewZoomDialog } from './components/ViewZoomDialog'
import { memberCorners } from './group-members'
import { t } from './i18n/locale'
import { formatRulerValue, type RulerUnit } from './ruler-ticks'
import { GUIDE_STEP_EMU, gridDrawing } from './snap-grid'
import { useGridGuides, type GridOptions } from './use-grid-guides'

/** What a drag or a resize on the slide snaps to, in slide px */
export interface SnapOptions {
  /** the other objects and the slide's edges and center */
  smart: boolean
  /** the grid spacing; null when objects do not snap to it */
  gridStep: number | null
  /** the guides on show */
  guides: { v: number[]; h: number[] }
}

export interface ViewRibbon extends Pick<
  GridOptions,
  'showGrid' | 'showGuides' | 'smartGuides' | 'snapToGrid'
> {
  set: (patch: Partial<GridOptions>) => void
  addGuide: (axis: 'v' | 'h') => void
  removeGuide: (index: number) => void
  colorGuide: (index: number, color: string) => void
  openGridOptions: () => void
  openZoom: () => void
}

type Point = { x: number; y: number }
/** A guide pulled off the ruler of that direction */
export interface GuidePull {
  move: (at: Point) => void
  drop: (at: Point) => void
}

const objectAt = (slide: RenderSlide, x: number, y: number) =>
  slide.nodes.find((node) => {
    if (node.decoration || node.background) return false
    const corners = memberCorners({ node, groups: [] })
    const [xs, ys] = [corners.map((c) => c[0]), corners.map((c) => c[1])]
    return (
      x >= Math.min(...xs) && x <= Math.max(...xs) && y >= Math.min(...ys) && y <= Math.max(...ys)
    )
  })

const NONE: InheritedGuides = { layout: [], master: [] }

/** Whether the pointer is on the frame of a picked object, out to the edge of its handles */
export const onPickedFrame = (
  slide: RenderSlide,
  picked: readonly string[],
  x: number,
  y: number,
  reach: number,
): boolean =>
  slide.nodes.some(
    ({ sourceId, box }) =>
      picked.includes(sourceId) &&
      x >= box.x - reach &&
      x <= box.x + box.w + reach &&
      y >= box.y - reach &&
      y <= box.y + box.h + reach,
  )
/** Half a handle, in pixels of the screen */
const HANDLE_REACH = 8

export function useViewTools({
  slide,
  current,
  selectedIds,
  path,
  deck,
  masterOpen,
  zoom,
  fitted,
  unit,
  pageRef,
  onZoom,
  onGuideMenu,
  onChanged,
}: {
  slide: RenderSlide | undefined
  current: number
  selectedIds: readonly string[]
  path: string | null
  /** changes whenever another deck is open */
  deck: unknown
  masterOpen: boolean
  zoom: number
  fitted: () => boolean
  unit: RulerUnit
  /** the slide on screen */
  pageRef: { readonly current: HTMLElement | null }
  onZoom: (choice: number | 'fit') => void
  onGuideMenu: (guide: number, x: number, y: number) => void
  onChanged: () => void
}): {
  ribbon: ViewRibbon
  snap: SnapOptions
  pull: Record<'v' | 'h', GuidePull>
  overlay: ReactNode
  readout: ReactNode
  dialogs: ReactNode
} {
  const grid = useGridGuides(onChanged)
  const { showGrid, showGuides, smartGuides, snapToGrid, guides, reload, set } = grid
  const [dialog, setDialog] = useState<'grid' | 'zoom' | null>(null)
  const [pulled, setPulled] = useState<{ axis: 'v' | 'h'; pos: number } | null>(null)
  const [bubble, setBubble] = useState<(Point & { text: string }) | null>(null)
  const [inherited, setInherited] = useState(NONE)

  // eslint-disable-next-line react-hooks/exhaustive-deps -- a deck saved under another name keeps its guides
  useEffect(() => reload(path), [deck, reload])

  // read again when the slide changes, as it may have another layout, and when its master closes
  useEffect(() => {
    if (!slide || !showGuides || masterOpen) return
    let live = true
    void window.slidesApi.inheritedGuides(current).then((found) => live && setInherited(found))
    return () => {
      live = false
    }
  }, [slide, current, showGuides, masterOpen])

  // An object is in front of the guides, and so are the handles of a picked one: where they are,
  // the pointer goes through to them
  useEffect(() => {
    const page = pageRef.current
    if (!page || !slide || !showGuides) return
    const onMove = (e: PointerEvent) => {
      if (e.buttons) return
      const at = page.getBoundingClientRect()
      const x = ((e.clientX - at.left) / at.width) * slide.widthPx
      const y = ((e.clientY - at.top) / at.height) * slide.heightPx
      const reach = (HANDLE_REACH / at.width) * slide.widthPx
      page.classList.toggle(
        'over-object',
        !!objectAt(slide, x, y) || onPickedFrame(slide, selectedIds, x, y, reach),
      )
    }
    page.addEventListener('pointermove', onMove, true)
    return () => page.removeEventListener('pointermove', onMove, true)
  }, [pageRef, slide, showGuides, selectedIds])

  const w = slide?.widthPx ?? 0
  const h = slide?.heightPx ?? 0
  const show = (at: Point, axis: 'v' | 'h', pos: number) =>
    setBubble({ ...at, text: formatRulerValue(pos, axis === 'v' ? w : h, unit) })
  const across = (axis: 'v' | 'h', at: Point) => {
    const page = pageRef.current?.getBoundingClientRect()
    if (!page) return 0
    return axis === 'v' ? (at.x - page.left) / page.width : (at.y - page.top) / page.height
  }
  const pullOf = (axis: 'v' | 'h'): GuidePull => ({
    move: (at) => {
      const pos = Math.min(1, Math.max(0, across(axis, at)))
      setPulled({ axis, pos })
      show(at, axis, pos)
    },
    drop: (at) => {
      setPulled(null)
      setBubble(null)
      const pos = across(axis, at)
      // let go over the ruler again, there is no guide
      if (pos >= -0.02 && pos <= 1.02) grid.addGuide(axis, { pos: Math.min(1, Math.max(0, pos)) })
    },
  })

  const step = grid.gridSpacing * w
  const drawing = showGrid ? gridDrawing(step, zoom) : null
  const all = [...guides, ...inherited.layout, ...inherited.master]
  const inch = grid.gridSpacingEmu / grid.gridSpacing
  const openGridOptions = useCallback(() => setDialog('grid'), [])
  const openZoom = useCallback(() => setDialog('zoom'), [])

  return {
    ribbon: {
      showGrid,
      showGuides,
      smartGuides,
      snapToGrid,
      set,
      addGuide: (axis) =>
        grid.addGuide(axis, { step: GUIDE_STEP_EMU / (axis === 'v' ? inch : (inch * h) / w) }),
      removeGuide: (index) => grid.commitGuides(guides.filter((_, i) => i !== index)),
      colorGuide: (index, color) =>
        grid.commitGuides(guides.map((g, i) => (i === index ? { ...g, color } : g))),
      openGridOptions,
      openZoom,
    },
    snap: {
      smart: smartGuides,
      gridStep: snapToGrid ? step : null,
      guides: showGuides
        ? {
            v: all.filter((g) => g.axis === 'v').map((g) => g.pos * w),
            h: all.filter((g) => g.axis === 'h').map((g) => g.pos * h),
          }
        : { v: [], h: [] },
    },
    pull: { v: pullOf('v'), h: pullOf('h') },
    overlay: (
      <>
        {drawing && (
          <div
            className="grid-overlay"
            style={
              {
                '--grid-line': `${drawing.line}px`,
                '--grid-dot': `${drawing.dot}px`,
                '--grid-ink': `${1 / zoom}px`,
                '--grid-x': `${(w / 2) % drawing.line}px`,
                '--grid-y': `${(h / 2) % drawing.line}px`,
              } as CSSProperties
            }
          />
        )}
        {showGuides && (
          <>
            <GuideLines guides={inherited.master} kind="master" />
            <GuideLines guides={inherited.layout} kind="layout" />
            <GuideLines
              guides={guides}
              kind="slide"
              edit={{
                tip: t('appGuideDragTip'),
                preview: grid.previewGuides,
                commit: grid.commitGuides,
                menu: onGuideMenu,
                readout: (at) => (at ? show(at, at.axis, at.pos) : setBubble(null)),
              }}
            />
          </>
        )}
        {pulled && <GuideLines guides={[pulled]} kind="slide" />}
      </>
    ),
    readout: bubble && (
      <div className="ruler-bubble" style={{ left: bubble.x + 14, top: bubble.y + 16 }}>
        {bubble.text}
      </div>
    ),
    dialogs: (
      <>
        {dialog === 'grid' && (
          <GridOptionsDialog
            options={{
              showGrid,
              showGuides,
              smartGuides,
              snapToGrid,
              gridSpacingEmu: grid.gridSpacingEmu,
            }}
            onApply={(options) => {
              setDialog(null)
              set(options)
            }}
            onClose={() => setDialog(null)}
          />
        )}
        {dialog === 'zoom' && (
          <ViewZoomDialog
            zoom={zoom}
            fitted={fitted()}
            onApply={(choice) => {
              setDialog(null)
              onZoom(choice)
            }}
            onClose={() => setDialog(null)}
          />
        )}
      </>
    ),
  }
}
