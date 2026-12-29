/**
 * The untouched original source image with the line that splits an open book (spec section
 * 6.2). The line belongs to the book settings around it, which keep it until [Apply].
 *
 * Renders the vertical/tilted spine split line with top, center, and bottom draggable handles
 * (48px touch targets + keyboard nudging), clamping coordinates strictly inside (0, 1).
 */
import type { ScanSplitLine } from '@genoffice/mobile-bridge/scan'
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useMobileLocale } from '../../i18n'
import { usePictureStage } from './pictureStage'

export type SplitHandleKey = 'top' | 'center' | 'bottom'

export const DEFAULT_SPLIT_LINE: ScanSplitLine = {
  topX: 0.5,
  bottomX: 0.5,
}

const MIN_SPLIT_X = 0.1
const MAX_SPLIT_X = 0.9

function clampSplitCoord(raw: number): number {
  if (!Number.isFinite(raw)) return 0.5
  const clamped = Math.max(MIN_SPLIT_X, Math.min(MAX_SPLIT_X, raw))
  return Math.round(clamped * 10000) / 10000
}

/** Clamps both endpoints of a split line strictly within `[0.1, 0.9]` inside `(0, 1)`. */
export function clampSplitLine(line: ScanSplitLine): ScanSplitLine {
  return {
    topX: clampSplitCoord(line.topX),
    bottomX: clampSplitCoord(line.bottomX),
  }
}

function shiftSplitLine(line: ScanSplitLine, deltaX: number): ScanSplitLine {
  const minDelta = Math.max(MIN_SPLIT_X - line.topX, MIN_SPLIT_X - line.bottomX)
  const maxDelta = Math.min(MAX_SPLIT_X - line.topX, MAX_SPLIT_X - line.bottomX)
  const clampedDelta = Math.max(minDelta, Math.min(maxDelta, deltaX))
  return clampSplitLine({
    topX: line.topX + clampedDelta,
    bottomX: line.bottomX + clampedDelta,
  })
}

export interface ScanSplitLineOverlayProps {
  readonly imageUrl: string
  readonly imageWidth: number
  readonly imageHeight: number
  /** Null leaves the line out: the picture is one page. */
  readonly split: ScanSplitLine | null
  readonly disabled?: boolean
  readonly onChange: (split: ScanSplitLine) => void
}

export function ScanSplitLineOverlay({
  imageUrl,
  imageWidth,
  imageHeight,
  split: line,
  disabled = false,
  onChange,
}: ScanSplitLineOverlayProps) {
  const { t } = useMobileLocale()
  const stageRef = useRef<HTMLDivElement | null>(null)
  const { wrapRef, stageStyle, onPictureLoad } = usePictureStage(imageWidth, imageHeight)
  const dragOriginRef = useRef<{
    readonly startNx: number
    readonly startLine: ScanSplitLine
  } | null>(null)
  const split = clampSplitLine(line ?? DEFAULT_SPLIT_LINE)
  const [activeHandle, setActiveHandle] = useState<SplitHandleKey | null>(null)

  const normalizedXFromClient = (clientX: number): number | null => {
    const stage = stageRef.current
    if (!stage) return null
    const rect = stage.getBoundingClientRect()
    if (rect.width <= 0) return null
    return (clientX - rect.left) / rect.width
  }

  const handlePointerDown = (handle: SplitHandleKey, e: PointerEvent<HTMLButtonElement>) => {
    if (disabled) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const nx = normalizedXFromClient(e.clientX)
    if (nx !== null) {
      dragOriginRef.current = { startNx: nx, startLine: split }
    }
    setActiveHandle(handle)
  }

  const handlePointerMove = (handle: SplitHandleKey, e: PointerEvent<HTMLButtonElement>) => {
    if (disabled || activeHandle !== handle) return
    e.preventDefault()
    const nx = normalizedXFromClient(e.clientX)
    if (nx === null) return
    if (handle === 'top') {
      onChange(clampSplitLine({ topX: nx, bottomX: split.bottomX }))
    } else if (handle === 'bottom') {
      onChange(clampSplitLine({ topX: split.topX, bottomX: nx }))
    } else if (dragOriginRef.current) {
      const delta = nx - dragOriginRef.current.startNx
      onChange(shiftSplitLine(dragOriginRef.current.startLine, delta))
    }
  }

  const handlePointerUp = (handle: SplitHandleKey, e: PointerEvent<HTMLButtonElement>) => {
    if (activeHandle === handle) {
      e.currentTarget.releasePointerCapture?.(e.pointerId)
      dragOriginRef.current = null
      setActiveHandle(null)
    }
  }

  const handleKeyDown = (handle: SplitHandleKey, e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    const step = e.shiftKey ? 0.05 : 0.01
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    const delta = e.key === 'ArrowLeft' ? -step : step
    e.preventDefault()
    if (handle === 'top') {
      onChange(clampSplitLine({ topX: split.topX + delta, bottomX: split.bottomX }))
    } else if (handle === 'bottom') {
      onChange(clampSplitLine({ topX: split.topX, bottomX: split.bottomX + delta }))
    } else {
      onChange(shiftSplitLine(split, delta))
    }
  }

  const centerX = (split.topX + split.bottomX) / 2

  return (
    <div className="scan-split-workspace" data-testid="scan-split-overlay">
      <div ref={wrapRef} className="scan-split-stage-wrap">
        <div ref={stageRef} className="scan-split-stage" style={stageStyle}>
          <img
            src={imageUrl}
            alt=""
            className="scan-split-source-img"
            draggable={false}
            onLoad={onPictureLoad}
            data-testid="scan-split-source-img"
          />
          {line && (
            <>
              <svg
                className="scan-split-svg"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <line
                  className="scan-split-line"
                  x1={split.topX * 100}
                  y1={0}
                  x2={split.bottomX * 100}
                  y2={100}
                />
              </svg>

              <button
                type="button"
                className="scan-split-handle"
                aria-label={t('scanBookSplitHandleTop')}
                aria-pressed={activeHandle === 'top'}
                disabled={disabled}
                style={{ left: `${split.topX * 100}%`, top: '0%' }}
                data-testid="scan-split-handle-top"
                onPointerDown={(e) => handlePointerDown('top', e)}
                onPointerMove={(e) => handlePointerMove('top', e)}
                onPointerUp={(e) => handlePointerUp('top', e)}
                onPointerCancel={(e) => handlePointerUp('top', e)}
                onKeyDown={(e) => handleKeyDown('top', e)}
              >
                <span className="scan-split-handle-dot" aria-hidden="true" />
              </button>

              <button
                type="button"
                className="scan-split-handle"
                aria-label={t('scanBookSplitHandleCenter')}
                aria-pressed={activeHandle === 'center'}
                disabled={disabled}
                style={{ left: `${centerX * 100}%`, top: '50%' }}
                data-testid="scan-split-handle-center"
                onPointerDown={(e) => handlePointerDown('center', e)}
                onPointerMove={(e) => handlePointerMove('center', e)}
                onPointerUp={(e) => handlePointerUp('center', e)}
                onPointerCancel={(e) => handlePointerUp('center', e)}
                onKeyDown={(e) => handleKeyDown('center', e)}
              >
                <span className="scan-split-handle-center-bar" aria-hidden="true" />
              </button>

              <button
                type="button"
                className="scan-split-handle"
                aria-label={t('scanBookSplitHandleBottom')}
                aria-pressed={activeHandle === 'bottom'}
                disabled={disabled}
                style={{ left: `${split.bottomX * 100}%`, top: '100%' }}
                data-testid="scan-split-handle-bottom"
                onPointerDown={(e) => handlePointerDown('bottom', e)}
                onPointerMove={(e) => handlePointerMove('bottom', e)}
                onPointerUp={(e) => handlePointerUp('bottom', e)}
                onPointerCancel={(e) => handlePointerUp('bottom', e)}
                onKeyDown={(e) => handleKeyDown('bottom', e)}
              >
                <span className="scan-split-handle-dot" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
