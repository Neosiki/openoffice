/** A solid thin line as the engine draws it in a page for print. */
const THIN_LINE =
  /<line x1="(-?[\d.]+)" y1="(-?[\d.]+)" x2="(-?[\d.]+)" y2="(-?[\d.]+)" stroke="([^"]+)" stroke-width="([\d.]+)" shape-rendering="crispEdges"\/>/g

const PAGE_BOX = /<svg\b[^>]*\bviewBox="0 0 ([\d.]+) ([\d.]+)"/

/** Ends this close (px) are level: the engine's own sums leave that much behind. */
const LEVEL_PX = 0.005

/**
 * The page with its level and upright thin lines as filled bars on whole pixels of a
 * `pixelW` × `pixelH` picture of it. At the size of a page picture a 0.12 mm table border is less
 * than a pixel wide, and WebKit (iPhone) leaves out a `crispEdges` line that falls between two
 * pixels: one border in five was gone from the PDF (2027-01-01).
 */
export function thinLinesOnPixels(svg: string, pixelW: number, pixelH: number): string {
  const box = PAGE_BOX.exec(svg)
  if (!box) return svg
  const across = pixelW / Number(box[1])
  const down = pixelH / Number(box[2])
  return svg.replace(THIN_LINE, (line, ...found: string[]) => {
    const [x1, y1, x2, y2, , width] = found.map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ]
    const level = Math.abs(y1 - y2) <= LEVEL_PX
    if (!level && Math.abs(x1 - x2) > LEVEL_PX) return line
    const thick = Math.max(1, Math.round(width * (level ? down : across)))
    // the pixel a line through this place starts on, so that lines that meet share their corner
    const start = (place: number, scale: number) => Math.round(place * scale - thick / 2)
    const left = start(Math.min(x1, x2), across)
    const top = start(Math.min(y1, y2), down)
    const w = start(Math.max(x1, x2), across) + thick - left
    const h = start(Math.max(y1, y2), down) + thick - top
    const px = (pixels: number, scale: number) => String(Math.round((pixels / scale) * 1e5) / 1e5)
    return (
      `<rect x="${px(left, across)}" y="${px(top, down)}" width="${px(level ? w : thick, across)}"` +
      ` height="${px(level ? thick : h, down)}" fill="${found[4]}"/>`
    )
  })
}
