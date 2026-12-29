/** An SVG drawn on a canvas, and its pixels for the text check (textLayer.ts). */
import type { PagePixels } from './textLayer'

/** Draws `svg` over the whole canvas, on `paper` or (null) on nothing. */
export async function drawSvgOn(
  canvas: HTMLCanvasElement,
  svg: string,
  paper: string | null = '#ffffff',
): Promise<CanvasRenderingContext2D> {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D context unavailable')
  if (paper === null) ctx.clearRect(0, 0, canvas.width, canvas.height)
  else {
    ctx.fillStyle = paper
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Failed to decode SVG page image'))
      el.src = url
    })
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  } finally {
    URL.revokeObjectURL(url)
  }
  return ctx
}

export function pixelsOf(ctx: CanvasRenderingContext2D): PagePixels {
  const { width, height } = ctx.canvas
  return {
    width,
    height,
    rows: (top, count) => ctx.getImageData(0, top, width, count).data,
  }
}
