/**
 * Sizes the box that carries the drag handles to exactly the picture drawn in it.
 *
 * The re-crop and split-line views store positions as fractions of the source picture. A box
 * with `aspect-ratio`, `height: 100%` and `max-width: 100%` loses its ratio as soon as the width
 * runs out (every upright phone), and the picture is then letterboxed inside it: handles sit
 * beside the picture and a dragged corner is saved at another place. So the size is computed
 * from the room there is and from the picture's own ratio.
 */
import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
  type SyntheticEvent,
} from 'react'

export interface StageSize {
  readonly width: number
  readonly height: number
}

/** Largest box with the picture's ratio that fits the room, or null while either is unknown. */
export function fitPictureStage(room: StageSize, picture: StageSize): StageSize | null {
  const known = [room.width, room.height, picture.width, picture.height].every(
    (v) => Number.isFinite(v) && v > 0,
  )
  if (!known) return null
  const scale = Math.min(room.width / picture.width, room.height / picture.height)
  return { width: picture.width * scale, height: picture.height * scale }
}

/** Room inside an element's padding. */
function contentRoom(el: HTMLElement): StageSize {
  const style = getComputedStyle(el)
  const px = (value: string) => Number.parseFloat(value) || 0
  return {
    width: el.clientWidth - px(style.paddingLeft) - px(style.paddingRight),
    height: el.clientHeight - px(style.paddingTop) - px(style.paddingBottom),
  }
}

export interface PictureStage {
  /** The element whose room the picture may fill. */
  readonly wrapRef: RefObject<HTMLDivElement | null>
  readonly stageStyle: CSSProperties
  /** For the `<img>`: once loaded, the size it is drawn with (EXIF turned) is the one that counts. */
  readonly onPictureLoad: (event: SyntheticEvent<HTMLImageElement>) => void
}

export function usePictureStage(imageWidth: number, imageHeight: number): PictureStage {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [room, setRoom] = useState<StageSize>({ width: 0, height: 0 })
  const [drawn, setDrawn] = useState<StageSize | null>(null)

  // Before the first paint, and again whenever the window, the keyboard or the text size moves it.
  useLayoutEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    const measure = () => {
      const next = contentRoom(wrap)
      setRoom((prev) => (prev.width === next.width && prev.height === next.height ? prev : next))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(wrap)
    return () => observer.disconnect()
  }, [])

  const picture = drawn ?? { width: imageWidth, height: imageHeight }
  const fitted = fitPictureStage(room, picture)
  const stageStyle: CSSProperties = fitted
    ? { width: `${fitted.width}px`, height: `${fitted.height}px` }
    : picture.width > 0 && picture.height > 0
      ? { aspectRatio: `${picture.width} / ${picture.height}` }
      : {}

  return {
    wrapRef,
    stageStyle,
    onPictureLoad: (event) => {
      const { naturalWidth, naturalHeight } = event.currentTarget
      if (naturalWidth > 0 && naturalHeight > 0) {
        setDrawn({ width: naturalWidth, height: naturalHeight })
      }
    },
  }
}
