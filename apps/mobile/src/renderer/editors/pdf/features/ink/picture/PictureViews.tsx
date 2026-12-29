// The pictures of a page this app draws: the ones put in since the last save, and the file's once
// they are picked or stand elsewhere. They lie on the page's picture and under what is written.
import './picture.css'
import { useEffect, useRef, type CSSProperties } from 'react'
import type { PdfFeaturePage } from '../../../edit/types'
import { isLineArt } from '../../../view/look/photos'
import { drawPicture, type PictureSource } from './pictureImage'
import { frameOf, type PictureFrame, type PictureItem } from './pictureModel'

/** A frame as an element of the page box. */
export const frameStyle = ({ cx, cy, w, h, deg }: PictureFrame, scale: number) =>
  ({
    left: `${(cx - w / 2) * scale}px`,
    top: `${(cy - h / 2) * scale}px`,
    width: `${w * scale}px`,
    height: `${h * scale}px`,
    transform: `rotate(${deg}deg)`,
  }) satisfies CSSProperties

/** One picture is drawn anew when it is shown this much larger than it was drawn. */
const SHARP_ENOUGH = 1.2

function PictureView({
  source,
  width,
  height,
}: {
  readonly source: PictureSource
  /** CSS px. */
  readonly width: number
  readonly height: number
}) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  /** The image and the size it was drawn at last. */
  const drawn = useRef<{ image: unknown; px: number }>({ image: null, px: 0 })
  // a new object after every move, with the image it was
  const image = 'image' in source ? source.image : source
  const sourceRef = useRef(source)
  sourceRef.current = source
  useEffect(() => {
    const canvas = ref.current
    const dpr = window.devicePixelRatio || 1
    const [w, h] = [width * dpr, height * dpr]
    const now = drawn.current
    if (!canvas || !(w > 0 && h > 0)) return
    if (now.image === image && w <= now.px * SHARP_ENOUGH && w >= now.px / 3) return
    let live = true
    drawPicture(sourceRef.current, canvas, w, h, () => live)
      .then((done) => {
        if (!done) return
        drawn.current = { image, px: w }
        // on dark paper it turns with the page, as the page's picture has it after a save
        const clear = sourceRef.current.format !== 'jpeg' && isLineArt(canvas)
        canvas.classList.toggle('m-pdf-doc-colors', clear)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [image, width, height])
  useEffect(
    () => () => {
      const canvas = ref.current
      if (!canvas) return
      canvas.width = 0
      canvas.height = 0
    },
    [],
  )
  return <canvas ref={ref} className="m-pdf-picture-image" />
}

export interface PictureViewsProps {
  readonly page: PdfFeaturePage
  readonly items: readonly PictureItem[]
  /** Undefined: the page's picture shows it. */
  readonly sourceOf: (item: PictureItem) => PictureSource | undefined
}

export function PictureViews({ page, items, sourceOf }: PictureViewsProps) {
  return items.map((item) => {
    const source = sourceOf(item)
    if (!source) return null
    const frame = frameOf(item.place, page.geom)
    return (
      <div
        key={item.key}
        className="m-pdf-picture"
        style={frameStyle(frame, page.scale)}
        data-picture-key={item.key}
        data-testid="pdf-picture"
      >
        <PictureView source={source} width={frame.w * page.scale} height={frame.h * page.scale} />
      </div>
    )
  })
}
