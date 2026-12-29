/**
 * The master views (View > Slide Master, Handout Master, Notes Master of PowerPoint). They cover the
 * window: for the slide master the [master, ...layouts] thumbnails on the left, and the part being
 * edited on the right. Every edit goes through slides:master-* IPC; App mounts the view and takes all
 * slides again when it closes.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RenderFill, RenderNode, RenderSlide, ShapeRenderNode } from '@genoffice/pptx-render'
import { shortcutLetterOf, type ThemeColorPick, type ThemePaletteCell } from '@genoffice/ui'
import { SlideCanvas } from './SlideCanvas'
import { SlideThumb } from './SlideThumb'
import { TextEditOverlay } from './TextEditOverlay'
import { ContextMenu, type CtxItem } from './components/ContextMenu'
import { GuideLines } from './components/GuideLines'
import { MasterColorPop } from './components/MasterColorPop'
import { ShapeGalleryContent } from './components/ShapeGalleryPopover'
import { IconRedo, IconShapes, IconTextBox, IconUndo } from './components/icons'
import { gridAndGuides, guideItems } from './context-menu-items'
import { drawnObject, type DrawRect } from './draw-shape'
import type { EditCaret } from './action-context'
import type {
  EditParagraph,
  HandoutSetup,
  MasterEditTransformOp,
  MasterEnterResult,
  MasterViewKind,
  PageMasterPlaceholder,
  ViewGuide,
} from '../shared/ipc'
import { HANDOUT_PICKS, handoutSlideBoxes, type HandoutPick } from '../shared/handout-page'
import { FIT_WIDTH } from './app-constants'
import { t, type StringKey } from './i18n/locale'
import { setImageSource } from './image-loader'
import { nudgeOf, nudgedItems } from './nudge'
import { GUIDE_STEP_EMU, newGuidePosition } from './snap-grid'
import { useNewObjectLook } from './use-new-object-look'
import type { SnapOptions, ViewRibbon } from './use-view-tools'

interface Props {
  opened: MasterEnterResult
  /** width / height of the deck's slides, which the handout master outlines */
  slideRatio: number
  /** Slides Per Page of the handout master: kept for the session and not in the file, as in PowerPoint */
  slidesPerPage: HandoutPick
  onSlidesPerPage: (pick: HandoutPick) => void
  view: ViewRibbon
  snap: SnapOptions
  onSwitch: (kind: MasterViewKind) => void
  onClose: () => void
}

const KINDS: ReadonlyArray<readonly [MasterViewKind, StringKey]> = [
  ['slide', 'appMasterTitle'],
  ['handout', 'appMasterTitleHandout'],
  ['notes', 'appMasterTitleNotes'],
]

/** The placeholders of each page master, in the order of PowerPoint's check boxes */
const PLACEHOLDERS: Record<
  Exclude<MasterViewKind, 'slide'>,
  ReadonlyArray<readonly [PageMasterPlaceholder, StringKey]>
> = {
  notes: [
    ['hdr', 'appMasterPhHeader'],
    ['sldImg', 'appMasterPhSlideImage'],
    ['ftr', 'appMasterPhFooter'],
    ['dt', 'appMasterPhDate'],
    ['body', 'appMasterPhBody'],
    ['sldNum', 'appMasterPhPageNumber'],
  ],
  handout: [
    ['hdr', 'appMasterPhHeader'],
    ['ftr', 'appMasterPhFooter'],
    ['dt', 'appMasterPhDate'],
    ['sldNum', 'appMasterPhPageNumber'],
  ],
}

const placeholderOf = (n: RenderNode): string | undefined =>
  'placeholder' in n ? n.placeholder : undefined
const hasText = (n: RenderNode): boolean =>
  'text' in n && !!n.text?.lines.some((l) => l.runs.some((run) => run.text.trim()))

const EMU_PER_PX = 9525
/** Room around the part, as `.master-stage` has it */
const STAGE_PAD = 28

export function MasterView({
  opened,
  slideRatio,
  slidesPerPage,
  onSlidesPerPage,
  view,
  snap,
  onSwitch,
  onClose,
}: Props) {
  const { view: kind } = opened
  const onSlides = kind === 'slide'
  const [items, setItems] = useState(opened.items)
  const [sel, setSel] = useState(opened.open)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [editing, setEditing] = useState<{
    sourceId: string
    caret?: EditCaret
  } | null>(null)
  const [ctxMenu, setCtxMenu] = useState<{
    x: number
    y: number
    targetId: string | null
    guide?: number
  } | null>(null)
  const [images, setImages] = useState<Map<string, HTMLImageElement>>(new Map())
  const [drawKind, setDrawKind] = useState<string | null>(null)
  const drawLook = useNewObjectLook(drawKind, null)
  const [shapesOpen, setShapesOpen] = useState(false)
  const [colorPick, setColorPick] = useState<{
    kind: 'fill' | 'stroke'
    sourceId: string
    x: number
    y: number
  } | null>(null)
  const [palette, setPalette] = useState<ThemePaletteCell[][] | null>(null)
  const drawKindRef = useRef<string | null>(null)
  const toolsRef = useRef<HTMLDivElement>(null)

  const slide = items[sel]?.slide
  const openPart = items[sel]?.partPath
  useEffect(() => {
    let live = true
    void window.slidesApi.getThemePalette(null).then((grid) => live && setPalette(grid))
    return () => {
      live = false
    }
  }, [openPart, colorPick])
  /** the part is drawn at this width, and scaled to the window */
  const fitWidthPx = slide?.widthPx ?? FIT_WIDTH
  const stageRef = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ w: Infinity, h: Infinity })
  useLayoutEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const measure = () =>
      setRoom({ w: stage.clientWidth - 2 * STAGE_PAD, h: stage.clientHeight - 2 * STAGE_PAD })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [])
  const zoom = slide
    ? Math.max(0.1, Math.min(1.5, room.w / slide.widthPx, room.h / slide.heightPx))
    : 1
  const partPath = items[sel]?.partPath

  // Which way the page of notes and handouts is turned
  const [orientation, setOrientation] = useState<HandoutSetup['orientation']>('portrait')
  useEffect(() => {
    if (!onSlides)
      void window.slidesApi.handoutSetup().then((now) => now && setOrientation(now.orientation))
  }, [onSlides, slide])

  // The guides of the part on show and, under a layout, those of its master
  const [guides, setGuides] = useState<{ own: ViewGuide[]; master: ViewGuide[] }>({
    own: [],
    master: [],
  })
  const readGuides = useCallback(() => void window.slidesApi.masterGuides().then(setGuides), [])
  useEffect(readGuides, [readGuides, partPath])
  const commitGuides = useCallback((own: ViewGuide[]) => {
    setGuides((was) => ({ ...was, own }))
    void window.slidesApi.masterSetGuides(own)
  }, [])
  const guideView = useMemo<ViewRibbon>(() => {
    const size = slide ? { v: slide.widthPx, h: slide.heightPx } : { v: 1, h: 1 }
    const step = (axis: 'v' | 'h') =>
      GUIDE_STEP_EMU / ((size[axis] / (slide?.scale ?? 1)) * EMU_PER_PX)
    return {
      ...view,
      addGuide: (axis) => {
        view.set({ showGuides: true })
        const pos = newGuidePosition(guides.own, axis, step(axis))
        commitGuides([...guides.own, { axis, pos }])
      },
      removeGuide: (index) => commitGuides(guides.own.filter((_, i) => i !== index)),
      colorGuide: (index, color) =>
        commitGuides(guides.own.map((g, i) => (i === index ? { ...g, color } : g))),
    }
  }, [view, guides.own, slide, commitGuides])
  const showGuides = onSlides && view.showGuides

  const applyCurrent = useCallback(
    (updated: RenderSlide | null) => {
      if (updated)
        setItems((prev) => prev.map((it, i) => (i === sel ? { ...it, slide: updated } : it)))
    },
    [sel],
  )

  // Lazy image loading (picture elements + picture fills + background images; including the decoration layer)
  useEffect(() => {
    const urls = new Set<string>()
    const addFill = (fill: RenderFill | undefined) => {
      if (fill && fill.kind === 'image' && fill.dataUrl) urls.add(fill.dataUrl)
    }
    const walk = (nodes: readonly RenderNode[]) => {
      for (const n of nodes) {
        if (n.type === 'picture' && n.dataUrl) urls.add(n.dataUrl)
        if ((n.type === 'shape' || n.type === 'text') && n.fill) addFill(n.fill)
        if (n.type === 'group' && Array.isArray(n.children)) walk(n.children)
      }
    }
    for (const it of items) {
      addFill(it.slide.background)
      walk(it.slide.nodes)
    }
    urls.forEach((u) => {
      if (images.has(u)) return
      const img = new Image()
      img.onload = () => setImages((prev) => new Map(prev).set(u, img))
      setImageSource(img, u)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items])

  const selectPart = useCallback(
    async (i: number) => {
      if (i === sel) return
      const it = items[i]
      if (!it) return
      setEditing(null)
      setSelectedIds([])
      const rs = await window.slidesApi.masterOpen(it.partPath)
      if (rs) {
        setItems((prev) => prev.map((x, k) => (k === i ? { ...x, slide: rs } : x)))
        setSel(i)
      }
    },
    [sel, items],
  )

  const step = useCallback(
    async (by: -1 | 1) => {
      const now = await window.slidesApi.masterStep(by)
      if (!now) return
      setItems(now.items)
      setSel(now.open)
      setSelectedIds([])
      setEditing(null)
      readGuides()
    },
    [readGuides],
  )

  const onTransform = useCallback(
    async (
      sourceId: string,
      box: { x: number; y: number; w: number; h: number; rotationDeg: number },
      preview?: boolean,
    ) => {
      applyCurrent(
        await window.slidesApi.masterEditTransform({
          sourceId,
          xPx: box.x,
          yPx: box.y,
          wPx: box.w,
          hPx: box.h,
          rotationDeg: box.rotationDeg,
          fitWidthPx,
          ...(preview ? { preview: true } : {}),
        }),
      )
    },
    [applyCurrent, fitWidthPx],
  )

  const commitEdit = useCallback(
    async (paragraphs: EditParagraph[]) => {
      if (!editing) return
      applyCurrent(
        await window.slidesApi.masterEditText({ sourceId: editing.sourceId, paragraphs }),
      )
      setEditing(null)
      setSelectedIds([editing.sourceId])
    },
    [editing, applyCurrent],
  )

  const deleteSelected = useCallback(async () => {
    applyCurrent(await window.slidesApi.masterDeleteElement({ sourceIds: selectedIds }))
    setSelectedIds([])
  }, [selectedIds, applyCurrent])

  const onColorPicked = useCallback(
    async (hex: string, theme?: ThemeColorPick) => {
      if (!colorPick) return
      const { kind, sourceId } = colorPick
      applyCurrent(
        kind === 'fill'
          ? await window.slidesApi.masterEditFill({
              sourceId,
              fill: theme ? { ...theme, hex } : hex,
            })
          : await window.slidesApi.masterEditStroke({
              sourceId,
              stroke: theme ? { colorScheme: theme } : { color: hex },
            }),
      )
    },
    [colorPick, applyCurrent],
  )

  const setDraw = useCallback((kind: string | null) => {
    drawKindRef.current = kind
    setDrawKind(kind)
  }, [])

  // Draw-mode commit onto the current part. A text box opens straight into typing like the slide path
  const commitDraw = useCallback(
    async (rect: DrawRect) => {
      const kind = drawKindRef.current
      setDraw(null)
      if (!kind || !slide) return
      const r = await window.slidesApi.masterInsertObject(drawnObject(kind, rect))
      if (!r) return
      applyCurrent(r.slide)
      setSelectedIds([r.sourceId])
      if (kind === 'textbox') setEditing({ sourceId: r.sourceId })
    },
    [applyCurrent, setDraw, slide],
  )

  // Close the shapes dropdown on any click outside the toolbar
  useEffect(() => {
    if (!shapesOpen) return
    const onDown = (ev: MouseEvent) => {
      if (toolsRef.current && !toolsRef.current.contains(ev.target as Node)) setShapesOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [shapesOpen])

  // The keys of the view, before those of the editor under it; a text edit and a field have their own
  const keysRef = useRef<(e: KeyboardEvent) => boolean>(() => false)
  keysRef.current = (e) => {
    const el = e.target as HTMLElement | null
    if (editing || el?.closest('input, textarea, select, [contenteditable]')) return false
    const command = e.ctrlKey || e.metaKey
    const letter = shortcutLetterOf(e)
    if (command && !e.altKey && (letter === 'z' || letter === 'y')) {
      void step(letter === 'y' || e.shiftKey ? 1 : -1)
      return true
    }
    if (!selectedIds.length) return false
    if (e.key === 'Delete' || e.key === 'Backspace') {
      void deleteSelected()
      return true
    }
    const arrow = e.altKey ? null : nudgeOf(e, command)
    if (!arrow || !slide) return false
    const moved = nudgedItems(slide, selectedIds, arrow, {
      gridStep: onSlides ? snap.gridStep : null,
      pixel: 1 / (zoom * window.devicePixelRatio),
    })
    const op = {
      items: moved.map((item): MasterEditTransformOp => ({ ...item, fitWidthPx })),
      nudge: `${e.key} ${e.shiftKey} ${command}`,
    }
    if (moved.length) void window.slidesApi.masterNudge(op).then(applyCurrent)
    return true
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!keysRef.current(e)) return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const editNode = useMemo(() => {
    if (!editing || !slide) return null
    return (
      (slide.nodes.find((n) => n.sourceId === editing.sourceId) as ShapeRenderNode | undefined) ??
      null
    )
  }, [editing, slide])

  const ctxItems = useMemo<Array<CtxItem | null>>(() => {
    if (ctxMenu?.guide !== undefined) return guideItems(guideView, ctxMenu.guide)
    if (!ctxMenu?.targetId) return ctxMenu && onSlides ? [gridAndGuides(guideView)] : []
    const id = ctxMenu.targetId
    const menuAt = { x: ctxMenu.x, y: ctxMenu.y }
    const node = slide?.nodes.find((n) => n.sourceId === id)
    const textual = node && (node.type === 'text' || node.type === 'shape')
    return [
      ...(textual
        ? [{ label: t('appCtxEditText'), onClick: () => setEditing({ sourceId: id }) } as CtxItem]
        : []),
      ...(textual
        ? [
            {
              label: t('appMasterFill'),
              onClick: () => setColorPick({ kind: 'fill', sourceId: id, ...menuAt }),
            },
            {
              label: t('appMasterFillNone'),
              onClick: () =>
                void window.slidesApi
                  .masterEditFill({ sourceId: id, fill: 'none' })
                  .then(applyCurrent),
            },
            {
              label: t('appMasterStroke'),
              onClick: () => setColorPick({ kind: 'stroke', sourceId: id, ...menuAt }),
            },
            {
              label: t('appMasterStrokeNone'),
              onClick: () =>
                void window.slidesApi
                  .masterEditStroke({ sourceId: id, stroke: null })
                  .then(applyCurrent),
            },
          ]
        : []),
      null,
      { label: t('appCtxDelete'), hint: '⌫', danger: true, onClick: () => void deleteSelected() },
    ]
  }, [ctxMenu, slide, applyCurrent, deleteSelected, guideView, onSlides])

  if (!slide) return null

  const shown = new Set(slide.nodes.map(placeholderOf))
  const onShow = [...guides.own, ...guides.master]
  const snapGuides = showGuides
    ? {
        v: onShow.filter((g) => g.axis === 'v').map((g) => g.pos * slide.widthPx),
        h: onShow.filter((g) => g.axis === 'h').map((g) => g.pos * slide.heightPx),
      }
    : { v: [], h: [] }
  const rewrite = (change: Promise<RenderSlide | null>) => {
    setEditing(null)
    setSelectedIds([])
    void change.then(applyCurrent)
  }

  return (
    <div className="master-view" data-master={kind}>
      <div className="master-bar">
        <div className="master-kinds" role="tablist">
          {KINDS.map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={k === kind}
              className={k === kind ? 'active' : ''}
              onClick={() => k !== kind && onSwitch(k)}
            >
              {t(label)}
            </button>
          ))}
        </div>
        <div className="master-tools">
          <button
            className="master-tool"
            data-tip={t('ribbonUndo')}
            aria-label={t('ribbonUndo')}
            onClick={() => void step(-1)}
          >
            <IconUndo size={16} />
          </button>
          <button
            className="master-tool"
            data-tip={t('ribbonRedo')}
            aria-label={t('ribbonRedo')}
            onClick={() => void step(1)}
          >
            <IconRedo size={16} />
          </button>
        </div>
        {kind !== 'slide' && (
          <>
            <div className="master-placeholders">
              {PLACEHOLDERS[kind].map(([placeholder, label]) => (
                <label key={placeholder}>
                  <input
                    type="checkbox"
                    checked={shown.has(placeholder)}
                    onChange={(e) =>
                      rewrite(
                        window.slidesApi.masterSetPlaceholder({
                          placeholder,
                          visible: e.target.checked,
                        }),
                      )
                    }
                  />
                  {t(label)}
                </label>
              ))}
            </div>
            <label className="master-setting">
              {t('appPrintOrientation')}
              <select
                value={orientation}
                onChange={(e) =>
                  rewrite(
                    window.slidesApi.masterSetOrientation(
                      e.target.value as HandoutSetup['orientation'],
                    ),
                  )
                }
              >
                <option value="portrait">{t('appPrintPortrait')}</option>
                <option value="landscape">{t('appPrintLandscape')}</option>
              </select>
            </label>
          </>
        )}
        {kind === 'handout' && (
          <label className="master-setting">
            {t('appMasterSlidesPerPage')}
            <select
              value={slidesPerPage}
              onChange={(e) => {
                const pick = HANDOUT_PICKS.find((p) => String(p) === e.target.value)
                if (pick) onSlidesPerPage(pick)
              }}
            >
              {HANDOUT_PICKS.map((pick) => (
                <option key={pick} value={pick}>
                  {pick === 'outline'
                    ? t('appMasterSlideOutline')
                    : t('appMasterNSlides', { n: pick })}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="master-tools" ref={toolsRef}>
          <button
            className={`master-tool ${drawKind === 'textbox' ? 'active' : ''}`}
            data-tip={t('appMasterInsertTextBox')}
            aria-label={t('appMasterInsertTextBox')}
            onClick={() => setDraw(drawKind === 'textbox' ? null : 'textbox')}
          >
            <IconTextBox size={16} />
          </button>
          <div className="master-tool-anchor">
            <button
              className={`master-tool ${drawKind && drawKind !== 'textbox' ? 'active' : ''}`}
              data-tip={t('appMasterInsertShape')}
              aria-label={t('appMasterInsertShape')}
              onClick={() => setShapesOpen((v) => !v)}
            >
              <IconShapes size={16} />
            </button>
            {shapesOpen && (
              <div className="master-tool-drop">
                <ShapeGalleryContent
                  includeLines
                  onPick={(prst) => {
                    setShapesOpen(false)
                    setDraw(prst)
                  }}
                />
              </div>
            )}
          </div>
        </div>
        <button className="master-close-btn" onClick={onClose}>
          {t('appMasterClose')}
        </button>
      </div>
      <div className="master-body">
        {onSlides && (
          <div className="slide-list master-list">
            {items.map((it, i) => (
              <div
                key={it.partPath}
                className={`thumb master-thumb ${i === sel ? 'active' : ''} ${it.kind === 'layout' ? 'master-thumb-layout' : ''}`}
                onClick={() => void selectPart(i)}
                data-tip={it.kind === 'master' ? t('appMasterThumbMaster') : it.name}
              >
                <SlideThumb
                  slide={it.slide}
                  images={images}
                  width={it.kind === 'layout' ? 108 : 126}
                />
                <span className="master-thumb-label">
                  {it.kind === 'master'
                    ? t('appMasterThumbMaster')
                    : it.name || t('appMasterThumbLayout', { n: i })}
                </span>
              </div>
            ))}
          </div>
        )}
        <div className="master-stage" ref={stageRef}>
          <div style={{ width: slide.widthPx * zoom, height: slide.heightPx * zoom }}>
            <div
              className="stage-rel"
              style={{
                position: 'relative',
                width: slide.widthPx,
                height: slide.heightPx,
                transform: `scale(${zoom})`,
                transformOrigin: '0 0',
              }}
            >
              <SlideCanvas
                slide={slide}
                zoom={zoom}
                snap={{
                  smart: snap.smart,
                  gridStep: onSlides ? snap.gridStep : null,
                  guides: snapGuides,
                }}
                selectedIds={selectedIds}
                onSelect={(id, additive) =>
                  setSelectedIds((prev) => {
                    if (!id) return []
                    if (additive)
                      return prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                    return [id]
                  })
                }
                onEditText={(sourceId, caret) => setEditing({ sourceId, caret })}
                onTransform={onTransform}
                // Master edits have no snapshot undo to pop: settle the gesture on its start box
                onTransformCancel={(id, startBox) => void onTransform(id, startBox)}
                onEditTableCell={() => {}}
                onTableColResize={() => {}}
                onContextMenu={(sourceId, x, y) => {
                  if (editing) return
                  if (sourceId)
                    setSelectedIds((prev) => (prev.includes(sourceId) ? prev : [sourceId]))
                  setCtxMenu({ x, y, targetId: sourceId })
                }}
                onMarqueeSelect={setSelectedIds}
                images={images}
                editingText={editing ? { sourceId: editing.sourceId } : null}
                drawMode={drawKind ? { kind: drawKind, look: drawLook } : null}
                onDrawCommit={(rect) => void commitDraw(rect)}
                onDrawCancel={() => setDraw(null)}
              />
              {showGuides && (
                <>
                  <GuideLines guides={guides.master} kind="master" />
                  <GuideLines
                    guides={guides.own}
                    kind={items[sel]!.kind}
                    edit={{
                      tip: t('appGuideDragTip'),
                      preview: (own) => setGuides((was) => ({ ...was, own })),
                      commit: commitGuides,
                      menu: (guide, x, y) => setCtxMenu({ x, y, targetId: null, guide }),
                    }}
                  />
                </>
              )}
              {kind !== 'slide' && (
                <div className="master-page-marks">
                  {kind === 'handout' &&
                    handoutSlideBoxes(slidesPerPage, slide.widthPx, slide.heightPx, slideRatio).map(
                      (b, i) => (
                        <div
                          key={i}
                          className="master-mark"
                          style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
                        />
                      ),
                    )}
                  {slide.nodes.map((n) => {
                    const label = PLACEHOLDERS[kind].find(([ph]) => ph === placeholderOf(n))?.[1]
                    if (!label) return null
                    const bare = !hasText(n) && editing?.sourceId !== n.sourceId
                    return (
                      <div
                        key={n.sourceId}
                        className="master-mark"
                        style={{ left: n.box.x, top: n.box.y, width: n.box.w, height: n.box.h }}
                      >
                        {bare && t(label)}
                      </div>
                    )
                  })}
                </div>
              )}
              {editing && editNode && (
                <TextEditOverlay
                  node={editNode}
                  scale={slide.scale}
                  zoom={zoom}
                  caretPoint={editing.caret}
                  onCommit={commitEdit}
                  onCancel={() => setEditing(null)}
                />
              )}
            </div>
          </div>
        </div>
      </div>
      {colorPick && (
        <MasterColorPop
          at={colorPick}
          palette={palette}
          onPick={(hex, theme) => void onColorPicked(hex, theme)}
          onClose={() => setColorPick(null)}
        />
      )}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxItems}
          onClose={() => setCtxMenu(null)}
        />
      )}
    </div>
  )
}
