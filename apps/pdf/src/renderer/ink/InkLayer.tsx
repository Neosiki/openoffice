/**
 * The page layer of the PC ink tools (spec S14): the pen (fountain or ballpoint),
 * the hand highlighter, the eraser and the annotation text box take the pointer
 * here, above the draw layer. With no tool armed it only offers the saved pen,
 * shape and text-box annotations of the page as click targets, so one can be
 * picked and deleted.
 *
 * Coordinates: the layer is the page box in CSS pixels; samples are kept in view
 * units at 100% (pixels / zoom) and the pure modules map them to PDF space. The
 * stroke being written is drawn by updating one SVG element in place, without a
 * React render per pointer move (spec S5 "performance").
 */
import { useEffect, useRef, useState } from 'react'
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactElement,
} from 'react'
import { pdfToView, viewToPdf } from '../annotations'
import type { PageGeom } from '../annotations'
import { cssRgb, type DrawTool } from '../DrawLayer'
import { EDIT_FONTS, type FreeTextFontId } from '../../shared/ipc'
import type { SavedEditableAnnot } from '../../shared/saved-annots'
import { savedAnnotKey } from '../edit-state'
import {
  buildInkStroke,
  heldAtEnd,
  reportsPressure,
  type InkDrawing,
  type PenSample,
} from './ink-stroke'
import { buildFreeText, freeTextBox, type FreeTextDrawing } from './ink-text'
import {
  HIGHLIGHTER_WIDTHS,
  PEN_COLORS,
  PEN_WIDTHS,
  TEXT_SIZES,
  sameRgb,
  type InkPrefs,
} from './ink-prefs'

/** Eraser radius in screen pixels: pen tip and mouse (spec S19 "eraser size") */
const ERASER_PX_PEN = 8
const ERASER_PX_MOUSE = 12

/** PointerEvent.buttons bit of a pen's eraser end */
const PEN_ERASER_BUTTONS = 32

export interface InkLayerLabels {
  textPlaceholder: string
  textDone: string
  textBold: string
  textFont: string
  textSize: string
  textColor: string
  selectSaved: string
}

export interface InkLayerProps {
  geom: PageGeom
  scale: number
  /** Page display size at 100% */
  pageWidth: number
  pageHeight: number
  tool: DrawTool | null
  prefs: InkPrefs
  /** The page's saved pen, shape and text-box annotations no pending change holds */
  savedAnnots: readonly SavedEditableAnnot[]
  /** Offer the saved annotations as click targets (no tool armed, editable document) */
  selectable: boolean
  selectedSavedKey: string | null
  labels: InkLayerLabels
  onStroke: (d: InkDrawing, startMs: number, endMs: number) => void
  /** One stretch of the eraser trail (PDF space [x, y, r, …]); `gesture` names the press */
  onErase: (trail: number[], gesture: string) => void
  /** A finished text box; resolves false to keep the editor open (text it cannot draw) */
  onText: (d: FreeTextDrawing) => Promise<boolean>
  onPrefs: (prefs: InkPrefs) => void
  onSelectSaved: (annot: SavedEditableAnnot, clientX: number, clientY: number) => void
}

const pointsAttr = (geom: PageGeom, scale: number, flat: readonly number[]): string => {
  const out: string[] = []
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const [vx, vy] = pdfToView(geom, flat[i]!, flat[i + 1]!)
    out.push(`${vx * scale},${vy * scale}`)
  }
  return out.join(' ')
}

/** The click target of a saved annotation, drawn invisible over its strokes or box */
function savedTarget(a: SavedEditableAnnot, geom: PageGeom, scale: number): ReactElement[] {
  const w = Math.max(12, a.type === 'freetext' ? 0 : a.width * scale + 8)
  const line = (flat: readonly number[], key: string | number, closed = false) => {
    const pts = pointsAttr(geom, scale, flat)
    return closed ? (
      <polygon key={key} points={pts} fill="none" stroke="transparent" strokeWidth={w} />
    ) : (
      <polyline key={key} points={pts} fill="none" stroke="transparent" strokeWidth={w} />
    )
  }
  switch (a.type) {
    case 'ink':
      return a.paths.map((p, i) => line(p, i))
    case 'line':
    case 'polyline':
      return [line(a.points, 0)]
    case 'polygon':
      return [line(a.points, 0, true)]
    case 'square':
    case 'circle': {
      const [x0, y0, x1, y1] = a.points
      return [line([x0!, y0!, x1!, y0!, x1!, y1!, x0!, y1!], 0, true)]
    }
    case 'freetext': {
      const r = viewBox(a.rect, geom, scale)
      return [
        <rect
          key={0}
          x={r.x}
          y={r.y}
          width={r.w}
          height={r.h}
          fill="transparent"
          style={{ pointerEvents: 'all' }}
        />,
      ]
    }
  }
}

function viewBox(rect: readonly number[], geom: PageGeom, scale: number) {
  const [ax, ay] = pdfToView(geom, rect[0]!, rect[1]!)
  const [bx, by] = pdfToView(geom, rect[2]!, rect[3]!)
  return {
    x: Math.min(ax, bx) * scale,
    y: Math.min(ay, by) * scale,
    w: Math.abs(bx - ax) * scale,
    h: Math.abs(by - ay) * scale,
  }
}

/** Line widths of `text` at `size` points (canvas when there is one, a guess otherwise) */
function measureLines(text: string, size: number, font: FreeTextFontId, bold: boolean): number[] {
  const lines = text.split('\n')
  const css = EDIT_FONTS.find((f) => f.id === font)?.css ?? 'sans-serif'
  let ctx: CanvasRenderingContext2D | null = null
  try {
    ctx = document.createElement('canvas').getContext('2d')
  } catch {
    ctx = null
  }
  if (!ctx) return lines.map((l) => l.length * size * 0.6)
  ctx.font = `${bold ? 'bold ' : ''}${size}px ${css}`
  return lines.map((l) => ctx.measureText(l).width)
}

interface TextDraft {
  /** Top-left in view units at 100% */
  at: [number, number]
  text: string
}

export function InkLayer(props: InkLayerProps): ReactElement {
  const {
    geom,
    scale,
    pageWidth,
    pageHeight,
    tool,
    prefs,
    savedAnnots,
    selectable,
    selectedSavedKey,
    labels,
  } = props
  const inkTool =
    tool === 'pen' || tool === 'highlighter' || tool === 'eraser' || tool === 'textbox'
  const svgRef = useRef<SVGSVGElement>(null)
  const liveRef = useRef<SVGPolylineElement>(null)
  const cursorRef = useRef<SVGCircleElement>(null)
  /** The press in progress */
  const press = useRef<{
    kind: 'stroke' | 'erase'
    pointerId: number
    pointerType: string
    samples: PenSample[]
    startMs: number
    gesture: string
    last: [number, number] | null
    radius: number
  } | null>(null)
  const [draft, setDraft] = useState<TextDraft | null>(null)
  const draftRef = useRef(draft)
  draftRef.current = draft
  const textRef = useRef<HTMLTextAreaElement>(null)

  const viewAt = (e: { clientX: number; clientY: number }): [number, number] => {
    const box = svgRef.current!.getBoundingClientRect()
    return [(e.clientX - box.left) / scale, (e.clientY - box.top) / scale]
  }

  const commitText = async (): Promise<void> => {
    const d = draftRef.current
    if (!d) return
    const lines = measureLines(d.text.trimEnd(), prefs.textSize, prefs.textFont, prefs.textBold)
    const drawing = buildFreeText({
      pageIndex: 0,
      text: d.text,
      rect: freeTextBox({ at: d.at, lineWidths: lines, fontSize: prefs.textSize, geom }),
      fontSize: prefs.textSize,
      color: prefs.textColor,
      bold: prefs.textBold,
      font: prefs.textFont,
    })
    if (!drawing) {
      setDraft(null)
      return
    }
    if (await props.onText(drawing)) setDraft((cur) => (cur === d ? null : cur))
  }
  const commitTextRef = useRef(commitText)
  commitTextRef.current = commitText

  // leaving the text box tool keeps what was typed
  useEffect(() => {
    if (tool !== 'textbox' && draftRef.current) void commitTextRef.current()
  }, [tool])

  useEffect(() => {
    if (draft) textRef.current?.focus()
    // focus only when a new box opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.at[0], draft?.at[1]])

  const eraseStretch = (to: [number, number]) => {
    const p = press.current
    if (!p) return
    const from = p.last ?? to
    const [ax, ay] = viewToPdf(geom, from[0], from[1])
    const [bx, by] = viewToPdf(geom, to[0], to[1])
    p.last = to
    props.onErase([ax, ay, p.radius, bx, by, p.radius], p.gesture)
  }

  const moveCursor = (at: [number, number] | null, radius: number) => {
    const c = cursorRef.current
    if (!c) return
    if (!at) {
      c.setAttribute('visibility', 'hidden')
      return
    }
    c.setAttribute('visibility', 'visible')
    c.setAttribute('cx', String(at[0] * scale))
    c.setAttribute('cy', String(at[1] * scale))
    c.setAttribute('r', String(radius))
  }

  const appendLive = (pts: PenSample[]) => {
    const el = liveRef.current
    if (!el) return
    const list = (el as SVGPolylineElement & { points?: SVGPointList }).points
    const svg = svgRef.current
    if (list && svg && typeof svg.createSVGPoint === 'function') {
      for (const s of pts) {
        const point = svg.createSVGPoint()
        point.x = s.x * scale
        point.y = s.y * scale
        list.appendItem(point)
      }
      return
    }
    const prev = el.getAttribute('points') ?? ''
    el.setAttribute(
      'points',
      `${prev} ${pts.map((s) => `${s.x * scale},${s.y * scale}`).join(' ')}`.trim(),
    )
  }

  const samplesOf = (e: ReactPointerEvent): PenSample[] => {
    const native = e.nativeEvent as PointerEvent
    const events =
      typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : []
    const list = events.length > 0 ? events : [native]
    return list.map((ev) => {
      const [x, y] = viewAt(ev)
      return { x, y, t: ev.timeStamp, p: ev.pressure }
    })
  }

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!inkTool) return
    const penEraser = e.pointerType === 'pen' && (e.buttons & PEN_ERASER_BUTTONS) !== 0
    if (e.button !== 0 && !penEraser) return
    e.preventDefault()
    if (tool === 'textbox') {
      if (draftRef.current) {
        // a click outside the open box finishes it; the next click opens a new one
        void commitTextRef.current()
        return
      }
      setDraft({ at: viewAt(e), text: '' })
      return
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // a pointer the browser no longer tracks: the press still draws without capture
    }
    const at = viewAt(e)
    if (tool === 'eraser' || penEraser) {
      const px = e.pointerType === 'mouse' ? ERASER_PX_MOUSE : ERASER_PX_PEN
      press.current = {
        kind: 'erase',
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        samples: [],
        startMs: Date.now(),
        gesture: `ink-erase:${e.pointerId}:${e.timeStamp}`,
        last: null,
        radius: px / scale,
      }
      moveCursor(at, px)
      eraseStretch(at)
      return
    }
    const first = { x: at[0], y: at[1], t: e.timeStamp, p: e.pressure }
    press.current = {
      kind: 'stroke',
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      samples: [first],
      startMs: Date.now(),
      gesture: '',
      last: null,
      radius: 0,
    }
    liveRef.current?.setAttribute('points', '')
    liveRef.current?.setAttribute('visibility', 'visible')
    appendLive([first])
  }

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const p = press.current
    if (!p) {
      if (tool === 'eraser') {
        moveCursor(viewAt(e), e.pointerType === 'mouse' ? ERASER_PX_MOUSE : ERASER_PX_PEN)
      }
      return
    }
    if (e.pointerId !== p.pointerId) return
    if (p.kind === 'erase') {
      const at = viewAt(e)
      moveCursor(at, p.radius * scale)
      eraseStretch(at)
      return
    }
    const fresh = samplesOf(e)
    p.samples.push(...fresh)
    appendLive(fresh)
  }

  const finish = (e: ReactPointerEvent<SVGSVGElement>, cancelled: boolean) => {
    const p = press.current
    if (!p || e.pointerId !== p.pointerId) return
    press.current = null
    if (p.kind === 'erase') return
    liveRef.current?.setAttribute('visibility', 'hidden')
    liveRef.current?.setAttribute('points', '')
    if (cancelled) return
    const pen = tool === 'pen'
    const drawing = buildInkStroke({
      tool: pen ? prefs.penKind : 'highlighter',
      samples: p.samples,
      width: pen
        ? (PEN_WIDTHS[prefs.penWidth] ?? PEN_WIDTHS[1])
        : (HIGHLIGHTER_WIDTHS[prefs.highlighterWidth] ?? HIGHLIGHTER_WIDTHS[1]),
      color: pen ? prefs.penColor : prefs.highlighterColor,
      geom,
      scale,
      usePressure: reportsPressure(
        p.pointerType,
        p.samples.map((s) => s.p),
      ),
      straight: !pen && heldAtEnd(p.samples, e.timeStamp),
    })
    if (drawing) props.onStroke(drawing, p.startMs, Date.now())
  }

  const onTextKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    // keys typed into the box never reach the editor's shortcuts
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      setDraft(null)
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      void commitText()
    }
  }

  const live = tool === 'pen' || tool === 'highlighter'
  const liveColor = tool === 'pen' ? prefs.penColor : prefs.highlighterColor
  const liveWidth =
    (tool === 'pen'
      ? (PEN_WIDTHS[prefs.penWidth] ?? PEN_WIDTHS[1])
      : (HIGHLIGHTER_WIDTHS[prefs.highlighterWidth] ?? HIGHLIGHTER_WIDTHS[1])) * scale
  const fontCss = EDIT_FONTS.find((f) => f.id === prefs.textFont)?.css
  const selected = savedAnnots.find((a) => savedAnnotKey(a) === selectedSavedKey)

  return (
    <>
      <svg
        ref={svgRef}
        className={`pdf-ink-layer${inkTool ? ` pdf-ink-active pdf-ink-${tool}` : ''}`}
        width={pageWidth * scale}
        height={pageHeight * scale}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => finish(e, false)}
        onPointerCancel={(e) => finish(e, true)}
        onPointerLeave={() => {
          if (!press.current) moveCursor(null, 0)
        }}
      >
        {!inkTool &&
          selectable &&
          savedAnnots.map((a) => (
            <g
              key={savedAnnotKey(a)}
              className="pdf-ink-hit"
              style={{ pointerEvents: 'stroke' }}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                // a press on a saved stroke selects it instead of starting a text selection
                e.preventDefault()
                e.stopPropagation()
                props.onSelectSaved(a, e.clientX, e.clientY)
              }}
            >
              <title>{labels.selectSaved}</title>
              {savedTarget(a, geom, scale)}
            </g>
          ))}
        {selected &&
          (() => {
            const r = viewBox(selected.rect, geom, scale)
            return (
              <rect
                className="pdf-ink-selected"
                x={r.x - 2}
                y={r.y - 2}
                width={r.w + 4}
                height={r.h + 4}
              />
            )
          })()}
        {live && (
          <polyline
            ref={liveRef}
            visibility="hidden"
            fill="none"
            stroke={cssRgb(liveColor)}
            strokeWidth={liveWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={tool === 'highlighter' ? 0.4 : undefined}
            style={tool === 'highlighter' ? { mixBlendMode: 'multiply' } : undefined}
          />
        )}
        {tool === 'eraser' && (
          <circle ref={cursorRef} className="pdf-ink-eraser-cursor" visibility="hidden" r={0} />
        )}
      </svg>
      {draft && (
        <div
          className="pdf-ink-textbox"
          style={{ left: draft.at[0] * scale, top: draft.at[1] * scale }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="pdf-ink-textbar" role="toolbar">
            <select
              aria-label={labels.textFont}
              value={prefs.textFont}
              onChange={(e) =>
                props.onPrefs({ ...prefs, textFont: e.target.value as FreeTextFontId })
              }
            >
              {EDIT_FONTS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
            <select
              aria-label={labels.textSize}
              value={prefs.textSize}
              onChange={(e) => props.onPrefs({ ...prefs, textSize: Number(e.target.value) })}
            >
              {TEXT_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={`pdf-ink-textbar-bold${prefs.textBold ? ' active' : ''}`}
              aria-pressed={prefs.textBold}
              aria-label={labels.textBold}
              data-tip={labels.textBold}
              onClick={() => props.onPrefs({ ...prefs, textBold: !prefs.textBold })}
            >
              B
            </button>
            <span className="pdf-ink-swatches" role="group" aria-label={labels.textColor}>
              {PEN_COLORS.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  className={`pdf-ink-swatch${sameRgb(c.rgb, prefs.textColor) ? ' active' : ''}`}
                  style={{ background: cssRgb(c.rgb) }}
                  aria-label={c.name}
                  onClick={() => props.onPrefs({ ...prefs, textColor: c.rgb })}
                />
              ))}
            </span>
            <button
              type="button"
              className="pdf-ink-textbar-done"
              onClick={() => void commitText()}
            >
              {labels.textDone}
            </button>
          </div>
          <textarea
            ref={textRef}
            className="pdf-ink-textarea"
            value={draft.text}
            placeholder={labels.textPlaceholder}
            rows={Math.max(1, draft.text.split('\n').length)}
            style={{
              fontFamily: fontCss,
              fontSize: prefs.textSize * scale,
              fontWeight: prefs.textBold ? 700 : 400,
              color: cssRgb(prefs.textColor),
            }}
            onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            onKeyDown={onTextKey}
          />
        </div>
      )}
    </>
  )
}
