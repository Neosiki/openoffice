/** The choices of the Zoom dialog, as PowerPoint lists them */
export const VIEW_ZOOM_PERCENTS = [400, 200, 100, 66, 50, 33] as const

/** The percent typed, or null when it is not one the view can take */
export function parseZoomPercent(text: string, min: number, max: number): number | null {
  const typed = text.trim().replace(/\s*%$/, '')
  if (!/^\d+(\.\d+)?$/.test(typed)) return null
  const percent = Number(typed)
  return percent >= min * 100 && percent <= max * 100 ? percent : null
}
