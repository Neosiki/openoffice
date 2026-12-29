/**
 * Konva-drawn editing chrome colours. The redact frame rides into thumbnails
 * over the picture it marks, so it is drawn the same in both UI themes.
 */
export const CANVAS_COLORS = {
  redactFrame: {
    stroke: 'rgba(0,0,0,0.55)',
    chip: 'rgba(0,0,0,0.55)',
    label: '#ffffff',
  },
  /** the outline of the selection handles, and the edge of a white selection frame: dark next to
   * white reads on any slide */
  selectionEdge: '#232425',
  /** handles on the series or the data point picked inside a chart */
  chartPick: {
    fill: '#ffffff',
    stroke: 'rgba(60,60,67,0.9)',
  },
  /** the frame around the item picked inside a diagram; grey reads on any fill */
  smartArtPick: 'rgba(60,60,67,0.9)',
  /** `[Text]` in an item of a diagram that has none yet: shown while editing only */
  smartArtPrompt: { onLight: 'rgba(96,96,96,0.95)', onDark: 'rgba(255,255,255,0.85)' },
  /** the icon in an empty picture place of a diagram; white under grey reads on any fill */
  smartArtPicture: {
    fill: 'rgba(60,60,67,0.75)',
    halo: 'rgba(255,255,255,0.85)',
  },
  /** the path a part eraser has swept and the loop Lasso Select is drawing; grey reads on any slide */
  inkGesture: {
    eraser: 'rgba(128,128,128,0.45)',
    lasso: 'rgba(96,96,104,0.95)',
  },
  /** the motion path of the picked effect: grey line, green where it starts, red where it ends, as PowerPoint draws it */
  motionPath: {
    line: 'rgba(96,96,104,0.95)',
    start: '#2e9e46',
    end: '#d23b30',
    point: '#000000',
    control: '#ffffff',
  },
  /** View Gridlines: the sides of a table's cells that have no line of their own */
  tableGridline: 'rgba(128,128,136,0.75)',
} as const

/**
 * The mark over what the AI panel's last run changed. It follows the UI theme
 * because it is screen-only: it sits on the edit canvas, never on thumbnails,
 * exports, prints or the slide show. Read from the shared tokens when drawn.
 */
export function aiChangedMarkColors(): { fill: string; stroke: string } {
  const style = getComputedStyle(document.documentElement)
  return {
    fill: style.getPropertyValue('--color-ai-changed-bg').trim(),
    stroke: style.getPropertyValue('--color-ai-changed-line').trim(),
  }
}

/**
 * Multi-cell table selection tint and outline on the edit canvas (screen-only, follows the UI theme).
 */
export function tableCellSelectionColors(): { fill: string; stroke: string } {
  const style = getComputedStyle(document.documentElement)
  return {
    fill: style.getPropertyValue('--slides-table-sel-fill').trim() || 'rgba(196, 62, 28, 0.16)',
    stroke: style.getPropertyValue('--slides-table-sel-stroke').trim() || '#c43e1c',
  }
}
